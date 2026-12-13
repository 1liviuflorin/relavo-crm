import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { createOpportunityAction } from '../actions';
import { Drawer } from '@/ui/drawer';
import { Field, PageHead, Select } from '@/ui/kit';
import { Board } from './board';
export const metadata = { title: 'Pipeline' };
export default async function Pipeline() {
  const ctx = await requireOrg();
  const { stages, opps, companies, reasons } = await withUser(ctx.user, async (tx) => ({
    stages: (await tx.query('select s.id, s.name, s.kind, s.required_fields from stages s join pipelines p on p.id=s.pipeline_id where s.organization_id=$1 and p.is_default order by s.position', [ctx.orgId])).rows,
    opps: (await tx.query(`select o.id, o.title, o.stage_id, o.status, o.value_minor, o.currency, o.next_step, o.expected_close_date, extract(day from now() - o.last_activity_at)::int as inactive, c.name as company from opportunities o left join companies c on c.id=o.company_id
      where o.organization_id=$1 and (o.status='open' or coalesce(o.won_at, o.lost_at) > now() - interval '45 days') order by o.created_at desc limit 400`, [ctx.orgId])).rows,
    companies: (await tx.query('select id, name from companies where organization_id=$1 and deleted_at is null order by name limit 500', [ctx.orgId])).rows,
    reasons: (await tx.query('select id, label from loss_reasons where organization_id=$1 and active', [ctx.orgId])).rows }));
  return (<><PageHead title="Pipeline vânzări"><Drawer label="Oportunitate nouă" title="Oportunitate nouă"><form action={createOpportunityAction} className="space-y-3"><Field label="Titlu" name="title" required /><Select label="Client" name="company_id" options={companies.map((c) => ({ value: c.id, label: c.name }))} /><Field label="Valoare estimată" name="value" placeholder="ex. 12.500" /><Field label="Închidere estimată" name="expected_close_date" type="date" /><Field label="Pas următor" name="next_step" /><button className="btn btn-primary w-full">Creează oportunitatea</button></form></Drawer></PageHead>
    <Board currency={ctx.currency} reasons={reasons} stages={stages.map((s) => ({ id: s.id, name: s.name, kind: s.kind, required: s.required_fields }))}
      opps={opps.map((o) => ({ id: o.id, title: o.title, company: o.company, stageId: o.stage_id, status: o.status, value: o.value_minor == null ? null : Number(o.value_minor), currency: o.currency, nextStep: o.next_step, inactiveDays: o.status === 'open' ? o.inactive ?? 0 : 0, closeDate: o.expected_close_date ? String(o.expected_close_date) : null }))} /></>);
}
