-- P1: vânzări, activități, promisiuni, oferte versionate, proiecte, facturi/încasări externe, import.

-- contact: emailuri (telefoane = text, niciodată număr)
create table contact_emails (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  contact_id uuid not null references contacts(id) on delete cascade,
  value text not null, is_primary boolean not null default false
);
create unique index contact_emails_uq on contact_emails (organization_id, lower(value));
create table contact_phones (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  contact_id uuid not null references contacts(id) on delete cascade,
  value text not null, is_primary boolean not null default false
);

create table org_counters (organization_id uuid not null references organizations(id), key text not null, value bigint not null default 0, primary key (organization_id, key));

create table pipelines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  name text not null, is_default boolean not null default false, position int not null default 0,
  created_by uuid default auth.uid(), unique (organization_id, id)
);
create table stages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  pipeline_id uuid not null, name text not null, position int not null,
  kind text not null default 'open' check (kind in ('open','won','lost')),
  required_fields text[] not null default '{}',
  auto_task_title text, created_by uuid default auth.uid(),
  unique (organization_id, id),
  foreign key (organization_id, pipeline_id) references pipelines (organization_id, id) on delete cascade
);
create table loss_reasons (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  label text not null, active boolean not null default true, created_by uuid default auth.uid(), unique (organization_id, id)
);

create table leads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  name text not null check (length(trim(name)) > 0), email text, phone text, company_name text,
  source text, notes text, owner_id uuid references auth.users(id),
  status text not null default 'new' check (status in ('new','qualified','converted','disqualified')),
  converted_contact_id uuid, converted_company_id uuid, converted_opportunity_id uuid, converted_at timestamptz,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (organization_id, id)
);
create index on leads (organization_id, status);

create table opportunities (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  title text not null check (length(trim(title)) > 0),
  company_id uuid, contact_id uuid, pipeline_id uuid not null, stage_id uuid not null,
  status text not null default 'open' check (status in ('open','won','lost')),
  value_minor bigint check (value_minor >= 0), currency char(3) not null default 'RON',
  owner_id uuid references auth.users(id), expected_close_date date,
  next_step text, next_step_due date, loss_reason_id uuid, loss_note text,
  won_at timestamptz, lost_at timestamptz, last_activity_at timestamptz not null default now(),
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  version int not null default 1,
  unique (organization_id, id),
  foreign key (organization_id, company_id) references companies (organization_id, id),
  foreign key (organization_id, contact_id) references contacts (organization_id, id),
  foreign key (organization_id, pipeline_id) references pipelines (organization_id, id),
  foreign key (organization_id, stage_id) references stages (organization_id, id),
  foreign key (organization_id, loss_reason_id) references loss_reasons (organization_id, id)
);
create index on opportunities (organization_id, status, stage_id);
create index on opportunities (organization_id, owner_id);
create table stage_history (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references organizations(id),
  opportunity_id uuid not null references opportunities(id) on delete cascade,
  from_stage_id uuid, to_stage_id uuid not null, changed_by uuid, changed_at timestamptz not null default now()
);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  title text not null check (length(trim(title)) > 0), description text,
  assignee_id uuid references auth.users(id), due_at timestamptz,
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  status text not null default 'open' check (status in ('open','done','cancelled')),
  entity_type text, entity_id uuid, remind_at timestamptz, recurrence text,
  completed_at timestamptz, created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on tasks (organization_id, assignee_id, status, due_at);

