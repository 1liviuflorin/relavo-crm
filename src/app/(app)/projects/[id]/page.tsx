import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { addCostAction, addTimeAction, setProjectStatusAction, toggleChecklistAction, waiveChecklistAction } from '../../actions';
import { Empty, Field, Flash, Money, PageHead, fmtDate } from '@/ui/kit';
import { FilesPanel } from '@/ui/files-panel';
export default async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const ctx = await requireOrg(); const { id } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await withUser(ctx.user, async (tx) => {
    const p = (await tx.query('select p.*, c.name as company from projects p left join companies c on c.id=p.company_id where p.id=$1', [id])).rows[0]; if (!p) return null;
    return { p, items: (await tx.query('select * from project_checklist_items where project_id=$1 order by position', [id])).rows,
      time: (await tx.query('select * from time_entries where project_id=$1 order by worked_on desc', [id])).rows, costs: (await tx.query('select * from direct_costs where project_id=$1 order by incurred_on desc', [id])).rows,
      rev: (await tx.query('select currency, (subtotal_minor - discount_minor) as net from quote_versions where id=$1', [p.quote_version_id])).rows[0] };
  });
  if (!d) notFound();
  // Profitabilitate estimată = venit relevant − costuri directe − cost timp (formula și datele lipsă sunt afișate)
  const missing: string[] = []; let profit: bigint | null = null;
  const costsTotal = d.costs.reduce((a, c) => a + BigInt(c.amount_minor), 0n); const timeNoRate = d.time.filter((t) => t.cost_per_hour_minor == null).length;
  const timeCost = d.time.reduce((a, t) => a + (t.cost_per_hour_minor == null ? 0n : (BigInt(t.minutes) * BigInt(t.cost_per_hour_minor) + 30n) / 60n), 0n);
  if (!d.rev) missing.push('nu există o ofertă acceptată asociată (venit necunoscut)'); else if (d.rev.currency !== ctx.currency) missing.push(`oferta este în ${d.rev.currency}, costurile în ${ctx.currency}: nu se convertește automat`);
  if (!d.time.length) missing.push('nu există timp înregistrat'); if (timeNoRate) missing.push(`${timeNoRate} înregistrări de timp fără cost orar`);
  if (d.rev && d.rev.currency === ctx.currency) profit = BigInt(d.rev.net) - costsTotal - timeCost;
  const status = d.p.status as string;
  return (<><PageHead title={d.p.name}><Link className="btn" href="/projects">← Proiecte</Link></PageHead><Flash sp={sp} />
    <section className="card mb-4 flex flex-wrap items-center gap-2 text-sm"><span>Client: <b>{d.p.company ?? '—'}</b></span><span className={`badge ${status === 'blocked' ? 'badge-danger' : ''}`}>{{ planning: 'în pregătire', blocked: 'blocat', active: 'în execuție', done: 'finalizat' }[status]}</span>{d.p.blocked_reason && <span>Blocaj: {d.p.blocked_reason}</span>}
      <form action={setProjectStatusAction} className="ml-auto flex flex-wrap gap-2"><input type="hidden" name="id" value={id} /><label className="sr-only" htmlFor="reason">Motiv blocaj</label><input id="reason" name="reason" className="input !min-h-8 w-44" placeholder="Motiv (pentru blocaj)" />
        {['planning', 'blocked', 'active', 'done'].filter((s) => s !== status).map((s) => <button key={s} name="status" value={s} className="btn !min-h-8">{{ planning: 'În pregătire', blocked: 'Marchează blocat', active: 'Pornește execuția', done: 'Finalizează' }[s]}</button>)}</form></section>
    <section className="card mb-4"><h2 className="mb-2 text-sm font-semibold">Checklist de pregătire</h2><ul className="divide-y divide-[var(--border)] text-sm">{d.items.map((i) => (<li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className={i.done ? 'line-through opacity-70' : ''}>{i.label}{i.waived_by && <span className="badge badge-warn ml-2" title={i.waive_reason}>excepție: {i.waive_reason}</span>}</span>
      <span className="flex gap-2"><form action={toggleChecklistAction}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="project_id" value={id} /><input type="hidden" name="done" value={String(!i.done)} /><button className="btn !min-h-8">{i.done ? 'Redeschide' : 'Bifează'}</button></form>
        {!i.done && !i.waived_by && <details><summary className="btn !min-h-8 cursor-pointer">Excepție</summary><form action={waiveChecklistAction} className="mt-1 flex gap-1"><input type="hidden" name="id" value={i.id} /><input type="hidden" name="project_id" value={id} /><input name="reason" required className="input !min-h-8" placeholder="Motiv aprobare" aria-label="Motiv excepție" /><button className="btn !min-h-8">Aprobă</button></form></details>}</span></li>))}</ul></section>
    <div className="grid gap-4 md:grid-cols-2">
      <section className="card"><h2 className="mb-2 text-sm font-semibold">Timp lucrat</h2>{d.time.length ? <ul className="mb-2 text-sm">{d.time.map((t) => <li key={t.id}>{fmtDate(t.worked_on)} · {(t.minutes / 60).toFixed(1)} h {t.note ?? ''}</li>)}</ul> : <Empty>Niciun timp.</Empty>}
        <form action={addTimeAction} className="grid grid-cols-2 gap-2"><input type="hidden" name="project_id" value={id} /><Field label="Ore" name="hours" required /><Field label="Cost orar (lei)" name="rate" /><Field label="Notă" name="note" /><div className="self-end"><button className="btn">Adaugă</button></div></form></section>
      <section className="card"><h2 className="mb-2 text-sm font-semibold">Costuri directe</h2>{d.costs.length ? <ul className="mb-2 text-sm">{d.costs.map((c) => <li key={c.id} className="flex justify-between"><span>{c.description}</span><Money minor={c.amount_minor} currency={c.currency} /></li>)}</ul> : <Empty>Niciun cost.</Empty>}
        <form action={addCostAction} className="grid grid-cols-2 gap-2"><input type="hidden" name="project_id" value={id} /><Field label="Descriere" name="description" required /><Field label="Sumă (lei)" name="amount" required /><div><button className="btn">Adaugă</button></div></form></section>
      <div className="md:col-span-2"><FilesPanel user={{ id: ctx.user.id, email: ctx.user.email }} orgId={ctx.orgId} entityType="project" entityId={id} back={`/projects/${id}`} /></div>
      <section className="card md:col-span-2"><h2 className="mb-1 text-sm font-semibold">Profitabilitate estimată</h2><p className="text-xs text-[var(--muted)]">Formulă: venit relevant (oferta acceptată, fără TVA) − costuri directe − cost timp înregistrat. Nu este profit contabil.</p>
        <p className="mt-2 text-lg font-semibold">{profit == null ? 'Nu se poate calcula' : <Money minor={profit} currency={ctx.currency} />}</p>
        {d.rev && d.rev.currency === ctx.currency && <p className="text-xs">Venit <Money minor={d.rev.net} currency={d.rev.currency} /> − costuri <Money minor={costsTotal} currency={ctx.currency} /> − timp <Money minor={timeCost} currency={ctx.currency} /></p>}
        {missing.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs text-[var(--warn)]">{missing.map((m) => <li key={m}>{m}</li>)}</ul>}</section></div></>);
}
