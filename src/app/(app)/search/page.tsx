import Link from 'next/link';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { Empty, PageHead } from '@/ui/kit';
export const metadata = { title: 'Căutare' };
export default async function Search({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requireOrg(); const q = ((await searchParams).q ?? '').trim().slice(0, 80);
  const r = q.length < 2 ? null : await withUser(ctx.user, async (tx) => { const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`; return {
    companies: (await tx.query('select id, name from companies where organization_id=$1 and deleted_at is null and (name ilike $2 or cui ilike $2) limit 10', [ctx.orgId, like])).rows,
    contacts: (await tx.query("select c.id, c.last_name || coalesce(' ' || c.first_name, '') as name, (select company_id from contact_company_links where contact_id=c.id limit 1) as company_id from contacts c where c.organization_id=$1 and c.deleted_at is null and (c.last_name ilike $2 or c.first_name ilike $2 or exists (select 1 from contact_emails e where e.contact_id=c.id and e.value ilike $2)) limit 10", [ctx.orgId, like])).rows,
    opps: (await tx.query('select id, title from opportunities where organization_id=$1 and title ilike $2 limit 10', [ctx.orgId, like])).rows,
    quotes: (await tx.query('select id, number from quotes where organization_id=$1 and number ilike $2 limit 10', [ctx.orgId, like])).rows,
  }; });
  return (<><PageHead title={`Căutare: ${q}`} />{!r ? <Empty>Introdu cel puțin 2 caractere.</Empty> : (<div className="grid gap-3 md:grid-cols-2">
    <section className="card"><h2 className="mb-1 text-sm font-semibold">Clienți</h2>{r.companies.length ? r.companies.map((x) => <p key={x.id}><Link className="underline" href={`/clients/${x.id}`}>{x.name}</Link></p>) : <Empty>—</Empty>}</section>
    <section className="card"><h2 className="mb-1 text-sm font-semibold">Persoane</h2>{r.contacts.length ? r.contacts.map((x) => <p key={x.id}>{x.company_id ? <Link className="underline" href={`/clients/${x.company_id}`}>{x.name}</Link> : x.name}</p>) : <Empty>—</Empty>}</section>
    <section className="card"><h2 className="mb-1 text-sm font-semibold">Oportunități</h2>{r.opps.length ? r.opps.map((x) => <p key={x.id}><Link className="underline" href="/pipeline">{x.title}</Link></p>) : <Empty>—</Empty>}</section>
    <section className="card"><h2 className="mb-1 text-sm font-semibold">Oferte</h2>{r.quotes.length ? r.quotes.map((x) => <p key={x.id}><Link className="underline" href={`/quotes/${x.id}`}>{x.number}</Link></p>) : <Empty>—</Empty>}</section></div>)}</>);
}
