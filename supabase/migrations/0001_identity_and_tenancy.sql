-- P0 / pas 1: identitate, organizații, roluri, permisiuni, audit, primele entități CRM.
-- Convenție: orice tabel de business are organization_id NOT NULL și RLS activ.

create type org_role as enum ('owner','admin','manager','sales','operations','support','viewer','client');
create type member_status as enum ('active','suspended');

create table profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  locale text not null default 'ro' check (locale in ('ro','en')),
  theme text not null default 'light' check (theme in ('light','dark','system')),
  created_at timestamptz not null default now()
);

create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  legal_name text, cui text, reg_com text, address text,
  industry text,
  currency char(3) not null default 'RON',
  timezone text not null default 'Europe/Bucharest',
  locale text not null default 'ro',
  onboarding_state jsonb not null default '{}',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  role org_role not null,
  status member_status not null default 'active',
  created_at timestamptz not null default now(),
  unique (organization_id, user_id)
);
create index on memberships (user_id);

create table role_permissions (
  role org_role not null,
  module text not null,
  action text not null check (action in ('read','create','update','delete','export')),
  scope text not null check (scope in ('own','team','org')),
  primary key (role, module, action)
);

create table invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  email text not null,
  role org_role not null check (role <> 'owner'),
  token_hash bytea not null unique,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  invited_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index on invitations (organization_id);

create table audit_logs (
  id bigint generated always as identity primary key,
  organization_id uuid references organizations(id),
  actor_id uuid,
  action text not null,
  entity text, entity_id uuid,
  diff jsonb, correlation_id text,
  created_at timestamptz not null default now()
);
create index on audit_logs (organization_id, created_at desc);

create table jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references organizations(id),
  type text not null,
  payload jsonb not null default '{}',
  idempotency_key text not null unique,
  run_at timestamptz not null default now(),
  attempts int not null default 0,
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  last_error text,
  created_at timestamptz not null default now()
);

-- Entități CRM de bază (cheie compusă (organization_id,id) pentru FK-uri sigure între tenanți)
create table companies (
  id uuid default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  name text not null check (length(trim(name)) > 0),
  cui text, reg_com text, website text, source text,
  status text not null default 'active',
  owner_id uuid references auth.users(id),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version int not null default 1,
  primary key (organization_id, id), unique (id)
);
create unique index companies_org_cui_uq on companies (organization_id, cui) where cui is not null and deleted_at is null;
create index on companies (organization_id, owner_id);

create table contacts (
  id uuid default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  first_name text, last_name text not null check (length(trim(last_name)) > 0),
  position text, source text,
  status text not null default 'active',
  owner_id uuid references auth.users(id),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  version int not null default 1,
  primary key (organization_id, id), unique (id)
);
create index on contacts (organization_id, owner_id);

create table contact_company_links (
  organization_id uuid not null,
  contact_id uuid not null,
  company_id uuid not null,
  role text, is_primary boolean not null default false,
  primary key (organization_id, contact_id, company_id),
  foreign key (organization_id, contact_id) references contacts (organization_id, id) on delete cascade,
  foreign key (organization_id, company_id) references companies (organization_id, id) on delete cascade
);

create table files (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete restrict,
  bucket_path text not null,
  entity_type text, entity_id uuid,
  size_bytes bigint not null check (size_bytes >= 0),
  mime text not null,
  uploaded_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (bucket_path like organization_id::text || '/%')
);
create index on files (organization_id, entity_type, entity_id);

-- ============ Funcții de autorizare ============
create function is_org_member(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships m
    where m.organization_id = org and m.user_id = auth.uid() and m.status = 'active')
$$;

create function org_role_of(org uuid) returns org_role
language sql stable security definer set search_path = public as $$
  select m.role from memberships m
  where m.organization_id = org and m.user_id = auth.uid() and m.status = 'active'
$$;

-- Cea mai largă vizibilitate acordată; null = fără acces. 'team' e tratat ca 'own' până există echipe (fail-closed).
create function permission_scope(org uuid, p_module text, p_action text) returns text
language sql stable security definer set search_path = public as $$
  select rp.scope from role_permissions rp
  where rp.role = org_role_of(org) and rp.module = p_module and rp.action = p_action
$$;

