import { afterAll, describe, expect, it } from 'vitest';
import { asAnon, asUser, commitAs, makeOrg, pipelineId, pool, stageId } from '../helpers/db';

afterAll(() => pool.end());
const uid = () => Math.random().toString(36).slice(2, 8);

async function setup() {
  const o = await makeOrg('flow' + uid(), { sales: 'sales', ops: 'operations' });
  const company = (await commitAs(o.owner, (q) => q('insert into companies (organization_id,name,owner_id,created_by) values ($1,$2,$3,$3) returning id', [o.orgId, 'Mobilier Prim', o.owner.id]))).rows[0].id as string;
  const mkOpp = async (title = 'Bucătărie', value: number | null = 1000000) => (await commitAs(o.owner, async (q) => q(
    'insert into opportunities (organization_id,title,company_id,pipeline_id,stage_id,value_minor,owner_id,created_by) values ($1,$2,$3,$4,$5,$6,$7,$7) returning id',
    [o.orgId, title, company, await pipelineId(o.orgId), await stageId(o.orgId, 'Cerere nouă'), value, o.owner.id]))).rows[0].id as string;
  return { ...o, company, mkOpp };
}

describe('3. conversia leadului', () => {
  it('creează persoană + companie + oportunitate legate, și este idempotentă', async () => {
    const s = await setup();
    const lead = (await commitAs(s.owner, (q) => q("insert into leads (organization_id,name,email,phone,company_name,source) values ($1,'Ion Popescu','ion@firma.ro','0721000111','Firma SRL','web') returning id", [s.orgId]))).rows[0].id;
    const opp1 = (await commitAs(s.owner, (q) => q('select convert_lead($1, 500000) as id', [lead]))).rows[0].id;
    const opp2 = (await commitAs(s.owner, (q) => q('select convert_lead($1) as id', [lead]))).rows[0].id;
    expect(opp2).toBe(opp1);
    const c = await pool.query(`select (select count(*) from companies where organization_id=$1 and name='Firma SRL') comp, (select count(*) from contacts where organization_id=$1 and last_name='Ion Popescu') cont,
      (select count(*) from contact_company_links where organization_id=$1) links, (select count(*) from opportunities where id=$2) opp, (select phone from (select value phone from contact_phones where organization_id=$1) x) phone`, [s.orgId, opp1]);
    expect(c.rows[0]).toMatchObject({ comp: '1', cont: '1', links: '1', opp: '1', phone: '0721000111' });
  });
  it('reutilizează compania și persoana existente (fără duplicare)', async () => {
    const s = await setup();
    const mk = async (email: string) => (await commitAs(s.owner, (q) => q("insert into leads (organization_id,name,email,company_name) values ($1,'Maria','maria@x.ro','Mobilier Prim') returning id", [s.orgId]))).rows[0].id;
    const l1 = await mk('a'); await commitAs(s.owner, (q) => q('select convert_lead($1)', [l1]));
    const l2 = await mk('b'); await commitAs(s.owner, (q) => q('select convert_lead($1)', [l2]));
    const r = await pool.query("select (select count(*) from companies where organization_id=$1 and lower(name)='mobilier prim') c, (select count(*) from contacts where organization_id=$1 and last_name='Maria') p", [s.orgId]);
    expect(r.rows[0]).toEqual({ c: '1', p: '1' });
  });
});

