import pg from 'pg';
import { randomUUID } from 'node:crypto';

const url = () => process.env.TEST_DATABASE_URL ?? 'postgres://relavo:relavo_dev@localhost:5432/relavo_test';
export const pool = new pg.Pool({ connectionString: url(), max: 4 });

export type TestUser = { id: string; email: string };

export async function createUser(label: string): Promise<TestUser> {
  const id = randomUUID();
  const email = `${label}-${id.slice(0, 8)}@test.relavo.ro`;
  await pool.query('insert into auth.users (id, email) values ($1,$2)', [id, email]);
  return { id, email };
}

/** Rulează fn ca rol `authenticated` cu JWT simulat; tot lucrul se face într-o tranzacție anulată. */
export async function asUser<T>(user: TestUser, fn: (q: pg.PoolClient['query']) => Promise<T>, commit = false): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query('set local role authenticated');
    await c.query("select set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claim.email',$2,true)", [user.id, user.email]);
    // fiecare interogare într-un savepoint: o eroare așteptată nu abortează restul testului
    const q = (async (...args: unknown[]) => {
      await c.query('savepoint q');
      try {
        const r = await (c.query as (...a: unknown[]) => Promise<unknown>)(...args);
        await c.query('release savepoint q');
        return r;
      } catch (e) {
        await c.query('rollback to savepoint q');
        throw e;
      }
    }) as unknown as pg.PoolClient['query'];
    const out = await fn(q);
    await c.query(commit ? 'commit' : 'rollback');
    return out;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Operație cu commit, ca să rămână vizibilă pentru testele următoare. */
export const commitAs = <T>(u: TestUser, fn: (q: pg.PoolClient['query']) => Promise<T>) => asUser(u, fn, true);

export async function setMemberRole(org: string, user: TestUser, role: string) {
  await pool.query(
    `insert into memberships (organization_id,user_id,role) values ($1,$2,$3)
     on conflict (organization_id,user_id) do update set role=excluded.role`, [org, user.id, role]);
}

type Q = pg.PoolClient['query'];
async function asRole<T>(role: string, fn: (q: Q) => Promise<T>, commit = false): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin'); await c.query(`set local role ${role}`);
    const q = (async (...args: unknown[]) => {
      await c.query('savepoint q');
      try { const r = await (c.query as (...a: unknown[]) => Promise<unknown>)(...args); await c.query('release savepoint q'); return r; }
      catch (e) { await c.query('rollback to savepoint q'); throw e; }
    }) as unknown as Q;
    const out = await fn(q); await c.query(commit ? 'commit' : 'rollback'); return out;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}
export const asAnon = <T>(fn: (q: Q) => Promise<T>, commit = false) => asRole('anon', fn, commit);
export const asService = <T>(fn: (q: Q) => Promise<T>) => asRole('service_role', fn, true);

export async function makeOrg(label: string, extraRoles: Record<string, string> = {}) {
  const owner = await createUser(`${label}-owner`);
  const orgId: string = (await commitAs(owner, (q) => q('select create_organization($1) as id', [`Firma ${label}`]))).rows[0].id;
  const users: Record<string, TestUser> = {};
  for (const [name, role] of Object.entries(extraRoles)) { users[name] = await createUser(`${label}-${name}`); await setMemberRole(orgId, users[name], role); }
  return { owner, orgId, users };
}
export async function stageId(org: string, name: string): Promise<string> {
  return (await pool.query('select id from stages where organization_id=$1 and name=$2', [org, name])).rows[0].id;
}
export async function pipelineId(org: string): Promise<string> {
  return (await pool.query('select id from pipelines where organization_id=$1 and is_default', [org])).rows[0].id;
}
