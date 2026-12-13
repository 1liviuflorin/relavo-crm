'use client';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { formatMoney } from '@/lib/money';

import { PALETTE } from './palette-colors';
export { PALETTE };
const MONTHS = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const monthLabel = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym;
const compact = (n: number) => new Intl.NumberFormat('ro-RO', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
type Kind = 'money' | 'money0' | 'number';
const fmt = (v: number, kind: Kind, currency: string) => (kind === 'money' ? formatMoney(BigInt(Math.round(v)), currency) : kind === 'money0' ? new Intl.NumberFormat('ro-RO', { style: 'currency', currency, maximumFractionDigits: 0 }).format(v / 100) : new Intl.NumberFormat('ro-RO').format(v));
const axis = (v: number, kind: Kind) => compact(kind === 'number' ? v : v / 100);
const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Se declanșează o singură dată, când elementul devine vizibil (animațiile pornesc la momentul potrivit). */
export function useReveal<T extends HTMLElement>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null); const [seen, setSeen] = useState(false);
  useEffect(() => { const el = ref.current; if (!el) return; if (typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setSeen(true); io.disconnect(); } }, { threshold: 0.15 }); io.observe(el); return () => io.disconnect(); }, []);
  return [ref, seen];
}

/** Număr care „numără" până la valoare. */
export function CountUp({ value, kind = 'number', currency = 'RON', className }: { value: number; kind?: Kind; currency?: string; className?: string }) {
  const [shown, setShown] = useState(0); const from = useRef(0); const [ref, seen] = useReveal<HTMLSpanElement>();
  useEffect(() => {
    if (!seen) return; if (reduced()) { setShown(value); return; }
    const start = performance.now(), a = from.current; let raf = 0;
    const tick = (t: number) => { const p = Math.min(1, (t - start) / 900), e = 1 - Math.pow(1 - p, 4); setShown(a + (value - a) * e); if (p < 1) raf = requestAnimationFrame(tick); else from.current = value; };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [value, seen]);
  return <span ref={ref} className={`tabular-nums ${className ?? ''}`}>{fmt(seen ? shown : 0, kind, currency)}</span>;
}

/** Linie netezită (Catmull-Rom -> Bézier). */
function smooth(pts: [number, number][]): string {
  if (pts.length < 2) return '';
  let d = `M${pts[0]![0]},${pts[0]![1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!, p1 = pts[i]!, p2 = pts[i + 1]!, p3 = pts[i + 2] ?? p2;
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  return d;
}

export function Sparkline({ data, color = 'var(--accent)', height = 36 }: { data: number[]; color?: string; height?: number }) {
  const id = useId().replace(/:/g, ''); const [ref, seen] = useReveal<HTMLDivElement>();
  const w = 120, max = Math.max(...data, 1), min = Math.min(...data, 0);
  const pts = data.map((v, i) => [(i / Math.max(1, data.length - 1)) * w, height - 4 - ((v - min) / (max - min || 1)) * (height - 10)] as [number, number]);
  const line = smooth(pts); const last = pts[pts.length - 1];
  return (<div ref={ref} className={seen ? 'ch-in' : ''} style={{ color }} aria-hidden>
    <svg viewBox={`0 0 ${w} ${height}`} width="100%" height={height} preserveAspectRatio="none" className="overflow-visible">
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity=".28" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
      {seen && <><path d={`${line} L${w},${height} L0,${height} Z`} fill={`url(#${id})`} className="ch-area" /><path d={line} pathLength={1} className="ch-line" style={{ stroke: 'currentColor', strokeWidth: 2 }} />
        {last && <g className="ch-idle" style={{ animation: 'area-in .3s 1s both' }}><circle cx={last[0]} cy={last[1]} r="3" fill="currentColor" /><circle cx={last[0]} cy={last[1]} className="ch-pulse" /></g>}</>}
    </svg></div>);
}