describe('pipeline și proiecte', () => {
  it('tranziția cere câmpurile obligatorii; pierdut cere motiv; UPDATE direct de etapă este refuzat', async () => {
    const s = await setup();
    const noValue = await s.mkOpp('Fără valoare', null);
    const offer = await stageId(s.orgId, 'Ofertă trimisă');
    await asUser(s.owner, async (q) => {
      await expect(q('select move_opportunity($1,$2)', [noValue, offer])).rejects.toThrow(/value_minor is required/);
      await expect(q('update opportunities set stage_id=$1 where id=$2', [offer, noValue])).rejects.toThrow(/use move_opportunity/);
      await expect(q('select move_opportunity($1,$2)', [noValue, await stageId(s.orgId, 'Pierdut')])).rejects.toThrow(/loss reason/);
    });
  });
  it('mutarea creează sarcina automată definită pe etapă', async () => {
    const s = await setup(); const opp = await s.mkOpp();
    const st = await stageId(s.orgId, 'Ofertă trimisă');
    await commitAs(s.owner, (q) => q('select move_opportunity($1,$2)', [opp, st]));
    const t = await pool.query("select title from tasks where entity_id=$1", [opp]);
    expect(t.rows.map((r) => r.title)).toEqual(['Revino la client pentru ofertă']);
  });
  it('6. oportunitatea câștigată generează proiectul o singură dată', async () => {
    const s = await setup(); const opp = await s.mkOpp(); const won = await stageId(s.orgId, 'Câștigat');
    await commitAs(s.owner, (q) => q('select move_opportunity($1,$2)', [opp, won]));
    await asUser(s.owner, async (q) => { await expect(q('select move_opportunity($1,$2)', [opp, won])).rejects.toThrow(/already closed/); });
    const p = await pool.query('select count(*)::int n from projects where opportunity_id=$1', [opp]);
    expect(p.rows[0].n).toBe(1);
    expect((await pool.query('select count(*)::int n from project_checklist_items where project_id=(select id from projects where opportunity_id=$1)', [opp])).rows[0].n).toBe(6);
    // idempotență la nivel de DB: a doua inserare pentru aceeași oportunitate este imposibilă
    await expect(pool.query('insert into projects (organization_id,name,opportunity_id) values ($1,$2,$3)', [s.orgId, 'dup', opp])).rejects.toThrow(/unique/);
  });
  it('proiectul nu intră în execuție cu checklist incomplet; excepția cere motiv și se înregistrează', async () => {
    const s = await setup(); const opp = await s.mkOpp();
    await commitAs(s.owner, async (q) => q('select move_opportunity($1,$2)', [opp, await stageId(s.orgId, 'Câștigat')]));
    const pid = (await pool.query('select id from projects where opportunity_id=$1', [opp])).rows[0].id;
    await asUser(s.owner, async (q) => { await expect(q("update projects set status='active' where id=$1", [pid])).rejects.toThrow(/checklist incomplete/); });
    const items = (await pool.query('select id from project_checklist_items where project_id=$1 and not done', [pid])).rows;
    await asUser(s.owner, async (q) => { await expect(q('select waive_checklist_item($1,$2)', [items[0].id, ' '])).rejects.toThrow(/reason is required/); });
    for (const it of items) await commitAs(s.owner, (q) => q('select waive_checklist_item($1,$2)', [it.id, 'Aprobat verbal de client']));
    await commitAs(s.owner, (q) => q("update projects set status='active' where id=$1", [pid]));
    expect((await pool.query('select status from projects where id=$1', [pid])).rows[0].status).toBe('active');
    expect((await pool.query('select count(*)::int n from project_checklist_items where project_id=$1 and waived_by is not null and waive_reason is not null', [pid])).rows[0].n).toBe(items.length);
  });
});

describe('7. promisiuni', () => {
  it('amânarea/anularea cer motiv, păstrează istoricul; statusul nu se schimbă direct', async () => {
    const s = await setup();
    const p = (await commitAs(s.owner, (q) => q("insert into promises (organization_id,direction,promised_by,promised_to,what,due_date,internal_owner_id) values ($1,'ours','Noi','Client','Trimit oferta joi', current_date - 2, $2) returning id", [s.orgId, s.owner.id]))).rows[0].id;
    await asUser(s.owner, async (q) => {
      await expect(q("update promises set status='fulfilled' where id=$1", [p])).rejects.toThrow(/use postpone/);
      await expect(q('select postpone_promise($1, current_date + 3, $2)', [p, ''])).rejects.toThrow(/reason is required/);
      await expect(q('select cancel_promise($1,$2)', [p, null])).rejects.toThrow(/reason is required/);
    });
    await commitAs(s.owner, (q) => q('select postpone_promise($1, current_date + 3, $2)', [p, 'Clientul a cerut mai mult timp']));
    const ev = await pool.query('select kind, reason from promise_events where promise_id=$1 order by at, id', [p]);
    expect(ev.rows.map((r) => r.kind)).toEqual(['created', 'postponed']);
    expect(ev.rows[1].reason).toBe('Clientul a cerut mai mult timp');
  });
  it('promisiunile întârziate apar în dashboard; cele îndeplinite nu', async () => {
    const s = await setup();
    const mk = async (what: string, offset: number) => (await commitAs(s.owner, (q) => q("insert into promises (organization_id,direction,promised_by,promised_to,what,due_date,internal_owner_id) values ($1,'ours','Noi','Client',$2, current_date + $3::int, $4) returning id", [s.orgId, what, offset, s.owner.id]))).rows[0].id;
    await mk('Întârziată', -3); const ok = await mk('Îndeplinită', -5); await mk('Peste o lună', 30);
    await commitAs(s.owner, (q) => q("select fulfil_promise($1,'Mail trimis')", [ok]));
    const d = (await asUser(s.owner, (q) => q('select today_dashboard($1) as d', [s.orgId]))).rows[0].d;
    expect(d.promises.map((p: { what: string; overdue: boolean }) => [p.what, p.overdue])).toEqual([['Întârziată', true]]);
  });
});

