import { afterAll, describe, expect, it } from 'vitest';
import { pool as appPool, withService, withUser } from '@/server/db';
import { limit } from '@/server/ratelimit';
import { makeOrg, pool } from '../helpers/db';
afterAll(async () => { await appPool.end(); await pool.end(); });

describe('rolul aplicației în producție (relavo_app)', () => {
  it('nu este superuser și nu ocolește RLS', async () => {
    const r = (await appPool.query('select current_user as u, r.rolsuper, r.rolbypassrls, r.rolcreaterole from pg_roles r where r.rolname = current_user')).rows[0];
    expect(r).toMatchObject({ u: 'relavo_app', rolsuper: false, rolbypassrls: false, rolcreaterole: false });
  });
  it('fără comutare de rol nu poate citi nimic din tabelele de business', async () => {
    await expect(appPool.query('select count(*) from companies')).rejects.toThrow(/permission denied/);
    await expect(appPool.query('select * from auth.credentials')).rejects.toThrow(/permission denied/);
  });
  it('nu poate deveni superuser sau owner de tabele', async () => {
    await expect(appPool.query('set role relavo')).rejects.toThrow(/permission denied/);
    await expect(appPool.query('set role postgres')).rejects.toThrow();
  });
  it('withUser vede doar propria organizație; service_role nu poate crea roluri sau schimba schema', async () => {
    const a = await makeOrg('ar1'), b = await makeOrg('ar2');
    await pool.query("insert into companies (organization_id,name) values ($1,'A'),($2,'B')", [a.orgId, b.orgId]);
    const rows = await withUser({ id: a.owner.id, email: a.owner.email }, async (tx) => (await tx.query('select name from companies')).rows);
    expect(rows).toEqual([{ name: 'A' }]);
    await expect(withService((tx) => tx.query('create role intrus superuser'))).rejects.toThrow(/permission denied/);
    await expect(withService((tx) => tx.query('drop table companies cascade'))).rejects.toThrow(/must be owner/);
  });
});

describe('limitare de cereri', () => {
  it('permite până la limită, apoi refuză; ferestrele și cheile sunt independente', async () => {
    const k = 'test:' + Math.random();
    expect([await limit(k, 3, 60), await limit(k, 3, 60), await limit(k, 3, 60), await limit(k, 3, 60)]).toEqual([true, true, true, false]);
    expect(await limit(k + 'alt', 3, 60)).toBe(true);
  });
  it('fereastra se resetează după expirare', async () => {
    const k = 'test:' + Math.random(); await limit(k, 1, 60); expect(await limit(k, 1, 60)).toBe(false);
    await pool.query("update rate_limits set window_start = now() - interval '2 minutes' where key=$1", [k]); expect(await limit(k, 1, 60)).toBe(true);
  });
  it('este atomică sub concurență (20 de cereri paralele cu limita 5 → exact 5 permise)', async () => {
    const k = 'test:' + Math.random(); const r = await Promise.all(Array.from({ length: 20 }, () => limit(k, 5, 60)));
    expect(r.filter(Boolean)).toHaveLength(5);
  });
});
