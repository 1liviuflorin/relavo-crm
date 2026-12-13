import { afterAll, describe, expect, it } from 'vitest';
import { asService, asUser, commitAs, createUser, makeOrg, pool, setMemberRole } from '../helpers/db';

afterAll(() => pool.end());
const uid = () => Math.random().toString(36).slice(2, 8);
const sub = async (org: string) => (await pool.query('select * from subscriptions where organization_id=$1', [org])).rows[0];
const addCompany = (u: Awaited<ReturnType<typeof createUser>>, org: string, name = 'C') => asUser(u, (q) => q('insert into companies (organization_id,name,created_by) values ($1,$2,$3)', [org, name, u.id]));

describe('11. limitele planului în backend', () => {
  it('Start permite 2 utilizatori; al treilea e refuzat; extra_users îl permite', async () => {
    const o = await makeOrg('seat' + uid());
    await pool.query("update subscriptions set plan_code='start', status='active', current_period_end=now()+interval '20 days' where organization_id=$1", [o.orgId]);
    await setMemberRole(o.orgId, await createUser('m2'), 'sales');
    await expect(setMemberRole(o.orgId, await createUser('m3'), 'sales')).rejects.toThrow(/plan_limit_users/);
    await pool.query("insert into entitlements (organization_id,key,value,source) values ($1,'extra_users','1','admin')", [o.orgId]);
    await setMemberRole(o.orgId, await createUser('m3b'), 'sales');
    expect((await pool.query("select count(*)::int n from memberships where organization_id=$1", [o.orgId])).rows[0].n).toBe(3);
  });
  it('limita pe resurse (max_companies) refuză inserarea, fără a șterge date', async () => {
    const o = await makeOrg('lim' + uid());
    await pool.query("update plans set limits='{\"max_companies\":1}' where code='business'");
    try {
      await addCompany(o.owner, o.orgId, 'Prima'); await commitAs(o.owner, (q) => q('insert into companies (organization_id,name,created_by) values ($1,$2,$3)', [o.orgId, 'Prima', o.owner.id]));
      await expect(addCompany(o.owner, o.orgId, 'A doua')).rejects.toThrow(/plan_limit_companies/);
      expect((await pool.query('select count(*)::int n from companies where organization_id=$1', [o.orgId])).rows[0].n).toBe(1);
    } finally { await pool.query("update plans set limits='{}' where code='business'"); }
  });
});

describe('abonament: stări și read-only', () => {
  it('trial activ: scriere permisă; după trial+7 zile: read-only, datele rămân', async () => {
    const o = await makeOrg('ro' + uid());
    await commitAs(o.owner, (q) => q('insert into companies (organization_id,name,created_by) values ($1,$2,$3)', [o.orgId, 'Rămâne', o.owner.id]));
    expect((await asUser(o.owner, (q) => q('select org_access_mode($1) m', [o.orgId]))).rows[0].m).toBe('full');
    await pool.query("update subscriptions set trial_ends_at = now() - interval '2 days' where organization_id=$1", [o.orgId]);
    expect((await asUser(o.owner, (q) => q('select org_access_mode($1) m', [o.orgId]))).rows[0].m).toBe('grace');
    await addCompany(o.owner, o.orgId, 'în grație');
    await pool.query("update subscriptions set trial_ends_at = now() - interval '8 days' where organization_id=$1", [o.orgId]);
    await asUser(o.owner, async (q) => {
      expect((await q('select org_access_mode($1) m', [o.orgId])).rows[0].m).toBe('read_only');
      await expect(q('insert into companies (organization_id,name,created_by) values ($1,$2,$3)', [o.orgId, 'x', o.owner.id])).rejects.toThrow(/row-level security/);
      await expect(q("update companies set name='y' where organization_id=$1", [o.orgId])).resolves.toMatchObject({ rowCount: 0 });
      expect((await q('select id from companies')).rowCount).toBe(1);
      await expect(q('select create_quote((select id from companies limit 1))')).rejects.toThrow(/forbidden/);
    });
  });
  it('entitlement administrativ acordă acces complet proprietarului produsului, auditat prin tabel', async () => {
    const o = await makeOrg('ent' + uid());
    await pool.query("update subscriptions set status='expired', trial_ends_at=null where organization_id=$1", [o.orgId]);
    expect((await asUser(o.owner, (q) => q('select org_access_mode($1) m', [o.orgId]))).rows[0].m).toBe('read_only');
    await pool.query("insert into entitlements (organization_id,key,value,source) values ($1,'platform_full_access','true','admin')", [o.orgId]);
    expect((await asUser(o.owner, (q) => q('select org_access_mode($1) m', [o.orgId]))).rows[0].m).toBe('full');
    await asUser(o.owner, async (q) => { await expect(q("insert into entitlements (organization_id,key,source) values ($1,'platform_full_access','admin')", [o.orgId])).rejects.toThrow(/permission denied/); });
  });
});

