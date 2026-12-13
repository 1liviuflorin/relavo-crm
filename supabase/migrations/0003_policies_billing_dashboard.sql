-- P0/P1: permisiuni pe module, RLS pentru domeniul de vânzări, abonamente, limite, dashboard, platformă.

-- ===== Abonamente (definite întâi: folosite de org_writable) =====
create table plans (
  code text primary key, name text not null, price_minor bigint, currency char(3) not null default 'RON',
  billing_interval text not null default 'month', included_users int not null, limits jsonb not null default '{}',
  stripe_price_id text, active boolean not null default true, sort int not null default 0
);
insert into plans (code, name, price_minor, included_users, sort) values
  ('start','Start',12900,2,1),('business','Business',32900,5,2),('pro','Pro',74900,10,3),('enterprise','Enterprise',null,1000,4);
create table subscriptions (
  organization_id uuid primary key references organizations(id) on delete restrict,
  plan_code text not null references plans(code),
  status text not null check (status in ('trialing','active','past_due','canceled','expired')),
  trial_ends_at timestamptz, current_period_end timestamptz, grace_until timestamptz,
  stripe_customer_id text, stripe_subscription_id text, cancel_at_period_end boolean not null default false,
  last_event_at timestamptz, updated_at timestamptz not null default now()
);
create table entitlements (
  organization_id uuid not null references organizations(id) on delete cascade, key text not null, value jsonb not null default 'true',
  source text not null check (source in ('plan','admin','trial')), granted_by uuid, primary key (organization_id, key)
);
create table billing_events (
  stripe_event_id text primary key, type text not null, organization_id uuid references organizations(id), payload jsonb, processed_at timestamptz not null default now()
);
create table platform_admins (user_id uuid primary key references auth.users(id), granted_by text, created_at timestamptz not null default now());
alter table plans enable row level security; alter table subscriptions enable row level security; alter table entitlements enable row level security;
alter table billing_events enable row level security; alter table platform_admins enable row level security;

create function org_access_mode(org uuid) returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from entitlements e where e.organization_id = org and e.key = 'platform_full_access' and e.value = 'true'::jsonb) then 'full'
    when s.organization_id is null then 'read_only'
    when s.status = 'active' and (s.current_period_end is null or s.current_period_end + interval '7 days' > now()) then 'full'
    when s.status = 'trialing' and s.trial_ends_at > now() then 'full'
    when s.status = 'trialing' and s.trial_ends_at + interval '7 days' > now() then 'grace'
    when s.status = 'past_due' and coalesce(s.grace_until, s.current_period_end + interval '7 days') > now() then 'grace'
    else 'read_only' end
  from (select 1) d left join subscriptions s on s.organization_id = org $$;
create function org_writable(org uuid) returns boolean language sql stable security definer set search_path = public as $$
  select org_access_mode(org) in ('full','grace') $$;
create function is_platform_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid()) $$;

