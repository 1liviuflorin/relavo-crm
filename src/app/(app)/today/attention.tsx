'use client';
import Link from 'next/link';
import { useState } from 'react';
import { assignLeadAction, setTaskStatusAction } from '../actions';

export interface AItem { id: string; title: string; meta?: string; href: string; tone?: 'danger' | 'warn'; tag?: string; action?: 'done' | 'assign' }
export interface ATab { key: string; label: string; items: AItem[] }
export function Attention({ tabs }: { tabs: ATab[] }) {
  const firstWith = tabs.find((t) => t.items.length)?.key ?? tabs[0]!.key; const [cur, setCur] = useState(firstWith); const tab = tabs.find((t) => t.key === cur)!; const total = tabs.reduce((a, t) => a + t.items.length, 0);
  return (<section className="card !p-0" aria-label="Necesită atenție">
    <div className="flex items-center justify-between px-4 pt-4"><h2 className="text-sm font-semibold">Necesită atenție</h2><span className={`chip`} style={{ ['--c' as string]: total ? 'var(--warn)' : 'var(--ok)' }}>{total ? `${total} elemente` : 'totul la zi'}</span></div>
    <div role="tablist" aria-label="Categorii" className="tabs mt-2 px-2">{tabs.map((t) => <button key={t.key} role="tab" aria-selected={cur === t.key} className="tab" onClick={() => setCur(t.key)}>{t.label}{t.items.length > 0 && <span className="ml-1.5 rounded-full bg-[var(--bg)] px-1.5 text-[11px]">{t.items.length}</span>}</button>)}</div>
    <div role="tabpanel" key={cur} className="anim-in min-h-[220px] p-2">{tab.items.length === 0 ? (<div className="grid place-items-center py-12 text-center"><svg width="46" height="46" viewBox="0 0 46 46" fill="none" aria-hidden><circle cx="23" cy="23" r="21" stroke="var(--ok)" strokeWidth="2" opacity=".35" /><path className="check-path" d="M13 24l7 7 13-14" stroke="var(--ok)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" style={{ animationDelay: '.1s' }} /></svg><p className="mt-3 text-sm font-medium">Nimic de făcut aici</p><p className="text-xs text-[var(--muted)]">Ești la zi cu {tab.label.toLowerCase()}.</p></div>) : (
      <ul className="stagger">{tab.items.map((i) => (<li key={i.id} className="group flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-[var(--bg)]"><Link href={i.href} className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{i.title}</span>
        <span className="text-xs text-[var(--muted)]">{i.meta}{i.tag && <span className="chip ml-2" style={{ ['--c' as string]: i.tone === 'danger' ? 'var(--danger)' : 'var(--warn)' }}>{i.tag}</span>}</span></Link>
        {i.action === 'done' && <form action={setTaskStatusAction}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="status" value="done" /><button className="btn !min-h-8 opacity-0 transition-opacity focus:opacity-100 group-hover:opacity-100 max-md:opacity-100">✓ Gata</button></form>}
        {i.action === 'assign' && <form action={assignLeadAction}><input type="hidden" name="id" value={i.id} /><button className="btn !min-h-8 opacity-0 transition-opacity focus:opacity-100 group-hover:opacity-100 max-md:opacity-100">Preia</button></form>}</li>))}</ul>)}</div></section>);
}
