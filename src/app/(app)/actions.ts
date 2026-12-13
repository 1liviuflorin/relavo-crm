'use server';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { withService, withUser } from '@/server/db';
import { requireOrg, requireUser, ORG_COOKIE, cookieOpts } from '@/server/session';
import { opt, run, str } from '@/server/actions-util';
import { parseMoneyToMinor } from '@/lib/money';
import { autoMap, FIELDS, runImport, type Entity, type Strategy } from '@/server/import';
import { parseCsv } from '@/lib/csv';

/** Redirecționare înapoi doar către căi relative din aplicație (fără open redirect). */
const safeBack = (f: FormData, fallback: string) => { const b = str(f, 'back'); return /^\/[^/\\]/.test(b) ? b : fallback; };
const money = (f: FormData, k: string) => (str(f, k) ? Number(parseMoneyToMinor(str(f, k))) : null);

export async function createOrgAction(f: FormData) {
  const user = await requireUser(); let id = '';
  await run('/onboarding', async () => { id = (await withUser(user, (tx) => tx.query('select create_organization($1,$2) as id', [str(f, 'name'), opt(f, 'industry')]))).rows[0].id; (await cookies()).set(ORG_COOKIE, id, cookieOpts(60 * 60 * 24 * 365)); }, [], () => '/today');
}
export async function createDemoOrgAction() {
  const user = await requireUser(); let id = '';
  await run('/onboarding', async () => { id = (await withUser(user, (tx) => tx.query('select create_demo_organization() as id'))).rows[0].id; (await cookies()).set(ORG_COOKIE, id, cookieOpts(60 * 60 * 24 * 365)); }, [], () => `/today?ok=${encodeURIComponent('Organizația demo a fost creată. Toate datele sunt fictive și separate de firma ta reală.')}`);
}
export async function saveOrgProfileAction(f: FormData) {
  const c = await requireOrg();
  await run('/settings', () => withUser(c.user, (tx) => tx.query('update organizations set legal_name=$2, cui=$3, reg_com=$4, address=$5, currency=$6, timezone=$7 where id=$1', [c.orgId, opt(f, 'legal_name'), opt(f, 'cui'), opt(f, 'reg_com'), opt(f, 'address'), str(f, 'currency') || 'RON', str(f, 'timezone') || 'Europe/Bucharest'])).then(() => 'Profil salvat'));
}

// ---- clienți
export async function createCompanyAction(f: FormData) {
  const c = await requireOrg();
  await run('/clients', () => withUser(c.user, (tx) => tx.query('insert into companies (organization_id,name,cui,website,source,owner_id,created_by) values ($1,$2,$3,$4,$5,auth.uid(),auth.uid())', [c.orgId, str(f, 'name'), opt(f, 'cui'), opt(f, 'website'), opt(f, 'source')])).then(() => 'Client adăugat'));
}
export async function createContactAction(f: FormData) {
  const c = await requireOrg(); const company = str(f, 'company_id');
  await run(`/clients/${company}`, () => withUser(c.user, async (tx) => {
    const id = (await tx.query('insert into contacts (organization_id,last_name,first_name,position,owner_id,created_by) values ($1,$2,$3,$4,auth.uid(),auth.uid()) returning id', [c.orgId, str(f, 'last_name'), opt(f, 'first_name'), opt(f, 'position')])).rows[0].id;
    if (opt(f, 'email')) await tx.query('insert into contact_emails (organization_id,contact_id,value,is_primary) values ($1,$2,lower($3),true)', [c.orgId, id, str(f, 'email')]);
    if (opt(f, 'phone')) await tx.query('insert into contact_phones (organization_id,contact_id,value,is_primary) values ($1,$2,$3,true)', [c.orgId, id, str(f, 'phone')]);
    await tx.query('insert into contact_company_links (organization_id,contact_id,company_id,is_primary) values ($1,$2,$3,true)', [c.orgId, id, company]);
    return 'Persoană adăugată';
  }));
}
export async function addNoteAction(f: FormData) { // notă internă ca sarcină finalizată? păstrăm simplu: sarcină-notă
  const c = await requireOrg(); const back = str(f, 'back');
  await run(back, () => withUser(c.user, (tx) => tx.query("insert into tasks (organization_id,title,description,assignee_id,status,entity_type,entity_id,created_by,completed_at) values ($1,$2,$3,auth.uid(),'done',$4,$5,auth.uid(),now())", [c.orgId, 'Notă: ' + str(f, 'note').slice(0, 60), str(f, 'note'), str(f, 'entity_type'), str(f, 'entity_id')])).then(() => 'Notă salvată'));
}

