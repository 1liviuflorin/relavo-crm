-- Rolul cu care rulează aplicația în producție. NU este superuser și NU ocolește RLS.
-- Poate doar să comute (SET ROLE) pe authenticated / anon / service_role, exact ca în testele automate.
-- Uz: psql "$ADMIN_URL" -v app_password="'<parolă-lungă-generată>'" -f supabase/prod/app_role.sql
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'relavo_app') then
    create role relavo_app login nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
  end if;
end $$;
alter role relavo_app password :app_password;
grant authenticated, anon, service_role to relavo_app;
