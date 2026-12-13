import { afterAll, describe, expect, it } from 'vitest';
import { randomInt } from 'node:crypto';
import { AuthError, confirmTotp, beginTotpSetup, getSession, listSessions, login, logout, register, requestPasswordReset, resetPassword, verifyEmail } from '@/server/auth';
import { pool as appPool, withUser } from '@/server/db';
import { autoMap, runImport } from '@/server/import';
import { parseCsv } from '@/lib/csv';
import { lineTotals } from '@/lib/money';
import { totp } from '@/lib/totp';
import { asUser, commitAs, createUser, makeOrg, pool } from '../helpers/db';

afterAll(async () => { await appPool.end(); await pool.end(); });
const uid = () => Math.random().toString(36).slice(2, 8);
const mailToken = async (email: string, re: RegExp) => {
  const r = await pool.query('select body from email_outbox where to_email=$1 order by created_at desc limit 1', [email]);
  return (r.rows[0].body as string).match(re)![1]!;
};

describe('autentificare', () => {
  it('înregistrare → verificare email → login → sesiune → logout', async () => {
    const email = `u${uid()}@test.ro`;
    await register({ email, password: 'parola-sigura-1', name: 'Ana Test' });
    await expect(login(email, 'parola-sigura-1')).rejects.toMatchObject({ code: 'unverified' });
    await verifyEmail(await mailToken(email, /token=(\w+)/));
    const { token, user } = await login(email, 'parola-sigura-1', { userAgent: 'vitest' });
    expect(user.email).toBe(email);
    expect((await getSession(token))?.id).toBe(user.id);
    expect((await listSessions(user.id)).length).toBe(1);
    await logout(token);
    expect(await getSession(token)).toBeNull();
    expect(await getSession(undefined)).toBeNull();
  });
  it('link-ul de verificare este de unică folosință', async () => {
    const email = `u${uid()}@test.ro`; await register({ email, password: 'parola-sigura-1', name: 'Ana' });
    const t = await mailToken(email, /token=(\w+)/); await verifyEmail(t);
    await expect(verifyEmail(t)).rejects.toBeInstanceOf(AuthError);
  });
  it('parolă prea scurtă este respinsă; înregistrarea nu divulgă conturi existente', async () => {
    await expect(register({ email: 'x@test.ro', password: 'scurta', name: 'X Y' })).rejects.toThrow();
    const email = `u${uid()}@test.ro`; await register({ email, password: 'parola-sigura-1', name: 'Ana' });
    await expect(register({ email, password: 'alta-parola-123', name: 'Intrus' })).resolves.toBeUndefined();
    expect((await pool.query('select count(*)::int n from auth.users where email=$1', [email])).rows[0].n).toBe(1);
  });
  it('blochează după 5 încercări eșuate; mesaj identic pentru cont inexistent', async () => {
    const email = `u${uid()}@test.ro`; await register({ email, password: 'parola-sigura-1', name: 'Ana' });
    await verifyEmail(await mailToken(email, /token=(\w+)/));
    for (let i = 0; i < 5; i++) await expect(login(email, 'gresita-gresita')).rejects.toMatchObject({ code: 'invalid_credentials' });
    await expect(login(email, 'parola-sigura-1')).rejects.toMatchObject({ code: 'locked' });
    await expect(login(`nu-exista-${uid()}@test.ro`, 'oricare-parola')).rejects.toMatchObject({ code: 'invalid_credentials', message: 'Email sau parolă incorecte' });
  });
  it('resetarea parolei invalidează toate sesiunile și link-ul', async () => {
    const email = `u${uid()}@test.ro`; await register({ email, password: 'parola-sigura-1', name: 'Ana' });
    await verifyEmail(await mailToken(email, /token=(\w+)/));
    const { token } = await login(email, 'parola-sigura-1');
    await requestPasswordReset(email); await requestPasswordReset(`nu-${uid()}@test.ro`);
    const rt = await mailToken(email, /token=(\w+)/);
    await resetPassword(rt, 'noua-parola-lunga-9');
    expect(await getSession(token)).toBeNull();
    await expect(resetPassword(rt, 'alta-parola-lunga-9')).rejects.toBeInstanceOf(AuthError);
    await expect(login(email, 'parola-sigura-1')).rejects.toMatchObject({ code: 'invalid_credentials' });
    await expect(login(email, 'noua-parola-lunga-9')).resolves.toHaveProperty('token');
  });
  it('2FA: după activare, login-ul cere codul TOTP corect', async () => {
    const email = `u${uid()}@test.ro`; await register({ email, password: 'parola-sigura-1', name: 'Ana' });
    await verifyEmail(await mailToken(email, /token=(\w+)/));
    const { user } = await login(email, 'parola-sigura-1');
    const { secret } = await beginTotpSetup(user.id, email);
    await expect(confirmTotp(user.id, '000000')).rejects.toMatchObject({ code: 'totp_invalid' });
    await confirmTotp(user.id, totp(secret));
    await expect(login(email, 'parola-sigura-1')).rejects.toMatchObject({ code: 'totp_required' });
    await expect(login(email, 'parola-sigura-1', { totp: '123456' })).rejects.toMatchObject({ code: 'totp_invalid' });
    await expect(login(email, 'parola-sigura-1', { totp: totp(secret) })).resolves.toHaveProperty('token');
  });
});