create table promises (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  direction text not null check (direction in ('ours','client')),
  promised_by text not null, promised_to text not null, what text not null check (length(trim(what)) > 0),
  due_date date not null, internal_owner_id uuid references auth.users(id),
  source text not null default 'manual',
  status text not null default 'open' check (status in ('open','postponed','fulfilled','cancelled')),
  evidence text, entity_type text, entity_id uuid,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on promises (organization_id, status, due_date);
create table promise_events (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references organizations(id),
  promise_id uuid not null references promises(id) on delete cascade,
  kind text not null check (kind in ('created','postponed','fulfilled','cancelled')),
  reason text, old_due date, new_due date, evidence text, by_user uuid, at timestamptz not null default now()
);

create table products (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  name text not null, sku text, unit text not null default 'buc',
  price_minor bigint not null check (price_minor >= 0), cost_minor bigint check (cost_minor >= 0),
  currency char(3) not null default 'RON', tax_bp int not null default 1900 check (tax_bp between 0 and 10000),
  category text, active boolean not null default true, created_by uuid default auth.uid(), unique (organization_id, id)
);

create table quotes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  number text not null, company_id uuid, contact_id uuid, opportunity_id uuid,
  owner_id uuid references auth.users(id), currency char(3) not null,
  current_version_id uuid, accepted_version_id uuid,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  unique (organization_id, number), unique (organization_id, id),
  foreign key (organization_id, company_id) references companies (organization_id, id),
  foreign key (organization_id, contact_id) references contacts (organization_id, id),
  foreign key (organization_id, opportunity_id) references opportunities (organization_id, id)
);
create table quote_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  quote_id uuid not null references quotes(id) on delete restrict, version_no int not null,
  status text not null default 'draft' check (status in ('draft','sent','accepted','declined','expired','superseded')),
  currency char(3) not null,
  subtotal_minor bigint not null default 0, discount_minor bigint not null default 0, tax_minor bigint not null default 0, total_minor bigint not null default 0,
  valid_until date, terms text, sent_at timestamptz, responded_at timestamptz,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  unique (quote_id, version_no), unique (organization_id, id)
);
alter table quotes add foreign key (current_version_id) references quote_versions(id), add foreign key (accepted_version_id) references quote_versions(id);
create table quote_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  version_id uuid not null references quote_versions(id) on delete cascade, position int not null default 0,
  description text not null, product_id uuid,
  qty numeric(12,3) not null check (qty > 0), unit_price_minor bigint not null check (unit_price_minor >= 0),
  discount_bp int not null default 0 check (discount_bp between 0 and 10000), tax_bp int not null default 0 check (tax_bp between 0 and 10000),
  line_gross_minor bigint not null default 0, line_discount_minor bigint not null default 0, line_tax_minor bigint not null default 0, line_total_minor bigint not null default 0
);
create table public_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  resource_type text not null, resource_id uuid not null, token_hash bytea not null unique,
  expires_at timestamptz not null, revoked_at timestamptz, last_viewed_at timestamptz,
  created_by uuid, created_at timestamptz not null default now()
);
create table quote_acceptances (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references organizations(id),
  version_id uuid not null references quote_versions(id), decision text not null check (decision in ('accepted','declined')),
  person_name text not null, person_email text not null, ip text, link_id uuid references public_links(id), at timestamptz not null default now()
);
create table change_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  quote_id uuid not null references quotes(id), reason text not null, delta_minor bigint not null default 0, delta_days int not null default 0,
  proposed_version_id uuid references quote_versions(id),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  requested_by uuid default auth.uid(), approved_by text, approved_at timestamptz, created_at timestamptz not null default now(), created_by uuid default auth.uid()
);

create table projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  name text not null, opportunity_id uuid, company_id uuid, owner_id uuid references auth.users(id), quote_version_id uuid,
  status text not null default 'planning' check (status in ('planning','blocked','active','done')),
  blocked_reason text, start_date date, due_date date, created_by uuid default auth.uid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (organization_id, id), unique (organization_id, opportunity_id),
  foreign key (organization_id, opportunity_id) references opportunities (organization_id, id),
  foreign key (organization_id, company_id) references companies (organization_id, id)
);
create table project_checklist_items (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references organizations(id),
  project_id uuid not null references projects(id) on delete cascade, label text not null, required boolean not null default true,
  done boolean not null default false, done_by uuid, done_at timestamptz, waived_by uuid, waive_reason text, position int not null default 0
);
create table time_entries (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references organizations(id),
  project_id uuid not null references projects(id) on delete cascade, user_id uuid not null default auth.uid(),
  minutes int not null check (minutes > 0), cost_per_hour_minor bigint, worked_on date not null default current_date, note text
);
create table direct_costs (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references organizations(id),
  project_id uuid not null references projects(id) on delete cascade, description text not null,
  amount_minor bigint not null check (amount_minor >= 0), currency char(3) not null, incurred_on date not null default current_date, created_by uuid default auth.uid()
);

