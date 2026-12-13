'use client';
import { useEffect, useRef, type ReactNode } from 'react';

/** Panou lateral pentru formulare: păstrează pagina curată. Se deschide și prin #new (linkurile din meniul „Creează"). */
export function Drawer({ label, title, children, hashId = 'new', variant = 'primary', icon = '+' }: { label: string; title: string; children: ReactNode; hashId?: string; variant?: 'primary' | 'plain'; icon?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const open = () => { if (window.location.hash === `#${hashId}` && ref.current && !ref.current.open) ref.current.showModal(); };
    open(); window.addEventListener('hashchange', open); return () => window.removeEventListener('hashchange', open);
  }, [hashId]);
  const close = () => { ref.current?.close(); if (window.location.hash === `#${hashId}`) history.replaceState(null, '', window.location.pathname + window.location.search); };
  return (<>
    <button type="button" className={`btn ${variant === 'primary' ? 'btn-primary' : ''}`} onClick={() => ref.current?.showModal()}><span aria-hidden>{icon}</span> {label}</button>
    <dialog ref={ref} className="slide-over" aria-labelledby={`${hashId}-t`} onClick={(e) => { if (e.target === ref.current) close(); }} onSubmit={() => setTimeout(close, 60)}>
      <div className="flex h-full flex-col"><div className="flex items-center justify-between border-b border-[var(--border)] p-4"><h2 id={`${hashId}-t`} className="text-base font-semibold">{title}</h2><button type="button" className="btn !min-h-8" onClick={close} aria-label="Închide">✕</button></div>
        <div className="flex-1 overflow-y-auto p-4">{children}</div></div></dialog></>);
}
