import type { ReactNode } from 'react';
import { formatMoney } from '@/lib/money';

/** Mesajele (?ok=/?err=) sunt afișate de <ToastHost/> din layout; componenta rămâne pentru compatibilitate. */
export function Flash(_: { sp: { ok?: string; err?: string } }) { return null; }
export const PageHead = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h1 className="text-xl font-semibold">{title}</h1><div className="flex flex-wrap gap-2">{children}</div></div>
);
export const Field = ({ label, name, type = 'text', required, defaultValue, placeholder, step, min }: { label: string; name: string; type?: string; required?: boolean; defaultValue?: string | number; placeholder?: string; step?: string; min?: string }) => (
  <label className="block"><span className="label">{label}{required ? ' *' : ''}</span><input className="input" name={name} type={type} required={required} defaultValue={defaultValue} placeholder={placeholder} step={step} min={min} /></label>
);
export const Select = ({ label, name, options, defaultValue, required }: { label: string; name: string; options: { value: string; label: string }[]; defaultValue?: string; required?: boolean }) => (
  <label className="block"><span className="label">{label}{required ? ' *' : ''}</span>
    <select className="input" name={name} defaultValue={defaultValue} required={required}><option value="">—</option>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
);
export const Planned = ({ children }: { children: ReactNode }) => <span className="badge" title="Funcție planificată, încă indisponibilă">{children} · Planificat</span>;
export const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-sm text-[var(--muted)]">{children}</p>;
export const Money = ({ minor, currency }: { minor: string | number | bigint | null | undefined; currency: string }) => <span className="tabular-nums">{minor == null ? '—' : formatMoney(BigInt(minor), currency)}</span>;
export const fmtDate = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleDateString('ro-RO', { timeZone: 'Europe/Bucharest' }) : '—');
export const fmtDateTime = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleString('ro-RO', { timeZone: 'Europe/Bucharest', dateStyle: 'short', timeStyle: 'short' }) : '—');
export const ConfirmButton = ({ children, message, className = 'btn btn-danger' }: { children: ReactNode; message: string; className?: string }) => (
  <button className={className} data-confirm={message} formNoValidate={false}>{children}</button>
);