// ---- cereri / pipeline
export async function createLeadAction(f: FormData) {
  const c = await requireOrg();
  await run('/leads', () => withUser(c.user, (tx) => tx.query('insert into leads (organization_id,name,email,phone,company_name,source,notes,owner_id,created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,auth.uid())', [c.orgId, str(f, 'name'), opt(f, 'email'), opt(f, 'phone'), opt(f, 'company_name'), opt(f, 'source') ?? 'manual', opt(f, 'notes'), opt(f, 'assign_me') ? c.user.id : null])).then(() => 'Cerere adăugată'));
}
export async function assignLeadAction(f: FormData) {
  const c = await requireOrg();
  await run('/leads', () => withUser(c.user, (tx) => tx.query('update leads set owner_id=auth.uid(), updated_at=now() where id=$1', [str(f, 'id')])).then(() => 'Cererea ți-a fost atribuită'));
}
export async function convertLeadAction(f: FormData) {
  const c = await requireOrg();
  await run('/pipeline', () => withUser(c.user, (tx) => tx.query('select convert_lead($1,$2)', [str(f, 'id'), money(f, 'value')])).then(() => 'Cererea a fost convertită în oportunitate'), ['/leads', '/pipeline', '/clients']);
}
export async function createOpportunityAction(f: FormData) {
  const c = await requireOrg();
  await run('/pipeline', () => withUser(c.user, async (tx) => {
    const p = (await tx.query('select p.id as pipeline, (select id from stages s where s.pipeline_id=p.id and s.kind=$2 order by position limit 1) as stage from pipelines p where p.organization_id=$1 order by is_default desc limit 1', [c.orgId, 'open'])).rows[0];
    await tx.query('insert into opportunities (organization_id,title,company_id,pipeline_id,stage_id,value_minor,currency,owner_id,expected_close_date,next_step,created_by) values ($1,$2,$3,$4,$5,$6,$7,auth.uid(),$8,$9,auth.uid())', [c.orgId, str(f, 'title'), opt(f, 'company_id'), p.pipeline, p.stage, money(f, 'value'), c.currency, opt(f, 'expected_close_date'), opt(f, 'next_step')]);
    return 'Oportunitate creată';
  }));
}
export async function updateOpportunityAction(f: FormData) {
  const c = await requireOrg();
  await run(safeBack(f, '/pipeline'), () => withUser(c.user, (tx) => tx.query('update opportunities set value_minor=coalesce($2,value_minor), next_step=coalesce($3,next_step), next_step_due=coalesce($4,next_step_due), expected_close_date=coalesce($5,expected_close_date), last_activity_at=now() where id=$1', [str(f, 'id'), money(f, 'value'), opt(f, 'next_step'), opt(f, 'next_step_due'), opt(f, 'expected_close_date')])).then(() => 'Oportunitate actualizată'));
}
export async function moveOpportunityAction(f: FormData) {
  const c = await requireOrg();
  await run(safeBack(f, '/pipeline'), () => withUser(c.user, (tx) => tx.query('select move_opportunity($1,$2,$3)', [str(f, 'id'), str(f, 'stage'), opt(f, 'loss_reason')])).then(() => 'Etapă schimbată'), ['/pipeline', '/projects', '/tasks', safeBack(f, '/pipeline')]);
}

