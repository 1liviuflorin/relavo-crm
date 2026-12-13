import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { importAction } from '../actions';
import { FIELDS } from '@/server/import';
import { Flash, PageHead } from '@/ui/kit';
export const metadata = { title: 'Import' };
export default async function Import({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; report?: string }> }) {
  const ctx = await requireOrg(); const sp = await searchParams;
  const rep = sp.report && /^[0-9a-f-]{36}$/.test(sp.report) ? await withUser(ctx.user, async (tx) => ({
    imp: (await tx.query('select * from imports where id=$1', [sp.report])).rows[0], rows: (await tx.query("select row_no, result, errors from import_rows where import_id=$1 and result in ('failed','skipped') order by row_no limit 200", [sp.report])).rows })) : null;
  return (<><PageHead title="Import CSV" /><Flash sp={sp} />
    <section className="card"><form action={importAction} encType="multipart/form-data" className="grid gap-3 sm:grid-cols-3"><label className="block sm:col-span-3"><span className="label">Fișier CSV (UTF-8, separator , ; sau tab; prima linie = antet)</span><input type="file" name="file" accept=".csv,text/csv" required className="input" /></label>
      <label className="block"><span className="label">Ce imporți</span><select name="entity" className="input"><option value="companies">Companii</option><option value="contacts">Persoane</option></select></label>
      <label className="block"><span className="label">Dacă există duplicat</span><select name="strategy" className="input"><option value="skip">Omite rândul</option><option value="update">Actualizează înregistrarea</option><option value="create">Creează oricum (dacă permite regulile)</option></select></label><div className="self-end"><button className="btn btn-primary">Importă</button></div></form>
      <div className="mt-3 text-xs text-[var(--muted)]"><p>Coloanele se potrivesc automat după antet. Companii: {FIELDS.companies.map((f) => f.label).join(', ')}. Persoane: {FIELDS.contacts.map((f) => f.label).join(', ')}.</p><p className="mt-1">Diacriticele și zerourile din telefoane se păstrează. Duplicate: companii după CUI (sau denumire), persoane după email. Până la 5000 de rânduri, procesate imediat. XLSX, previzualizare înainte de confirmare, potrivire manuală a coloanelor și procesarea în fundal sunt planificate.</p></div></section>
    {rep?.imp && <section className="card mt-4"><h2 className="mb-2 text-sm font-semibold">Raport import ({rep.imp.file_name})</h2><p className="text-sm">Total {rep.imp.total} · create {rep.imp.created_count} · actualizate {rep.imp.updated_count} · omise {rep.imp.skipped_count} · erori {rep.imp.failed_count}</p>
      {rep.rows.length > 0 && <table className="tbl mt-2"><caption className="sr-only">Rânduri omise sau cu erori</caption><thead><tr><th>Rând</th><th>Rezultat</th><th>Motiv</th></tr></thead><tbody>{rep.rows.map((r) => <tr key={r.row_no}><td>{r.row_no}</td><td><span className={`badge ${r.result === 'failed' ? 'badge-danger' : ''}`}>{r.result === 'failed' ? 'eroare' : 'omis'}</span></td><td>{(r.errors ?? []).join('; ')}</td></tr>)}</tbody></table>}</section>}</>);
}
