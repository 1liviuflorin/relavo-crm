import { afterAll, describe, expect, it } from 'vitest';
import { loadFile } from '@/server/storage';
import { asUser, commitAs, createUser, makeOrg, pool, type TestUser } from '../helpers/db';

afterAll(() => pool.end());
const uid = () => Math.random().toString(36).slice(2, 8);

describe('organizație demo', () => {
  let owner: TestUser, org: string;
  it('se creează cu date realiste, doar o dată pe utilizator', async () => {
    owner = await createUser('demo'); org = (await commitAs(owner, (q) => q('select create_demo_organization() as id'))).rows[0].id;
    const c = (await pool.query(`select (select count(*)::int from companies where organization_id=$1) co, (select count(*)::int from opportunities where organization_id=$1) op, (select count(*)::int from quotes where organization_id=$1) qu,
      (select count(*)::int from external_invoices where organization_id=$1) inv, (select count(*)::int from payments where organization_id=$1) pay, (select count(*)::int from projects where organization_id=$1) pr, (select is_demo from organizations where id=$1) demo`, [org])).rows[0];
    expect(c.demo).toBe(true); expect(c.co).toBe(24); expect(c.op).toBe(72); expect(c.qu).toBeGreaterThan(30); expect(c.inv).toBeGreaterThan(10); expect(c.pay).toBeGreaterThan(5); expect(c.pr).toBeGreaterThan(5);
    await asUser(owner, async (q) => { await expect(q('select create_demo_organization()')).rejects.toThrow(/demo_exists/); });
  });
  it('datele demo nu apar în organizația reală a aceluiași utilizator și nici la alți utilizatori', async () => {
    const real = (await commitAs(owner, (q) => q('select create_organization($1) as id', ['Firma reală']))).rows[0].id;
    await asUser(owner, async (q) => {
      expect((await q('select count(*)::int n from companies where organization_id=$1', [real])).rows[0].n).toBe(0);
      expect((await q('select dashboard_charts($1) as c', [real])).rows[0].c.won.every((x: number) => x === 0)).toBe(true);
    });
    const other = await makeOrg('o' + uid());
    await asUser(other.owner, async (q) => { expect((await q('select count(*)::int n from companies')).rows[0].n).toBe(0); expect((await q('select dashboard_charts($1) as c', [org])).rows[0].c).toBeNull(); });
  });
  it('rămâne cu acces complet chiar dacă abonamentul ar fi expirat; datele pentru grafice au forma așteptată', async () => {
    await pool.query("update subscriptions set status='expired', trial_ends_at=null where organization_id=$1", [org]);
    await asUser(owner, async (q) => {
      expect((await q('select org_access_mode($1) m', [org])).rows[0].m).toBe('full');
      const c = (await q('select dashboard_charts($1) as c', [org])).rows[0].c;
      for (const k of ['months', 'won', 'invoiced', 'collected', 'new_leads', 'new_opps']) expect(c[k]).toHaveLength(6);
      expect(c.funnel).toHaveLength(5); expect(c.currency).toBe('RON'); expect(Number(c.win_rate)).toBeGreaterThan(20); expect(Number(c.win_rate)).toBeLessThan(80);
      expect(c.won.reduce((a: number, b: number) => a + b, 0)).toBeGreaterThan(0); expect(c.last30).toHaveProperty('won_prev'); expect(c.sources.length).toBeGreaterThan(2);
    });
  });
  it('facturile în EUR nu se adună cu RON în grafice', async () => {
    await asUser(owner, async (q) => {
      const c = (await q('select dashboard_charts($1) as c', [org])).rows[0].c; const ron = (await q("select coalesce(sum(total_minor),0)::bigint s from external_invoices where organization_id=$1 and currency='RON'", [org])).rows[0].s;
      expect(c.invoiced.reduce((a: number, b: number) => a + b, 0)).toBeLessThanOrEqual(Number(ron));
      expect((await q("select count(*)::int n from external_invoices where organization_id=$1 and currency='EUR'", [org])).rows[0].n).toBeGreaterThan(0);
    });
  });
});