// ---- sarcini / promisiuni
export async function createTaskAction(f: FormData) {
  const c = await requireOrg();
  await run(safeBack(f, '/tasks'), () => withUser(c.user, (tx) => tx.query('insert into tasks (organization_id,title,description,assignee_id,due_at,priority,entity_type,entity_id,created_by) values ($1,$2,$3,auth.uid(),$4,$5,$6,$7,auth.uid())', [c.orgId, str(f, 'title'), opt(f, 'description'), opt(f, 'due_at'), str(f, 'priority') || 'normal', opt(f, 'entity_type'), opt(f, 'entity_id')])).then(() => 'Sarcină creată'), ['/tasks', '/today']);
}
export async function setTaskStatusAction(f: FormData) {
  const c = await requireOrg();
  await run('/tasks', () => withUser(c.user, (tx) => tx.query('update tasks set status=$2 where id=$1', [str(f, 'id'), str(f, 'status')])).then(() => 'Sarcină actualizată'), ['/tasks', '/today']);
}
export async function createPromiseAction(f: FormData) {
  const c = await requireOrg(); const ours = str(f, 'direction') === 'ours';
  await run(safeBack(f, '/promises'), () => withUser(c.user, (tx) => tx.query('insert into promises (organization_id,direction,promised_by,promised_to,what,due_date,internal_owner_id,entity_type,entity_id,created_by) values ($1,$2,$3,$4,$5,$6,auth.uid(),$7,$8,auth.uid())', [c.orgId, ours ? 'ours' : 'client', ours ? 'Noi' : str(f, 'party') || 'Client', ours ? str(f, 'party') || 'Client' : 'Noi', str(f, 'what'), str(f, 'due_date'), opt(f, 'entity_type'), opt(f, 'entity_id')])).then(() => 'Promisiune înregistrată'), ['/promises', '/today', safeBack(f, '/promises')]);
}
export async function promiseActionAction(f: FormData) {
  const c = await requireOrg(); const id = str(f, 'id'); const kind = str(f, 'kind');
  await run('/promises', () => withUser(c.user, async (tx) => {
    if (kind === 'fulfil') await tx.query('select fulfil_promise($1,$2)', [id, opt(f, 'text')]);
    else if (kind === 'postpone') await tx.query('select postpone_promise($1,$2,$3)', [id, str(f, 'new_due'), str(f, 'text')]);
    else await tx.query('select cancel_promise($1,$2)', [id, str(f, 'text')]);
    return 'Promisiune actualizată (istoricul a fost păstrat)';
  }), ['/promises', '/today']);
}

