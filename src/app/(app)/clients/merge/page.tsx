import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { mergeCompaniesAction } from '../../actions';
import { PageHead } from '@/ui/kit';
export const metadata = { title: 'Unește clienți' };
type C = { id: string; name: string; cui: string | null; website: string | null; source: string | null; created_at: string };
export default async function Merge({ searchParams }: { searchParams: Promise<{ keep?: string; drop?: string; err?: string }> }) {
  const ctx = await requireOrg(); const { keep, drop } = await searchParams; if (!keep || !drop || !/^[0-9a-f-]{36}$/.test(keep) || !/^[0-9a-f-]{36}$/.test(drop)) notFound();
  const pv = await withUser(ctx.user, async (tx) => { try { return (await tx.query('select merge_preview($1,$2) as p', [keep, drop])).rows[0].p as { keep: C; drop: C; moves: Record<string, number> }; } catch { return null; } });
  if (!pv) return <div className="card"><p className="text-sm">Nu poți uni acești clienți (permisiuni insuficiente sau înregistrări invalide). Doar rolurile cu acces la nivel de organizație pot fuziona.</p><Link className="btn mt-3" href="/clients">← Clienți</Link></div>;
  const lbl: Record<string, string> = { contacts: 'persoane', opportunities: 'oportunități', quotes: 'oferte', projects: 'proiecte', invoices: 'facturi', tasks_notes: 'sarcini și note', tags: 'etichete' };
  const Side = ({ c, role }: { c: C; role: string }) => (<div className="card flex-1"><span className="chip" style={{ ['--c' as string]: role === 'keep' ? 'var(--ok)' : 'var(--danger)' }}>{role === 'keep' ? 'Se păstrează' : 'Se dezactivează'}</span><h2 className="mt-2 text-lg font-semibold">{c.name}</h2><dl className="mt-2 space-y-1 text-sm"><div>CUI: {c.cui ?? '—'}</div><div>Website: {c.website ?? '—'}</div><div>Sursă: {c.source ?? '—'}</div></dl></div>);
  return (<div className="space-y-4"><PageHead title="Unește clienți"><Link href={`/clients/merge?keep=${drop}&drop=${keep}`} className="btn">⇄ Inversează</Link><Link href="/clients" className="btn">Renunță</Link></PageHead>
    <div className="flex flex-col gap-3 md:flex-row"><Side c={pv.keep} role="keep" /><div aria-hidden className="grid place-items-center text-2xl text-[var(--muted)]">→</div><Side c={pv.drop} role="drop" /></div>
    <section className="card"><h2 className="mb-2 text-sm font-semibold">Ce se mută la clientul păstrat</h2><ul className="grid gap-2 sm:grid-cols-3 text-sm">{Object.entries(pv.moves).map(([k, n]) => <li key={k} className="rounded-xl bg-[var(--bg)] p-3"><b className="text-xl">{n}</b><br /><span className="text-[var(--muted)]">{lbl[k] ?? k}</span></li>)}</ul>
      <p className="mt-3 text-xs text-[var(--muted)]">Completăm câmpurile goale (CUI, website, sursă) cu valorile din clientul dezactivat. Istoricul rămâne, iar operațiunea este înregistrată în audit. Clientul dezactivat este arhivat, nu șters.</p>
      <form action={mergeCompaniesAction} className="mt-4"><input type="hidden" name="keep" value={keep} /><input type="hidden" name="drop" value={drop} /><button className="btn btn-primary" data-confirm="Unești definitiv cei doi clienți? Acțiunea nu poate fi anulată din interfață.">Confirmă unirea</button></form></section></div>);
}
