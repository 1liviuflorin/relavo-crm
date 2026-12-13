import { Drawer } from '@/ui/drawer';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { createTaskAction, setTaskStatusAction } from '../actions';
import { Empty, Field, Flash, PageHead, fmtDateTime } from '@/ui/kit';
import Link from 'next/link';
export const metadata = { title: 'Sarcini' };
export default async function Tasks({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; show?: string }> }) {
  const ctx = await requireOrg(); const sp = await searchParams; const done = sp.show === 'done';
  const rows = await withUser(ctx.user, async (tx) => (await tx.query("select id, title, description, due_at, priority, status, (due_at < now() and status='open') as overdue from tasks where organization_id=$1 and status=$2 and title not like 'Notă: %' order by due_at nulls last, created_at desc limit 200", [ctx.orgId, done ? 'done' : 'open'])).rows);
  return (<><PageHead title="Sarcini"><Link className="btn" href={done ? '?' : '?show=done'}>{done ? 'Arată deschise' : 'Arată finalizate'}</Link><Drawer label="Sarcină" title="Sarcină nouă"><form action={createTaskAction} className="grid gap-3 sm:grid-cols-2"><Field label="Titlu" name="title" required /><Field label="Termen" name="due_at" type="datetime-local" />
      <label className="block"><span className="label">Prioritate</span><select name="priority" className="input" defaultValue="normal"><option value="low">Scăzută</option><option value="normal">Normală</option><option value="high">Ridicată</option><option value="urgent">Urgentă</option></select></label><Field label="Descriere" name="description" /><div><button className="btn btn-primary">Creează</button></div></form></Drawer></PageHead><Flash sp={sp} />
    <div className="card overflow-x-auto p-0">{rows.length ? <table className="tbl"><caption className="sr-only">Sarcini</caption><thead><tr><th>Sarcină</th><th>Termen</th><th>Prioritate</th><th></th></tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td><b>{r.title}</b>{r.description && <p className="text-xs text-[var(--muted)]">{r.description}</p>}</td><td>{fmtDateTime(r.due_at)} {r.overdue && <span className="badge badge-danger">întârziată</span>}</td><td><span className={`badge ${r.priority === 'urgent' ? 'badge-danger' : r.priority === 'high' ? 'badge-warn' : ''}`}>{r.priority}</span></td>
      <td><form action={setTaskStatusAction}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value={done ? 'open' : 'done'} /><button className="btn !min-h-8">{done ? 'Redeschide' : 'Gata'}</button></form></td></tr>)}</tbody></table> : <Empty>{done ? 'Nicio sarcină finalizată.' : 'Nicio sarcină deschisă. Bravo!'}</Empty>}</div>
    </>);
}