// ---- oferte
export async function createQuoteAction(f: FormData) {
  const c = await requireOrg(); let id = '';
  await run(safeBack(f, '/quotes'), async () => { id = (await withUser(c.user, (tx) => tx.query('select create_quote($1,null,$2) as id', [str(f, 'company_id'), opt(f, 'opportunity_id')]))).rows[0].id; }, [], () => `/quotes/${id}`);
}
export async function addQuoteItemAction(f: FormData) {
  const c = await requireOrg(); const q = str(f, 'quote_id');
  await run(`/quotes/${q}`, () => withUser(c.user, async (tx) => {
    let desc = str(f, 'description'), price = str(f, 'price'), tax = str(f, 'tax_pct'); const prod = opt(f, 'product_id');
    if (prod) { const p = (await tx.query('select name, price_minor, tax_bp from products where id=$1', [prod])).rows[0]; if (p) { desc ||= p.name; price ||= (Number(p.price_minor) / 100).toFixed(2).replace('.', ','); tax ||= String(p.tax_bp / 100); } }
    await tx.query('insert into quote_items (organization_id,version_id,position,description,product_id,qty,unit_price_minor,discount_bp,tax_bp) values ($1,$2,(select coalesce(max(position),0)+1 from quote_items where version_id=$2),$3,$4,$5,$6,$7,$8)', [c.orgId, str(f, 'version_id'), desc, prod, str(f, 'qty').replace(',', '.') || '1', parseMoneyToMinor(price || '0').toString(), Math.round(Number(str(f, 'discount_pct').replace(',', '.') || 0) * 100), Math.round(Number(tax.replace(',', '.') || 0) * 100)]);
    return 'Linie adăugată';
  }));
}
export async function removeQuoteItemAction(f: FormData) {
  const c = await requireOrg(); const q = str(f, 'quote_id');
  await run(`/quotes/${q}`, () => withUser(c.user, (tx) => tx.query('delete from quote_items where id=$1', [str(f, 'id')])).then(() => 'Linie ștearsă'));
}
export async function sendQuoteAndShowAction(f: FormData) {
  const c = await requireOrg(); const q = str(f, 'quote_id'); let token = '';
  try { token = (await withUser(c.user, (tx) => tx.query('select send_quote_version($1,$2) as t', [str(f, 'version_id'), Number(str(f, 'days') || 30)]))).rows[0].t; }
  catch (e) { const { friendly } = await import('@/server/actions-util'); redirect(`/quotes/${q}?err=${encodeURIComponent(friendly(e))}`); }
  redirect(`/quotes/${q}?ok=${encodeURIComponent('Oferta a fost trimisă. Copiază linkul securizat de mai jos (se afișează o singură dată).')}&link=${token}`);
}
export async function newQuoteVersionAction(f: FormData) {
  const c = await requireOrg(); const q = str(f, 'quote_id');
  await run(`/quotes/${q}`, () => withUser(c.user, (tx) => tx.query('select new_quote_version($1)', [q])).then(() => 'Versiune nouă creată (oferta acceptată/trimisă rămâne neschimbată)'));
}
export async function createChangeRequestAction(f: FormData) {
  const c = await requireOrg(); const q = str(f, 'quote_id');
  await run(`/quotes/${q}`, () => withUser(c.user, (tx) => tx.query('insert into change_requests (organization_id,quote_id,reason,delta_minor,delta_days,proposed_version_id,created_by) values ($1,$2,$3,$4,$5,$6,auth.uid())', [c.orgId, q, str(f, 'reason'), money(f, 'delta') ?? 0, Number(str(f, 'delta_days') || 0), opt(f, 'version_id')])).then(() => 'Cerere de modificare înregistrată'));
}
export async function createProductAction(f: FormData) {
  const c = await requireOrg();
  await run('/quotes', () => withUser(c.user, (tx) => tx.query('insert into products (organization_id,name,sku,unit,price_minor,cost_minor,currency,tax_bp,category,created_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,auth.uid())', [c.orgId, str(f, 'name'), opt(f, 'sku'), str(f, 'unit') || 'buc', money(f, 'price') ?? 0, money(f, 'cost'), c.currency, Math.round(Number(str(f, 'tax_pct') || 19) * 100), opt(f, 'category')])).then(() => 'Produs adăugat în catalog'));
}

