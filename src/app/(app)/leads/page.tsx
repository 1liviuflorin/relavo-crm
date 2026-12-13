import { Drawer } from '@/ui/drawer';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { assignLeadAction, convertLeadAction, createLeadAction } from '../actions';
import { Empty, Field, Flash, PageHead, fmtDate } from '@/ui/kit';
import { scoreLead } from '@/lib/score';
export const metadata = { title: 'Cereri' };
export default async function Leads({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const ctx = await requireOrg(); const sp = await searchParams;
  const rows = await withUser(ctx.user, async (tx) => (await tx.query("select id, name, email, phone, company_name, source, notes, status, owner_id, created_at from leads where organization_id=$1 and status in ('new','qualified') order by created_at desc limit 100", [ctx.orgId])).rows);
  return (<><PageHead title="Cereri (leaduri)"><Drawer label="Cerere nouă" title="Cerere nouă"><form action={createLeadAction} className="grid gap-3 sm:grid-cols-2"><Field label="Nume persoană" name="name" required /><Field label="Companie" name="company_name" /><Field label="Email" name="email" type="email" /><Field label="Telefon" name="phone" /><Field label="Sursă" name="source" placeholder="telefon, recomandare, web…" /><Field label="Notițe" name="notes" />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="assign_me" value="1" defaultChecked /> Atribuie-mi mie</label><div><button className="btn btn-primary">Salvează</button></div></form></Drawer></PageHead><Flash sp={sp} />
    <div className="card overflow-x-auto p-0">{rows.length ? <table className="tbl"><caption className="sr-only">Cereri deschise</caption><thead><tr><th>Scor</th><th>Nume</th><th>Companie</th><th>Contact</th><th>Sursă</th><th>Primită</th><th>Acțiuni</th></tr></thead><tbody>{rows.map((r) => ({ ...r, sc: scoreLead({ ...r, created_at: r.created_at }) })).sort((a, b) => b.sc.score - a.sc.score).map((r) => (
      <tr key={r.id}><td><span className="chip" title={r.sc.reasons.map((x: { points: number; label: string }) => `${x.points > 0 ? '+' : ''}${x.points} ${x.label}`).join('\n')} style={{ ['--c' as string]: r.sc.level === 'cald' ? 'var(--ok)' : r.sc.level === 'mediu' ? 'var(--warn)' : 'var(--muted)' }}>{r.sc.score} · {r.sc.level}</span></td><td className="font-medium">{r.name}{!r.owner_id && <> <span className="badge badge-warn">fără responsabil</span></>}</td><td>{r.company_name ?? '—'}</td><td>{r.email ?? '—'}<br />{r.phone ?? ''}</td><td>{r.source}</td><td>{fmtDate(r.created_at)}</td>
        <td className="flex flex-wrap gap-1">{!r.owner_id && <form action={assignLeadAction}><input type="hidden" name="id" value={r.id} /><button className="btn !min-h-8">Preia</button></form>}
          <form action={convertLeadAction} className="flex gap-1"><input type="hidden" name="id" value={r.id} /><label className="sr-only" htmlFor={`v${r.id}`}>Valoare estimată</label><input id={`v${r.id}`} name="value" placeholder="Valoare (lei)" className="input !min-h-8 w-28" /><button className="btn btn-primary !min-h-8">Convertește</button></form></td></tr>))}</tbody></table> : <Empty>Nu ai cereri deschise.</Empty>}</div>
    <p className="mt-2 text-xs text-[var(--muted)]">Conversia creează (sau reutilizează) compania și persoana și deschide o oportunitate în pipeline, fără duplicate. Formularul public și integrările cu surse externe sunt planificate.</p>
    </>);
}