describe('4–5. oferte', () => {
  async function quoteWithItems(s: Awaited<ReturnType<typeof setup>>, opp?: string) {
    const qid = (await commitAs(s.owner, (q) => q('select create_quote($1,null,$2) as id', [s.company, opp ?? null]))).rows[0].id as string;
    const v1 = (await pool.query('select current_version_id v from quotes where id=$1', [qid])).rows[0].v as string;
    await commitAs(s.owner, async (q) => {
      await q("insert into quote_items (organization_id,version_id,description,qty,unit_price_minor,discount_bp,tax_bp) values ($1,$2,'Montaj',3,100000,1000,1900)", [s.orgId, v1]);
      await q("insert into quote_items (organization_id,version_id,description,qty,unit_price_minor,discount_bp,tax_bp) values ($1,$2,'Transport',1.5,3333,0,1900)", [s.orgId, v1]);
    });
    return { qid, v1 };
  }
  it('calculează exact totalurile (rotunjire deterministă) și numerotează pe organizație', async () => {
    const s = await setup(); const { v1 } = await quoteWithItems(s);
    const v = (await pool.query('select * from quote_versions where id=$1', [v1])).rows[0];
    // linia 1: 300000 - 30000 = 270000, TVA 51300 => 321300 ; linia 2: 5000 (4999.5 rotunjit în sus), TVA 950 => 5950
    expect([v.subtotal_minor, v.discount_minor, v.tax_minor, v.total_minor]).toEqual(['305000', '30000', '52250', '327250']);
    const q2 = (await commitAs(s.owner, (q) => q('select create_quote($1) as id', [s.company]))).rows[0].id;
    expect((await pool.query('select number from quotes where id=$1', [q2])).rows[0].number).toMatch(/^OF-\d{4}-0002$/);
  });
  it('versiunea trimisă este imutabilă; modificarea creează versiune nouă; acceptarea rămâne neatinsă', async () => {
    const s = await setup(); const opp = await s.mkOpp(); const { qid, v1 } = await quoteWithItems(s, opp);
    const token = (await commitAs(s.owner, (q) => q('select send_quote_version($1) as t', [v1]))).rows[0].t as string;
    await asUser(s.owner, async (q) => { await expect(q("update quote_items set qty=99 where version_id=$1", [v1])).rejects.toThrow(/not editable/); });
    await asUser(s.owner, async (q) => { await expect(q('delete from quote_items where version_id=$1', [v1])).rejects.toThrow(/not editable/); });
    await asUser(s.owner, async (q) => { await expect(q('update quote_versions set terms=$1 where id=$2', ['nou', v1])).rejects.toThrow(/immutable/); });
    // clientul vede oferta fără câmpuri interne și acceptă
    const view = (await asAnon((q) => q('select public_quote_view($1) as v', [token]))).rows[0].v;
    expect(view.status).toBe('sent'); expect(view.total_minor).toBe(327250);
    expect(JSON.stringify(view)).not.toMatch(/cost|margin|owner/);
    expect((await asAnon((q) => q('select public_quote_view($1) as v', ['token-gresit']))).rows[0].v).toBeNull();
    expect((await asAnon((q) => q('select public_quote_respond($1,$2,$3,$4) as r', [token, 'accept', 'Ana Ionescu', 'ana@client.ro']), true)).rows[0].r).toBe('accepted');
    // acceptat o singură dată
    await expect(asAnon((q) => q('select public_quote_respond($1,$2,$3,$4)', [token, 'accept', 'Ana Ionescu', 'ana@client.ro']))).rejects.toThrow(/not open/);
    // oportunitatea a devenit câștigată și proiectul există o singură dată
    expect((await pool.query('select status from opportunities where id=$1', [opp])).rows[0].status).toBe('won');
    expect((await pool.query('select quote_version_id from projects where opportunity_id=$1', [opp])).rows).toEqual([{ quote_version_id: v1 }]);
    const acc = (await pool.query('select decision, person_name, person_email, version_id from quote_acceptances where version_id=$1', [v1])).rows;
    expect(acc).toEqual([{ decision: 'accepted', person_name: 'Ana Ionescu', person_email: 'ana@client.ro', version_id: v1 }]);
    // schimbare ulterioară: versiune nouă, cu cerere de modificare; v1 rămâne acceptată
    const v2 = (await commitAs(s.owner, (q) => q('select new_quote_version($1) as v', [qid]))).rows[0].v as string;
    await commitAs(s.owner, async (q) => {
      await q("update quote_items set unit_price_minor=unit_price_minor+28333 where version_id=$1 and description='Montaj'", [v2]);
      await q("insert into change_requests (organization_id,quote_id,reason,delta_minor,delta_days,proposed_version_id) values ($1,$2,'Schimbare material',85000,3,$3)", [s.orgId, qid, v2]);
    });
    const t2 = (await commitAs(s.owner, (q) => q('select send_quote_version($1) as t', [v2]))).rows[0].t as string;
    const states = (await pool.query('select version_no,status,total_minor from quote_versions where quote_id=$1 order by version_no', [qid])).rows;
    expect(states.map((x) => [x.version_no, x.status])).toEqual([[1, 'accepted'], [2, 'sent']]);
    expect(states[0].total_minor).toBe('327250');
    expect((await pool.query('select accepted_version_id from quotes where id=$1', [qid])).rows[0].accepted_version_id).toBe(v1);
    // clientul aprobă modificarea -> cererea devine aprobată, acceptarea veche rămâne în istoric
    await asAnon((q) => q('select public_quote_respond($1,$2,$3,$4)', [t2, 'accept', 'Ana Ionescu', 'ana@client.ro']), true);
    expect((await pool.query('select status, approved_by from change_requests where proposed_version_id=$1', [v2])).rows[0].status).toBe('approved');
    expect((await pool.query('select count(*)::int n from quote_acceptances where version_id=$1', [v1])).rows[0].n).toBe(1);
    expect((await pool.query('select count(*)::int n from projects where opportunity_id=$1', [opp])).rows[0].n).toBe(1);
    await expect(pool.query("update quote_acceptances set person_name='x'")).rejects.toThrow(/immutable/);
  });
  it('trimiterea unei versiuni noi marchează versiunea trimisă anterior ca înlocuită și revocă linkul vechi', async () => {
    const s = await setup(); const { qid, v1 } = await quoteWithItems(s);
    const t1 = (await commitAs(s.owner, (q) => q('select send_quote_version($1) as t', [v1]))).rows[0].t as string;
    const v2 = (await commitAs(s.owner, (q) => q('select new_quote_version($1) as v', [qid]))).rows[0].v;
    await commitAs(s.owner, (q) => q('select send_quote_version($1)', [v2]));
    expect((await pool.query('select status from quote_versions where id=$1', [v1])).rows[0].status).toBe('superseded');
    expect((await asAnon((q) => q('select public_quote_view($1) as v', [t1]))).rows[0].v).toBeNull();
  });
  it('oferta expirată nu mai poate fi acceptată', async () => {
    const s = await setup(); const { v1 } = await quoteWithItems(s);
    const t = (await commitAs(s.owner, (q) => q('select send_quote_version($1) as t', [v1]))).rows[0].t as string;
    await pool.query("update quote_versions set valid_until = current_date - 1 where id=$1", [v1]).catch(() => {});
    // valid_until este imutabil după trimitere, chiar și pentru superuser -> simulăm expirarea prin trigger dezactivat în test
    await pool.query('alter table quote_versions disable trigger quote_versions_guard');
    await pool.query("update quote_versions set valid_until = current_date - 1 where id=$1", [v1]);
    await pool.query('alter table quote_versions enable trigger quote_versions_guard');
    expect((await asAnon((q) => q('select public_quote_view($1) as v', [t]))).rows[0].v.status).toBe('expired');
    expect((await asAnon((q) => q('select public_quote_respond($1,$2,$3,$4) as r', [t, 'accept', 'Ana', 'ana@client.ro'], ), true)).rows[0].r).toBe('expired');
  });
  it('sales nu poate modifica oferta altcuiva, dar o vede (vizibilitate)', async () => {
    const s = await setup(); const { qid, v1 } = await quoteWithItems(s);
    await asUser(s.users.sales!, async (q) => {
      expect((await q('select id from quotes where id=$1', [qid])).rowCount).toBe(1);
      await expect(q('select send_quote_version($1)', [v1])).rejects.toThrow(/forbidden/);
      await expect(q('insert into quote_items (organization_id,version_id,description,qty,unit_price_minor) values ($1,$2,$3,1,1)', [s.orgId, v1, 'x'])).rejects.toThrow(/row-level security/);
    });
  });
});

