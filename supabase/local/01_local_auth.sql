-- DOAR dezvoltare locală: înlocuiește Supabase Auth. Adaptorul din src/server/auth folosește aceste tabele.
alter table auth.users add column if not exists email_confirmed_at timestamptz;
alter table auth.users add column if not exists display_name text;
create table auth.credentials (
  user_id uuid primary key references auth.users(id) on delete cascade,
  password_hash text not null,
  totp_secret text, totp_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
create table auth.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash bytea not null unique,
  expires_at timestamptz not null,
  user_agent text, created_at timestamptz not null default now(), revoked_at timestamptz
);
create table auth.tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('verify_email','reset_password')),
  token_hash bytea not null unique,
  expires_at timestamptz not null, used_at timestamptz
);
create table auth.login_attempts (id bigint generated always as identity primary key, email text not null, ok boolean not null, at timestamptz not null default now());
create index on auth.login_attempts (email, at desc);
-- adaptor email: în dezvoltare mesajele se păstrează aici (nu se trimit)
create table public.email_outbox (
  id uuid primary key default gen_random_uuid(), to_email text not null, subject text not null, body text not null,
  status text not null default 'queued', created_at timestamptz not null default now()
);
alter table public.email_outbox enable row level security;
revoke all on auth.credentials, auth.sessions, auth.tokens, auth.login_attempts from anon, authenticated;

-- rolul service_role (folosit de aplicație pentru operații privilegiate) are nevoie de tabelele de autentificare locale
grant select, insert, update, delete on auth.users, auth.credentials, auth.sessions, auth.tokens, auth.login_attempts to service_role;
