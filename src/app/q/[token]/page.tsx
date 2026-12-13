import { notFound } from 'next/navigation';
import { withAnon } from '@/server/db';
import { Field, Flash, Money, fmtDate } from '@/ui/kit';
import { respondQuoteAction } from './actions';
export const metadata = { title: 'Ofertă', robots: { index: false, follow: false } };
interface View { number: string; version_no: number; status: string; currency: string; organization: string; company: string | null; valid_until: string; terms: string | null; subtotal_minor: number; discount_minor: number; tax_minor: number; total_minor: number; items: { description: string; qty: string; unit_price_minor: number; discount_bp: number; tax_bp: number; line_total_minor: number }[] }
export default async function PublicQuote({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { token } = await params; const sp = await searchParams;
  if (!/^[0-9a-f]{64}$/.test(token)) notFound();
  const v = (await withAnon(async (tx) => (await tx.query('select public_quote_view($1) as v', [token])).rows[0].v)) as View | null;
  if (!v) return (<main id="main" className="mx-auto max-w-lg p-6"><div className="card"><h1 className="text-lg font-semibold">Link invalid sau expirat</h1><p className="mt-2 text-sm text-[var(--muted)]">Cere firmei o ofertă actualizată.</p></div></main>);
  const open = v.status === 'sent';
  return (<main id="main" className="mx-auto max-w-3xl space-y-4 p-4"><Flash sp={sp} />
    <header className="card"><p className="text-sm text-[var(--muted)]">{v.organization}</p><h1 className="text-xl font-semibold">Ofertă {v.number} (v{v.version_no})</h1><p className="text-sm">Pentru: {v.company ?? '—'} · Valabilă până: {fmtDate(v.valid_until)} · Status: <b>{{ sent: 'în așteptarea răspunsului', accepted: 'acceptată', declined: 'refuzată', expired: 'expirată', superseded: 'înlocuită' }[v.status] ?? v.status}</b></p></header>
    <section className="card overflow-x-auto p-0"><table className="tbl"><caption className="sr-only">Linii ofertă</caption><thead><tr><th>Descriere</th><th>Cant.</th><th>Preț</th><th>Disc.</th><th>TVA</th><th>Total</th></tr></thead><tbody>{v.items.map((i, n) => <tr key={n}><td>{i.description}</td><td>{Number(i.qty)}</td><td><Money minor={i.unit_price_minor} currency={v.currency} /></td><td>{i.discount_bp / 100}%</td><td>{i.tax_bp / 100}%</td><td><Money minor={i.line_total_minor} currency={v.currency} /></td></tr>)}</tbody>
      <tfoot><tr><td colSpan={5} className="text-right">Subtotal</td><td><Money minor={v.subtotal_minor} currency={v.currency} /></td></tr><tr><td colSpan={5} className="text-right">Discount</td><td>−<Money minor={v.discount_minor} currency={v.currency} /></td></tr><tr><td colSpan={5} className="text-right">TVA</td><td><Money minor={v.tax_minor} currency={v.currency} /></td></tr><tr className="font-semibold"><td colSpan={5} className="text-right">Total</td><td><Money minor={v.total_minor} currency={v.currency} /></td></tr></tfoot></table></section>
    {v.terms && <section className="card text-sm"><h2 className="mb-1 font-semibold">Condiții</h2><p className="whitespace-pre-wrap">{v.terms}</p></section>}
    {open ? <section className="card"><h2 className="mb-2 text-sm font-semibold">Răspunsul tău</h2><form action={respondQuoteAction} className="grid gap-3 sm:grid-cols-2"><input type="hidden" name="token" value={token} /><Field label="Numele tău" name="name" required /><Field label="Email" name="email" type="email" required />
      <div className="flex gap-2 sm:col-span-2"><button name="action" value="accept" className="btn btn-primary" data-confirm="Confirmi acceptarea acestei oferte?">Accept oferta</button><button name="action" value="decline" className="btn" data-confirm="Confirmi refuzul ofertei?">Refuz</button></div></form>
      <p className="mt-2 text-xs text-[var(--muted)]">Acceptarea online înregistrează numele, emailul, momentul și versiunea acceptată. Nu reprezintă semnătură electronică calificată.</p></section> : <p className="card text-sm">Această ofertă nu mai poate primi răspuns.</p>}</main>);
}