create table external_invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  company_id uuid, project_id uuid, provider text, external_id text, number text not null,
  currency char(3) not null, total_minor bigint not null check (total_minor >= 0), issue_date date not null default current_date, due_date date not null,
  status text not null default 'issued' check (status in ('issued','cancelled')),
  document_url text, source text not null default 'manual' check (source in ('manual','synced')), last_synced_at timestamptz,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  unique (organization_id, id), unique (organization_id, provider, external_id),
  foreign key (organization_id, company_id) references companies (organization_id, id)
);
create table payments (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references organizations(id),
  invoice_id uuid not null references external_invoices(id) on delete restrict, amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null, paid_on date not null default current_date, method text, note text, created_by uuid default auth.uid()
);
create table imports (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references organizations(id),
  entity text not null check (entity in ('companies','contacts')), file_name text, strategy text not null check (strategy in ('skip','update','create')),
  status text not null default 'done' check (status in ('processing','done','cancelled')),
  total int not null default 0, created_count int not null default 0, updated_count int not null default 0, skipped_count int not null default 0, failed_count int not null default 0,
  created_by uuid default auth.uid(), created_at timestamptz not null default now()
);
create table import_rows (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references organizations(id),
  import_id uuid not null references imports(id) on delete cascade, row_no int not null, raw jsonb not null,
  result text not null check (result in ('created','updated','skipped','failed')), errors jsonb, record_id uuid
);

-- ================= logica de business =================
create function next_number(org uuid, k text) returns bigint language sql security definer set search_path = public as $$
  insert into org_counters (organization_id, key, value) values (org, k, 1)
  on conflict (organization_id, key) do update set value = org_counters.value + 1 returning value $$;
revoke all on function next_number(uuid, text) from public;

-- Calcul deterministic (oglindit în src/lib/money.ts)
create function quote_item_amounts() returns trigger language plpgsql as $$
declare st text;
begin
  select status into st from quote_versions where id = new.version_id;
  if st is distinct from 'draft' then raise exception 'quote version is not editable' using errcode = 'P0001'; end if;
  new.line_gross_minor := round(new.qty * new.unit_price_minor);
  new.line_discount_minor := round(new.line_gross_minor::numeric * new.discount_bp / 10000);
  new.line_tax_minor := round((new.line_gross_minor - new.line_discount_minor)::numeric * new.tax_bp / 10000);
  new.line_total_minor := new.line_gross_minor - new.line_discount_minor + new.line_tax_minor;
  return new;
end $$;
create trigger quote_items_amounts before insert or update on quote_items for each row execute function quote_item_amounts();
create function quote_items_guard_delete() returns trigger language plpgsql as $$
begin
  if exists (select 1 from quote_versions v where v.id = old.version_id and v.status <> 'draft') and exists (select 1 from quote_versions v where v.id = old.version_id) then
    raise exception 'quote version is not editable' using errcode = 'P0001'; end if;
  return old;
end $$;
create trigger quote_items_del before delete on quote_items for each row execute function quote_items_guard_delete();
create function quote_recalc() returns trigger language plpgsql security definer set search_path = public as $$
declare v uuid := coalesce(new.version_id, old.version_id);
begin
  update quote_versions set
    subtotal_minor = coalesce((select sum(line_gross_minor) from quote_items where version_id = v), 0),
    discount_minor = coalesce((select sum(line_discount_minor) from quote_items where version_id = v), 0),
    tax_minor = coalesce((select sum(line_tax_minor) from quote_items where version_id = v), 0),
    total_minor = coalesce((select sum(line_total_minor) from quote_items where version_id = v), 0)
  where id = v and status = 'draft';
  return null;
