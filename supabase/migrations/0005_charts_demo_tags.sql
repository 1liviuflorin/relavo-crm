-- Date pentru grafice, organizație demo etichetată, etichete, vizualizări salvate, fuziune duplicate, director de membri.
alter table organizations add column is_demo boolean not null default false;
create unique index organizations_one_demo_per_user on organizations (created_by) where is_demo;

-- Organizațiile demo nu expiră (date fictive, izolate de organizațiile reale)
create or replace function org_access_mode(org uuid) returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from organizations o where o.id = org and o.is_demo) then 'full'
    when exists (select 1 from entitlements e where e.organization_id = org and e.key = 'platform_full_access' and e.value = 'true'::jsonb) then 'full'
    when s.organization_id is null then 'read_only'
    when s.status = 'active' and (s.current_period_end is null or s.current_period_end + interval '7 days' > now()) then 'full'
    when s.status = 'trialing' and s.trial_ends_at > now() then 'full'
    when s.status = 'trialing' and s.trial_ends_at + interval '7 days' > now() then 'grace'
    when s.status = 'past_due' and coalesce(s.grace_until, s.current_period_end + interval '7 days') > now() then 'grace'
    else 'read_only' end
  from (select 1) d left join subscriptions s on s.organization_id = org $$;

create function org_members(p_org uuid) returns table (user_id uuid, display_name text, email text, role org_role)
language sql stable security definer set search_path = public as $$
  select m.user_id, coalesce(p.display_name, split_part(u.email, '@', 1)), u.email, m.role
  from memberships m join auth.users u on u.id = m.user_id left join profiles p on p.user_id = m.user_id
  where m.organization_id = p_org and m.status = 'active' and is_org_member(p_org) $$;
grant execute on function org_members(uuid) to authenticated;

create table tags (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references organizations(id) on delete restrict,
  name text not null check (length(trim(name)) > 0), color text not null default '#4338ff', created_by uuid default auth.uid(),
  unique (organization_id, name), unique (organization_id, id)
);
create table taggings (
  organization_id uuid not null, tag_id uuid not null, entity_type text not null check (entity_type in ('company','contact','opportunity')), entity_id uuid not null,
  primary key (tag_id, entity_type, entity_id), foreign key (organization_id, tag_id) references tags (organization_id, id) on delete cascade
);
create index on taggings (organization_id, entity_type, entity_id);
create table saved_views (
  id uuid primary key default gen_random_uuid(), organization_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null default auth.uid(), module text not null, name text not null check (length(trim(name)) > 0), query text not null default '', created_at timestamptz not null default now()
);
alter table tags enable row level security; alter table taggings enable row level security; alter table saved_views enable row level security;
create policy tags_sel on tags for select using (is_org_member(organization_id) and permission_scope(organization_id, 'companies', 'read') is not null);
create policy tags_ins on tags for insert with check (permission_scope(organization_id, 'companies', 'update') is not null and created_by is not distinct from auth.uid() and org_writable(organization_id));
create policy tags_del on tags for delete using (permission_scope(organization_id, 'companies', 'delete') is not null and org_writable(organization_id));
create policy tagg_sel on taggings for select using (permission_scope(organization_id, 'companies', 'read') is not null);
create policy tagg_ins on taggings for insert with check (permission_scope(organization_id, 'companies', 'update') is not null and org_writable(organization_id));
create policy tagg_del on taggings for delete using (permission_scope(organization_id, 'companies', 'update') is not null and org_writable(organization_id));
create policy views_all on saved_views for all using (user_id = auth.uid() and is_org_member(organization_id)) with check (user_id = auth.uid() and is_org_member(organization_id));
grant select, insert, delete on tags, taggings to authenticated; grant select, insert, delete on saved_views to authenticated;

