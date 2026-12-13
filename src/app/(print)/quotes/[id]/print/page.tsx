import { notFound } from 'next/navigation';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { Money, fmtDate } from '@/ui/kit';
import { PrintButton } from './print-button';
export const metadata = { title: 'Ofertă · tipărire' };
export default async function PrintQuote({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireOrg(); const { id } = await params; if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await withUser(ctx.user, async (tx) => {
    const q = (await tx.query('select q.number, q.current_version_id, c.name as company, c.cui, o.legal_name, o.name as org, o.cui as org_cui, o.address from quotes q left join companies c on c.id=q.company_id join organizations o on o.id=q.organization_id where q.id=$1', [id])).rows[0]; if (!q) return null;
    const v = (await tx.query('select * from quote_versions where id=$1', [q.current_version_id])).rows[0]; const items = (await tx.query('select * from quote_items where version_id=$1 order by position', [q.current_version_id])).rows; return { q, v, items };
  });
  if (!d) notFound(); const { q, v, items } = d;
  return (<main className="mx-auto max-w-3xl bg-white p-8 text-black print:p-0" style={{ ['--fg' as string]: '#111', ['--muted' as string]: '#555', ['--border' as string]: '#ddd', ['--bg' as string]: '#fff', ['--card' as string]: '#fff' }}>
    <div className="mb-6 flex items-start justify-between print:hidden"><p className="text-sm text-gray-500">Previzualizare pentru tipărire. Alege „Salvează ca PDF” în fereastra browserului.</p><PrintButton /></div>
    <header className="flex justify-between border-b pb-4"><div><h1 className="text-2xl font-bold">Ofertă {q.number}</h1><p className="text-sm text-gray-600">Versiunea {v.version_no} · {v.status === 'draft' ? 'ciornă (netrimisă)' : v.status}</p></div><div className="text-right text-sm"><b>{q.legal_name ?? q.org}</b><br />{q.org_cui && <>CUI {q.org_cui}<br /></>}{q.address}</div></header>
    <section className="my-5 text-sm"><b>Pentru:</b> {q.company ?? '—'} {q.cui && `· CUI ${q.cui}`}<br /><b>Valabilă până:</b> {fmtDate(v.valid_until)}</section>
    <table className="w-full text-sm"><thead><tr className="border-b text-left"><th className="py-2">Descriere</th><th>Cant.</th><th>Preț</th><th>Disc.</th><th>TVA</th><th className="text-right">Total</th></tr></thead><tbody>{items.map((i) => <tr key={i.id} className="border-b"><td className="py-2">{i.description}</td><td>{Number(i.qty)}</td><td><Money minor={i.unit_price_minor} currency={v.currency} /></td><td>{i.discount_bp / 100}%</td><td>{i.tax_bp / 100}%</td><td className="text-right"><Money minor={i.line_total_minor} currency={v.currency} /></td></tr>)}</tbody></table>
    <div className="ml-auto mt-4 w-64 space-y-1 text-sm"><div className="flex justify-between"><span>Subtotal</span><Money minor={v.subtotal_minor} currency={v.currency} /></div><div className="flex justify-between"><span>Discount</span><span>−<Money minor={v.discount_minor} currency={v.currency} /></span></div><div className="flex justify-between"><span>TVA</span><Money minor={v.tax_minor} currency={v.currency} /></div><div className="flex justify-between border-t pt-1 text-base font-bold"><span>Total</span><Money minor={v.total_minor} currency={v.currency} /></div></div>
    {v.terms && <p className="mt-6 whitespace-pre-wrap text-sm"><b>Condiții:</b> {v.terms}</p>}<p className="mt-10 text-[11px] text-gray-500">Acceptarea online prin linkul securizat nu este semnătură electronică calificată.</p></main>);
}
