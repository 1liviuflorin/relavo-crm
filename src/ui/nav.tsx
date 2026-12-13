'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
export const NAV = [
  { href: '/today', label: 'Astăzi', icon: '◎', group: '' }, { href: '/calendar', label: 'Calendar', icon: '▦', group: '' },
  { href: '/clients', label: 'Clienți', icon: '◉', group: 'Vânzări' }, { href: '/leads', label: 'Cereri', icon: '✦', group: 'Vânzări' }, { href: '/pipeline', label: 'Pipeline', icon: '▤', group: 'Vânzări' }, { href: '/quotes', label: 'Oferte', icon: '❏', group: 'Vânzări' },
  { href: '/tasks', label: 'Sarcini', icon: '☑', group: 'Execuție' }, { href: '/promises', label: 'Promisiuni', icon: '⚑', group: 'Execuție' }, { href: '/projects', label: 'Proiecte', icon: '⬚', group: 'Execuție' },
  { href: '/invoices', label: 'Facturi', icon: '₪', group: 'Bani' }, { href: '/reports', label: 'Rapoarte', icon: '≣', group: 'Bani' },
  { href: '/import', label: 'Import', icon: '⇪', group: 'Instrumente' }, { href: '/billing', label: 'Abonament', icon: '✧', group: 'Cont' }, { href: '/settings', label: 'Setări', icon: '⚙', group: 'Cont' },
];
const active = (p: string, h: string) => p === h || p.startsWith(h + '/');
export function SideLinks({ only, except }: { only?: string; except?: string }) {
  const p = usePathname(); const groups = [...new Set(NAV.map((n) => n.group))].filter((g) => (only === undefined || g === only) && g !== except);
  return <>{groups.map((g) => (<div key={g} className="mb-1">{g && <p className="px-2.5 pb-0.5 pt-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--muted)]">{g}</p>}
    {NAV.filter((n) => n.group === g).map((n) => <Link key={n.href} href={n.href} className="navlink" aria-current={active(p, n.href) ? 'page' : undefined}><span aria-hidden className="w-4 text-center opacity-80">{n.icon}</span>{n.label}</Link>)}</div>))}</>;
}
export function BottomLinks() {
  const p = usePathname(); const main = NAV.filter((n) => ['/today', '/clients', '/pipeline', '/tasks'].includes(n.href)); const more = NAV.filter((n) => !main.includes(n));
  return (<nav aria-label="Navigare principală" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-[var(--border)] bg-[var(--card)] pb-[env(safe-area-inset-bottom)] md:hidden">
    {main.map((n) => <Link key={n.href} href={n.href} aria-current={active(p, n.href) ? 'page' : undefined} className="flex min-h-14 flex-1 flex-col items-center justify-center text-xs aria-[current=page]:font-semibold aria-[current=page]:text-[var(--accent)]"><span aria-hidden className="text-lg">{n.icon}</span>{n.label}</Link>)}
    <details className="relative flex-1"><summary className="flex min-h-14 cursor-pointer list-none flex-col items-center justify-center text-xs"><span aria-hidden className="text-lg">⋯</span>Mai mult</summary>
      <div className="absolute bottom-14 right-0 w-48 rounded-xl border border-[var(--border)] bg-[var(--card)] p-2 shadow-lg">{more.map((n) => <Link key={n.href} href={n.href} className="navlink">{n.icon} {n.label}</Link>)}</div></details></nav>);
}
