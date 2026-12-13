'use client';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CountUp } from '@/ui/charts';
import { toast } from '@/ui/toast';
import { moveOppAction } from '../actions';

export interface BStage { id: string; name: string; kind: 'open' | 'won' | 'lost'; required: string[] }
export interface BOpp { id: string; title: string; company: string | null; stageId: string; status: string; value: number | null; currency: string; nextStep: string | null; inactiveDays: number; closeDate: string | null }
const money = (v: number | null, c: string) => (v == null ? '—' : new Intl.NumberFormat('ro-RO', { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(v / 100));
const FIELD: Record<string, string> = { value_minor: 'valoare', expected_close_date: 'închidere estimată', next_step: 'pas următor', company_id: 'client' };

function Burst() {
  const bits = useMemo(() => Array.from({ length: 18 }, (_, i) => ({ i, dx: `${(Math.random() - 0.5) * 220}px`, dy: `${-40 - Math.random() * 140}px`, rot: `${Math.random() * 540 - 270}deg`, c: ['var(--ok)', 'var(--accent)', 'var(--warn)', '#ec4899'][i % 4]! })), []);
  return <div className="confetti pointer-events-none absolute inset-0 z-10" aria-hidden>{bits.map((b) => <i key={b.i} style={{ background: b.c, ['--dx' as string]: b.dx, ['--dy' as string]: b.dy, ['--rot' as string]: b.rot }} />)}</div>;
}

export function Board({ stages, opps: initial, reasons, currency }: { stages: BStage[]; opps: BOpp[]; reasons: { id: string; label: string }[]; currency: string }) {
  const [opps, setOpps] = useState(initial); const [view, setView] = useState<'board' | 'table'>('board'); const [q, setQ] = useState('');
  const [drag, setDrag] = useState<string | null>(null); const [over, setOver] = useState<string | null>(null); const [party, setParty] = useState<string | null>(null);
  const [lost, setLost] = useState<{ id: string; stage: string } | null>(null); const dlg = useRef<HTMLDialogElement>(null); const [reason, setReason] = useState('');
  useEffect(() => setOpps(initial), [initial]);
  const shown = opps.filter((o) => !q.trim() || `${o.title} ${o.company ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));

  async function move(id: string, stageId: string, reasonId?: string) {
    const o = opps.find((x) => x.id === id); const st = stages.find((s) => s.id === stageId); if (!o || !st || o.stageId === stageId || o.status !== 'open') return;
    if (st.kind === 'lost' && !reasonId) { setLost({ id, stage: stageId }); setReason(reasons[0]?.id ?? ''); dlg.current?.showModal(); return; }
    const prev = opps; setOpps((l) => l.map((x) => (x.id === id ? { ...x, stageId, status: st.kind } : x))); // optimist
    const r = await moveOppAction(id, stageId, reasonId);
    if (!r.ok) { setOpps(prev); toast('err', r.error); return; }
    if (st.kind === 'won') { setParty(stageId); setTimeout(() => setParty(null), 1500); toast('ok', 'Câștigat! 🎉 Proiectul a fost creat automat.'); } else toast('ok', `Mutat în „${st.name}"`);
  }
  const Card = ({ o }: { o: BOpp }) => (
    <article draggable={o.status === 'open'} onDragStart={(e) => { e.dataTransfer.setData('text/plain', o.id); e.dataTransfer.effectAllowed = 'move'; setTimeout(() => setDrag(o.id), 0); /* nu schimba aspectul în dragstart: Chrome anulează drag-ul */ }} onDragEnd={() => { setDrag(null); setOver(null); }}
      data-dragging={drag === o.id} className="kcard card group !p-3 text-sm" aria-label={o.title}>
      <Link href={`/pipeline/${o.id}`} className="block font-medium leading-snug hover:text-[var(--accent)]">{o.title}</Link><p className="truncate text-xs text-[var(--muted)]">{o.company ?? 'fără client'}</p>
      <div className="mt-2 flex items-center justify-between"><b className="tabular-nums">{money(o.value, o.currency)}</b>
        {o.status === 'won' ? <span className="chip" style={{ ['--c' as string]: 'var(--ok)' }}>câștigat</span> : o.status === 'lost' ? <span className="chip" style={{ ['--c' as string]: 'var(--danger)' }}>pierdut</span> : o.inactiveDays >= 7 ? <span className="chip" style={{ ['--c' as string]: 'var(--warn)' }} title="Fără activitate recentă">{o.inactiveDays} zile inactiv</span> : null}</div>
      {o.status === 'open' && !o.nextStep && <p className="mt-1.5 text-[11px] text-[var(--warn)]">⚠ fără pas următor</p>}{o.nextStep && <p className="mt-1.5 truncate text-[11px] text-[var(--muted)]">→ {o.nextStep}</p>}
      {o.status === 'open' && <select aria-label={`Mută „${o.title}"`} className="input !min-h-8 mt-2 hidden text-xs group-hover:block [@media(hover:none)]:block" value={o.stageId} onChange={(e) => move(o.id, e.target.value)}>{stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}</article>);

  return (<div>
    <div className="mb-4 flex flex-wrap items-center gap-2"><div className="relative min-w-[12rem] flex-1 max-w-sm"><span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]">⌕</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrează oportunități…" aria-label="Filtrează" className="input !pl-8" /></div>
      <div className="seg" data-pos={view === 'board' ? 0 : 1} role="group" aria-label="Vizualizare"><span className="seg-pill" aria-hidden /><button type="button" aria-pressed={view === 'board'} onClick={() => setView('board')}>Kanban</button><button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')}>Tabel</button></div></div>
    {view === 'board' ? (<div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-4" role="list" aria-label="Etape">{stages.map((s, ci) => { const col = shown.filter((o) => o.stageId === s.id); const sum = col.filter((o) => o.currency === currency).reduce((a, o) => a + (o.value ?? 0), 0);
      return (<section key={s.id} role="listitem" aria-label={s.name} data-over={over === s.id} className="kcol relative flex w-[17.5rem] shrink-0 flex-col p-1.5" style={{ animation: `fade-up .5s ${ci * 60}ms both` }}
        onDragEnter={(e) => { if (drag) e.preventDefault(); }} onDragOver={(e) => { if (drag) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(s.id); } }} onDragLeave={() => setOver((o) => (o === s.id ? null : o))} onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); setOver(null); void move(id, s.id); }}>
        {party === s.id && <Burst />}
        <header className="mb-2 flex items-baseline justify-between px-1.5"><h2 className="flex items-center gap-1.5 text-sm font-semibold"><i style={{ width: 8, height: 8, borderRadius: 8, background: s.kind === 'won' ? 'var(--ok)' : s.kind === 'lost' ? 'var(--danger)' : 'var(--accent)' }} />{s.name}<span className="rounded-full bg-[var(--bg)] px-1.5 text-[11px] font-normal text-[var(--muted)]">{col.length}</span></h2><span className="text-xs text-[var(--muted)]"><CountUp value={sum} kind="money0" currency={currency} /></span></header>
        {s.required.length > 0 && <p className="mb-1.5 px-1.5 text-[10.5px] text-[var(--muted)]">Necesar: {s.required.map((r) => FIELD[r] ?? r).join(', ')}</p>}
        <div className="flex min-h-[5rem] flex-1 flex-col gap-2">{col.map((o) => <Card key={o.id} o={o} />)}{col.length === 0 && <div className="grid flex-1 place-items-center rounded-xl border border-dashed border-[var(--border)] p-4 text-center text-xs text-[var(--muted)]">{drag ? 'Lasă aici' : 'Nicio oportunitate'}</div>}</div></section>); })}</div>)
    : (<div className="card overflow-x-auto !p-0"><table className="tbl"><caption className="sr-only">Oportunități</caption><thead><tr><th>Oportunitate</th><th>Client</th><th>Etapă</th><th>Valoare</th><th>Pas următor</th><th>Închidere est.</th></tr></thead><tbody>{shown.map((o) => <tr key={o.id}><td><Link className="font-medium hover:text-[var(--accent)]" href={`/pipeline/${o.id}`}>{o.title}</Link></td><td>{o.company ?? '—'}</td><td><span className="chip">{stages.find((s) => s.id === o.stageId)?.name}</span></td><td className="tabular-nums">{money(o.value, o.currency)}</td><td>{o.nextStep ?? <span className="text-[var(--warn)]">lipsește</span>}</td><td>{o.closeDate ? new Date(o.closeDate).toLocaleDateString('ro-RO') : '—'}</td></tr>)}</tbody></table></div>)}
    <p className="mt-1 text-xs text-[var(--muted)]">Trage cardurile între etape (pe telefon folosește selectorul din card). Câmpurile obligatorii ale etapei sunt verificate la mutare.</p>
    <dialog ref={dlg} className="pay-dialog !w-[min(420px,calc(100vw-1.5rem))]" aria-labelledby="lost-t"><div className="p-5"><h2 id="lost-t" className="text-base font-semibold">De ce s-a pierdut oportunitatea?</h2><p className="mb-3 text-sm text-[var(--muted)]">Motivul alimentează rapoartele de pierderi.</p>
      <label className="label" htmlFor="lr">Motiv</label><select id="lr" className="input" value={reason} onChange={(e) => setReason(e.target.value)}>{reasons.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
      <div className="mt-4 flex justify-end gap-2"><button className="btn" onClick={() => { dlg.current?.close(); setLost(null); }}>Anulează</button><button className="btn btn-primary" onClick={() => { const l = lost; dlg.current?.close(); setLost(null); if (l) void move(l.id, l.stage, reason); }}>Marchează pierdută</button></div></div></dialog></div>);
}