describe('facturi și încasări (manual)', () => {
  it('nu amestecă monedele; plata respectă moneda facturii; restanțele apar în dashboard', async () => {
    const s = await setup();
    const inv = async (num: string, cur: string, total: number, due: string) => (await commitAs(s.owner, (q) => q('insert into external_invoices (organization_id,company_id,number,currency,total_minor,due_date) values ($1,$2,$3,$4,$5,$6::date) returning id', [s.orgId, s.company, num, cur, total, due]))).rows[0].id as string;
    const ron = await inv('F1', 'RON', 100000, '2020-01-01'); await inv('F2', 'EUR', 50000, '2020-01-01');
    await asUser(s.owner, async (q) => { await expect(q("insert into payments (organization_id,invoice_id,amount_minor,currency) values ($1,$2,100,'EUR')", [s.orgId, ron])).rejects.toThrow(/currency must match/); });
    await commitAs(s.owner, (q) => q("insert into payments (organization_id,invoice_id,amount_minor,currency) values ($1,$2,40000,'RON')", [s.orgId, ron]));
    const d = (await asUser(s.owner, (q) => q('select today_dashboard($1) as d', [s.orgId]))).rows[0].d;
    const byCur = Object.fromEntries(d.kpi.overdue.map((x: { currency: string; amount_minor: string }) => [x.currency, Number(x.amount_minor)]));
    expect(byCur).toEqual({ RON: 60000, EUR: 50000 });
    expect(d.kpi.collected_30d).toEqual([{ currency: 'RON', amount_minor: 40000 }]);
    expect(d.kpi.invoiced_30d.length).toBe(2);
  });
  it('dashboard: cereri fără responsabil și oportunități fără pas următor', async () => {
    const s = await setup(); await s.mkOpp('Fără pas');
    await commitAs(s.owner, (q) => q("insert into leads (organization_id,name,source) values ($1,'Nou','web')", [s.orgId]));
    const d = (await asUser(s.owner, (q) => q('select today_dashboard($1) as d', [s.orgId]))).rows[0].d;
    expect(d.unassigned_leads.length).toBe(1); expect(d.opps_no_next_step.map((o: { title: string }) => o.title)).toEqual(['Fără pas']);
    expect(d.kpi.pipeline_estimated).toEqual([{ currency: 'RON', amount_minor: 1000000 }]);
  });
  it('dashboard-ul respectă RLS: un utilizator din altă firmă nu primește date', async () => {
    const s = await setup(); await s.mkOpp('Secret'); const other = await makeOrg('other' + uid());
    const d = (await asUser(other.owner, (q) => q('select today_dashboard($1) as d', [s.orgId]))).rows[0].d;
    expect(d.opps_no_next_step).toEqual([]); expect(d.kpi.pipeline_estimated).toEqual([]);
  });
});