describe('fuziune duplicate', () => {
  async function setup() {
    const o = await makeOrg('mg' + uid(), { sales: 'sales', mgr: 'manager' });
    const mk = async (name: string, cui: string | null) => (await commitAs(o.owner, (q) => q('insert into companies (organization_id,name,cui,created_by,owner_id) values ($1,$2,$3,$4,$4) returning id', [o.orgId, name, cui, o.owner.id]))).rows[0].id as string;
    const keep = await mk('Acme SRL', null), drop = await mk('ACME srl', '12345678');
    const ct = (await commitAs(o.owner, (q) => q('insert into contacts (organization_id,last_name,created_by,owner_id) values ($1,$2,$3,$3) returning id', [o.orgId, 'Popescu', o.owner.id]))).rows[0].id;
    await commitAs(o.owner, async (q) => {
      await q('insert into contact_company_links (organization_id,contact_id,company_id) values ($1,$2,$3)', [o.orgId, ct, drop]);
      await q('insert into external_invoices (organization_id,company_id,number,currency,total_minor,due_date,created_by) values ($1,$2,$3,$4,$5,current_date,$6)', [o.orgId, drop, 'F1', 'RON', 1000, o.owner.id]);
      await q("insert into tasks (organization_id,title,entity_type,entity_id,created_by) values ($1,'Notă','company',$2,$3)", [o.orgId, drop, o.owner.id]);
    });
    return { ...o, keep, drop };
  }
  it('previzualizarea numără ce se mută; fuziunea păstrează relațiile și istoricul, arhivează duplicatul și auditează', async () => {
    const s = await setup();
    const pv = (await asUser(s.owner, (q) => q('select merge_preview($1,$2) as p', [s.keep, s.drop]))).rows[0].p;
    expect(pv.moves).toMatchObject({ contacts: 1, invoices: 1, tasks_notes: 1, opportunities: 0 });
    await commitAs(s.owner, (q) => q('select merge_companies($1,$2)', [s.keep, s.drop]));
    const r = await pool.query(`select (select count(*)::int from contact_company_links where company_id=$1) links, (select count(*)::int from external_invoices where company_id=$1) inv, (select count(*)::int from tasks where entity_id=$1) tasks,
      (select cui from companies where id=$1) keep_cui, (select deleted_at is not null from companies where id=$2) dropped, (select status from companies where id=$2) dstatus, (select count(*)::int from audit_logs where action='company.merged' and entity_id=$1) aud`, [s.keep, s.drop]);
    expect(r.rows[0]).toEqual({ links: 1, inv: 1, tasks: 1, keep_cui: '12345678', dropped: true, dstatus: 'merged', aud: 1 });
  });
  it('doar rolurile cu drept „org" pe companii pot fuziona (sales/viewer: refuzat); nu între organizații', async () => {
    const s = await setup();
    await asUser(s.users.sales!, async (q) => { await expect(q('select merge_companies($1,$2)', [s.keep, s.drop])).rejects.toThrow(/forbidden/); });
    await commitAs(s.users.mgr!, (q) => q('select merge_preview($1,$2)', [s.keep, s.drop]));
    const other = await makeOrg('mgx' + uid()); const foreign = (await commitAs(other.owner, (q) => q('insert into companies (organization_id,name,created_by) values ($1,$2,$3) returning id', [other.orgId, 'Alt', other.owner.id]))).rows[0].id;
    await asUser(s.owner, async (q) => { await expect(q('select merge_companies($1,$2)', [s.keep, foreign])).rejects.toThrow(/invalid merge/); await expect(q('select merge_companies($1,$1)', [s.keep])).rejects.toThrow(/invalid merge/); });
  });
});

