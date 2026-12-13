import Link from 'next/link';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { AreaChart, CountUp, Donut, HBars, Ring, Sparkline } from '@/ui/charts';
import { PALETTE } from '@/ui/palette-colors';
import { fmtDate } from '@/ui/kit';
import { Attention, type ATab } from './attention';
export const metadata = { title: 'Astăzi' };
type Row = Record<string, string | number | boolean | null>;
interface Cur { currency: string; amount_minor: string | number }
interface Charts { currency: string; last30: { won: number; won_prev: number; invoiced: number; invoiced_prev: number; collected: number; collected_prev: number }; months: string[]; won: number[]; invoiced: number[]; collected: number[]; new_opps: number[]; new_leads: number[]; funnel: { stage: string; count: number; value: number }[]; sources: { label: string; count: number }[]; win_rate: number | null; avg_cycle_days: number | null }
const others = (rows: Cur[] | undefined, cur: string) => (rows ?? []).filter((r) => r.currency !== cur && Number(r.amount_minor) > 0);

function Delta({ now, prev }: { now: number; prev: number }) {
  if (!prev && !now) return <span className="text-xs text-[var(--muted)]">fără date</span>; if (!prev) return <span className="chip" style={{ ['--c' as string]: 'var(--ok)' }}>nou</span>;
  const d = Math.round(((now - prev) / prev) * 100); return <span className="chip" style={{ ['--c' as string]: d >= 0 ? 'var(--ok)' : 'var(--danger)' }}>{d >= 0 ? '▲' : '▼'} {Math.abs(d)}% vs 30 zile anterioare</span>;
}
function Tile({ label, value, cur, series, color, foot, extra }: { label: string; value: number; cur: string; series: number[]; color: string; foot: React.ReactNode; extra?: string }) {
  return (<div className="card tile"><p className="text-xs font-medium text-[var(--muted)]">{label}</p><p className="mt-1.5 text-[1.45rem] font-bold leading-tight"><CountUp value={value} kind="money0" currency={cur} /></p>
    <div className="mt-1 min-h-[1.5rem]">{foot}</div>{extra && <p className="text-[11px] text-[var(--muted)]">{extra}</p>}<div className="-mb-1 mt-2"><Sparkline data={series} color={color} /></div></div>);
}

