import pg from 'pg';

const url = process.env.DATABASE_URL
  ?? (process.env.NODE_ENV === 'test' ? (process.env.TEST_DATABASE_URL ?? 'postgres://relavo:relavo_dev@localhost:5432/relavo_test') : 'postgres://relavo:relavo_dev@localhost:5432/relavo');
const g = globalThis as { __relavoPool?: pg.Pool };
export const pool: pg.Pool = (g.__relavoPool ??= new pg.Pool({ connectionString: url, max: 10 }));
export type Tx = pg.PoolClient;
export interface Actor { id: string; email: string }

/** Execută fn în tranzacție, ca rol `authenticated`, cu identitatea utilizatorului (RLS se aplică). */
export async function withUser<T>(actor: Actor, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query('set local role authenticated');
    await c.query("select set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claim.email',$2,true)", [actor.id, actor.email]);
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}
/** Pentru funcții publice (link-uri client): rol `anon`. */
export async function withAnon<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try { await c.query('begin'); await c.query('set local role anon'); const out = await fn(c); await c.query('commit'); return out; }
  catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}
/** Operații privilegiate (autentificare, webhooks, joburi). Rulează ca `service_role` (nu ca superuser); orice apel trebuie să verifice explicit organizația. */
export async function withService<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try { await c.query('begin'); await c.query('set local role service_role'); const out = await fn(c); await c.query('commit'); return out; }
  catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}
/** Rulează fn într-un savepoint: o eroare pe un rând nu abortează restul tranzacției. */
export async function savepoint<T>(tx: Tx, fn: () => Promise<T>): Promise<T> {
  await tx.query('savepoint sp');
  try { const r = await fn(); await tx.query('release savepoint sp'); return r; }
  catch (e) { await tx.query('rollback to savepoint sp'); throw e; }
}
