'use client';
import { Suspense, useEffect, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';

/** Store global: notificările nu se pierd dacă componenta se remontează (ex. la reîmprospătarea paginii după o acțiune de server). */
interface T { id: number; kind: 'ok' | 'err'; text: string }
let items: T[] = []; let seq = 0; const subs = new Set<() => void>(); const EMPTY: T[] = [];
const emit = () => subs.forEach((f) => f());
const dismiss = (id: number) => { items = items.filter((x) => x.id !== id); emit(); };
/** Afișează o notificare (utilizabilă din orice cod client). */
export function toast(kind: 'ok' | 'err', text: string) {
  const t: T = { id: ++seq, kind, text }; items = [...items.slice(-2), t]; emit(); setTimeout(() => dismiss(t.id), kind === 'err' ? 7000 : 4500);
}
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

function List() {
  const list = useSyncExternalStore(subscribe, () => items, () => EMPTY);
  return (<div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-3 md:inset-x-auto md:bottom-5 md:right-5 md:items-end" aria-live="polite">
    {list.map((t) => (<div key={t.id} role={t.kind === 'err' ? 'alert' : 'status'} className="toast card pointer-events-auto flex max-w-sm items-start gap-3 !p-3.5 shadow-xl" style={{ color: t.kind === 'err' ? 'var(--danger)' : 'var(--ok)', ['--dur' as string]: t.kind === 'err' ? '7s' : '4.5s' }}>
      <span aria-hidden className="mt-0.5 text-lg leading-none">{t.kind === 'err' ? '⚠' : '✓'}</span><span className="flex-1 text-sm" style={{ color: 'var(--fg)' }}>{t.text}</span>
      <button className="text-[var(--muted)] hover:text-[var(--fg)]" onClick={() => dismiss(t.id)} aria-label="Închide notificarea">✕</button></div>))}</div>);
}
/** Citește ?ok= / ?err= (după redirecturile acțiunilor) și le transformă în notificări; curăță URL-ul fără navigare. */
function Watch() {
  const sp = useSearchParams();
  useEffect(() => {
    const ok = sp.get('ok'), err = sp.get('err'); if (!ok && !err) return;
    toast(err ? 'err' : 'ok', (err ?? ok)!);
    const u = new URL(window.location.href); u.searchParams.delete('ok'); u.searchParams.delete('err'); window.history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
  }, [sp]);
  return null;
}
export function ToastHost() { return <><List /><Suspense fallback={null}><Watch /></Suspense></>; }
