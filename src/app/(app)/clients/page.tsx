import Link from 'next/link';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { createCompanyAction } from '../actions';
import { Drawer } from '@/ui/drawer';
import { Field, PageHead } from '@/ui/kit';
import { ClientsTable } from './clients-table';
export const metadata = { title: 'Clienți' };
export default async function Clients({ searchParams }: { searchParams: Promise<{ q?: string; tag?: string; status?: string; page?: string }> }) {
  const ctx = await requireOrg(); const sp = await searchParams; const q = (sp.q ?? '').trim().slice(0, 80), tag = (sp.tag ?? '').slice(0, 40), status = sp.status === 'archived' ? 'archived' : 'active'; const page = Math.max(1, Number(sp.page ?? 1) || 1); const size = 30;
  const query = new URLSearchParams(Object.entries({ q, tag, status: status === 'active' ? '' : status }).filter(([, v]) => v)).toString();
  const d = await withUser(ctx.user, async (tx) => {
    const where = "c.organization_id=$1 and (($4='active' and c.deleted_at is null) or ($4='archived' and c.deleted_at is not null)) and ($2='' or c.name ilike '%'||$2||'%' or c.cui ilike '%'||$2||'%') and ($3='' or exists (select 1 from taggings tg join tags t on t.id=tg.tag_id where tg.entity_id=c.id and tg.entity_type='company' and t.name=$3))";
    const rows = (await tx.query(`select c.id, c.name, c.cui, c.website, c.status, c.created_at, c.owner_id,
      (select count(*) from contact_company_links l where l.company_id=c.id)::int as contacts, (select count(*) from opportunities o where o.company_id=c.id and o.status='open')::int as open_opps,
      (select coalesce(sum(o.value_minor),0) from opportunities o where o.company_id=c.id and o.status='won' and o.currency=$5) as won_value,
      (select coalesce(json_agg(json_build_object('name', t.name, 'color', t.color) order by t.name), '[]') from taggings tg join tags t on t.id=tg.tag_id where tg.entity_id=c.id and tg.entity_type='company') as tags
      from companies c where ${where} order by c.name limit $6 offset $7`, [ctx.orgId, q, tag, status, ctx.currency, size, (page - 1) * size])).rows;
    return { rows,
      total: (await tx.query(`select count(*)::int n from companies c where ${where}`, [ctx.orgId, q, tag, status])).rows[0].n as number,
      members: (await tx.query('select * from org_members($1)', [ctx.orgId])).rows as { user_id: string; display_name: string }[],
      allTags: (await tx.query('select name from tags where organization_id=$1 order by name', [ctx.orgId])).rows.map((r) => r.name as string),
      views: (await tx.query("select id, name, query from saved_views where organization_id=$1 and module='clients' order by created_at", [ctx.orgId])).rows as { id: string; name: string; query: string }[],
      dups: (await tx.query("select a.id as a_id, a.name as a_name, b.id as b_id, b.name as b_name, case when a.cui is not null and a.cui=b.cui then 'același CUI' else 'aceeași denumire' end as why from companies a join companies b on a.organization_id=b.organization_id and a.id<b.id and a.deleted_at is null and b.deleted_at is null and ((a.cui is not null and a.cui=b.cui) or lower(a.name)=lower(b.name)) where a.organization_id=$1 limit 6", [ctx.orgId])).rows };
  });
  const owner = new Map(d.members.map((m) => [m.user_id, m.display_name]));
  const qs = (p: number) => { const u = new URLSearchParams(query); u.set('page', String(p)); return `?${u}`; };
  return (<div className="space-y-4">
    <PageHead title="Clienți"><Link href="/import" className="btn">⇪ Import</Link><Drawer label="Client nou" title="Client nou"><form action={createCompanyAction} className="space-y-3"><Field label="Denumire" name="name" required /><Field label="CUI" name="cui" /><Field label="Website" name="website" /><Field label="Sursă" name="source" placeholder="recomandare, web, telefon…" /><button className="btn btn-primary w-full">Salvează clientul</button></form></Drawer></PageHead>
    <form className="flex flex-wrap items-center gap-2" role="search"><div className="relative min-w-[14rem] flex-1 max-w-md"><span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]">⌕</span><label className="sr-only" htmlFor="cq">Caută</label><input id="cq" name="q" defaultValue={q} placeholder="Caută după nume sau CUI" className="input !pl-8" /></div>
      <label className="sr-only" htmlFor="ctag">Etichetă</label><select id="ctag" name="tag" defaultValue={tag} className="input !w-auto"><option value="">Toate etichetele</option>{d.allTags.map((t) => <option key={t}>{t}</option>)}</select>
      <label className="sr-only" htmlFor="cst">Status</label><select id="cst" name="status" defaultValue={status} className="input !w-auto"><option value="active">Activi</option><option value="archived">Arhivați</option></select><button className="btn">Filtrează</button></form>
    <ClientsTable currency={ctx.currency} query={query} views={d.views} allTags={d.allTags} rows={d.rows.map((r) => ({ id: r.id, name: r.name, cui: r.cui, website: r.website, status: r.status, contacts: r.contacts, openOpps: r.open_opps, wonValue: Number(r.won_value), createdAt: new Date(r.created_at).toISOString(), owner: r.owner_id ? owner.get(r.owner_id) ?? null : null, tags: r.tags }))} />
    {d.total > size && <p className="flex items-center justify-between text-sm"><span className="text-[var(--muted)]">{d.total} clienți</span><span className="flex gap-2">{page > 1 && <Link className="btn" href={qs(page - 1)}>← Înapoi</Link>}{page * size < d.total && <Link className="btn" href={qs(page + 1)}>Înainte →</Link>}</span></p>}
    {d.dups.length > 0 && <section className="card" aria-label="Posibile duplicate"><h2 className="mb-2 text-sm font-semibold">Posibile duplicate</h2><ul className="divide-y divide-[var(--border)] text-sm">{d.dups.map((x) => <li key={x.a_id + x.b_id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{x.a_name} ↔ {x.b_name} <span className="chip">{x.why}</span></span><Link className="btn !min-h-8" href={`/clients/merge?keep=${x.a_id}&drop=${x.b_id}`}>Compară și unește</Link></li>)}</ul><p className="mt-2 text-xs text-[var(--muted)]">Nimic nu se unește automat: vezi mai întâi previzualizarea.</p></section>}
  </div>);
}
