// Recreează o bază locală și aplică shim + migrații. Uz: node scripts/db-reset.mjs [nume_db]
import pg from 'pg';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const name = process.argv[2] ?? 'relavo';
if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error('nume db invalid');
const base = process.env.DATABASE_ADMIN_URL ?? 'postgres://relavo:relavo_dev@localhost:5432';

export async function resetDb(dbName = name) {
  const admin = new pg.Client({ connectionString: `${base}/postgres` });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();
  const c = new pg.Client({ connectionString: `${base}/${dbName}` });
  await c.connect();
  const files = [
    ...readdirSync('supabase/local').sort().map((f) => join('supabase/local', f)),
    ...readdirSync('supabase/migrations').sort().map((f) => join('supabase/migrations', f)),
  ];
  for (const f of files) await c.query(readFileSync(f, 'utf8'));
  await c.end();
  return `${base}/${dbName}`;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  console.log('OK', await resetDb());
}
