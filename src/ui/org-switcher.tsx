'use client';
import { switchOrgAction } from '@/app/auth-actions';
import { createDemoOrgAction } from '@/app/(app)/actions';

export function OrgSwitcher({ orgs, currentId, canDemo }: { orgs: { id: string; name: string; demo: boolean }[]; currentId: string; canDemo: boolean }) {
  const cur = orgs.find((o) => o.id === currentId);
  return (<details className="relative"><summary className="btn !min-h-9 cursor-pointer list-none gap-2 !px-2.5 sm:pr-2" aria-label="Schimbă organizația"><span aria-hidden className="grid h-5 w-5 place-items-center rounded-md bg-[var(--accent)] text-[10px] font-bold text-[var(--accent-fg)]">{(cur?.name ?? '?').slice(0, 1).toUpperCase()}</span><span className="hidden max-w-[9rem] truncate sm:inline">{cur?.name}</span><span aria-hidden className="hidden text-xs opacity-60 sm:inline">▾</span></summary>
    <div className="absolute left-0 z-40 mt-1 w-64 rounded-xl border border-[var(--border)] bg-[var(--card)] p-1.5 shadow-xl" style={{ animation: 'pop-in .15s ease both' }}>
      {orgs.map((o) => (<form key={o.id} action={switchOrgAction}><input type="hidden" name="org" value={o.id} /><button className="navlink w-full text-left" aria-current={o.id === currentId ? 'page' : undefined}><span className="min-w-0 flex-1 truncate">{o.name}</span>{o.demo && <span className="chip" style={{ ['--c' as string]: 'var(--warn)' }}>demo</span>}</button></form>))}
      <div className="my-1 border-t border-[var(--border)]" /><a className="navlink" href="/onboarding">＋ Organizație nouă</a>
      {canDemo && <form action={createDemoOrgAction}><button className="navlink w-full text-left">✦ Creează organizație demo<span className="block text-[11px] font-normal opacity-70">date fictive, ca să încerci totul</span></button></form>}</div></details>);
}