-- Limita de utilizatori, aplicată în backend (DB). Depășirea nu șterge date.
create function enforce_seat_limit() returns trigger language plpgsql security definer set search_path = public as $$
declare inc int; extra int := 0; cnt int;
begin
  if new.status <> 'active' then return new; end if;
  select p.included_users into inc from subscriptions s join plans p on p.code = s.plan_code where s.organization_id = new.organization_id;
  if inc is null then return new; end if;
  select coalesce((value #>> '{}')::int, 0) into extra from entitlements where organization_id = new.organization_id and key = 'extra_users';
  select count(*) into cnt from memberships where organization_id = new.organization_id and status = 'active' and role <> 'client';
  if new.role <> 'client' and cnt + 1 > inc + coalesce(extra, 0) then raise exception 'plan_limit_users: plan allows % users', inc + coalesce(extra, 0) using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger memberships_seat_limit before insert on memberships for each row execute function enforce_seat_limit();
create function enforce_company_limit() returns trigger language plpgsql security definer set search_path = public as $$
declare lim int; cnt int;
begin
  select (p.limits ->> 'max_companies')::int into lim from subscriptions s join plans p on p.code = s.plan_code where s.organization_id = new.organization_id;
  if lim is not null then
    select count(*) into cnt from companies where organization_id = new.organization_id and deleted_at is null;
    if cnt + 1 > lim then raise exception 'plan_limit_companies: plan allows % companies', lim using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
create trigger companies_limit before insert on companies for each row execute function enforce_company_limit();

-- Webhook Stripe: idempotent și rezistent la evenimente vechi (apelat doar cu service_role)
create function apply_subscription_event(p_event_id text, p_type text, p_org uuid, p_plan text, p_status text, p_period_end timestamptz,
  p_customer text, p_sub text, p_event_created timestamptz, p_payload jsonb default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare ins int;
begin
  insert into billing_events (stripe_event_id, type, organization_id, payload) values (p_event_id, p_type, p_org, p_payload) on conflict do nothing;
  get diagnostics ins = row_count;
  if ins = 0 then return false; end if;
  insert into subscriptions (organization_id, plan_code, status, current_period_end, stripe_customer_id, stripe_subscription_id, last_event_at, grace_until)
    values (p_org, p_plan, p_status, p_period_end, p_customer, p_sub, p_event_created, case when p_status = 'past_due' then now() + interval '7 days' end)
  on conflict (organization_id) do update set
    plan_code = excluded.plan_code, status = excluded.status, current_period_end = excluded.current_period_end,
    stripe_customer_id = coalesce(excluded.stripe_customer_id, subscriptions.stripe_customer_id),
    stripe_subscription_id = coalesce(excluded.stripe_subscription_id, subscriptions.stripe_subscription_id),
    last_event_at = excluded.last_event_at, updated_at = now(),
    grace_until = case when excluded.status = 'past_due' then coalesce(subscriptions.grace_until, now() + interval '7 days') else null end
  where subscriptions.last_event_at is null or subscriptions.last_event_at <= excluded.last_event_at;
  return true;
end $$;
revoke all on function apply_subscription_event(text,text,uuid,text,text,timestamptz,text,text,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function apply_subscription_event(text,text,uuid,text,text,timestamptz,text,text,timestamptz,jsonb) to service_role;

-- ===== Permisiuni pe module =====
create function _grant(p_role org_role, p_modules text[], p_actions text[], p_scope text) returns void language sql as $$
  insert into role_permissions (role, module, action, scope) select p_role, m, a, p_scope from unnest(p_modules) m, unnest(p_actions) a on conflict (role, module, action) do update set scope = excluded.scope $$;
do $$
declare mods text[] := array['leads','opportunities','tasks','promises','products','pipelines','quotes','projects','invoices','imports','reports'];
begin
  perform _grant('owner', mods, array['read','create','update','delete','export'], 'org');
  perform _grant('admin', mods, array['read','create','update','delete','export'], 'org');
  perform _grant('manager', mods, array['read','create','update','export'], 'org');
  perform _grant('sales', array['leads'], array['read','create','update'], 'org');
  perform _grant('sales', array['opportunities','quotes'], array['read','create'], 'org');
  perform _grant('sales', array['opportunities','quotes'], array['update'], 'own');
  perform _grant('sales', array['tasks'], array['read','update'], 'own');
  perform _grant('sales', array['tasks'], array['create'], 'org');
  perform _grant('sales', array['promises'], array['read','create'], 'org');
  perform _grant('sales', array['promises'], array['update'], 'own');
  perform _grant('sales', array['products','pipelines','projects','invoices'], array['read'], 'org');
  perform _grant('sales', array['imports'], array['create'], 'org');
  perform _grant('sales', array['imports','reports'], array['read'], 'own');
  perform _grant('operations', array['projects'], array['read','update'], 'own');
  perform _grant('operations', array['tasks'], array['read','update'], 'own');
  perform _grant('operations', array['tasks'], array['create'], 'org');
  perform _grant('operations', array['promises','products','pipelines'], array['read'], 'org');
  perform _grant('support', array['tasks'], array['read','update'], 'own');
  perform _grant('support', array['tasks'], array['create'], 'org');
  perform _grant('support', array['promises'], array['read'], 'org');
  perform _grant('viewer', array['leads','opportunities','tasks','promises','products','pipelines','quotes','projects','reports'], array['read'], 'org');
end $$;

-- ===== RLS: tabele cu proprietar =====
do $$
declare r record;
begin
  for r in select * from (values
    ('leads','leads','owner_id'),('opportunities','opportunities','owner_id'),('tasks','tasks','assignee_id'),('promises','promises','internal_owner_id'),
    ('quotes','quotes','owner_id'),('projects','projects','owner_id'),('products','products','null::uuid'),('pipelines','pipelines','null::uuid'),
    ('stages','pipelines','null::uuid'),('loss_reasons','pipelines','null::uuid'),('external_invoices','invoices','null::uuid'),('imports','imports','created_by')
  ) as t(tbl, module, owner_col) loop
    execute format('alter table %I enable row level security', r.tbl);
    execute format('create policy %I on %I for select using (row_visible(organization_id, %L, ''read'', %s))', r.tbl||'_sel', r.tbl, r.module, r.owner_col);
    if r.tbl not in ('quotes') then
      execute format('create policy %I on %I for insert with check (permission_scope(organization_id, %L, ''create'') is not null and created_by is not distinct from auth.uid())', r.tbl||'_ins', r.tbl, r.module);
    end if;
    execute format('create policy %I on %I for update using (row_visible(organization_id, %L, ''update'', %s)) with check (row_visible(organization_id, %L, ''update'', %s))', r.tbl||'_upd', r.tbl, r.module, r.owner_col, r.module, r.owner_col);
    if r.tbl not in ('quotes','leads','opportunities','projects','external_invoices','imports') then
      execute format('create policy %I on %I for delete using (row_visible(organization_id, %L, ''delete'', %s))', r.tbl||'_del', r.tbl, r.module, r.owner_col);
    end if;
  end loop;
end $$;
-- ștergere permisă pe leads/opportunities/projects/facturi doar logic prin update; imports/quotes nu se șterg direct.

-- ===== RLS: tabele-copil (moștenesc vizibilitatea părintelui) =====
do $$
declare r record;
begin
  for r in select * from (values
    ('contact_emails','contacts','contact_id','contacts','owner_id'),('contact_phones','contacts','contact_id','contacts','owner_id'),
    ('promise_events','promises','promise_id','promises','internal_owner_id'),
    ('project_checklist_items','projects','project_id','projects','owner_id'),('time_entries','projects','project_id','projects','owner_id'),('direct_costs','projects','project_id','projects','owner_id'),
    ('payments','external_invoices','invoice_id','invoices','null::uuid'),('import_rows','imports','import_id','imports','created_by'),
    ('change_requests','quotes','quote_id','quotes','owner_id'),('stage_history','opportunities','opportunity_id','opportunities','owner_id')
  ) as t(tbl, parent, fk, module, owner_col) loop
    execute format('alter table %I enable row level security', r.tbl);
    execute format('create policy %I on %I for select using (exists (select 1 from %I p where p.id = %I))', r.tbl||'_sel', r.tbl, r.parent, r.fk);
    if r.tbl <> 'stage_history' then
      execute format('create policy %I on %I for insert with check (exists (select 1 from %I p where p.id = %I and p.organization_id = %I.organization_id and row_visible(p.organization_id, %L, ''update'', p.%s)))', r.tbl||'_ins', r.tbl, r.parent, r.fk, r.tbl, r.module, replace(r.owner_col,'null::uuid','created_by'));
      execute format('create policy %I on %I for update using (exists (select 1 from %I p where p.id = %I and row_visible(p.organization_id, %L, ''update'', p.%s)))', r.tbl||'_upd', r.tbl, r.parent, r.fk, r.module, replace(r.owner_col,'null::uuid','created_by'));
    end if;
  end loop;
end $$;
create policy contact_emails_del on contact_emails for delete using (exists (select 1 from contacts c where c.id = contact_id and row_visible(c.organization_id, 'contacts', 'update', c.owner_id)));
create policy contact_phones_del on contact_phones for delete using (exists (select 1 from contacts c where c.id = contact_id and row_visible(c.organization_id, 'contacts', 'update', c.owner_id)));
create policy checklist_del on project_checklist_items for delete using (false);
alter table quote_versions enable row level security; alter table quote_items enable row level security; alter table public_links enable row level security; alter table quote_acceptances enable row level security;
create policy qv_sel on quote_versions for select using (exists (select 1 from quotes q where q.id = quote_id));
create policy qv_upd on quote_versions for update using (exists (select 1 from quotes q where q.id = quote_id and row_visible(q.organization_id, 'quotes', 'update', q.owner_id)));
create policy qi_sel on quote_items for select using (exists (select 1 from quote_versions v where v.id = version_id));
create policy qi_ins on quote_items for insert with check (exists (select 1 from quote_versions v join quotes q on q.id = v.quote_id where v.id = version_id and v.organization_id = quote_items.organization_id and row_visible(q.organization_id, 'quotes', 'update', q.owner_id)));
create policy qi_upd on quote_items for update using (exists (select 1 from quote_versions v join quotes q on q.id = v.quote_id where v.id = version_id and row_visible(q.organization_id, 'quotes', 'update', q.owner_id)));
create policy qi_del on quote_items for delete using (exists (select 1 from quote_versions v join quotes q on q.id = v.quote_id where v.id = version_id and row_visible(q.organization_id, 'quotes', 'update', q.owner_id)));
create policy links_sel on public_links for select using (permission_scope(organization_id, 'quotes', 'read') is not null);
create policy acc_sel on quote_acceptances for select using (exists (select 1 from quote_versions v where v.id = version_id));
alter table org_counters enable row level security;

-- Subscriptions & co: citire pentru owner/admin, scriere doar service_role
create policy plans_sel on plans for select to authenticated using (active);
create policy subs_sel on subscriptions for select using (org_role_of(organization_id) in ('owner','admin') or is_platform_admin());
create policy ent_sel on entitlements for select using (is_org_member(organization_id));
create policy pa_self on platform_admins for select using (user_id = auth.uid());

-- ===== Protecții de flux (nu se poate ocoli prin UPDATE direct) =====
create function opportunities_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'open' or not exists (select 1 from stages s where s.id = new.stage_id and s.kind = 'open') then
      raise exception 'new opportunities must start in an open stage' using errcode = 'P0001'; end if;
  elsif (new.stage_id, new.status, new.won_at, new.lost_at, new.loss_reason_id) is distinct from (old.stage_id, old.status, old.won_at, old.lost_at, old.loss_reason_id)
        and coalesce(current_setting('relavo.moving', true), '') <> 'on' then
    raise exception 'use move_opportunity() to change stage' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger opportunities_guard_t before insert or update on opportunities for each row execute function opportunities_guard();
create function promises_guard() returns trigger language plpgsql as $$
begin
  if (new.status, new.due_date) is distinct from (old.status, old.due_date) and coalesce(current_setting('relavo.promise_fn', true), '') <> 'on' then
    raise exception 'use postpone_promise/cancel_promise/fulfil_promise' using errcode = 'P0001'; end if;
  new.updated_at := now(); return new;
end $$;
create trigger promises_guard_t before update on promises for each row execute function promises_guard();
create function tasks_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); new.completed_at := case when new.status = 'done' then coalesce(old.completed_at, now()) end; return new; end $$;
create trigger tasks_touch_t before update on tasks for each row execute function tasks_touch();

-- ===== Acces în scriere condiționat de abonament (read-only după expirare) =====
do $$
declare t text;
begin
  for t in select unnest(array['companies','contacts','contact_company_links','contact_emails','contact_phones','files','leads','opportunities','tasks','promises','promise_events',
    'products','pipelines','stages','loss_reasons','quote_items','change_requests','projects','project_checklist_items','time_entries','direct_costs','external_invoices','payments','imports','import_rows'])
  loop
    execute format('create policy %I on %I as restrictive for insert with check (org_writable(organization_id))', t||'_w_ins', t);
    execute format('create policy %I on %I as restrictive for update using (org_writable(organization_id))', t||'_w_upd', t);
    execute format('create policy %I on %I as restrictive for delete using (org_writable(organization_id))', t||'_w_del', t);
  end loop;
end $$;

-- ===== Valori implicite la crearea organizației =====
create function seed_org_defaults(p_org uuid) returns void language plpgsql security definer set search_path = public as $$
declare p uuid := gen_random_uuid();
begin
  insert into pipelines (id, organization_id, name, is_default, created_by) values (p, p_org, 'Vânzări servicii', true, auth.uid());
  insert into stages (organization_id, pipeline_id, name, position, kind, required_fields, auto_task_title) values
    (p_org, p, 'Cerere nouă', 1, 'open', '{}', null),
    (p_org, p, 'Contactat', 2, 'open', '{}', null),
    (p_org, p, 'Nevoi clarificate', 3, 'open', '{}', null),
    (p_org, p, 'Ofertă trimisă', 4, 'open', '{value_minor}', 'Revino la client pentru ofertă'),
    (p_org, p, 'Negociere', 5, 'open', '{value_minor,expected_close_date}', null),
    (p_org, p, 'Câștigat', 6, 'won', '{value_minor}', null),
    (p_org, p, 'Pierdut', 7, 'lost', '{}', null);
  insert into loss_reasons (organization_id, label) values (p_org,'Preț'),(p_org,'Concurență'),(p_org,'Fără răspuns'),(p_org,'Buget'),(p_org,'Altele');
  insert into subscriptions (organization_id, plan_code, status, trial_ends_at) values (p_org, 'business', 'trialing', now() + interval '14 days');
end $$;
revoke all on function seed_org_defaults(uuid) from public, anon, authenticated;
create or replace function create_organization(p_name text, p_industry text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  insert into organizations (name, industry, created_by) values (p_name, p_industry, auth.uid()) returning id into v_org;
  insert into memberships (organization_id, user_id, role) values (v_org, auth.uid(), 'owner');
  perform seed_org_defaults(v_org);
  insert into audit_logs (organization_id, actor_id, action, entity, entity_id) values (v_org, auth.uid(), 'organization.created', 'organization', v_org);
  return v_org;
end $$;

-- ===== Dashboard „Astăzi" (invoker: respectă RLS și permisiunile) =====
create function today_dashboard(p_org uuid, p_followup_days int default 3, p_inactive_days int default 7) returns jsonb
language plpgsql stable as $$
declare tz text; today date; eod timestamptz; r jsonb;
begin
  select timezone into tz from organizations where id = p_org;
  today := (now() at time zone tz)::date;
  eod := ((today + 1)::timestamp at time zone tz);
  r := jsonb_build_object(
    'today', today, 'access_mode', org_access_mode(p_org),
    'unassigned_leads', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select id, name, source, created_at from leads where organization_id = p_org and status in ('new','qualified') and owner_id is null order by created_at limit 20) x),
    'tasks', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select id, title, due_at, priority, assignee_id, entity_type, entity_id, (due_at < now()) as overdue from tasks where organization_id = p_org and status = 'open' and due_at < eod order by due_at limit 20) x),
    'promises', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select id, what, promised_by, promised_to, due_date, direction, (due_date < today) as overdue from promises where organization_id = p_org and status in ('open','postponed') and due_date <= today + 3 order by due_date limit 20) x),
    'opps_no_next_step', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select id, title, value_minor, currency from opportunities where organization_id = p_org and status = 'open' and (next_step is null or trim(next_step) = '') order by created_at limit 20) x),
    'inactive_opps', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select id, title, last_activity_at from opportunities where organization_id = p_org and status = 'open' and last_activity_at < now() - make_interval(days => p_inactive_days) order by last_activity_at limit 20) x),
    'quotes_followup', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select id, number, total_minor, sent_at from quotes_overview where organization_id = p_org and status = 'sent' and sent_at < now() - make_interval(days => p_followup_days) order by sent_at limit 20) x),
    'blocked_projects', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select id, name, blocked_reason from projects where organization_id = p_org and status = 'blocked' limit 20) x),
    'overdue_invoices', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from (select id, number, currency, outstanding_minor, due_date from invoice_balances where organization_id = p_org and outstanding_minor > 0 and due_date < today order by due_date limit 20) x),
    'kpi', jsonb_build_object(
      'new_opportunities_30d', (select count(*) from opportunities where organization_id = p_org and created_at > now() - interval '30 days'),
      'pipeline_estimated', (select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'amount_minor', s)), '[]') from (select currency, sum(coalesce(value_minor, 0)) s from opportunities where organization_id = p_org and status = 'open' group by currency) a),
      'quotes_accepted_30d', (select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'count', c, 'amount_minor', s)), '[]') from (select v.currency, count(*) c, sum(v.total_minor) s from quote_versions v where v.organization_id = p_org and v.status = 'accepted' and v.responded_at > now() - interval '30 days' and exists (select 1 from quotes q where q.id = v.quote_id) group by v.currency) a),
      'won_30d', (select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'amount_minor', s)), '[]') from (select currency, sum(coalesce(value_minor, 0)) s from opportunities where organization_id = p_org and status = 'won' and won_at > now() - interval '30 days' group by currency) a),
      'invoiced_30d', (select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'amount_minor', s)), '[]') from (select currency, sum(total_minor) s from external_invoices where organization_id = p_org and status = 'issued' and issue_date > today - 30 group by currency) a),
      'collected_30d', (select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'amount_minor', s)), '[]') from (select p.currency, sum(p.amount_minor) s from payments p where p.organization_id = p_org and p.paid_on > today - 30 and exists (select 1 from external_invoices i where i.id = p.invoice_id) group by p.currency) a),
      'overdue', (select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'amount_minor', s)), '[]') from (select currency, sum(outstanding_minor) s from invoice_balances where organization_id = p_org and outstanding_minor > 0 and due_date < today group by currency) a)
    ));
  return r;
