import Link from 'next/link';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { Empty, Flash, PageHead, fmtDate } from '@/ui/kit';
export const metadata = { title: 'Proiecte' };
const st: Record<string, string> = { planning: 'în pregătire', blocked: 'blocat', active: 'în execuție', done: 'finalizat' };
export default async function Projects({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const ctx = await requireOrg(); const sp = await searchParams;
  const rows = await withUser(ctx.user, async (tx) => (await tx.query("select p.id, p.name, p.status, p.due_date, c.name as company, (select count(*) from project_checklist_items i where i.project_id=p.id and i.required and not i.done and i.waived_by is null)::int as missing from projects p left join companies c on c.id=p.company_id where p.organization_id=$1 order by p.created_at desc limit 200", [ctx.orgId])).rows);
  return (<><PageHead title="Proiecte" /><Flash sp={sp} />
    <div className="card overflow-x-auto p-0">{rows.length ? <table className="tbl"><caption className="sr-only">Proiecte</caption><thead><tr><th>Proiect</th><th>Client</th><th>Status</th><th>Pregătire</th><th>Termen</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td><Link className="font-medium underline" href={`/projects/${r.id}`}>{r.name}</Link></td><td>{r.company ?? '—'}</td><td><span className={`badge ${r.status === 'blocked' ? 'badge-danger' : ''}`}>{st[r.status]}</span></td><td>{r.missing ? <span className="badge badge-warn">{r.missing} elemente lipsă</span> : <span className="badge badge-ok">complet</span>}</td><td>{fmtDate(r.due_date)}</td></tr>)}</tbody></table> : <Empty>Proiectele apar automat când o oportunitate este marcată câștigată (sau oferta acceptată).</Empty>}</div></>);
}
