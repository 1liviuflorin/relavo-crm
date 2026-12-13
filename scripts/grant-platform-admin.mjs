// Uz: node scripts/grant-platform-admin.mjs liviu@relavo.ro
// Acordă acces de administrator de platformă unui utilizator EXISTENT cu email confirmat (după user ID, nu după nume). Se înregistrează în audit.
import pg from 'pg';
const email = (process.argv[2] ?? '').trim().toLowerCase();
if (!email) { console.error('Dă adresa de email.'); process.exit(1); }
const c = new pg.Client({ connectionString: process.env.DATABASE_URL ?? 'postgres://relavo:relavo_dev@localhost:5432/relavo' });
await c.connect();
const u = (await c.query('select id, email_confirmed_at from auth.users where email=$1', [email])).rows[0];
if (!u) { console.error('Utilizatorul nu există. Înregistrează-te mai întâi în aplicație.'); process.exit(1); }
if (!u.email_confirmed_at) { console.error('Emailul nu este confirmat.'); process.exit(1); }
await c.query('select grant_platform_admin($1, $2)', [u.id, 'cli:' + email]);
console.log('Admin de platformă acordat pentru', email, u.id);
await c.end();
