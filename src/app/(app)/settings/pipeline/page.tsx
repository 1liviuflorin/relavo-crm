import Link from 'next/link';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { addLossReasonAction, addStageAction, deleteStageAction, moveStageAction, toggleLossReasonAction, updateStageAction } from '../../actions';
import { Field, PageHead } from '@/ui/kit';
export const metadata = { title: 'Configurare pipeline' };
const REQ = [['value_minor', 'Valoare'], ['expected_close_date', 'Închidere estimată'], ['next_step', 'Pas următor'], ['company_id', 'Client']];
export default async function PipelineSettings() {
  const ctx = await requireOrg(); const admin = ['owner', 'admin'].includes(ctx.role);
  const { stages, reasons, counts } = await withUser(ctx.user, async (tx) => ({
    stages: (await tx.query('select s.* from stages s join pipelines p on p.id=s.pipeline_id where s.organization_id=$1 and p.is_default order by s.position', [ctx.orgId])).rows,
    reasons: (await tx.query('select id, label, active from loss_reasons where organization_id=$1 order by label', [ctx.orgId])).rows,
    counts: Object.fromEntries((await tx.query('select stage_id, count(*)::int n from opportunities where organization_id=$1 group by 1', [ctx.orgId])).rows.map((r) => [r.stage_id, r.n])) as Record<string, number> }));
  return (<div className="space-y-4"><PageHead title="Configurare pipeline"><Link href="/settings" className="btn">← Setări</Link></PageHead>
    {!admin && <p className="card text-sm text-[var(--muted)]">Doar owner/admin pot modifica etapele.</p>}
    <p className="text-sm text-[var(--muted)]">Câmpurile bifate devin obligatorii când o oportunitate intră în etapă. Etapele „Câștigat” și „Pierdut” sunt fixe ca poziție.</p>
    <div className="stagger space-y-3">{stages.map((s) => (<section key={s.id} className="card"><form action={updateStageAction} className="grid items-end gap-3 md:grid-cols-[1fr_auto]"><input type="hidden" name="id" value={s.id} />
      <div className="grid gap-3 sm:grid-cols-2"><Field label={`Etapă (${s.kind === 'won' ? 'câștigat' : s.kind === 'lost' ? 'pierdut' : 'deschisă'}) · ${counts[s.id] ?? 0} oportunități`} name="name" defaultValue={s.name} required /><Field label="Sarcină automată la intrare" name="auto_task" defaultValue={s.auto_task_title ?? ''} placeholder="ex. Revino la client" />
        <fieldset className="sm:col-span-2"><legend className="label">Câmpuri obligatorii la intrare</legend><div className="flex flex-wrap gap-3 text-sm">{REQ.map(([k, l]) => <label key={k} className="flex cursor-pointer items-center gap-1.5"><input type="checkbox" name={`req_${k}`} defaultChecked={s.required_fields.includes(k)} />{l}</label>)}</div></fieldset></div>
      <div className="flex flex-wrap gap-2">{admin && <button className="btn btn-primary">Salvează</button>}</div></form>
      {admin && s.kind === 'open' && <div className="mt-2 flex gap-2 border-t border-[var(--border)] pt-2"><form action={moveStageAction}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="dir" value="up" /><button className="btn !min-h-8" aria-label="Mută mai sus">↑</button></form><form action={moveStageAction}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="dir" value="down" /><button className="btn !min-h-8" aria-label="Mută mai jos">↓</button></form>
        <form action={deleteStageAction} className="ml-auto"><input type="hidden" name="id" value={s.id} /><button className="btn btn-danger !min-h-8" data-confirm="Ștergi această etapă?">Șterge</button></form></div>}</section>))}</div>
    {admin && <section className="card"><h2 className="mb-2 text-sm font-semibold">Etapă nouă</h2><form action={addStageAction} className="flex gap-2"><div className="flex-1"><Field label="Denumire" name="name" required /></div><div className="self-end"><button className="btn btn-primary">Adaugă</button></div></form></section>}
    <section className="card"><h2 className="mb-2 text-sm font-semibold">Motive de pierdere</h2><ul className="mb-3 flex flex-wrap gap-2">{reasons.map((r) => <li key={r.id}><form action={toggleLossReasonAction}><input type="hidden" name="id" value={r.id} /><button className={`chip !py-1 ${r.active ? '' : 'line-through opacity-50'}`} disabled={!admin} title={r.active ? 'Click pentru a dezactiva' : 'Click pentru a reactiva'}>{r.label}</button></form></li>)}</ul>
      {admin && <form action={addLossReasonAction} className="flex gap-2"><div className="flex-1"><Field label="Motiv nou" name="label" required /></div><div className="self-end"><button className="btn">Adaugă</button></div></form>}</section></div>);
}