end $$;
create trigger quote_items_recalc after insert or update or delete on quote_items for each row execute function quote_recalc();
-- versiunea trimisă este stabilă: doar tranziții de status permise
create function quote_version_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'sent versions cannot be deleted' using errcode = 'P0001'; end if;
    return old;
  end if;
  if old.status <> 'draft' then
    if (new.quote_id, new.version_no, new.currency, new.subtotal_minor, new.discount_minor, new.tax_minor, new.total_minor, new.valid_until, new.terms, new.sent_at)
       is distinct from (old.quote_id, old.version_no, old.currency, old.subtotal_minor, old.discount_minor, old.tax_minor, old.total_minor, old.valid_until, old.terms, old.sent_at) then
      raise exception 'sent quote version is immutable' using errcode = 'P0001'; end if;
    if not (old.status = new.status or (old.status = 'sent' and new.status in ('accepted','declined','expired','superseded'))) then
      raise exception 'invalid quote status transition % -> %', old.status, new.status using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;
create trigger quote_versions_guard before update or delete on quote_versions for each row execute function quote_version_guard();
create function accepted_acceptance_immutable() returns trigger language plpgsql as $$
begin raise exception 'acceptance records are immutable'; end $$;
create trigger acceptances_immutable before update or delete on quote_acceptances for each row execute function accepted_acceptance_immutable();

