// @ts-expect-error modul .mjs fără tipuri
import { resetDb } from '../../scripts/db-reset.mjs';
import pg from 'pg';
/** Aplicația rulează în teste cu un rol NON-superuser (relavo_app), ca în producție: RLS nu poate fi ocolit. */
export async function ensureAppRole(base = process.env.DATABASE_ADMIN_URL ?? 'postgres://relavo:relavo_dev@localhost:5432') {
  const c = new pg.Client({ connectionString: `${base}/postgres` }); await c.connect();
  await c.query(`do $$ begin if not exists (select 1 from pg_roles where rolname='relavo_app') then create role relavo_app login nosuperuser nocreatedb nocreaterole noinherit nobypassrls password 'relavo_app_dev'; end if; end $$`);
  await c.query('grant authenticated, anon, service_role to relavo_app'); await c.end();
}
export default async function setup() {
  const url = await resetDb('relavo_test'); await ensureAppRole();
  process.env.TEST_DATABASE_URL = url;
  process.env.DATABASE_URL = url.replace('relavo:relavo_dev', 'relavo_app:relavo_app_dev');
}