// ---- proiecte
export async function toggleChecklistAction(f: FormData) {
  const c = await requireOrg(); const p = str(f, 'project_id');
  await run(`/projects/${p}`, () => withUser(c.user, (tx) => tx.query('update project_checklist_items set done=$2, done_by=case when $2 then auth.uid() end, done_at=case when $2 then now() end where id=$1', [str(f, 'id'), str(f, 'done') === 'true'])).then(() => 'Checklist actualizat'));
}
export async function waiveChecklistAction(f: FormData) {
  const c = await requireOrg(); const p = str(f, 'project_id');
  await run(`/projects/${p}`, () => withUser(c.user, (tx) => tx.query('select waive_checklist_item($1,$2)', [str(f, 'id'), str(f, 'reason')])).then(() => 'Excepție aprobată și înregistrată'));
}
export async function setProjectStatusAction(f: FormData) {
  const c = await requireOrg(); const p = str(f, 'id'); const s = str(f, 'status');
  await run(`/projects/${p}`, () => withUser(c.user, (tx) => tx.query('update projects set status=$2, blocked_reason=case when $2=$4 then $3 else null end where id=$1', [p, s, opt(f, 'reason'), 'blocked'])).then(() => 'Status proiect actualizat'), ['/projects', `/projects/${p}`, '/today']);
}
export async function addTimeAction(f: FormData) {
  const c = await requireOrg(); const p = str(f, 'project_id');
  await run(`/projects/${p}`, () => withUser(c.user, (tx) => tx.query('insert into time_entries (organization_id,project_id,minutes,cost_per_hour_minor,note) values ($1,$2,$3,$4,$5)', [c.orgId, p, Math.round(Number(str(f, 'hours').replace(',', '.')) * 60), money(f, 'rate'), opt(f, 'note')])).then(() => 'Timp înregistrat'));
}
export async function addCostAction(f: FormData) {
  const c = await requireOrg(); const p = str(f, 'project_id');
  await run(`/projects/${p}`, () => withUser(c.user, (tx) => tx.query('insert into direct_costs (organization_id,project_id,description,amount_minor,currency) values ($1,$2,$3,$4,$5)', [c.orgId, p, str(f, 'description'), money(f, 'amount') ?? 0, c.currency])).then(() => 'Cost înregistrat'));
}

// ---- facturi (urmărire manuală)
export async function createInvoiceAction(f: FormData) {
  const c = await requireOrg();
  await run('/invoices', () => withUser(c.user, (tx) => tx.query("insert into external_invoices (organization_id,company_id,project_id,provider,number,currency,total_minor,issue_date,due_date,document_url,source,created_by) values ($1,$2,$3,$4,$5,$6,$7,coalesce($8::date,current_date),$9,$10,'manual',auth.uid())", [c.orgId, opt(f, 'company_id'), opt(f, 'project_id'), opt(f, 'provider'), str(f, 'number'), str(f, 'currency') || c.currency, money(f, 'total'), opt(f, 'issue_date'), str(f, 'due_date'), opt(f, 'document_url')])).then(() => 'Factură externă înregistrată (urmărire manuală)'), ['/invoices', '/today']);
}
export async function addPaymentAction(f: FormData) {
  const c = await requireOrg();
  await run('/invoices', () => withUser(c.user, (tx) => tx.query('insert into payments (organization_id,invoice_id,amount_minor,currency,paid_on,method,created_by) select $1,$2,$3,currency,coalesce($4::date,current_date),$5,auth.uid() from external_invoices where id=$2', [c.orgId, str(f, 'invoice_id'), money(f, 'amount'), opt(f, 'paid_on'), opt(f, 'method')])).then(() => 'Încasare înregistrată'), ['/invoices', '/today']);
}

// ---- import
export async function importAction(f: FormData) {
  const c = await requireOrg(); { const { limit } = await import('@/server/ratelimit'); if (!(await limit(`import:${c.user.id}`, 10, 3600))) return run('/import', async () => { throw new Error('Prea multe importuri într-o oră. Încearcă mai târziu.'); }); } const file = f.get('file') as File | null; const entity = str(f, 'entity') as Entity; const strategy = str(f, 'strategy') as Strategy;
  if (!file || file.size === 0) return run('/import', async () => { throw new Error('Alege un fișier CSV'); });
  if (file.size > 5_000_000) return run('/import', async () => { throw new Error('Fișierul depășește 5 MB'); });
  if (!/\.csv$/i.test(file.name)) return run('/import', async () => { throw new Error('Momentan este acceptat doar formatul CSV (XLSX este planificat). Exportă fișierul ca CSV UTF-8.'); });
  const rows = parseCsv(await file.text()); let importId = '';
  await run('/import', async () => {
    const headers = rows[0] ?? []; const auto = autoMap(headers, entity); const mapping: Record<string, number | null> = {};
    for (const fd of FIELDS[entity]) { const v = str(f, `map_${fd.key}`); mapping[fd.key] = v === '' ? auto[fd.key] ?? null : v === '-' ? null : Number(v); }
    const rep = await withUser(c.user, (tx) => runImport(tx, { orgId: c.orgId, entity, rows, mapping, strategy, fileName: file.name }));
    importId = rep.importId; return `Import încheiat: ${rep.created} create, ${rep.updated} actualizate, ${rep.skipped} omise, ${rep.failed} cu erori`;
  }, [], () => `/import?report=${importId}&ok=${encodeURIComponent('Import încheiat')}`);
}