create function row_visible(org uuid, p_module text, p_action text, owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case permission_scope(org, p_module, p_action)
    when 'org' then true
    when 'own' then owner = auth.uid()
    when 'team' then owner = auth.uid()
    else false end
$$;

-- ============ Operații privilegiate controlate ============
create function create_organization(p_name text, p_industry text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  insert into organizations (name, industry, created_by) values (p_name, p_industry, auth.uid()) returning id into v_org;
  insert into memberships (organization_id, user_id, role) values (v_org, auth.uid(), 'owner');
  insert into audit_logs (organization_id, actor_id, action, entity, entity_id) values (v_org, auth.uid(), 'organization.created', 'organization', v_org);
  return v_org;
end $$;

create function accept_invitation(p_token text)
returns uuid language plpgsql security definer set search_path = public as $$
declare inv invitations;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into inv from invitations where token_hash = digest(p_token, 'sha256') for update;
  if not found or inv.revoked_at is not null or inv.accepted_at is not null or inv.expires_at < now() then
    raise exception 'invalid or expired invitation' using errcode = 'P0001';
  end if;
  if lower(inv.email) <> lower(coalesce(auth.email(), '')) then
    raise exception 'invitation is for a different email' using errcode = 'P0001';
  end if;
  insert into memberships (organization_id, user_id, role) values (inv.organization_id, auth.uid(), inv.role)
    on conflict (organization_id, user_id) do nothing;
  update invitations set accepted_at = now() where id = inv.id;
  insert into audit_logs (organization_id, actor_id, action, entity, entity_id) values (inv.organization_id, auth.uid(), 'invitation.accepted', 'invitation', inv.id);
  return inv.organization_id;
end $$;

-- Invitație: token generat în DB, returnat O SINGURĂ dată; se stochează doar hash-ul.
create function create_invitation(p_org uuid, p_email text, p_role org_role, p_ttl interval default interval '7 days')
returns text language plpgsql security definer set search_path = public as $$
declare v_token text := encode(gen_random_bytes(32), 'hex'); v_actor org_role := org_role_of(p_org);
begin
  if v_actor is null or v_actor not in ('owner','admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_role = 'owner' then raise exception 'cannot invite owner' using errcode = '42501'; end if;
  if v_actor = 'admin' and p_role = 'admin' then raise exception 'admins cannot invite admins' using errcode = '42501'; end if;
  insert into invitations (organization_id, email, role, token_hash, expires_at, invited_by)
    values (p_org, lower(p_email), p_role, digest(v_token, 'sha256'), now() + p_ttl, auth.uid());
  return v_token;
end $$;

create function change_member_role(p_org uuid, p_user uuid, p_role org_role)
returns void language plpgsql security definer set search_path = public as $$
declare v_actor org_role := org_role_of(p_org); v_target org_role;
begin
  select role into v_target from memberships where organization_id = p_org and user_id = p_user;
  if v_actor is null or v_target is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_actor = 'owner' then null;
  elsif v_actor = 'admin' and v_target not in ('owner','admin') and p_role not in ('owner','admin') then null;
  else raise exception 'forbidden' using errcode = '42501'; end if;
  if v_target = 'owner' and p_role <> 'owner'
     and (select count(*) from memberships where organization_id = p_org and role = 'owner' and status = 'active') <= 1 then
    raise exception 'organization must keep at least one owner' using errcode = 'P0001';
  end if;
  update memberships set role = p_role where organization_id = p_org and user_id = p_user;
  insert into audit_logs (organization_id, actor_id, action, entity, entity_id, diff)
    values (p_org, auth.uid(), 'membership.role_changed', 'membership', p_user, jsonb_build_object('from', v_target, 'to', p_role));
end $$;

-- audit_logs: doar append
create function audit_logs_immutable() returns trigger language plpgsql as $$
begin raise exception 'audit_logs is append-only'; end $$;
create trigger audit_no_update before update or delete on audit_logs for each row execute function audit_logs_immutable();

-- updated_at + version la companii/contacte (control concurență)
create function touch_row() returns trigger language plpgsql as $$
begin new.updated_at = now(); new.version = old.version + 1; return new; end $$;
create trigger companies_touch before update on companies for each row execute function touch_row();
create trigger contacts_touch before update on contacts for each row execute function touch_row();

-- ============ RLS ============
alter table profiles enable row level security;
alter table organizations enable row level security;
alter table memberships enable row level security;
alter table role_permissions enable row level security;
alter table invitations enable row level security;
alter table audit_logs enable row level security;
alter table jobs enable row level security;
alter table companies enable row level security;
alter table contacts enable row level security;
alter table contact_company_links enable row level security;
alter table files enable row level security;

create policy profiles_self on profiles for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy org_select on organizations for select using (is_org_member(id));
create policy org_update on organizations for update using (org_role_of(id) in ('owner','admin')) with check (org_role_of(id) in ('owner','admin'));

create policy members_select on memberships for select using (is_org_member(organization_id) or user_id = auth.uid());
-- modificările de membri trec exclusiv prin funcții (change_member_role / accept_invitation)

create policy perms_select on role_permissions for select to authenticated using (true);

create policy invitations_select on invitations for select using (org_role_of(organization_id) in ('owner','admin'));
-- fără INSERT/UPDATE direct: create_invitation / accept_invitation

create policy audit_select on audit_logs for select using (org_role_of(organization_id) in ('owner','admin'));
create policy audit_insert on audit_logs for insert with check (actor_id = auth.uid() and is_org_member(organization_id));

-- jobs: fără politici => inaccesibil pentru authenticated; doar service_role (bypassrls)

create policy companies_select on companies for select using (deleted_at is null and row_visible(organization_id, 'companies', 'read', owner_id));
create policy companies_insert on companies for insert with check (permission_scope(organization_id, 'companies', 'create') is not null and created_by = auth.uid());
create policy companies_update on companies for update using (row_visible(organization_id, 'companies', 'update', owner_id)) with check (row_visible(organization_id, 'companies', 'update', owner_id));
create policy companies_delete on companies for delete using (row_visible(organization_id, 'companies', 'delete', owner_id));

create policy contacts_select on contacts for select using (deleted_at is null and row_visible(organization_id, 'contacts', 'read', owner_id));
create policy contacts_insert on contacts for insert with check (permission_scope(organization_id, 'contacts', 'create') is not null and created_by = auth.uid());
create policy contacts_update on contacts for update using (row_visible(organization_id, 'contacts', 'update', owner_id)) with check (row_visible(organization_id, 'contacts', 'update', owner_id));
create policy contacts_delete on contacts for delete using (row_visible(organization_id, 'contacts', 'delete', owner_id));

create policy links_all on contact_company_links for all
  using (permission_scope(organization_id, 'contacts', 'read') is not null)
  with check (permission_scope(organization_id, 'contacts', 'update') is not null);

create policy files_select on files for select using (deleted_at is null and permission_scope(organization_id, 'files', 'read') is not null);
create policy files_insert on files for insert with check (permission_scope(organization_id, 'files', 'create') is not null and uploaded_by = auth.uid());

-- ============ Permisiuni implicite ============
insert into role_permissions (role, module, action, scope)
select r, m, a, 'org'
from unnest(array['owner','admin']::org_role[]) r,
     unnest(array['companies','contacts','files']) m,
     unnest(array['read','create','update','delete','export']) a;
insert into role_permissions (role, module, action, scope)
select 'manager', m, a, 'org'
from unnest(array['companies','contacts','files']) m, unnest(array['read','create','update','export']) a;
insert into role_permissions (role, module, action, scope) values
 ('sales','companies','read','org'),('sales','companies','create','org'),('sales','companies','update','own'),
 ('sales','contacts','read','org'),('sales','contacts','create','org'),('sales','contacts','update','own'),
 ('sales','files','read','org'),('sales','files','create','org'),
 ('operations','companies','read','org'),('operations','contacts','read','org'),('operations','files','read','org'),('operations','files','create','org'),
 ('support','companies','read','org'),('support','contacts','read','org'),
 ('viewer','companies','read','org'),('viewer','contacts','read','org'),('viewer','files','read','org');

-- ============ Privilegii explicite ============
revoke all on all tables in schema public from anon, authenticated;
grant select, update on profiles to authenticated;
grant insert on profiles to authenticated;
grant select, update on organizations to authenticated;
grant select on memberships, role_permissions, invitations to authenticated;
grant select, insert on audit_logs to authenticated;
grant select, insert, update, delete on companies, contacts, contact_company_links to authenticated;
grant select, insert on files to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant all on all tables in schema public to service_role;
revoke all on function create_organization(text,text), accept_invitation(text), create_invitation(uuid,text,org_role,interval), change_member_role(uuid,uuid,org_role) from public;
grant execute on function create_organization(text,text), accept_invitation(text), create_invitation(uuid,text,org_role,interval), change_member_role(uuid,uuid,org_role) to authenticated;
revoke all on function is_org_member(uuid), org_role_of(uuid), permission_scope(uuid,text,text), row_visible(uuid,text,text,uuid) from public;
grant execute on function is_org_member(uuid), org_role_of(uuid), permission_scope(uuid,text,text), row_visible(uuid,text,text,uuid) to authenticated, service_role;