end $$;

-- ===== Panou platformă (acces auditat) =====
create function platform_overview() returns table (organization_id uuid, name text, plan_code text, status text, access_mode text, members bigint, created_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into audit_logs (organization_id, actor_id, action) values (null, auth.uid(), 'platform.overview_viewed');
  return query select o.id, o.name, s.plan_code, s.status, org_access_mode(o.id), (select count(*) from memberships m where m.organization_id = o.id and m.status = 'active'), o.created_at
    from organizations o left join subscriptions s on s.organization_id = o.id where o.deleted_at is null order by o.created_at desc;
end $$;
create function grant_platform_admin(p_user uuid, p_by text) returns void language sql security definer set search_path = public as $$
  insert into platform_admins (user_id, granted_by) values (p_user, p_by) on conflict do nothing;
  insert into audit_logs (organization_id, actor_id, action, entity_id, diff) values (null, null, 'platform.admin_granted', p_user, jsonb_build_object('by', p_by)) $$;
revoke all on function grant_platform_admin(uuid, text) from public, anon, authenticated;
grant execute on function grant_platform_admin(uuid, text) to service_role;

-- ===== Privilegii =====
grant select on plans, subscriptions, entitlements, platform_admins to authenticated;
grant select, insert, update on leads, opportunities, tasks, promises, products, pipelines, stages, loss_reasons, projects, external_invoices to authenticated;
grant delete on tasks, promises, products, stages, loss_reasons, pipelines to authenticated;
grant select, insert, update, delete on contact_emails, contact_phones, project_checklist_items, time_entries, direct_costs, payments, quote_items to authenticated;
grant select, insert, update on change_requests, imports, import_rows to authenticated;
grant select on stage_history, promise_events, quotes, quote_versions, public_links, quote_acceptances, invoice_balances, quotes_overview to authenticated;
grant insert on promise_events to authenticated;
grant update on quotes, quote_versions to authenticated;
revoke update on quote_versions from authenticated; grant update (terms, valid_until) on quote_versions to authenticated;
revoke update on quotes from authenticated; grant update (owner_id, contact_id, company_id, opportunity_id) on quotes to authenticated;
grant execute on function create_quote(uuid,uuid,uuid), new_quote_version(uuid), send_quote_version(uuid,int), move_opportunity(uuid,uuid,uuid), convert_lead(uuid,bigint),
  postpone_promise(uuid,date,text), cancel_promise(uuid,text), fulfil_promise(uuid,text), waive_checklist_item(uuid,text), today_dashboard(uuid,int,int),
  platform_overview(), org_access_mode(uuid), org_writable(uuid), is_platform_admin() to authenticated;
revoke execute on function create_quote(uuid,uuid,uuid), new_quote_version(uuid), send_quote_version(uuid,int), move_opportunity(uuid,uuid,uuid), convert_lead(uuid,bigint),
  postpone_promise(uuid,date,text), cancel_promise(uuid,text), fulfil_promise(uuid,text), waive_checklist_item(uuid,text), today_dashboard(uuid,int,int), platform_overview() from public, anon;
grant usage, select on all sequences in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
