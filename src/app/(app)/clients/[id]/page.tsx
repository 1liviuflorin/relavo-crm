import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { addNoteAction, createContactAction } from '../../actions';
import { Empty, Field, Flash, Money, PageHead, Planned, fmtDate, fmtDateTime } from '@/ui/kit';
import { FilesPanel } from '@/ui/files-panel';
export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const ctx = await requireOrg(); const { id } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await withUser(ctx.user, async (tx) => {
    const company = (await tx.query('select * from companies where id=$1 and deleted_at is null', [id])).rows[0]; if (!company) return null;
    const q = async (sql: string) => (await tx.query(sql, [id])).rows;
    return { company,
      contacts: await q("select c.id, c.last_name, c.first_name, c.position, (select value from contact_emails e where e.contact_id=c.id order by is_primary desc limit 1) as email, (select value from contact_phones p where p.contact_id=c.id order by is_primary desc limit 1) as phone from contacts c join contact_company_links l on l.contact_id=c.id where l.company_id=$1 and c.deleted_at is null order by c.last_name"),
      opps: await q('select o.id, o.title, o.status, o.value_minor, o.currency, s.name as stage from opportunities o join stages s on s.id=o.stage_id where o.company_id=$1 order by o.created_at desc'),
      quotes: await q('select id, number, status, total_minor, currency, sent_at from quotes_overview where company_id=$1 order by created_at desc'),
      projects: await q('select id, name, status from projects where company_id=$1 order by created_at desc'),
      invoices: await q('select id, number, currency, total_minor, paid_minor, outstanding_minor, due_date from invoice_balances where company_id=$1 order by due_date desc'),
      timeline: await q(`select 'sarcină/notă' as kind, title as text, coalesce(completed_at, due_at, created_at) as at from tasks where entity_type='company' and entity_id=$1
        union all select 'promisiune', what, created_at from promises where entity_type='company' and entity_id=$1
        union all select 'ofertă', number || ' · ' || status, coalesce(sent_at, created_at) from quotes_overview where company_id=$1
        union all select 'oportunitate', title || ' · ' || status, created_at from opportunities where company_id=$1 order by at desc limit 30`),
    };
  });
  if (!d) notFound();
  return (<>
    <PageHead title={d.company.name}><Link href="/clients" className="btn">← Clienți</Link></PageHead><Flash sp={sp} />
    <section className="card mb-4 grid gap-2 text-sm sm:grid-cols-4" aria-label="Rezumat"><p><span className="label">CUI</span>{d.company.cui ?? '—'}</p><p><span className="label">Website</span>{d.company.website ?? '—'}</p><p><span className="label">Sursă</span>{d.company.source ?? '—'}</p><p><span className="label">Status</span>{d.company.status}</p></section>
    <div className="grid gap-4 md:grid-cols-2">
      <section className="card"><h2 className="mb-2 text-sm font-semibold">Persoane de contact</h2>{d.contacts.length ? <ul className="divide-y divide-[var(--border)] text-sm">{d.contacts.map((c) => <li key={c.id} className="py-2"><b>{[c.first_name, c.last_name].filter(Boolean).join(' ')}</b> <span className="text-[var(--muted)]">{c.position}</span><br />{c.email ?? '—'} · {c.phone ?? '—'}</li>)}</ul> : <Empty>Nicio persoană asociată.</Empty>}
        <details className="mt-2"><summary className="btn">+ Persoană</summary><form action={createContactAction} className="mt-2 grid gap-2 sm:grid-cols-2"><input type="hidden" name="company_id" value={id} /><Field label="Nume" name="last_name" required /><Field label="Prenume" name="first_name" /><Field label="Funcție" name="position" /><Field label="Email" name="email" type="email" /><Field label="Telefon" name="phone" /><div className="self-end"><button className="btn btn-primary">Salvează</button></div></form></details></section>
      <section className="card"><h2 className="mb-2 text-sm font-semibold">Oportunități</h2>{d.opps.length ? <ul className="divide-y divide-[var(--border)] text-sm">{d.opps.map((o) => <li key={o.id} className="flex justify-between py-2"><Link className="underline" href="/pipeline">{o.title}</Link><span><span className="badge">{o.stage}</span> <Money minor={o.value_minor} currency={o.currency} /></span></li>)}</ul> : <Empty>Nicio oportunitate.</Empty>}</section>
      <section className="card"><h2 className="mb-2 text-sm font-semibold">Oferte</h2>{d.quotes.length ? <ul className="divide-y divide-[var(--border)] text-sm">{d.quotes.map((o) => <li key={o.id} className="flex justify-between py-2"><Link className="underline" href={`/quotes/${o.id}`}>{o.number}</Link><span><span className="badge">{o.status}</span> <Money minor={o.total_minor} currency={o.currency} /></span></li>)}</ul> : <Empty>Nicio ofertă.</Empty>}</section>
      <section className="card"><h2 className="mb-2 text-sm font-semibold">Proiecte</h2>{d.projects.length ? <ul className="divide-y divide-[var(--border)] text-sm">{d.projects.map((p) => <li key={p.id} className="flex justify-between py-2"><Link className="underline" href={`/projects/${p.id}`}>{p.name}</Link><span className="badge">{p.status}</span></li>)}</ul> : <Empty>Niciun proiect.</Empty>}</section>
      <section className="card"><h2 className="mb-2 text-sm font-semibold">Facturi și încasări <span className="badge">manual</span></h2>{d.invoices.length ? <ul className="divide-y divide-[var(--border)] text-sm">{d.invoices.map((i) => <li key={i.id} className="flex justify-between py-2"><span>{i.number} · scadent {fmtDate(i.due_date)}</span><span>rest <Money minor={i.outstanding_minor} currency={i.currency} /></span></li>)}</ul> : <Empty>Nicio factură înregistrată.</Empty>}</section>
      <FilesPanel user={{ id: ctx.user.id, email: ctx.user.email }} orgId={ctx.orgId} entityType="company" entityId={id} back={`/clients/${id}`} />
      <section className="card"><h2 className="mb-2 text-sm font-semibold">Conversații și tichete <Planned>P2/P3</Planned></h2><p className="text-sm text-[var(--muted)]">Emailul și tichetele de suport vor apărea aici în etapele următoare.</p></section>
      <section className="card md:col-span-2"><h2 className="mb-2 text-sm font-semibold">Cronologie</h2>{d.timeline.length ? <ul className="text-sm">{d.timeline.map((t, i) => <li key={i} className="flex gap-2 border-b border-[var(--border)] py-1.5"><span className="w-28 shrink-0 text-xs text-[var(--muted)]">{fmtDateTime(t.at)}</span><span className="badge">{t.kind}</span><span>{t.text}</span></li>)}</ul> : <Empty>Nicio activitate încă.</Empty>}
        <form action={addNoteAction} className="mt-3 flex gap-2"><input type="hidden" name="back" value={`/clients/${id}`} /><input type="hidden" name="entity_type" value="company" /><input type="hidden" name="entity_id" value={id} /><label className="sr-only" htmlFor="note">Notă</label><input id="note" name="note" required className="input" placeholder="Adaugă o notă internă…" /><button className="btn">Salvează nota</button></form></section>
    </div></>);
}
