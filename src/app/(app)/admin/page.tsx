import { notFound } from 'next/navigation';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { PageHead, fmtDate } from '@/ui/kit';
export const metadata = { title: 'Administrare platformă' };
export default async function Admin() {
  const ctx = await requireOrg();
  const rows = await withUser(ctx.user, async (tx) => { if (!(await tx.query('select is_platform_admin() a')).rows[0].a) return null; return (await tx.query('select * from platform_overview()')).rows; });
  if (!rows) notFound();
  return (<><PageHead title="Administrare platformă" /><p className="card mb-4 text-sm text-[var(--muted)]">Vedere agregată, fiecare deschidere este înregistrată în audit. Nu există acces la datele de business ale firmelor și nici impersonare.</p>
    <div className="card overflow-x-auto p-0"><table className="tbl"><caption className="sr-only">Organizații</caption><thead><tr><th>Organizație</th><th>Plan</th><th>Stare</th><th>Acces</th><th>Membri</th><th>Creată</th></tr></thead><tbody>{rows.map((r) => <tr key={r.organization_id}><td>{r.name}</td><td>{r.plan_code}</td><td>{r.status}</td><td>{r.access_mode}</td><td>{r.members}</td><td>{fmtDate(r.created_at)}</td></tr>)}</tbody></table></div></>);
}