export default async function Today() {
  const ctx = await requireOrg();
  const { d, ch, steps } = await withUser(ctx.user, async (tx) => {
    const d = (await tx.query('select today_dashboard($1) as d', [ctx.orgId])).rows[0].d as Record<string, Row[]> & { kpi: Record<string, Cur[] | number> };
    const ch = (await tx.query('select dashboard_charts($1) as c', [ctx.orgId])).rows[0].c as Charts;
    const o = (await tx.query(`select (select legal_name is not null and cui is not null from organizations where id=$1) as profile, (select count(*) from companies where organization_id=$1 and deleted_at is null)::int as companies,
      (select count(*) from opportunities where organization_id=$1)::int as opps, (select count(*) from memberships where organization_id=$1)::int + (select count(*) from invitations where organization_id=$1 and revoked_at is null)::int as team,
      (select count(*) from quote_versions where organization_id=$1 and status <> 'draft')::int as quotes, (select count(*) from external_invoices where organization_id=$1)::int as invoices`, [ctx.orgId])).rows[0];
    return { d, ch, steps: [
      { label: 'Completează datele firmei', done: Boolean(o.profile), href: '/settings' }, { label: 'Adaugă sau importă clienți', done: o.companies > 0, href: '/import' }, { label: 'Creează prima oportunitate', done: o.opps > 0, href: '/pipeline#new' },
      { label: 'Invită un coleg', done: o.team > 1, href: '/settings' }, { label: 'Trimite prima ofertă', done: o.quotes > 0, href: '/quotes#new' }, { label: 'Înregistrează o factură', done: o.invoices > 0, href: '/invoices#new' }] };
  });
  const cur = ch.currency; const k = d.kpi as Record<string, Cur[]>; 
  const openValue = ch.funnel.reduce((a, f) => a + f.value, 0); const openCount = ch.funnel.reduce((a, f) => a + f.count, 0);
  const overdue = (k.overdue ?? []).find((r) => r.currency === cur); const fmtO = (rows: Cur[]) => others(rows, cur).map((r) => `+ ${new Intl.NumberFormat('ro-RO', { style: 'currency', currency: r.currency }).format(Number(r.amount_minor) / 100)}`).join(' · ');
  const hour = Number(new Date().toLocaleString('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Europe/Bucharest' })); const greet = hour < 5 ? 'Noapte bună' : hour < 12 ? 'Bună dimineața' : hour < 18 ? 'Bună ziua' : 'Bună seara';
  const first = (ctx.user.name ?? ctx.user.email).split(/[\s@]/)[0];
  const T = (key: string): Row[] => (d[key] as Row[] | undefined) ?? [];
  const tabs: ATab[] = [
    { key: 'tasks', label: 'Sarcini', items: T('tasks').map((t) => ({ id: String(t.id), title: String(t.title), meta: fmtDate(String(t.due_at)), href: '/tasks', tone: 'danger', tag: t.overdue ? 'întârziată' : undefined, action: 'done' as const })) },
    { key: 'promises', label: 'Promisiuni', items: T('promises').map((p) => ({ id: String(p.id), title: String(p.what), meta: `${p.promised_by} → ${p.promised_to} · ${fmtDate(String(p.due_date))}`, href: '/promises', tone: p.overdue ? 'danger' as const : 'warn' as const, tag: p.overdue ? 'depășită' : 'în curând' })) },
    { key: 'leads', label: 'Cereri', items: T('unassigned_leads').map((l) => ({ id: String(l.id), title: String(l.name), meta: `${l.source ?? 'manual'} · ${fmtDate(String(l.created_at))}`, href: '/leads', action: 'assign' as const, tag: 'fără responsabil', tone: 'warn' as const })) },
    { key: 'opps', label: 'Oportunități', items: [...T('opps_no_next_step').map((o) => ({ id: 'n' + o.id, title: String(o.title), meta: 'fără pas următor', href: `/pipeline/${o.id}`, tone: 'warn' as const, tag: 'pas lipsă' })), ...T('inactive_opps').map((o) => ({ id: 'i' + o.id, title: String(o.title), meta: `ultima activitate ${fmtDate(String(o.last_activity_at))}`, href: `/pipeline/${o.id}`, tone: 'warn' as const, tag: 'inactivă' }))] },
    { key: 'quotes', label: 'Oferte', items: T('quotes_followup').map((q) => ({ id: String(q.id), title: `Revino la oferta ${q.number}`, meta: `trimisă ${fmtDate(String(q.sent_at))}`, href: `/quotes/${q.id}`, tone: 'warn' as const })) },
    { key: 'invoices', label: 'Încasări', items: T('overdue_invoices').map((i) => ({ id: String(i.id), title: `Factura ${i.number}`, meta: `scadentă ${fmtDate(String(i.due_date))} · rest ${new Intl.NumberFormat('ro-RO', { style: 'currency', currency: String(i.currency) }).format(Number(i.outstanding_minor) / 100)}`, href: '/invoices', tone: 'danger' as const, tag: 'restantă' })) },
    { key: 'projects', label: 'Proiecte', items: T('blocked_projects').map((p) => ({ id: String(p.id), title: String(p.name), meta: String(p.blocked_reason ?? 'blocat'), href: `/projects/${p.id}`, tone: 'danger' as const, tag: 'blocat' })) },
  ];
  const done = steps.filter((s) => s.done).length; const showSteps = !ctx.isDemo && done < steps.length;
  return (<div className="space-y-5">
    <section className="hero card flex flex-wrap items-center justify-between gap-4 !p-5 md:!p-6 anim-up"><div><p className="text-sm text-[var(--muted)]">{new Date().toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Bucharest' })}</p>
      <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{greet}, {first}!</h1>
      <p className="mt-1 text-sm text-[var(--muted)]">{tabs.reduce((a, t) => a + t.items.length, 0) ? <>Ai <b className="text-[var(--fg)]">{tabs.reduce((a, t) => a + t.items.length, 0)} elemente</b> care cer atenție azi.</> : 'Ești la zi cu tot. Un moment bun pentru a prospecta.'}</p></div>
      <div className="flex flex-wrap gap-2"><Link href="/leads#new" className="btn">＋ Cerere</Link><Link href="/tasks#new" className="btn">＋ Sarcină</Link><Link href="/quotes#new" className="btn btn-primary">＋ Ofertă</Link></div></section>

    <div className="stagger grid grid-cols-2 gap-3 xl:grid-cols-4">
      <Tile label="Pipeline estimat" value={openValue} cur={cur} series={ch.new_opps.map((n, i) => n * (i + 1))} color="var(--accent)" foot={<span className="text-xs text-[var(--muted)]">{openCount} oportunități deschise</span>} extra={fmtO(k.pipeline_estimated ?? [])} />
      <Tile label="Câștigat · ultimele 30 zile" value={ch.last30.won} cur={cur} series={ch.won} color="#16a34a" foot={<Delta now={ch.last30.won} prev={ch.last30.won_prev} />} />
      <Tile label="Facturat · ultimele 30 zile" value={ch.last30.invoiced} cur={cur} series={ch.invoiced} color="#0ea5e9" foot={<Delta now={ch.last30.invoiced} prev={ch.last30.invoiced_prev} />} extra={fmtO(k.invoiced_30d ?? [])} />
      <Tile label="Încasat · ultimele 30 zile" value={ch.last30.collected} cur={cur} series={ch.collected} color="#f59e0b" foot={<Delta now={ch.last30.collected} prev={ch.last30.collected_prev} />} extra={overdue ? `Restanțe: ${new Intl.NumberFormat('ro-RO', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(Number(overdue.amount_minor) / 100)}` : undefined} />
    </div>

    <div className="grid gap-4 lg:grid-cols-3">
      <section className="card anim-up lg:col-span-2" style={{ animationDelay: '.15s' }}><div className="mb-1 flex items-baseline justify-between"><h2 className="text-sm font-semibold">Evoluția ultimelor 6 luni</h2><span className="hidden text-xs text-[var(--muted)] sm:inline">{cur} · câștigat, facturat și încasat sunt separate</span></div>
        <AreaChart labels={ch.months} currency={cur} series={[{ key: 'won', name: 'Vânzări câștigate', color: PALETTE[1]!, data: ch.won }, { key: 'invoiced', name: 'Facturat', color: PALETTE[4]!, data: ch.invoiced }, { key: 'collected', name: 'Încasat', color: PALETTE[2]!, data: ch.collected }]} /></section>
      <section className="card anim-up" style={{ animationDelay: '.22s' }}><h2 className="mb-3 text-sm font-semibold">Pipeline pe etape <span className="font-normal text-[var(--muted)]">(valoare estimată)</span></h2><HBars kind="money0" currency={cur} items={ch.funnel.map((f) => ({ label: f.stage, value: f.value, sub: `${f.count}` }))} /></section>
    </div>

    <div className="grid gap-4 lg:grid-cols-3">
      <div className="lg:col-span-2"><Attention tabs={tabs} /></div>
      {showSteps ? (<section className="card anim-up" aria-label="Primii pași"><div className="flex items-center gap-4"><Ring value={Math.round((done / steps.length) * 100)} label="gata" /><div><h2 className="text-sm font-semibold">Primii pași</h2><p className="text-xs text-[var(--muted)]">{done} din {steps.length} finalizați</p></div></div>
        <ul className="stagger mt-3 space-y-1">{steps.map((s) => (<li key={s.label}><Link href={s.href} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-[var(--bg)]"><span aria-hidden className={`grid h-5 w-5 place-items-center rounded-full border text-[11px] ${s.done ? 'border-[var(--ok)] bg-[var(--ok)] text-white' : 'border-[var(--border)]'}`}>{s.done ? '✓' : ''}</span><span className={s.done ? 'text-[var(--muted)] line-through' : ''}>{s.label}</span></Link></li>))}</ul></section>)
      : (<section className="card anim-up" aria-label="Surse de cereri"><h2 className="mb-3 text-sm font-semibold">Surse de cereri <span className="font-normal text-[var(--muted)]">(6 luni)</span></h2><Donut items={ch.sources.map((s) => ({ label: s.label, value: s.count }))} center="cereri" />
        <div className="mt-4 flex items-center gap-4 border-t border-[var(--border)] pt-4"><Ring value={Math.round(ch.win_rate ?? 0)} size={64} label="câștig" color="var(--ok)" /><p className="text-xs text-[var(--muted)]">Rata de câștig, din oportunitățile închise.{ch.avg_cycle_days != null && <><br />Ciclu mediu de vânzare: <b className="text-[var(--fg)]">{ch.avg_cycle_days} zile</b></>}</p></div></section>)}
    </div></div>);
}
