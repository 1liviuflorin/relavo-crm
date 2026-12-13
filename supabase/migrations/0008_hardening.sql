-- Limitare de cereri (fereastră fixă), coadă de email cu retry, privilegii implicite pentru service_role.
create table rate_limits (key text primary key, window_start timestamptz not null default now(), count int not null default 0);
alter table rate_limits enable row level security; -- fără politici: doar service_role
create function rate_limit_hit(p_key text, p_limit int, p_window_seconds int) returns boolean language plpgsql security definer set search_path = public as $$
declare c int;
begin
  insert into rate_limits (key, window_start, count) values (p_key, now(), 1)
  on conflict (key) do update set
    count = case when rate_limits.window_start < now() - make_interval(secs => p_window_seconds) then 1 else rate_limits.count + 1 end,
    window_start = case when rate_limits.window_start < now() - make_interval(secs => p_window_seconds) then now() else rate_limits.window_start end
  returning count into c;
  if random() < 0.01 then delete from rate_limits where window_start < now() - interval '1 day'; end if; -- curățare oportunistă
  return c <= p_limit;
end $$;
revoke all on function rate_limit_hit(text, int, int) from public, anon, authenticated;

-- coada de email (adaptorul SMTP o consumă): încercări, următoarea încercare, eroare
alter table email_outbox add column attempts int not null default 0, add column next_attempt_at timestamptz not null default now(), add column last_error text, add column sent_at timestamptz;
alter table email_outbox drop constraint if exists email_outbox_status_check;
alter table email_outbox add constraint email_outbox_status_check check (status in ('queued','sent','failed'));
create index on email_outbox (status, next_attempt_at);

-- tabelele și funcțiile create de acum înainte sunt accesibile rolului service_role (joburi, webhook-uri)
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
grant all on all tables in schema public to service_role; grant all on all sequences in schema public to service_role; grant execute on all functions in schema public to service_role;