// ---- echipă
export async function inviteAction(f: FormData) {
  const c = await requireOrg(); const email = str(f, 'email').toLowerCase();
  await run('/settings', async () => {
    const t = (await withUser(c.user, (tx) => tx.query('select create_invitation($1,$2,$3) as t', [c.orgId, email, str(f, 'role')]))).rows[0].t as string;
    await withService((tx) => tx.query('insert into email_outbox (to_email, subject, body) values ($1,$2,$3)', [email, 'Invitație în Relavo', `${c.user.name ?? c.user.email} te-a invitat în Relavo, organizația „${c.orgName}".\n\nAcceptă invitația (autentifică-te cu această adresă de email):\n${process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'}/invite?token=${t}\n\nInvitația expiră în 7 zile.`]));
    (await import('@/server/mailer')).kickEmail();
    return 'Invitație creată (valabilă 7 zile). În dezvoltare, emailul se salvează în email_outbox.';
  });
}
export async function changeRoleAction(f: FormData) {
  const c = await requireOrg();
  await run('/settings', () => withUser(c.user, (tx) => tx.query('select change_member_role($1,$2,$3)', [c.orgId, str(f, 'user'), str(f, 'role')])).then(() => 'Rol actualizat'));
}
export async function acceptInviteAction(f: FormData) {
  const user = await requireUser(); let org = '';
  await run(`/invite?token=${encodeURIComponent(str(f, 'token'))}`, async () => { org = (await withUser(user, (tx) => tx.query('select accept_invitation($1) as o', [str(f, 'token')]))).rows[0].o; (await cookies()).set(ORG_COOKIE, org, cookieOpts(60 * 60 * 24 * 365)); }, [], () => '/today');
}

