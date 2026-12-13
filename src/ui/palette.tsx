'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { NAV } from './nav';

interface Item { id: string; label: string; hint?: string; href: string; group: string; icon: string }
const CREATE: Item[] = [
  { id: 'c1', label: 'Client nou', href: '/clients#new', group: 'Creează', icon: '＋' }, { id: 'c2', label: 'Cerere nouă', href: '/leads#new', group: 'Creează', icon: '＋' },
  { id: 'c3', label: 'Oportunitate nouă', href: '/pipeline#new', group: 'Creează', icon: '＋' }, { id: 'c4', label: 'Sarcină nouă', href: '/tasks#new', group: 'Creează', icon: '＋' },
  { id: 'c5', label: 'Promisiune nouă', href: '/promises#new', group: 'Creează', icon: '＋' }, { id: 'c6', label: 'Ofertă nouă', href: '/quotes#new', group: 'Creează', icon: '＋' },
];
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function CommandPalette() {
  const ref = useRef<HTMLDialogElement>(null); const router = useRouter(); const [q, setQ] = useState(''); const [found, setFound] = useState<Item[]>([]); const [sel, setSel] = useState(0); const [loading, setLoading] = useState(false);
  const open = useCallback(() => { setQ(''); setSel(0); ref.current?.showModal(); }, []);
  useEffect(() => { const h = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ref.current?.open ? ref.current.close() : open(); } }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, [open]);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return; }
    const ctl = new AbortController(); setLoading(true);
    const t = setTimeout(async () => { try { const r = await fetch(`/api/search?q=${encodeURIComponent(q.trim())}`, { signal: ctl.signal }); if (r.ok) setFound(await r.json()); } catch { /* anulat */ } setLoading(false); }, 150);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);
  const local = [...NAV.map((n): Item => ({ id: n.href, label: n.label, href: n.href, group: 'Navigare', icon: n.icon })), ...CREATE].filter((i) => !q.trim() || norm(i.label).includes(norm(q)));
  const all = [...found, ...local]; const groups = [...new Set(all.map((i) => i.group))];
  const go = (i?: Item) => { if (!i) return; ref.current?.close(); router.push(i.href); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(all.length - 1, s + 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); } else if (e.key === 'Enter') { e.preventDefault(); go(all[sel]); }
  };
  useEffect(() => { document.getElementById(`pal-${sel}`)?.scrollIntoView({ block: 'nearest' }); }, [sel]);
  let idx = -1;
  return (<>
    <button type="button" onClick={open} className="input !min-h-9 flex min-w-0 flex-1 items-center gap-2 text-left text-[var(--muted)]" aria-label="Deschide căutarea și comenzile (Ctrl+K)"><span aria-hidden>⌕</span><span className="min-w-0 flex-1 truncate">Caută sau execută o comandă…</span><span className="kbd hidden sm:inline">Ctrl K</span></button>
    <dialog ref={ref} className="palette" aria-label="Căutare globală și comenzi" onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      <div className="flex items-center gap-3 border-b border-[var(--border)] px-4"><span aria-hidden className="text-lg text-[var(--muted)]">⌕</span>
        <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} onKeyDown={onKey} placeholder="Caută clienți, oportunități, oferte sau scrie o comandă…" className="h-14 w-full bg-transparent text-base outline-none" role="combobox" aria-expanded aria-controls="pal-list" aria-label="Caută" />{loading && <span className="spinner text-[var(--muted)]" aria-hidden />}</div>
      <div id="pal-list" role="listbox" className="max-h-[52vh] overflow-y-auto p-2">{all.length === 0 && <p className="p-6 text-center text-sm text-[var(--muted)]">Niciun rezultat pentru „{q}".</p>}
        {groups.map((g) => (<div key={g}><p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">{g}</p>{all.filter((i) => i.group === g).map((i) => { idx++; const k = idx; return (<div key={i.id} id={`pal-${k}`} role="option" aria-selected={sel === k} className="palette-item" onPointerMove={() => setSel(k)} onClick={() => go(i)}><span aria-hidden className="w-5 text-center">{i.icon}</span><span className="flex-1 truncate">{i.label}</span>{i.hint && <span className="truncate text-xs text-[var(--muted)]">{i.hint}</span>}{sel === k && <span className="kbd">↵</span>}</div>); })}</div>))}</div>
      <div className="flex gap-4 border-t border-[var(--border)] px-4 py-2 text-[11px] text-[var(--muted)]"><span><span className="kbd">↑↓</span> navighează</span><span><span className="kbd">↵</span> deschide</span><span><span className="kbd">Esc</span> închide</span></div></dialog></>);
}
