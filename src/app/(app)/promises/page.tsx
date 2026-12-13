import Link from 'next/link';
import { Drawer } from '@/ui/drawer';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { createPromiseAction, promiseActionAction } from '../actions';
import { Empty, Field, Flash, PageHead, fmtDate, fmtDateTime } from '@/ui/kit';
export const metadata = { title: 'Registrul promisiunilor' };
export default async function Promises({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; show?: string }> }) {
  const ctx = await requireOrg(); const sp = await searchParams; const all = sp.show === 'all';
  const { rows, events } = await withUser(ctx.user, async (tx) => ({
    rows: (await tx.query(`select id, direction, promised_by, promised_to, what, due_date, status, evidence, (due_date < current_date and status in ('open','postponed')) as overdue from promises where organization_id=$1 ${all ? '' : "and status in ('open','postponed')"} order by due_date limit 200`, [ctx.orgId])).rows,
    events: (await tx.query('select promise_id, kind, reason, old_due, new_due, at from promise_events where organization_id=$1 order by at', [ctx.orgId])).rows,
  }));
  const A = ({ id, kind, label, field }: { id: string; kind: string; label: string; field: string }) => (<form action={promiseActionAction} className="mt-2 space-y-1"><input type="hidden" name="id" value={id} /><input type="hidden" name="kind" value={kind} />
    {kind === 'postpone' && <Field label="Noul termen" name="new_due" type="date" required />}<Field label={field} name="text" required={kind !== 'fulfil'} /><button className={`btn !min-h-8 ${kind === 'cancel' ? 'btn-danger' : ''}`} data-confirm={kind === 'cancel' ? 'Anulezi promisiunea? Istoricul rămâne păstrat.' : undefined}>{label}</button></form>);
  return (<><PageHead title="Registrul promisiunilor"><Link className="btn" href={all ? '?' : '?show=all'}>{all ? 'Doar active' : 'Arată toate'}</Link><Drawer label="Promisiune" title="Promisiune nouă"><form action={createPromiseAction} className="grid gap-3 sm:grid-cols-2"><label className="block"><span className="label">Cine a promis</span><select name="direction" className="input"><option value="ours">Noi (către client)</option><option value="client">Clientul (către noi)</option></select></label><Field label="Cealaltă parte (client / persoană)" name="party" placeholder="ex. Mobilier Prim" /><Field label="Ce s-a promis" name="what" required placeholder="Trimit oferta joi" /><Field label="Termen" name="due_date" type="date" required /><div><button className="btn btn-primary">Înregistrează</button></div></form></Drawer></PageHead><Flash sp={sp} />
    <div className="space-y-3">{rows.length ? rows.map((r) => (<article key={r.id} className="card text-sm"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-medium">{r.what}</p><p className="text-xs text-[var(--muted)]">{r.promised_by} → {r.promised_to} · termen {fmtDate(r.due_date)}</p></div>
      <div className="flex gap-1"><span className="badge">{r.direction === 'ours' ? 'promis de noi' : 'promis de client'}</span><span className={`badge ${r.status === 'fulfilled' ? 'badge-ok' : r.overdue ? 'badge-danger' : ''}`}>{r.overdue ? 'depășită' : r.status}</span></div></div>
      {r.evidence && <p className="mt-1 text-xs">Dovadă: {r.evidence}</p>}
      <details className="mt-2"><summary className="cursor-pointer text-xs underline">Istoric ({events.filter((e) => e.promise_id === r.id).length})</summary><ul className="mt-1 text-xs text-[var(--muted)]">{events.filter((e) => e.promise_id === r.id).map((e, i) => <li key={i}>{fmtDateTime(e.at)} · {e.kind}{e.new_due ? ` → ${fmtDate(e.new_due)}` : ''}{e.reason ? ` · ${e.reason}` : ''}</li>)}</ul></details>
      {(r.status === 'open' || r.status === 'postponed') && <div className="mt-2 grid gap-2 sm:grid-cols-3"><details><summary className="btn !min-h-8 cursor-pointer">Îndeplinită</summary><A id={r.id} kind="fulfil" label="Confirmă" field="Dovadă (opțional)" /></details><details><summary className="btn !min-h-8 cursor-pointer">Amână</summary><A id={r.id} kind="postpone" label="Amână" field="Motiv" /></details><details><summary className="btn !min-h-8 cursor-pointer">Anulează</summary><A id={r.id} kind="cancel" label="Anulează" field="Motiv" /></details></div>}</article>)) : <div className="card"><Empty>Nicio promisiune activă.</Empty></div>}</div>
    </>);
}
