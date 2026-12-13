import { z } from 'zod';
import { savepoint, type Tx } from './db';

export type Entity = 'companies' | 'contacts';
export type Strategy = 'skip' | 'update' | 'create';
export type Mapping = Record<string, number | null>; // câmp -> index coloană
export const MAX_SYNC_ROWS = 5000; // peste: procesare în fundal (neimplementată încă; se refuză explicit)

export const FIELDS: Record<Entity, { key: string; label: string; required?: boolean; synonyms: string[] }[]> = {
  companies: [
    { key: 'name', label: 'Denumire', required: true, synonyms: ['denumire', 'nume', 'companie', 'firma', 'name', 'company'] },
    { key: 'cui', label: 'CUI', synonyms: ['cui', 'cif', 'cod fiscal', 'vat'] },
    { key: 'reg_com', label: 'Reg. comerțului', synonyms: ['reg com', 'registrul comertului', 'j'] },
    { key: 'website', label: 'Website', synonyms: ['website', 'site', 'web'] },
    { key: 'source', label: 'Sursă', synonyms: ['sursa', 'source'] },
  ],
  contacts: [
    { key: 'last_name', label: 'Nume', required: true, synonyms: ['nume', 'nume familie', 'last name', 'name'] },
    { key: 'first_name', label: 'Prenume', synonyms: ['prenume', 'first name'] },
    { key: 'email', label: 'Email', synonyms: ['email', 'e-mail', 'mail'] },
    { key: 'phone', label: 'Telefon', synonyms: ['telefon', 'tel', 'mobil', 'phone'] },
    { key: 'position', label: 'Funcție', synonyms: ['functie', 'funcție', 'position', 'title'] },
    { key: 'company', label: 'Companie', synonyms: ['companie', 'firma', 'company'] },
    { key: 'source', label: 'Sursă', synonyms: ['sursa', 'source'] },
  ],
};
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export function autoMap(headers: string[], entity: Entity): Mapping {
  const used = new Set<number>(); const m: Mapping = {};
  for (const f of FIELDS[entity]) {
    const idx = headers.findIndex((h, i) => !used.has(i) && f.synonyms.map(norm).includes(norm(h)));
    m[f.key] = idx >= 0 ? idx : null; if (idx >= 0) used.add(idx);
  }
  return m;
}
export const normalizeCui = (v: string) => v.replace(/\s|\./g, '').toUpperCase().replace(/^RO(?=\d)/, '');
const t = (v: string | undefined) => (v ?? '').trim() || undefined;

const companySchema = z.object({ name: z.string().min(1, 'Denumirea lipsește'), cui: z.string().optional().refine((v) => !v || /^\d{2,10}$/.test(normalizeCui(v)), 'CUI invalid'), reg_com: z.string().optional(), website: z.string().optional(), source: z.string().optional() });
const contactSchema = z.object({ last_name: z.string().min(1, 'Numele lipsește'), first_name: z.string().optional(), email: z.string().email('Email invalid').optional(), phone: z.string().regex(/^[+\d][\d\s().-]{5,}$/, 'Telefon invalid').optional(), position: z.string().optional(), company: z.string().optional(), source: z.string().optional() });

export interface RowReport { row: number; result: 'created' | 'updated' | 'skipped' | 'failed'; errors?: string[]; recordId?: string }
export interface ImportReport { importId: string; total: number; created: number; updated: number; skipped: number; failed: number; rows: RowReport[] }

export async function runImport(tx: Tx, p: { orgId: string; entity: Entity; fileName?: string; rows: string[][]; mapping: Mapping; strategy: Strategy; hasHeader?: boolean }): Promise<ImportReport> {
  const data = p.hasHeader === false ? p.rows : p.rows.slice(1);
  if (data.length > MAX_SYNC_ROWS) throw new Error(`Import de peste ${MAX_SYNC_ROWS} rânduri: procesarea în fundal nu este încă disponibilă`);
  const required = FIELDS[p.entity].filter((f) => f.required);
  for (const f of required) if (p.mapping[f.key] == null) throw new Error(`Coloana obligatorie „${f.label}" nu este potrivită`);
  const imp = (await tx.query("insert into imports (organization_id, entity, file_name, strategy, status, total) values ($1,$2,$3,$4,'processing',$5) returning id", [p.orgId, p.entity, p.fileName ?? null, p.strategy, data.length])).rows[0].id as string;
  const reports: RowReport[] = [];
  for (let i = 0; i < data.length; i++) {
    const cells = data[i]!; const rowNo = i + (p.hasHeader === false ? 1 : 2);
    const raw: Record<string, string> = {};
    for (const [k, idx] of Object.entries(p.mapping)) if (idx != null) raw[k] = cells[idx] ?? '';
    let rep: RowReport;
    if (cells.every((c) => c.trim() === '')) {
      rep = { row: rowNo, result: 'skipped', errors: ['Rând gol'] };
      reports.push(rep);
      await tx.query('insert into import_rows (organization_id, import_id, row_no, raw, result, errors) values ($1,$2,$3,$4,$5,$6)', [p.orgId, imp, rowNo, raw, 'skipped', JSON.stringify(rep.errors)]);
      continue;
    }
    try {
      rep = await savepoint(tx, () => (p.entity === 'companies' ? importCompany(tx, p, raw, rowNo) : importContact(tx, p, raw, rowNo)));
    } catch (e) {
      const msg = e instanceof z.ZodError ? e.issues.map((x) => x.message) : [dbMessage(e)];
      rep = { row: rowNo, result: 'failed', errors: msg };
    }
    reports.push(rep);
    await tx.query('insert into import_rows (organization_id, import_id, row_no, raw, result, errors, record_id) values ($1,$2,$3,$4,$5,$6,$7)', [p.orgId, imp, rowNo, raw, rep.result, rep.errors ? JSON.stringify(rep.errors) : null, rep.recordId ?? null]);
  }
  const count = (r: string) => reports.filter((x) => x.result === r).length;
  await tx.query("update imports set status='done', created_count=$2, updated_count=$3, skipped_count=$4, failed_count=$5 where id=$1", [imp, count('created'), count('updated'), count('skipped'), count('failed')]);
  return { importId: imp, total: data.length, created: count('created'), updated: count('updated'), skipped: count('skipped'), failed: count('failed'), rows: reports };
}
function dbMessage(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/row-level security|permission denied/.test(m)) return 'Nu ai permisiunea de a crea această înregistrare';
  if (/companies_org_cui_uq/.test(m)) return 'CUI duplicat în organizație';
  if (/plan_limit/.test(m)) return 'Limita planului a fost atinsă';
  return m;
}