export interface Series { key: string; name: string; color: string; data: number[] }
export function AreaChart({ labels, series, kind = 'money', currency = 'RON', height = 260, width = 640 }: { labels: string[]; series: Series[]; kind?: Kind; currency?: string; height?: number; width?: number }) {
  const [ref, seen] = useReveal<HTMLDivElement>(); const [mode, setMode] = useState<'area' | 'bar'>('area');
  const [off, setOff] = useState<Set<string>>(new Set()); const [hover, setHover] = useState<number | null>(null); const gid = useId().replace(/:/g, '');
  const W = width, H = height, L = 40, R = 10, T = 14, B = 26; const act = series.filter((s) => !off.has(s.key));
  const max = useMemo(() => { const m = Math.max(1, ...act.flatMap((s) => s.data)); const p = Math.pow(10, Math.floor(Math.log10(m))); return Math.ceil(m / p * 2) / 2 * p; }, [act]);
  const x = (i: number) => (mode === 'bar' ? L + ((i + 0.5) / labels.length) * (W - L - R) : L + (i / Math.max(1, labels.length - 1)) * (W - L - R)); const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const move = (e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; let best = 0, bd = 1e9; labels.forEach((_, i) => { const d = Math.abs(x(i) - px); if (d < bd) { bd = d; best = i; } }); setHover(best); };
  const bw = Math.min(26, ((W - L - R) / labels.length / (act.length + 1)) * 0.9);
  return (<div ref={ref} className={`relative ${seen ? 'ch-in' : ''}`}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div className="flex flex-wrap gap-2" role="group" aria-label="Serii">{series.map((s) => <button key={s.key} type="button" className="legend-btn" aria-pressed={!off.has(s.key)} onClick={() => setOff((o) => { const n = new Set(o); if (n.has(s.key)) n.delete(s.key); else if (act.length > 1) n.add(s.key); return n; })}><i style={{ background: s.color }} />{s.name}</button>)}</div>
      <div className="seg !p-0.5" data-pos={mode === 'area' ? 0 : 1} role="group" aria-label="Tip grafic" style={{ fontSize: '.75rem' }}><span className="seg-pill" aria-hidden style={{ inset: '2px auto 2px 2px', width: 'calc(50% - 2px)' }} /><button type="button" aria-pressed={mode === 'area'} onClick={() => setMode('area')} className="!px-3 !py-1">Linie</button><button type="button" aria-pressed={mode === 'bar'} onClick={() => setMode('bar')} className="!px-3 !py-1">Bare</button></div></div>
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y" style={{ height: 'auto', aspectRatio: `${W}/${H}` }} onPointerMove={move} onPointerLeave={() => setHover(null)} role="img" aria-label={`Grafic: ${act.map((s) => s.name).join(', ')}`}>
      <defs>{series.map((s) => <linearGradient key={s.key} id={`${gid}${s.key}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={s.color} stopOpacity=".3" /><stop offset="1" stopColor={s.color} stopOpacity="0" /></linearGradient>)}</defs>
      {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(max * t)} y2={y(max * t)} className="ch-grid" /><text x={L - 6} y={y(max * t) + 4} textAnchor="end" fontSize="10" fill="var(--muted)">{axis(max * t, kind)}</text></g>)}
      {labels.map((l, i) => <text key={l} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill={hover === i ? 'var(--fg)' : 'var(--muted)'} fontWeight={hover === i ? 600 : 400}>{monthLabel(l)}</text>)}
      {seen && mode === 'area' && act.map((s) => { const pts = s.data.map((v, i) => [x(i), y(v)] as [number, number]); const d = smooth(pts); return (<g key={s.key + mode}>
        <path d={`${d} L${x(labels.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill={`url(#${gid}${s.key})`} className="ch-area" /><path d={d} pathLength={1} className="ch-line" style={{ stroke: s.color }} /></g>); })}
      {seen && mode === 'bar' && act.map((s, si) => s.data.map((v, i) => <rect key={`${s.key}${i}${mode}`} x={x(i) - (act.length * bw) / 2 + si * bw} y={y(v)} width={bw - 2} height={Math.max(0, y(0) - y(v))} rx="4" className="ch-bar" style={{ fill: s.color, animationDelay: `${i * 60 + si * 40}ms`, opacity: hover === null || hover === i ? 1 : 0.45 }} />))}
      {hover !== null && <g><line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--muted)" strokeDasharray="3 3" />{mode === 'area' && act.map((s) => <circle key={s.key} cx={x(hover)} cy={y(s.data[hover] ?? 0)} r="5" style={{ fill: 'var(--card)', stroke: s.color, strokeWidth: 2.5 }} />)}</g>}
    </svg>
    {hover !== null && <div className="ch-tip" style={{ left: `${(x(hover) / W) * 100}%`, top: '38%' }} role="tooltip"><b>{monthLabel(labels[hover]!)} {labels[hover]!.slice(0, 4)}</b>{act.map((s) => <div key={s.key} className="flex items-center gap-1.5"><i style={{ background: s.color, width: 8, height: 8, borderRadius: 9, display: 'inline-block' }} />{s.name}: {fmt(s.data[hover] ?? 0, kind, currency)}</div>)}</div>}
  </div>);
}

export function Donut({ items, kind = 'number', currency = 'RON', center }: { items: { label: string; value: number; color?: string }[]; kind?: Kind; currency?: string; center?: string }) {
  const [ref, seen] = useReveal<HTMLDivElement>(); const [hov, setHov] = useState<number | null>(null);
  const total = items.reduce((a, b) => a + b.value, 0); const r = 38, C = 2 * Math.PI * r; let acc = 0;
  if (!total) return <p className="py-8 text-center text-sm text-[var(--muted)]">Nu există date în interval.</p>;
  return (<div ref={ref} className={`flex flex-wrap items-center gap-5 ${seen ? 'ch-in' : ''}`}>
    <div className="relative mx-auto h-40 w-40 shrink-0"><svg viewBox="0 0 100 100" className="-rotate-90" role="img" aria-label="Distribuție"><circle cx="50" cy="50" r={r} fill="none" stroke="var(--border)" strokeWidth="11" />
      {seen && items.map((it, i) => { const len = (it.value / total) * C; const el = <circle key={it.label} cx="50" cy="50" r={r} fill="none" strokeWidth={hov === i ? 14 : 11} strokeDasharray={`${Math.max(0, len - 1.5)} ${C}`} strokeDashoffset={-acc} strokeLinecap="butt" onPointerEnter={() => setHov(i)} onPointerLeave={() => setHov(null)} style={{ stroke: it.color ?? PALETTE[i % PALETTE.length], transition: 'stroke-width .2s', animation: `area-in .6s ${i * 120}ms both` }} />; acc += len; return el; })}</svg>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center"><div><p className="text-xl font-bold leading-none"><CountUp value={hov === null ? total : items[hov]!.value} kind={kind} currency={currency} /></p><p className="mt-1 max-w-[5.5rem] truncate text-[11px] text-[var(--muted)]">{hov === null ? center ?? 'total' : items[hov]!.label}</p></div></div></div>
    <ul className="min-w-[8rem] flex-1 space-y-1.5 text-sm">{items.map((it, i) => <li key={it.label} onPointerEnter={() => setHov(i)} onPointerLeave={() => setHov(null)} className="flex items-center justify-between gap-3 rounded-md px-1.5 py-0.5 transition-colors hover:bg-[var(--bg)]"><span className="flex min-w-0 items-center gap-2"><i style={{ background: it.color ?? PALETTE[i % PALETTE.length], width: 9, height: 9, borderRadius: 9, flex: 'none' }} /><span className="truncate">{it.label}</span></span><span className="tabular-nums text-[var(--muted)]">{Math.round((it.value / total) * 100)}%</span></li>)}</ul></div>);
}

export function HBars({ items, kind = 'number', currency = 'RON', color = 'var(--accent)' }: { items: { label: string; value: number; sub?: string }[]; kind?: Kind; currency?: string; color?: string }) {
  const [ref, seen] = useReveal<HTMLUListElement>(); const max = Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return <p className="py-8 text-center text-sm text-[var(--muted)]">Nu există date în interval.</p>;
  return (<ul ref={ref} className="space-y-3">{items.map((it, i) => (<li key={it.label}><div className="mb-1 flex justify-between gap-2 text-sm"><span className="truncate">{it.label}</span><span className="shrink-0 tabular-nums text-[var(--muted)]">{fmt(it.value, kind, currency)}{it.sub ? ` · ${it.sub}` : ''}</span></div>
    <div className="h-2.5 overflow-hidden rounded-full bg-[var(--bg)]">{seen && <div className="ch-hbar h-full rounded-full" style={{ width: `${Math.max(3, (it.value / max) * 100)}%`, background: `linear-gradient(90deg, ${color}, color-mix(in srgb, ${color} 55%, #ec4899))`, animationDelay: `${i * 90}ms` }} />}</div></li>))}</ul>);
}

export function Ring({ value, size = 84, label, color = 'var(--accent)' }: { value: number; size?: number; label?: string; color?: string }) {
  const [ref, seen] = useReveal<HTMLDivElement>(); const r = 36, C = 2 * Math.PI * r; const v = Math.max(0, Math.min(100, value));
  return (<div ref={ref} className="relative shrink-0" style={{ width: size, height: size }}><svg viewBox="0 0 84 84" width={size} height={size} className="-rotate-90" aria-hidden><circle cx="42" cy="42" r={r} fill="none" stroke="var(--border)" strokeWidth="7" />
    <circle cx="42" cy="42" r={r} fill="none" strokeWidth="7" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={seen ? C * (1 - v / 100) : C} style={{ stroke: color, transition: 'stroke-dashoffset 1.2s cubic-bezier(.3,1,.4,1)' }} /></svg>
    <div className="absolute inset-0 grid place-items-center text-center"><span className="text-lg font-bold leading-none"><CountUp value={v} />%<br /><span className="text-[10px] font-normal text-[var(--muted)]">{label}</span></span></div></div>);
}