describe('9. webhook-uri Stripe idempotente', () => {
  const ev = (o: string, id: string, status: string, plan: string, created: string) =>
    asService((q) => q('select apply_subscription_event($1,$2,$3,$4,$5,now()+interval \'30 days\',$6,$7,$8::timestamptz) as applied', [id, 'customer.subscription.updated', o, plan, status, 'cus_' + o, 'sub_' + o, created]));
  it('același eveniment de două ori nu dublează operația; evenimentele vechi nu suprascriu pe cele noi', async () => {
    const o = await makeOrg('wh' + uid());
    expect((await ev(o.orgId, 'evt_1', 'active', 'pro', '2026-01-02T00:00:00Z')).rows[0].applied).toBe(true);
    expect((await ev(o.orgId, 'evt_1', 'canceled', 'start', '2026-01-03T00:00:00Z')).rows[0].applied).toBe(false);
    expect(await sub(o.orgId)).toMatchObject({ plan_code: 'pro', status: 'active' });
    await ev(o.orgId, 'evt_0', 'past_due', 'start', '2026-01-01T00:00:00Z'); // mai vechi decât ultimul aplicat
    expect(await sub(o.orgId)).toMatchObject({ plan_code: 'pro', status: 'active' });
    expect((await pool.query("select count(*)::int n from billing_events where organization_id=$1", [o.orgId])).rows[0].n).toBe(2);
  });
  it('plata eșuată dă perioadă de grație, apoi read-only', async () => {
    const o = await makeOrg('pd' + uid());
    await ev(o.orgId, 'evt_pd', 'past_due', 'business', '2026-02-01T00:00:00Z');
    expect((await asUser(o.owner, (q) => q('select org_access_mode($1) m', [o.orgId]))).rows[0].m).toBe('grace');
    await pool.query("update subscriptions set grace_until = now() - interval '1 hour', current_period_end = now() - interval '9 days' where organization_id=$1", [o.orgId]);
    expect((await asUser(o.owner, (q) => q('select org_access_mode($1) m', [o.orgId]))).rows[0].m).toBe('read_only');
  });
  it('utilizatorii obișnuiți nu pot apela funcția de webhook sau scrie în subscriptions', async () => {
    const o = await makeOrg('sec' + uid());
    await asUser(o.owner, async (q) => {
      await expect(q("select apply_subscription_event('e','t',$1,'pro','active',now(),null,null,now())", [o.orgId])).rejects.toThrow(/permission denied/);
      await expect(q("update subscriptions set plan_code='pro' where organization_id=$1", [o.orgId])).rejects.toThrow(/permission denied/);
    });
  });
});

describe('panou platformă', () => {
  it('doar adminul de platformă vede organizațiile, iar accesul se auditează', async () => {
    const o = await makeOrg('pf' + uid()); const boss = await createUser('boss');
    await asUser(o.owner, async (q) => { await expect(q('select * from platform_overview()')).rejects.toThrow(/forbidden/); });
    await asService((q) => q('select grant_platform_admin($1,$2)', [boss.id, 'liviu@relavo.ro']));
    const rows = (await asUser(boss, (q) => q('select * from platform_overview()'), true)).rows;
    expect(rows.some((r) => r.organization_id === o.orgId)).toBe(true);
    expect((await pool.query("select count(*)::int n from audit_logs where action='platform.overview_viewed' and actor_id=$1", [boss.id])).rows[0].n).toBe(1);
  });
});