// ============ Interacțiuni dinamice (răspuns JSON, fără redirect) ============
import { friendly } from '@/server/actions-util';
import { revalidatePath } from 'next/cache';
type R = { ok: true; message?: string } | { ok: false; error: string };
export async function moveOppAction(id: string, stage: string, reason?: string): Promise<R> {
  const c = await requireOrg();
  try { await withUser(c.user, (tx) => tx.query('select move_opportunity($1,$2,$3)', [id, stage, reason || null])); ['/pipeline', '/today', '/projects', '/tasks'].forEach((p) => revalidatePath(p)); return { ok: true }; }
  catch (e) { return { ok: false, error: friendly(e) }; }
}
export async function bulkCompaniesAction(ids: string[], op: string, value?: string): Promise<R> {
  const c = await requireOrg(); const list = ids.filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 500); if (!list.length) return { ok: false, error: 'Nicio înregistrare selectată.' };
  try {
    const msg = await withUser(c.user, async (tx) => {
      if (op === 'assign_me') { const r = await tx.query('update companies set owner_id=auth.uid() where id = any($1::uuid[])', [list]); return `${r.rowCount} clienți ți-au fost atribuiți`; }
      if (op === 'archive') { const n = (await tx.query('select archive_companies($1::uuid[]) as n', [list])).rows[0].n as number; if (!n) throw new Error('Nu ai permisiunea de a arhiva acești clienți.'); return `${n} clienți arhivați`; }
      if (op === 'tag' || op === 'untag') {
        const name = (value ?? '').trim().slice(0, 40); if (!name) throw new Error('Alege sau scrie o etichetă.');
        let tag = (await tx.query('select id from tags where organization_id=$1 and lower(name)=lower($2)', [c.orgId, name])).rows[0]?.id as string | undefined;
        if (!tag && op === 'tag') tag = (await tx.query('insert into tags (organization_id,name,created_by) values ($1,$2,auth.uid()) returning id', [c.orgId, name])).rows[0].id;
        if (!tag) return 'Eticheta nu există';
        if (op === 'tag') { await tx.query("insert into taggings (organization_id,tag_id,entity_type,entity_id) select $1,$2,'company',x from unnest($3::uuid[]) x on conflict do nothing", [c.orgId, tag, list]); return `Eticheta „${name}" adăugată la ${list.length} clienți`; }
        await tx.query("delete from taggings where tag_id=$1 and entity_type='company' and entity_id = any($2::uuid[])", [tag, list]); return `Eticheta „${name}" eliminată`;
      }
      throw new Error('Operație necunoscută');
    });
    revalidatePath('/clients'); return { ok: true, message: msg };
  } catch (e) { return { ok: false, error: friendly(e) }; }
}
export async function saveViewAction(module: string, name: string, query: string): Promise<R> {
  const c = await requireOrg(); if (!name.trim()) return { ok: false, error: 'Dă un nume vizualizării.' };
  try { await withUser(c.user, (tx) => tx.query('insert into saved_views (organization_id,module,name,query) values ($1,$2,$3,$4)', [c.orgId, module, name.trim().slice(0, 40), query.slice(0, 300)])); revalidatePath('/' + module); return { ok: true, message: 'Vizualizare salvată' }; }
  catch (e) { return { ok: false, error: friendly(e) }; }
}
export async function deleteViewAction(id: string, module: string): Promise<R> {
  const c = await requireOrg();
  try { await withUser(c.user, (tx) => tx.query('delete from saved_views where id=$1', [id])); revalidatePath('/' + module); return { ok: true }; } catch (e) { return { ok: false, error: friendly(e) }; }
}
export async function mergeCompaniesAction(f: FormData) {
  const c = await requireOrg(); const keep = str(f, 'keep');
  await run(`/clients/${keep}`, () => withUser(c.user, (tx) => tx.query('select merge_companies($1,$2)', [keep, str(f, 'drop')])).then(() => 'Clienții au fost uniți. Istoricul și relațiile au fost păstrate.'), ['/clients', `/clients/${keep}`]);
}