describe('8. import', () => {
  const csv = 'Denumire;CUI;Website\n"Ștefan & Fiii SRL";RO 12345678;ex.ro\nAcme SRL;;\n"";;\nAcme srl;;\nDuplicat CUI;12345678;\nCUI prost;ABC;\n';
  it('raportează erori pe rând, duplicate (și în același fișier) și păstrează diacriticele', async () => {
    const o = await makeOrg('imp' + uid());
    const rows = parseCsv(csv);
    const rep = await withUser(o.owner, (tx) => runImport(tx, { orgId: o.orgId, entity: 'companies', rows, mapping: autoMap(rows[0]!, 'companies'), strategy: 'skip', fileName: 'c.csv' }));
    expect(rep).toMatchObject({ total: 6, created: 2, skipped: 3, failed: 1 });
    expect(rep.rows.map((r) => [r.row, r.result])).toEqual([[2, 'created'], [3, 'created'], [4, 'skipped'], [5, 'skipped'], [6, 'skipped'], [7, 'failed']]);
    expect(rep.rows[5]!.errors?.[0]).toMatch(/CUI invalid/); expect(rep.rows[2]!.errors?.[0]).toBe('Rând gol');
    expect((await pool.query("select name, cui from companies where organization_id=$1 order by name", [o.orgId])).rows).toEqual([{ name: 'Acme SRL', cui: null }, { name: 'Ștefan & Fiii SRL', cui: '12345678' }]);
    expect((await pool.query('select count(*)::int n from import_rows where import_id=$1', [rep.importId])).rows[0].n).toBe(6);
  });
  it('strategia „update" actualizează; fișierul cu coloană obligatorie lipsă este refuzat', async () => {
    const o = await makeOrg('imp2' + uid());
    const rows = parseCsv('Denumire,CUI,Website\nAcme,111111,a.ro\n'); const m = autoMap(rows[0]!, 'companies');
    await withUser(o.owner, (tx) => runImport(tx, { orgId: o.orgId, entity: 'companies', rows, mapping: m, strategy: 'skip' }));
    const rows2 = parseCsv('Denumire,CUI,Website\nAcme Nou,111111,b.ro\n');
    const rep = await withUser(o.owner, (tx) => runImport(tx, { orgId: o.orgId, entity: 'companies', rows: rows2, mapping: m, strategy: 'update' }));
    expect(rep.updated).toBe(1);
    expect((await pool.query('select name, website from companies where organization_id=$1', [o.orgId])).rows).toEqual([{ name: 'Acme Nou', website: 'b.ro' }]);
    await expect(withUser(o.owner, (tx) => runImport(tx, { orgId: o.orgId, entity: 'companies', rows: [['x']], mapping: { name: null }, strategy: 'skip' }))).rejects.toThrow(/obligatorie/);
  });
  it('contacte: telefonul rămâne text (zero inițial), email dedupe, legătură la companie', async () => {
    const o = await makeOrg('imp3' + uid());
    await commitAs(o.owner, (q) => q("insert into companies (organization_id,name,created_by) values ($1,'Acme SRL',$2)", [o.orgId, o.owner.id]));
    const rows = parseCsv('Nume,Prenume,Email,Telefon,Companie\nPopescu,Ion,ion@acme.ro,0721 000 111,Acme SRL\nPopescu,Ion,ION@acme.ro,0721000111,Acme SRL\nFără email,,nu-e-email,07,\n');
    const rep = await withUser(o.owner, (tx) => runImport(tx, { orgId: o.orgId, entity: 'contacts', rows, mapping: autoMap(rows[0]!, 'contacts'), strategy: 'skip' }));
    expect(rep).toMatchObject({ created: 1, skipped: 1, failed: 1 });
    expect((await pool.query('select value from contact_phones where organization_id=$1', [o.orgId])).rows).toEqual([{ value: '0721 000 111' }]);
    expect((await pool.query('select count(*)::int n from contact_company_links where organization_id=$1', [o.orgId])).rows[0].n).toBe(1);
  });
  it('un viewer nu poate importa (rânduri eșuate cu mesaj clar, fără date create)', async () => {
    const o = await makeOrg('imp4' + uid(), { v: 'viewer' });
    const rows = parseCsv('Denumire\nAcme\n');
    await expect(withUser(o.users.v!, (tx) => runImport(tx, { orgId: o.orgId, entity: 'companies', rows, mapping: { name: 0 }, strategy: 'skip' }))).rejects.toThrow();
    expect((await pool.query('select count(*)::int n from companies where organization_id=$1', [o.orgId])).rows[0].n).toBe(0);
  });
});