describe('etichete, vizualizări, fișiere', () => {
  it('etichetele sunt izolate pe organizație (FK compus) și respectă permisiunile', async () => {
    const a = await makeOrg('ta' + uid(), { viewer: 'viewer' }); const b = await makeOrg('tb' + uid());
    const tagB = (await commitAs(b.owner, (q) => q('insert into tags (organization_id,name,created_by) values ($1,$2,$3) returning id', [b.orgId, 'VIP', b.owner.id]))).rows[0].id;
    const comp = (await commitAs(a.owner, (q) => q('insert into companies (organization_id,name,created_by) values ($1,$2,$3) returning id', [a.orgId, 'C', a.owner.id]))).rows[0].id;
    await expect(pool.query("insert into taggings (organization_id,tag_id,entity_type,entity_id) values ($1,$2,'company',$3)", [a.orgId, tagB, comp])).rejects.toThrow(/foreign key/);
    await asUser(a.users.viewer!, async (q) => { await expect(q('insert into tags (organization_id,name,created_by) values ($1,$2,$3)', [a.orgId, 'X', a.users.viewer!.id])).rejects.toThrow(/row-level security/); });
    await asUser(a.owner, async (q) => { expect((await q('select count(*)::int n from tags')).rows[0].n).toBe(0); });
  });
  it('vizualizările salvate sunt private pe utilizator', async () => {
    const o = await makeOrg('sv' + uid(), { m: 'manager' });
    await commitAs(o.owner, (q) => q("insert into saved_views (organization_id,module,name,query) values ($1,'clients','Doar VIP','tag=VIP')", [o.orgId]));
    await asUser(o.users.m!, async (q) => { expect((await q('select count(*)::int n from saved_views')).rows[0].n).toBe(0); });
    await asUser(o.owner, async (q) => { expect((await q('select count(*)::int n from saved_views')).rows[0].n).toBe(1); });
    const x = await makeOrg('sx' + uid()); await asUser(x.owner, async (q) => { await expect(q("insert into saved_views (organization_id,module,name) values ($1,'clients','Intrus')", [o.orgId])).rejects.toThrow(/row-level security/); });
  });
  it('fișiere: coloanele nu se pot modifica direct; ștergerea logică doar prin funcție și doar cu drept', async () => {
    const o = await makeOrg('fl' + uid(), { viewer: 'viewer', sales: 'sales' });
    const f = (await commitAs(o.owner, (q) => q('insert into files (organization_id,bucket_path,entity_type,entity_id,size_bytes,mime,file_name,uploaded_by) values ($1,$2,$3,$4,10,$5,$6,$7) returning id', [o.orgId, `${o.orgId}/abc`, 'company', crypto.randomUUID(), 'application/pdf', 'contract.pdf', o.owner.id]))).rows[0].id;
    await asUser(o.owner, async (q) => { await expect(q("update files set mime='text/html' where id=$1", [f])).rejects.toThrow(/permission denied/); await expect(q('update files set deleted_at=now() where id=$1', [f])).rejects.toThrow(/permission denied/); });
    await asUser(o.users.viewer!, async (q) => { expect((await q('select delete_file($1) as ok', [f])).rows[0].ok).toBe(false); });
    await asUser(o.users.sales!, async (q) => { expect((await q('select delete_file($1) as ok', [f])).rows[0].ok).toBe(false); });
    await commitAs(o.owner, async (q) => { expect((await q('select delete_file($1) as ok', [f])).rows[0].ok).toBe(true); });
    await asUser(o.owner, async (q) => { expect((await q('select count(*)::int n from files')).rows[0].n).toBe(0); });
    expect((await pool.query("select count(*)::int n from audit_logs where action='file.deleted' and entity_id=$1", [f])).rows[0].n).toBe(1);
  });
  it('arhivarea în masă a clienților: doar cu drept de ștergere; auditată', async () => {
    const o = await makeOrg('ar' + uid(), { sales: 'sales' });
    const ids = [] as string[]; for (const n of ['A', 'B']) ids.push((await commitAs(o.owner, (q) => q('insert into companies (organization_id,name,created_by,owner_id) values ($1,$2,$3,$3) returning id', [o.orgId, n, o.owner.id]))).rows[0].id);
    await asUser(o.users.sales!, async (q) => { expect((await q('select archive_companies($1::uuid[]) as n', [ids])).rows[0].n).toBe(0); });
    await commitAs(o.owner, async (q) => { expect((await q('select archive_companies($1::uuid[]) as n', [ids])).rows[0].n).toBe(2); });
    await asUser(o.owner, async (q) => { expect((await q('select count(*)::int n from companies')).rows[0].n).toBe(0); });
    expect((await pool.query("select count(*)::int n from audit_logs where action='company.archived' and organization_id=$1", [o.orgId])).rows[0].n).toBe(2);
  });
  it('stocarea locală refuză căi cu traversare de directoare', async () => {
    await expect(loadFile('../../etc/passwd')).rejects.toThrow(/invalid path/); await expect(loadFile(`${crypto.randomUUID()}/../x`)).rejects.toThrow(/invalid path/); await expect(loadFile('a/b')).rejects.toThrow(/invalid path/);
  });
});