-- ===== Fuziune duplicate: previzualizare + execuție (doar roluri cu drept „org" pe companii) =====
create function merge_preview(p_keep uuid, p_drop uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare k companies; d companies;
begin
  select * into k from companies where id = p_keep; select * into d from companies where id = p_drop;
  if k.id is null or d.id is null or k.organization_id <> d.organization_id or p_keep = p_drop then raise exception 'invalid merge' using errcode = 'P0001'; end if;
  if permission_scope(k.organization_id, 'companies', 'update') is distinct from 'org' then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('keep', to_jsonb(k) - 'organization_id', 'drop', to_jsonb(d) - 'organization_id',
    'moves', jsonb_build_object(
      'contacts', (select count(*) from contact_company_links where company_id = p_drop),
      'opportunities', (select count(*) from opportunities where company_id = p_drop),
      'quotes', (select count(*) from quotes where company_id = p_drop),
      'projects', (select count(*) from projects where company_id = p_drop),
      'invoices', (select count(*) from external_invoices where company_id = p_drop),
      'tasks_notes', (select count(*) from tasks where entity_type = 'company' and entity_id = p_drop),
      'tags', (select count(*) from taggings where entity_type = 'company' and entity_id = p_drop)));
end $$;
create function merge_companies(p_keep uuid, p_drop uuid) returns void language plpgsql security definer set search_path = public as $$
declare k companies; d companies;
begin
  perform merge_preview(p_keep, p_drop);
  select * into k from companies where id = p_keep for update; select * into d from companies where id = p_drop for update;
  if not org_writable(k.organization_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  update companies set deleted_at = now(), status = 'merged', cui = null where id = p_drop;
  delete from contact_company_links l where l.company_id = p_drop and exists (select 1 from contact_company_links x where x.company_id = p_keep and x.contact_id = l.contact_id);
  update contact_company_links set company_id = p_keep where company_id = p_drop;
  update opportunities set company_id = p_keep where company_id = p_drop;
  update quotes set company_id = p_keep where company_id = p_drop;
  update projects set company_id = p_keep where company_id = p_drop;
  update external_invoices set company_id = p_keep where company_id = p_drop;
  update tasks set entity_id = p_keep where entity_type = 'company' and entity_id = p_drop;
  update promises set entity_id = p_keep where entity_type = 'company' and entity_id = p_drop;
  delete from taggings t where t.entity_type = 'company' and t.entity_id = p_drop and exists (select 1 from taggings x where x.tag_id = t.tag_id and x.entity_type = 'company' and x.entity_id = p_keep);
  update taggings set entity_id = p_keep where entity_type = 'company' and entity_id = p_drop;
  update companies set cui = coalesce(k.cui, d.cui), website = coalesce(k.website, d.website), reg_com = coalesce(k.reg_com, d.reg_com), source = coalesce(k.source, d.source) where id = p_keep;
  insert into audit_logs (organization_id, actor_id, action, entity, entity_id, diff) values (k.organization_id, auth.uid(), 'company.merged', 'company', p_keep, jsonb_build_object('dropped', p_drop, 'dropped_name', d.name));
end $$;
revoke all on function merge_preview(uuid, uuid), merge_companies(uuid, uuid) from public, anon;
grant execute on function merge_preview(uuid, uuid), merge_companies(uuid, uuid) to authenticated;

-- ===== Date pentru grafice (invoker: respectă RLS). Sumele sunt în moneda organizației; alte monede nu se adună. =====
create function dashboard_charts(p_org uuid, p_months int default 6) returns jsonb language plpgsql stable as $$
declare cur char(3); tz text; first_m date; last_m date;
begin
  select currency, timezone into cur, tz from organizations where id = p_org;
  if cur is null then return null; end if; -- organizație inexistentă sau invizibilă (RLS): nu scurgem nimic
  last_m := date_trunc('month', (now() at time zone tz))::date; first_m := (last_m - make_interval(months => p_months - 1))::date;
  return (with months as (select generate_series(first_m, last_m, interval '1 month')::date as m)
    select jsonb_build_object('currency', cur,
      'months', (select jsonb_agg(to_char(m, 'YYYY-MM') order by m) from months),
      'won', (select jsonb_agg(coalesce((select sum(value_minor) from opportunities o where o.organization_id = p_org and o.status = 'won' and o.currency = cur and date_trunc('month', o.won_at at time zone tz)::date = mm.m), 0) order by m) from months mm),
      'invoiced', (select jsonb_agg(coalesce((select sum(total_minor) from external_invoices i where i.organization_id = p_org and i.status = 'issued' and i.currency = cur and date_trunc('month', i.issue_date)::date = mm.m), 0) order by m) from months mm),
      'collected', (select jsonb_agg(coalesce((select sum(amount_minor) from payments p where p.organization_id = p_org and p.currency = cur and date_trunc('month', p.paid_on)::date = mm.m), 0) order by m) from months mm),
      'new_leads', (select jsonb_agg((select count(*) from leads l where l.organization_id = p_org and date_trunc('month', l.created_at at time zone tz)::date = mm.m) order by m) from months mm),
      'new_opps', (select jsonb_agg((select count(*) from opportunities o where o.organization_id = p_org and date_trunc('month', o.created_at at time zone tz)::date = mm.m) order by m) from months mm),
      'last30', jsonb_build_object(
        'won', (select coalesce(sum(value_minor), 0) from opportunities where organization_id = p_org and status = 'won' and currency = cur and won_at > now() - interval '30 days'),
        'won_prev', (select coalesce(sum(value_minor), 0) from opportunities where organization_id = p_org and status = 'won' and currency = cur and won_at > now() - interval '60 days' and won_at <= now() - interval '30 days'),
        'invoiced', (select coalesce(sum(total_minor), 0) from external_invoices where organization_id = p_org and status = 'issued' and currency = cur and issue_date > current_date - 30),
        'invoiced_prev', (select coalesce(sum(total_minor), 0) from external_invoices where organization_id = p_org and status = 'issued' and currency = cur and issue_date > current_date - 60 and issue_date <= current_date - 30),
        'collected', (select coalesce(sum(amount_minor), 0) from payments where organization_id = p_org and currency = cur and paid_on > current_date - 30),
        'collected_prev', (select coalesce(sum(amount_minor), 0) from payments where organization_id = p_org and currency = cur and paid_on > current_date - 60 and paid_on <= current_date - 30)),
      'funnel', (select coalesce(jsonb_agg(jsonb_build_object('stage', s.name, 'count', coalesce(x.n, 0), 'value', coalesce(x.v, 0)) order by s.position), '[]') from stages s join pipelines pl on pl.id = s.pipeline_id and pl.is_default
                  left join (select stage_id, count(*) n, sum(coalesce(value_minor, 0)) v from opportunities where organization_id = p_org and status = 'open' and currency = cur group by stage_id) x on x.stage_id = s.id
                  where s.organization_id = p_org and s.kind = 'open'),
      'sources', (select coalesce(jsonb_agg(jsonb_build_object('label', k, 'count', n) order by n desc), '[]') from (select coalesce(source, 'necunoscută') k, count(*) n from leads where organization_id = p_org and created_at > now() - make_interval(months => p_months) group by 1) a),
      'loss_reasons', (select coalesce(jsonb_agg(jsonb_build_object('label', k, 'count', n) order by n desc), '[]') from (select coalesce(r.label, 'fără motiv') k, count(*) n from opportunities o left join loss_reasons r on r.id = o.loss_reason_id where o.organization_id = p_org and o.status = 'lost' and o.lost_at > now() - make_interval(months => p_months) group by 1) a),
      'top_clients', (select coalesce(jsonb_agg(jsonb_build_object('label', k, 'value', v) order by v desc), '[]') from (select c.name k, sum(coalesce(o.value_minor, 0)) v from opportunities o join companies c on c.id = o.company_id where o.organization_id = p_org and o.status = 'won' and o.currency = cur and o.won_at > now() - make_interval(months => p_months) group by c.name order by v desc limit 5) a),
      'win_rate', (select case when count(*) = 0 then null else round(100.0 * count(*) filter (where status = 'won') / count(*), 1) end from opportunities where organization_id = p_org and status in ('won', 'lost') and coalesce(won_at, lost_at) > now() - make_interval(months => p_months)),
      'avg_cycle_days', (select round(avg(extract(epoch from (won_at - created_at)) / 86400)::numeric, 1) from opportunities where organization_id = p_org and status = 'won' and won_at > now() - make_interval(months => p_months)),
      'team', (select coalesce(jsonb_agg(jsonb_build_object('user_id', owner_id, 'open', open_n, 'won', won_n, 'won_value', won_v) order by won_v desc), '[]') from (select owner_id, count(*) filter (where status = 'open') open_n, count(*) filter (where status = 'won' and won_at > now() - make_interval(months => p_months)) won_n, coalesce(sum(value_minor) filter (where status = 'won' and currency = cur and won_at > now() - make_interval(months => p_months)), 0) won_v from opportunities where organization_id = p_org and owner_id is not null group by owner_id) t)
    ) from (select 1) one);
end $$;
grant execute on function dashboard_charts(uuid, int) to authenticated;