type Params = Parameters<typeof runImport>[1];
async function importCompany(tx: Tx, p: Params, raw: Record<string, string>, row: number): Promise<RowReport> {
  const v = companySchema.parse({ name: t(raw.name) ?? '', cui: t(raw.cui), reg_com: t(raw.reg_com), website: t(raw.website), source: t(raw.source) });
  const cui = v.cui ? normalizeCui(v.cui) : null;
  const dup = (await tx.query('select id from companies where organization_id=$1 and deleted_at is null and (($2::text is not null and cui=$2) or ($2::text is null and lower(name)=lower($3))) limit 1', [p.orgId, cui, v.name])).rows[0];
  if (dup && p.strategy === 'skip') return { row, result: 'skipped', errors: ['Duplicat: există deja în organizație'], recordId: dup.id };
  if (dup && p.strategy === 'update') {
    await tx.query('update companies set name=$2, reg_com=coalesce($3,reg_com), website=coalesce($4,website), source=coalesce($5,source) where id=$1', [dup.id, v.name, v.reg_com ?? null, v.website ?? null, v.source ?? null]);
    return { row, result: 'updated', recordId: dup.id };
  }
  const r = await tx.query('insert into companies (organization_id, name, cui, reg_com, website, source, owner_id, created_by) values ($1,$2,$3,$4,$5,$6,auth.uid(),auth.uid()) returning id', [p.orgId, v.name, cui, v.reg_com ?? null, v.website ?? null, v.source ?? 'import']);
  return { row, result: 'created', recordId: r.rows[0].id };
}
async function importContact(tx: Tx, p: Params, raw: Record<string, string>, row: number): Promise<RowReport> {
  const v = contactSchema.parse({ last_name: t(raw.last_name) ?? '', first_name: t(raw.first_name), email: t(raw.email)?.toLowerCase(), phone: t(raw.phone), position: t(raw.position), company: t(raw.company), source: t(raw.source) });
  const dup = v.email ? (await tx.query('select contact_id from contact_emails where organization_id=$1 and lower(value)=$2', [p.orgId, v.email])).rows[0] : undefined;
  let id: string;
  if (dup && p.strategy === 'skip') return { row, result: 'skipped', errors: ['Duplicat: email existent'], recordId: dup.contact_id };
  if (dup && p.strategy === 'update') {
    id = dup.contact_id;
    await tx.query('update contacts set last_name=$2, first_name=coalesce($3,first_name), position=coalesce($4,position) where id=$1', [id, v.last_name, v.first_name ?? null, v.position ?? null]);
  } else {
    if (dup) throw new Error('Email duplicat în organizație');
    id = (await tx.query('insert into contacts (organization_id, last_name, first_name, position, source, owner_id, created_by) values ($1,$2,$3,$4,$5,auth.uid(),auth.uid()) returning id', [p.orgId, v.last_name, v.first_name ?? null, v.position ?? null, v.source ?? 'import'])).rows[0].id;
    if (v.email) await tx.query('insert into contact_emails (organization_id, contact_id, value, is_primary) values ($1,$2,$3,true)', [p.orgId, id, v.email]);
  }
  if (v.phone) await tx.query('insert into contact_phones (organization_id, contact_id, value, is_primary) select $1,$2,$3,true where not exists (select 1 from contact_phones where contact_id=$2 and value=$3)', [p.orgId, id, v.phone]);
  if (v.company) {
    const c = (await tx.query('select id from companies where organization_id=$1 and lower(name)=lower($2) and deleted_at is null limit 1', [p.orgId, v.company])).rows[0];
    if (c) await tx.query('insert into contact_company_links (organization_id, contact_id, company_id) values ($1,$2,$3) on conflict do nothing', [p.orgId, id, c.id]);
  }
  return { row, result: dup ? 'updated' : 'created', recordId: id };
}