create function create_quote(p_company uuid, p_contact uuid default null, p_opportunity uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_cur char(3); v_q uuid := gen_random_uuid(); v_v uuid := gen_random_uuid(); n bigint;
begin
  select organization_id into v_org from companies where id = p_company;
  if v_org is null or not is_org_member(v_org) or permission_scope(v_org, 'quotes', 'create') is null or not org_writable(v_org) then
    raise exception 'forbidden' using errcode = '42501'; end if;
  select currency into v_cur from organizations where id = v_org;
  n := next_number(v_org, 'quote');
  insert into quotes (id, organization_id, number, company_id, contact_id, opportunity_id, owner_id, currency, created_by)
    values (v_q, v_org, 'OF-' || extract(year from now())::int || '-' || lpad(n::text, 4, '0'), p_company, p_contact, p_opportunity, auth.uid(), v_cur, auth.uid());
  insert into quote_versions (id, organization_id, quote_id, version_no, currency, created_by) values (v_v, v_org, v_q, 1, v_cur, auth.uid());
  update quotes set current_version_id = v_v where id = v_q;
  return v_q;
end $$;

create function new_quote_version(p_quote uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare q quotes; cur quote_versions; v_new uuid := gen_random_uuid();
begin
  select * into q from quotes where id = p_quote for update;
  if not found or not row_visible(q.organization_id, 'quotes', 'update', q.owner_id) or not org_writable(q.organization_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into cur from quote_versions where id = q.current_version_id;
  if cur.status = 'draft' then raise exception 'a draft version already exists' using errcode = 'P0001'; end if;
  insert into quote_versions (id, organization_id, quote_id, version_no, currency, terms, valid_until, created_by)
    values (v_new, q.organization_id, q.id, cur.version_no + 1, cur.currency, cur.terms, null, auth.uid());
  insert into quote_items (organization_id, version_id, position, description, product_id, qty, unit_price_minor, discount_bp, tax_bp)
    select organization_id, v_new, position, description, product_id, qty, unit_price_minor, discount_bp, tax_bp from quote_items where version_id = cur.id;
  update quotes set current_version_id = v_new where id = q.id;
  return v_new;
end $$;

create function send_quote_version(p_version uuid, p_valid_days int default 30) returns text
language plpgsql security definer set search_path = public as $$
declare v quote_versions; q quotes; v_token text := encode(gen_random_bytes(32), 'hex');
begin
  select * into v from quote_versions where id = p_version for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into q from quotes where id = v.quote_id;
  if not row_visible(q.organization_id, 'quotes', 'update', q.owner_id) or not org_writable(q.organization_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v.status <> 'draft' then raise exception 'only drafts can be sent' using errcode = 'P0001'; end if;
  if not exists (select 1 from quote_items where version_id = v.id) then raise exception 'quote has no items' using errcode = 'P0001'; end if;
  update quote_versions set status = 'superseded' where quote_id = v.quote_id and status = 'sent' and id <> v.id;
  update quote_versions set status = 'sent', sent_at = now(), valid_until = coalesce(valid_until, current_date + p_valid_days) where id = v.id returning * into v;
  update public_links set revoked_at = now() where resource_type = 'quote_version' and revoked_at is null
    and resource_id in (select id from quote_versions where quote_id = v.quote_id and id <> v.id and status = 'superseded');
  insert into public_links (organization_id, resource_type, resource_id, token_hash, expires_at, created_by)
    values (v.organization_id, 'quote_version', v.id, digest(v_token, 'sha256'), (v.valid_until + 1)::timestamptz, auth.uid());
  insert into audit_logs (organization_id, actor_id, action, entity, entity_id) values (v.organization_id, auth.uid(), 'quote.sent', 'quote_version', v.id);
  return v_token;
end $$;

create function public_quote_view(p_token text) returns jsonb language plpgsql security definer set search_path = public as $$
declare l public_links; v quote_versions; q quotes; st text;
begin
  select * into l from public_links where token_hash = digest(p_token, 'sha256') and resource_type = 'quote_version';
  if not found or l.revoked_at is not null or l.expires_at < now() then return null; end if;
  select * into v from quote_versions where id = l.resource_id;
  select * into q from quotes where id = v.quote_id;
  update public_links set last_viewed_at = now() where id = l.id;
  st := case when v.status = 'sent' and v.valid_until < current_date then 'expired' else v.status end;
  return jsonb_build_object('number', q.number, 'version_no', v.version_no, 'status', st, 'currency', v.currency,
    'organization', (select coalesce(legal_name, name) from organizations where id = v.organization_id),
    'company', (select name from companies where id = q.company_id),
    'valid_until', v.valid_until, 'terms', v.terms,
    'subtotal_minor', v.subtotal_minor, 'discount_minor', v.discount_minor, 'tax_minor', v.tax_minor, 'total_minor', v.total_minor,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('description', i.description, 'qty', i.qty, 'unit_price_minor', i.unit_price_minor,
       'discount_bp', i.discount_bp, 'tax_bp', i.tax_bp, 'line_total_minor', i.line_total_minor) order by i.position), '[]') from quote_items i where i.version_id = v.id));
end $$;

create function public_quote_respond(p_token text, p_action text, p_name text, p_email text, p_ip text default null)
returns text language plpgsql security definer set search_path = public as $$
declare l public_links; v quote_versions; q quotes; o opportunities; won uuid;
begin
  if p_action not in ('accept','decline') then raise exception 'invalid action' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'name and valid email are required' using errcode = 'P0001'; end if;
  select * into l from public_links where token_hash = digest(p_token, 'sha256') and resource_type = 'quote_version';
  if not found or l.revoked_at is not null or l.expires_at < now() then raise exception 'invalid link' using errcode = 'P0001'; end if;
  select * into v from quote_versions where id = l.resource_id for update;
  if v.status <> 'sent' then raise exception 'quote is not open for response (%)', v.status using errcode = 'P0001'; end if;
  if v.valid_until < current_date then update quote_versions set status = 'expired' where id = v.id; return 'expired'; end if;
  select * into q from quotes where id = v.quote_id for update;
  if p_action = 'decline' then
    update quote_versions set status = 'declined', responded_at = now() where id = v.id;
    insert into quote_acceptances (organization_id, version_id, decision, person_name, person_email, ip, link_id) values (v.organization_id, v.id, 'declined', trim(p_name), lower(p_email), p_ip, l.id);
    return 'declined';
  end if;
  update quote_versions set status = 'accepted', responded_at = now() where id = v.id;
  update quotes set accepted_version_id = v.id where id = q.id;
  insert into quote_acceptances (organization_id, version_id, decision, person_name, person_email, ip, link_id) values (v.organization_id, v.id, 'accepted', trim(p_name), lower(p_email), p_ip, l.id);
  update change_requests set status = 'approved', approved_by = trim(p_name) || ' <' || lower(p_email) || '>', approved_at = now() where proposed_version_id = v.id and status = 'pending';
  if q.opportunity_id is not null then
    select * into o from opportunities where id = q.opportunity_id;
    if o.status = 'open' then
      select id into won from stages where organization_id = o.organization_id and pipeline_id = o.pipeline_id and kind = 'won' order by position limit 1;
      if won is not null then perform _move_opportunity(o.id, won, null, null, true); end if;
    end if;
  end if;
  insert into audit_logs (organization_id, actor_id, action, entity, entity_id, diff) values (v.organization_id, null, 'quote.accepted', 'quote_version', v.id, jsonb_build_object('by', p_name, 'email', lower(p_email)));
  return 'accepted';
end $$;
grant execute on function public_quote_view(text), public_quote_respond(text, text, text, text, text) to anon, authenticated, service_role;

-- Oportunități: mutare + proiect o singură dată
create function _move_opportunity(p_opp uuid, p_stage uuid, p_reason uuid, p_actor uuid, p_skip_required boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare o opportunities; s stages; f text; v_val text; v_project uuid; accepted uuid;
begin
  perform set_config('relavo.moving', 'on', true);
  select * into o from opportunities where id = p_opp for update;
  if o.status <> 'open' then raise exception 'opportunity is already closed' using errcode = 'P0001'; end if;
  select * into s from stages where id = p_stage and organization_id = o.organization_id and pipeline_id = o.pipeline_id;
  if not found then raise exception 'stage does not belong to this pipeline' using errcode = 'P0001'; end if;
  if not p_skip_required then
    foreach f in array s.required_fields loop
      execute format('select ($1).%I::text', f) into v_val using o;
      if v_val is null or trim(v_val) = '' then raise exception 'field % is required for stage %', f, s.name using errcode = 'P0001'; end if;
    end loop;
  end if;
  if s.kind = 'lost' and p_reason is null then raise exception 'loss reason is required' using errcode = 'P0001'; end if;
  update opportunities set stage_id = s.id, status = s.kind, loss_reason_id = case when s.kind = 'lost' then p_reason end,
    won_at = case when s.kind = 'won' then now() end, lost_at = case when s.kind = 'lost' then now() end, last_activity_at = now(), updated_at = now(), version = version + 1
    where id = o.id;
  insert into stage_history (organization_id, opportunity_id, from_stage_id, to_stage_id, changed_by) values (o.organization_id, o.id, o.stage_id, s.id, p_actor);
  if s.auto_task_title is not null and o.owner_id is not null then
    insert into tasks (organization_id, title, assignee_id, due_at, entity_type, entity_id, created_by)
      values (o.organization_id, s.auto_task_title, o.owner_id, now() + interval '2 days', 'opportunity', o.id, p_actor);
  end if;
  if s.kind = 'won' then
    select accepted_version_id into accepted from quotes where opportunity_id = o.id and accepted_version_id is not null order by created_at desc limit 1;
    insert into projects (organization_id, name, opportunity_id, company_id, owner_id, quote_version_id, created_by)
      values (o.organization_id, o.title, o.id, o.company_id, o.owner_id, accepted, p_actor)
      on conflict (organization_id, opportunity_id) do nothing returning id into v_project;
    if v_project is not null then
      insert into project_checklist_items (organization_id, project_id, label, position, done, done_at)
        select o.organization_id, v_project, l.label, l.pos, (l.pos = 1 and accepted is not null), case when l.pos = 1 and accepted is not null then now() end
        from (values (1,'Contract / ofertă acceptată'),(2,'Avans înregistrat'),(3,'Documente complete'),(4,'Măsurători'),(5,'Materiale aprobate'),(6,'Echipă alocată')) as l(pos, label);
    end if;
  end if;
end $$;
revoke all on function _move_opportunity(uuid, uuid, uuid, uuid, boolean) from public;

create function move_opportunity(p_opp uuid, p_stage uuid, p_loss_reason uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare o opportunities;
begin
  select * into o from opportunities where id = p_opp;
  if not found or not row_visible(o.organization_id, 'opportunities', 'update', o.owner_id) or not org_writable(o.organization_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform _move_opportunity(p_opp, p_stage, p_loss_reason, auth.uid());
end $$;

-- Lead -> persoană + companie + oportunitate, fără duplicate; idempotent
create function convert_lead(p_lead uuid, p_value_minor bigint default null) returns uuid
language plpgsql as $$
declare l leads; v_company uuid; v_contact uuid; v_pipe uuid; v_stage uuid; v_opp uuid; v_cur char(3);
begin
  select * into l from leads where id = p_lead for update;
  if not found then raise exception 'lead not found' using errcode = 'P0002'; end if;
  if l.status = 'converted' then return l.converted_opportunity_id; end if;
  if l.company_name is not null and trim(l.company_name) <> '' then
    select id into v_company from companies where organization_id = l.organization_id and lower(name) = lower(trim(l.company_name)) and deleted_at is null limit 1;
    if v_company is null then
      insert into companies (organization_id, name, source, owner_id, created_by) values (l.organization_id, trim(l.company_name), l.source, coalesce(l.owner_id, auth.uid()), auth.uid()) returning id into v_company;
    end if;
  end if;
  if l.email is not null then
    select contact_id into v_contact from contact_emails where organization_id = l.organization_id and lower(value) = lower(l.email);
  end if;
  if v_contact is null then
    insert into contacts (organization_id, last_name, source, owner_id, created_by) values (l.organization_id, trim(l.name), l.source, coalesce(l.owner_id, auth.uid()), auth.uid()) returning id into v_contact;
    if l.email is not null then insert into contact_emails (organization_id, contact_id, value, is_primary) values (l.organization_id, v_contact, lower(l.email), true); end if;
    if l.phone is not null then insert into contact_phones (organization_id, contact_id, value, is_primary) values (l.organization_id, v_contact, l.phone, true); end if;
  end if;
  if v_company is not null then
    insert into contact_company_links (organization_id, contact_id, company_id, is_primary) values (l.organization_id, v_contact, v_company, true) on conflict do nothing;
  end if;
  select id into v_pipe from pipelines where organization_id = l.organization_id order by is_default desc, position limit 1;
  select id into v_stage from stages where pipeline_id = v_pipe and kind = 'open' order by position limit 1;
  select currency into v_cur from organizations where id = l.organization_id;
  insert into opportunities (organization_id, title, company_id, contact_id, pipeline_id, stage_id, value_minor, currency, owner_id, created_by)
    values (l.organization_id, coalesce(nullif(trim(l.company_name), ''), l.name), v_company, v_contact, v_pipe, v_stage, p_value_minor, v_cur, coalesce(l.owner_id, auth.uid()), auth.uid()) returning id into v_opp;
  update leads set status = 'converted', converted_contact_id = v_contact, converted_company_id = v_company, converted_opportunity_id = v_opp, converted_at = now(), updated_at = now() where id = l.id;
  return v_opp;
end $$;

-- Promisiuni: istoric păstrat, motiv obligatoriu
create function _promise_event(p promises, k text, reason text, old_due date, new_due date, ev text) returns void language sql as $$
  insert into promise_events (organization_id, promise_id, kind, reason, old_due, new_due, evidence, by_user) values (p.organization_id, p.id, k, reason, old_due, new_due, ev, auth.uid()) $$;
create function create_promise_event_trigger() returns trigger language plpgsql as $$
begin insert into promise_events (organization_id, promise_id, kind, new_due, by_user) values (new.organization_id, new.id, 'created', new.due_date, auth.uid()); return new; end $$;
create trigger promise_created after insert on promises for each row execute function create_promise_event_trigger();
create function postpone_promise(p_id uuid, p_new_due date, p_reason text) returns void language plpgsql as $$
declare p promises;
begin
  perform set_config('relavo.promise_fn', 'on', true);
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'reason is required' using errcode = 'P0001'; end if;
  update promises set due_date = p_new_due, status = 'postponed', updated_at = now() where id = p_id and status in ('open','postponed') returning * into p;
  if not found then raise exception 'promise not found or not open' using errcode = 'P0002'; end if;
  perform _promise_event(p, 'postponed', p_reason, (select old_due from (select (select new_due from promise_events where promise_id = p_id order by at desc, id limit 1) as old_due) x), p_new_due, null);
end $$;
create function cancel_promise(p_id uuid, p_reason text) returns void language plpgsql as $$
declare p promises;
begin
  perform set_config('relavo.promise_fn', 'on', true);
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'reason is required' using errcode = 'P0001'; end if;
  update promises set status = 'cancelled', updated_at = now() where id = p_id and status in ('open','postponed') returning * into p;
  if not found then raise exception 'promise not found or not open' using errcode = 'P0002'; end if;
  perform _promise_event(p, 'cancelled', p_reason, p.due_date, null, null);
end $$;
create function fulfil_promise(p_id uuid, p_evidence text default null) returns void language plpgsql as $$
declare p promises;
begin
  perform set_config('relavo.promise_fn', 'on', true);
  update promises set status = 'fulfilled', evidence = p_evidence, updated_at = now() where id = p_id and status in ('open','postponed') returning * into p;
  if not found then raise exception 'promise not found or not open' using errcode = 'P0002'; end if;
  perform _promise_event(p, 'fulfilled', null, p.due_date, null, p_evidence);
end $$;

-- Proiect: nu poate trece în execuție cu elemente obligatorii lipsă (excepțiile se înregistrează)
create function project_start_guard() returns trigger language plpgsql as $$
begin
  if new.status = 'active' and old.status <> 'active' and exists (
     select 1 from project_checklist_items i where i.project_id = new.id and i.required and not i.done and i.waived_by is null) then
    raise exception 'project readiness checklist incomplete' using errcode = 'P0001'; end if;
  new.updated_at := now(); return new;
end $$;
create trigger projects_start_guard before update on projects for each row execute function project_start_guard();
create function waive_checklist_item(p_item uuid, p_reason text) returns void language plpgsql as $$
begin
  if length(trim(coalesce(p_reason, ''))) = 0 then raise exception 'reason is required' using errcode = 'P0001'; end if;
  update project_checklist_items set waived_by = auth.uid(), waive_reason = p_reason where id = p_item and not done;
  if not found then raise exception 'item not found or already done' using errcode = 'P0002'; end if;
end $$;

-- Plăți: aceeași monedă ca factura
create function payment_check() returns trigger language plpgsql as $$
declare c char(3);
begin
  select currency into c from external_invoices where id = new.invoice_id;
  if c is distinct from new.currency then raise exception 'payment currency must match invoice currency' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger payments_check before insert on payments for each row execute function payment_check();

create view invoice_balances with (security_invoker = true) as
  select i.*, coalesce(p.paid, 0)::bigint as paid_minor, (i.total_minor - coalesce(p.paid, 0))::bigint as outstanding_minor
  from external_invoices i left join lateral (select sum(amount_minor) as paid from payments where invoice_id = i.id) p on true
  where i.status = 'issued';
create view quotes_overview with (security_invoker = true) as
  select q.id, q.organization_id, q.number, q.company_id, q.opportunity_id, q.owner_id, q.currency, q.created_at, q.accepted_version_id,
         v.id as version_id, v.version_no, v.status, v.total_minor, v.valid_until, v.sent_at
  from quotes q join quote_versions v on v.id = q.current_version_id;
