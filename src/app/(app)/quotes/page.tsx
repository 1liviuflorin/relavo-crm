import Link from 'next/link';
import { Drawer } from '@/ui/drawer';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { createProductAction, createQuoteAction } from '../actions';
import { Empty, Field, Flash, Money, PageHead, Select, fmtDate } from '@/ui/kit';
export const metadata = { title: 'Oferte' };
const label: Record<string, string> = { draft: 'ciornă', sent: 'trimisă', accepted: 'acceptată', declined: 'refuzată', expired: 'expirată', superseded: 'înlocuită' };
export default async function Quotes({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const ctx = await requireOrg(); const sp = await searchParams;
  const { rows, companies, opps, products } = await withUser(ctx.user, async (tx) => ({
    rows: (await tx.query('select q.id, q.number, q.version_no, q.status, q.total_minor, q.currency, q.valid_until, q.sent_at, c.name as company from quotes_overview q left join companies c on c.id=q.company_id where q.organization_id=$1 order by q.created_at desc limit 200', [ctx.orgId])).rows,
    companies: (await tx.query('select id, name from companies where organization_id=$1 and deleted_at is null order by name limit 500', [ctx.orgId])).rows,
    opps: (await tx.query("select id, title from opportunities where organization_id=$1 and status='open' order by created_at desc limit 200", [ctx.orgId])).rows,
    products: (await tx.query('select id, name, sku, unit, price_minor, currency, tax_bp from products where organization_id=$1 and active order by name', [ctx.orgId])).rows,
  }));
  return (<><PageHead title="Oferte"><Drawer label="Ofertă nouă" title="Ofertă nouă"><form action={createQuoteAction} className="grid gap-3 sm:grid-cols-2"><Select label="Client" name="company_id" required options={companies.map((c) => ({ value: c.id, label: c.name }))} /><Select label="Oportunitate (opțional)" name="opportunity_id" options={opps.map((o) => ({ value: o.id, label: o.title }))} /><div><button className="btn btn-primary">Creează oferta</button></div></form></Drawer></PageHead><Flash sp={sp} />
    <div className="card overflow-x-auto p-0">{rows.length ? <table className="tbl"><caption className="sr-only">Oferte</caption><thead><tr><th>Număr</th><th>Client</th><th>Versiune</th><th>Status</th><th>Total</th><th>Valabilă până</th></tr></thead><tbody>{rows.map((r) => (
      <tr key={r.id}><td><Link className="font-medium underline" href={`/quotes/${r.id}`}>{r.number}</Link></td><td>{r.company ?? '—'}</td><td>v{r.version_no}</td><td><span className={`badge ${r.status === 'accepted' ? 'badge-ok' : r.status === 'declined' || r.status === 'expired' ? 'badge-danger' : ''}`}>{label[r.status] ?? r.status}</span></td><td><Money minor={r.total_minor} currency={r.currency} /></td><td>{fmtDate(r.valid_until)}</td></tr>))}</tbody></table> : <Empty>Nicio ofertă încă.</Empty>}</div>
    
    <section className="card mt-4"><h2 className="mb-2 text-sm font-semibold">Catalog produse și servicii</h2>{products.length ? <ul className="mb-3 divide-y divide-[var(--border)] text-sm">{products.map((p) => <li key={p.id} className="flex justify-between py-1.5"><span>{p.name} <span className="text-[var(--muted)]">{p.sku}</span></span><span><Money minor={p.price_minor} currency={p.currency} /> / {p.unit} · TVA {p.tax_bp / 100}%</span></li>)}</ul> : <Empty>Catalogul este gol.</Empty>}
      <Drawer label="Produs nou" title="Produs sau serviciu nou" hashId="product" variant="plain"><form action={createProductAction} className="grid gap-3 sm:grid-cols-3"><Field label="Denumire" name="name" required /><Field label="SKU" name="sku" /><Field label="Unitate" name="unit" defaultValue="buc" /><Field label="Preț (lei)" name="price" required /><Field label="Cost (lei)" name="cost" /><Field label="TVA %" name="tax_pct" defaultValue="19" /><Field label="Categorie" name="category" /><div className="self-end"><button className="btn">Adaugă în catalog</button></div></form></Drawer></section></>);
}
