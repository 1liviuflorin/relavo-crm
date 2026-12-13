import Link from 'next/link';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { PageHead } from '@/ui/kit';
export const metadata = { title: 'Calendar' };
interface Ev { day: string; kind: string; text: string; href: string }
const KIND: Record<string, { label: string; color: string }> = { task: { label: 'Sarcină', color: 'var(--accent)' }, promise: { label: 'Promisiune', color: '#ec4899' }, quote: { label: 'Ofertă expiră', color: '#f59e0b' }, invoice: { label: 'Scadență factură', color: 'var(--danger)' }, project: { label: 'Termen proiect', color: '#16a34a' }, opp: { label: 'Pas / închidere', color: '#0ea5e9' } };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export default async function Calendar({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const ctx = await requireOrg(); const sp = await searchParams; const now = new Date(); const m = /^\d{4}-\d{2}$/.test(sp.m ?? '') ? sp.m! : iso(now).slice(0, 7);
  const first = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1); const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7)); const end = new Date(start); end.setDate(start.getDate() + 41);
  const prev = new Date(first.getFullYear(), first.getMonth() - 1, 1), next = new Date(first.getFullYear(), first.getMonth() + 1, 1);
  const evs = await withUser(ctx.user, async (tx) => {
    const p = [ctx.orgId, iso(start), iso(end)]; const tz = "(select timezone from organizations where id=$1)";
    const r = async (sql: string) => (await tx.query(sql, p)).rows as Ev[];
    return [
      ...(await r(`select (due_at at time zone ${tz})::date::text as day, 'task' as kind, title as text, '/tasks' as href from tasks where organization_id=$1 and status='open' and (due_at at time zone ${tz})::date between $2::date and $3::date`)),
      ...(await r("select due_date::text as day, 'promise' as kind, what as text, '/promises' as href from promises where organization_id=$1 and status in ('open','postponed') and due_date between $2::date and $3::date")),
      ...(await r("select v.valid_until::text as day, 'quote' as kind, 'Oferta ' || q.number as text, '/quotes/' || q.id as href from quote_versions v join quotes q on q.id=v.quote_id where v.organization_id=$1 and v.status='sent' and v.valid_until between $2::date and $3::date")),
      ...(await r("select due_date::text as day, 'invoice' as kind, 'Factura ' || number as text, '/invoices' as href from invoice_balances where organization_id=$1 and outstanding_minor>0 and due_date between $2::date and $3::date")),
      ...(await r("select due_date::text as day, 'project' as kind, name as text, '/projects/' || id as href from projects where organization_id=$1 and status <> 'done' and due_date between $2::date and $3::date")),
      ...(await r("select next_step_due::text as day, 'opp' as kind, coalesce(next_step, title) as text, '/pipeline/' || id as href from opportunities where organization_id=$1 and status='open' and next_step_due between $2::date and $3::date")),
      ...(await r("select expected_close_date::text as day, 'opp' as kind, 'Închidere: ' || title as text, '/pipeline/' || id as href from opportunities where organization_id=$1 and status='open' and expected_close_date between $2::date and $3::date")),
    ];
  });
  const by = new Map<string, Ev[]>(); evs.forEach((e) => by.set(e.day.slice(0, 10), [...(by.get(e.day.slice(0, 10)) ?? []), e]));
  const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; }); const today = iso(now);
  const title = first.toLocaleDateString('ro-RO', { month: 'long', year: 'numeric' }); const mm = (d: Date) => iso(d).slice(0, 7);
  const agenda = [...by.entries()].filter(([k]) => k.startsWith(m)).sort(([a], [b]) => a.localeCompare(b));
  return (<div className="space-y-4"><PageHead title="Calendar"><Link className="btn" href={`?m=${mm(prev)}`} aria-label="Luna anterioară">←</Link><Link className="btn" href="?">Azi</Link><Link className="btn" href={`?m=${mm(next)}`} aria-label="Luna următoare">→</Link></PageHead>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs"><h2 className="mr-2 text-lg font-semibold capitalize">{title}</h2>{Object.entries(KIND).map(([k, v]) => <span key={k} className="flex items-center gap-1.5 text-[var(--muted)]"><i style={{ background: v.color, width: 8, height: 8, borderRadius: 8 }} />{v.label}</span>)}</div>
    <div key={m} className="card page-enter hidden !p-0 md:block"><div className="grid grid-cols-7 border-b border-[var(--border)] text-center text-xs text-[var(--muted)]">{['Lun', 'Mar', 'Mie', 'Joi', 'Vin', 'Sâm', 'Dum'].map((d) => <div key={d} className="py-2">{d}</div>)}</div>
      <div className="grid grid-cols-7">{days.map((d) => { const k = iso(d); const list = by.get(k) ?? []; const inM = k.startsWith(m); return (<div key={k} className={`min-h-[104px] border-b border-r border-[var(--border)] p-1.5 ${inM ? '' : 'bg-[var(--bg)] opacity-60'}`}><span className={`mb-1 inline-grid h-6 w-6 place-items-center rounded-full text-xs ${k === today ? 'bg-[var(--accent)] font-bold text-[var(--accent-fg)]' : ''}`}>{d.getDate()}</span>
        <div className="space-y-0.5">{list.slice(0, 3).map((e, i) => <Link key={i} href={e.href} title={`${KIND[e.kind]!.label}: ${e.text}`} className="block truncate rounded px-1.5 py-0.5 text-[11px] transition-transform hover:translate-x-0.5" style={{ background: `color-mix(in srgb, ${KIND[e.kind]!.color} 20%, transparent)`, color: KIND[e.kind]!.color, fontWeight: 500 }}>{e.text}</Link>)}{list.length > 3 && <p className="px-1 text-[10px] text-[var(--muted)]">+{list.length - 3} altele</p>}</div></div>); })}</div></div>
    <div className="card md:hidden" aria-label="Agendă">{agenda.length ? <ul className="stagger space-y-3">{agenda.map(([k, l]) => <li key={k}><p className={`text-xs font-semibold ${k === today ? 'text-[var(--accent)]' : 'text-[var(--muted)]'}`}>{new Date(k).toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'short' })}{k === today ? ' · azi' : ''}</p>{l.map((e, i) => <Link key={i} href={e.href} className="mt-1 flex items-center gap-2 text-sm"><i style={{ background: KIND[e.kind]!.color, width: 8, height: 8, borderRadius: 8, flex: 'none' }} />{e.text}</Link>)}</li>)}</ul> : <p className="py-6 text-center text-sm text-[var(--muted)]">Nimic programat în această lună.</p>}</div></div>);
}