// ---- editor pipeline
export async function addStageAction(f: FormData) {
  const c = await requireOrg();
  await run('/settings/pipeline', () => withUser(c.user, async (tx) => {
    const p = (await tx.query('select id from pipelines where organization_id=$1 and is_default', [c.orgId])).rows[0].id;
    const pos = (await tx.query("select coalesce(min(position), 100) as p from stages where pipeline_id=$1 and kind <> 'open'", [p])).rows[0].p as number;
    await tx.query('update stages set position=position+1 where pipeline_id=$1 and position >= $2', [p, pos]);
    await tx.query("insert into stages (organization_id,pipeline_id,name,position,kind,created_by) values ($1,$2,$3,$4,'open',auth.uid())", [c.orgId, p, str(f, 'name'), pos]); return 'Etapă adăugată';
  }), ['/settings/pipeline', '/pipeline']);
}
export async function updateStageAction(f: FormData) {
  const c = await requireOrg(); const req = ['value_minor', 'expected_close_date', 'next_step', 'company_id'].filter((k) => f.get('req_' + k));
  await run('/settings/pipeline', () => withUser(c.user, (tx) => tx.query('update stages set name=$2, required_fields=$3, auto_task_title=$4 where id=$1', [str(f, 'id'), str(f, 'name'), req, opt(f, 'auto_task')])).then(() => 'Etapă actualizată'), ['/settings/pipeline', '/pipeline']);
}
export async function moveStageAction(f: FormData) {
  const c = await requireOrg(); const dir = str(f, 'dir') === 'up' ? -1 : 1;
  await run('/settings/pipeline', () => withUser(c.user, async (tx) => {
    const cur = (await tx.query('select id, pipeline_id, position, kind from stages where id=$1', [str(f, 'id')])).rows[0];
    const nb = (await tx.query("select id, position from stages where pipeline_id=$1 and kind='open' and position " + (dir < 0 ? '<' : '>') + ' $2 order by position ' + (dir < 0 ? 'desc' : 'asc') + ' limit 1', [cur.pipeline_id, cur.position])).rows[0];
    if (!nb) return 'Etapa este deja la capăt';
    await tx.query('update stages set position=$2 where id=$1', [cur.id, nb.position]); await tx.query('update stages set position=$2 where id=$1', [nb.id, cur.position]); return 'Ordine actualizată';
  }), ['/settings/pipeline', '/pipeline']);
}
export async function deleteStageAction(f: FormData) {
  const c = await requireOrg();
  await run('/settings/pipeline', async () => { const n = (await withUser(c.user, (tx) => tx.query("select count(*)::int n from opportunities where stage_id=$1", [str(f, 'id')]))).rows[0].n; if (n > 0) throw new Error(`Etapa conține ${n} oportunități. Mută-le mai întâi în altă etapă.`); await withUser(c.user, (tx) => tx.query('delete from stages where id=$1', [str(f, 'id')])); return 'Etapă ștearsă'; }, ['/settings/pipeline', '/pipeline']);
}
export async function addLossReasonAction(f: FormData) {
  const c = await requireOrg();
  await run('/settings/pipeline', () => withUser(c.user, (tx) => tx.query('insert into loss_reasons (organization_id,label,created_by) values ($1,$2,auth.uid())', [c.orgId, str(f, 'label')])).then(() => 'Motiv adăugat'));
}
export async function toggleLossReasonAction(f: FormData) {
  const c = await requireOrg();
  await run('/settings/pipeline', () => withUser(c.user, (tx) => tx.query('update loss_reasons set active = not active where id=$1', [str(f, 'id')])).then(() => 'Motiv actualizat'));
}

// ---- fișiere
import { ALLOWED, MAX_BYTES, saveFile } from '@/server/storage';
export async function uploadFileAction(f: FormData) {
  const c = await requireOrg(); { const { limit } = await import('@/server/ratelimit'); if (!(await limit(`upload:${c.user.id}`, 40, 600))) return run(safeBack(f, '/clients'), async () => { throw new Error('Prea multe încărcări. Încearcă mai târziu.'); }); } const back = safeBack(f, '/clients'); const file = f.get('file') as File | null;
  await run(back, async () => {
    if (!file || file.size === 0) throw new Error('Alege un fișier.'); if (file.size > MAX_BYTES) throw new Error('Fișierul depășește 10 MB.'); if (!ALLOWED.has(file.type)) throw new Error('Tip de fișier neacceptat (PDF, imagini, CSV, TXT, Word, Excel).');
    const path = await saveFile(c.orgId, Buffer.from(await file.arrayBuffer()));
    await withUser(c.user, (tx) => tx.query('insert into files (organization_id,bucket_path,entity_type,entity_id,size_bytes,mime,file_name,uploaded_by) values ($1,$2,$3,$4,$5,$6,$7,auth.uid())', [c.orgId, path, str(f, 'entity_type'), str(f, 'entity_id'), file.size, file.type, file.name.slice(0, 200)]));
    return 'Fișier încărcat';
  }, [back]);
}
export async function deleteFileAction(f: FormData) {
  const c = await requireOrg(); const back = safeBack(f, '/clients');
  await run(back, async () => { const ok = (await withUser(c.user, (tx) => tx.query('select delete_file($1) as ok', [str(f, 'id')]))).rows[0].ok; if (!ok) throw new Error('Nu ai permisiunea de a șterge acest fișier.'); return 'Fișier șters'; }, [back]);
}