describe('paritate calcule TypeScript ↔ PostgreSQL', () => {
  it('300 linii aleatoare dau exact aceleași sume', async () => {
    const o = await makeOrg('par' + uid());
    const company = (await commitAs(o.owner, (q) => q("insert into companies (organization_id,name,created_by) values ($1,'C',$2) returning id", [o.orgId, o.owner.id]))).rows[0].id;
    const qid = (await commitAs(o.owner, (q) => q('select create_quote($1) as id', [company]))).rows[0].id;
    const v = (await pool.query('select current_version_id v from quotes where id=$1', [qid])).rows[0].v;
    const lines = Array.from({ length: 300 }, () => ({ qty: `${randomInt(1, 500)}.${String(randomInt(0, 1000)).padStart(3, '0')}`.replace(/\.000$/, ''), unit: BigInt(randomInt(0, 2_000_000)), disc: randomInt(0, 10001), tax: [0, 500, 900, 1900][randomInt(0, 4)]! }));
    await commitAs(o.owner, async (q) => { for (const [i, l] of lines.entries()) await q('insert into quote_items (organization_id,version_id,position,description,qty,unit_price_minor,discount_bp,tax_bp) values ($1,$2,$3,$4,$5,$6,$7,$8)', [o.orgId, v, i, `l${i}`, l.qty, l.unit.toString(), l.disc, l.tax]); });
    const db = (await pool.query('select position, line_gross_minor g, line_discount_minor d, line_tax_minor t, line_total_minor tot from quote_items where version_id=$1 order by position', [v])).rows;
    lines.forEach((l, i) => {
      const t = lineTotals({ qty: l.qty, unitPriceMinor: l.unit, discountBp: l.disc, taxBp: l.tax });
      expect([db[i].g, db[i].d, db[i].t, db[i].tot].map(String)).toEqual([t.grossMinor, t.discountMinor, t.taxMinor, t.totalMinor].map(String));
    });
  });
});
