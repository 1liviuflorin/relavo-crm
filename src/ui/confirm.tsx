'use client';
import { useEffect } from 'react';
/** Confirmare pentru operații distructive: orice buton cu data-confirm cere acordul înainte de trimitere. */
export function ConfirmListener() {
  useEffect(() => {
    const h = (e: MouseEvent) => { const el = (e.target as HTMLElement).closest('[data-confirm]'); if (el && !window.confirm(el.getAttribute('data-confirm') ?? 'Ești sigur?')) e.preventDefault(); };
    document.addEventListener('click', h, true); return () => document.removeEventListener('click', h, true);
  }, []);
  return null;
}
