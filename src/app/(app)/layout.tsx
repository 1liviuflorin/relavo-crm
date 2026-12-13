import Link from 'next/link';
import { cookies } from 'next/headers';
import { logoutAction, setThemeAction } from '@/app/auth-actions';
import { requireOrg } from '@/server/session';
import { withUser } from '@/server/db';
import { BottomLinks, SideLinks } from '@/ui/nav';
import { CommandPalette } from '@/ui/palette';
import { OrgSwitcher } from '@/ui/org-switcher';
import { fmtDate } from '@/ui/kit';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireOrg();
  const theme = (await cookies()).get('relavo_theme')?.value === 'dark' ? 'dark' : 'light';
  const { notes, admin } = await withUser(ctx.user, async (tx) => ({
    admin: (await tx.query('select is_platform_admin() as a')).rows[0].a as boolean,
    notes: (await tx.query(`
      (select 'task' as k, id, title as t, due_at::date::text as d, '/tasks' as href from tasks where organization_id=$1 and status='open' and due_at < now() order by due_at limit 4)
      union all (select 'promise', id, what, due_date::text, '/promises' from promises where organization_id=$1 and status in ('open','postponed') and due_date < current_date order by due_date limit 4)
      union all (select 'lead', id, name, created_at::date::text, '/leads' from leads where organization_id=$1 and status in ('new','qualified') and owner_id is null order by created_at desc limit 3)
      union all (select 'invoice', id, number, due_date::text, '/invoices' from invoice_balances where organization_id=$1 and outstanding_minor>0 and due_date < current_date order by due_date limit 3)`, [ctx.orgId])).rows as { k: string; id: string; t: string; d: string; href: string }[],
  }));
  const label: Record<string, string> = { task: 'Sarcină întârziată', promise: 'Promisiune depășită', lead: 'Cerere fără responsabil', invoice: 'Factură restantă' };
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[232px_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-[var(--border)] bg-[var(--card)] p-3 md:flex" aria-label="Meniu lateral">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/relavo-logo.png" alt="Relavo" className="brand-logo mb-3 ml-1 mt-1 h-8 w-auto self-start" />
        <nav aria-label="Navigare principală" className="flex-1 overflow-y-auto pl-3 pr-1"><SideLinks except="Cont" />{admin && <Link href="/admin" className="navlink">⛨ Platformă</Link>}</nav>
        <nav aria-label="Cont" className="border-t border-[var(--border)] pl-3 pr-1 pt-2"><SideLinks only="Cont" /></nav>
        <details className="mt-2 border-t border-[var(--border)] pt-2 text-xs"><summary className="cursor-pointer list-none px-2.5 py-1.5 text-[var(--muted)] hover:text-[var(--fg)]">✦ În curând</summary>
          <ul className="space-y-1 px-2.5 pb-1 pt-1 text-[var(--muted)]">{['Email și inbox de echipă', 'Portal client', 'Automatizări vizuale', 'Asistent AI', 'Suport și tichete', 'Marketing'].map((x) => <li key={x}>· {x}</li>)}</ul></details>
      </aside>
      <div className="flex min-w-0 flex-col pb-20 md:pb-0">
        <header className="glass sticky top-0 z-20 flex min-w-0 items-center gap-1.5 sm:gap-2 border-b border-[var(--border)] px-3 py-2 pt-[max(.5rem,env(safe-area-inset-top))]">
          <OrgSwitcher orgs={ctx.orgs} currentId={ctx.orgId} canDemo={!ctx.hasDemo} />
          <CommandPalette />
          <details className="relative"><summary className="btn btn-primary !min-h-9 cursor-pointer list-none" aria-label="Creează">＋<span className="hidden sm:inline"> Creează</span></summary>
            <div className="absolute right-0 z-40 mt-1 w-48 rounded-xl border border-[var(--border)] bg-[var(--card)] p-1.5 shadow-xl" style={{ animation: 'pop-in .15s ease both' }}>
              {[['/clients#new', 'Client'], ['/leads#new', 'Cerere nouă'], ['/pipeline#new', 'Oportunitate'], ['/tasks#new', 'Sarcină'], ['/promises#new', 'Promisiune'], ['/quotes#new', 'Ofertă'], ['/invoices#new', 'Factură (manual)']].map(([h, l]) => <Link key={h} href={h!} className="navlink">{l}</Link>)}</div></details>
          <details className="relative"><summary className="btn !min-h-9 cursor-pointer list-none" aria-label={`${notes.length} notificări`}>🔔{notes.length > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--danger)] px-1 text-[10px] font-bold text-white">{notes.length}</span>}</summary>
            <div className="absolute right-0 z-40 mt-1 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-[var(--border)] bg-[var(--card)] p-2 shadow-xl" style={{ animation: 'pop-in .15s ease both' }}><p className="px-2 pb-1 text-xs font-semibold text-[var(--muted)]">Necesită atenție</p>
              {notes.length ? notes.map((n) => <Link key={n.k + n.id} href={n.href} className="navlink !items-start"><span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--danger)]" /><span className="min-w-0"><span className="block truncate">{n.t}</span><span className="text-[11px] text-[var(--muted)]">{label[n.k]} · {fmtDate(n.d)}</span></span></Link>) : <p className="p-4 text-center text-sm text-[var(--muted)]">Totul la zi ✓</p>}</div></details>
          <form action={setThemeAction} className="hidden sm:block"><input type="hidden" name="theme" value={theme === 'dark' ? 'light' : 'dark'} /><button className="btn !min-h-9" aria-label="Schimbă tema">{theme === 'dark' ? '☀' : '☾'}</button></form>
          <details className="relative"><summary className="btn !min-h-9 cursor-pointer list-none" aria-label="Profil"><span aria-hidden className="grid h-5 w-5 place-items-center rounded-full bg-[var(--accent)] text-[10px] font-bold text-[var(--accent-fg)]">{(ctx.user.name ?? ctx.user.email).slice(0, 1).toUpperCase()}</span></summary>
            <div className="absolute right-0 z-40 mt-1 w-60 rounded-xl border border-[var(--border)] bg-[var(--card)] p-2 text-sm shadow-xl" style={{ animation: 'pop-in .15s ease both' }}><p className="mb-1 break-all px-2 text-[var(--muted)]"><b className="text-[var(--fg)]">{ctx.user.name}</b><br />{ctx.user.email}<br />Rol: {ctx.role}</p>
              <form action={setThemeAction} className="sm:hidden"><input type="hidden" name="theme" value={theme === 'dark' ? 'light' : 'dark'} /><button className="navlink w-full text-left">{theme === 'dark' ? '☀ Temă luminoasă' : '☾ Temă întunecată'}</button></form>
              <Link className="navlink" href="/settings">Setări și securitate</Link><form action={logoutAction}><button className="navlink w-full text-left">Deconectare</button></form></div></details>
        </header>
        {ctx.isDemo && <div role="status" className="border-b border-[var(--warn)] bg-[color-mix(in_srgb,var(--warn)_10%,transparent)] px-4 py-1.5 text-center text-xs text-[var(--warn)]">✦ Organizație demo: toate datele sunt fictive și nu apar în rapoartele firmei tale reale.</div>}
        {!ctx.isDemo && ctx.mode !== 'full' && <div role="status" className={`border-b px-4 py-2 text-sm ${ctx.mode === 'read_only' ? 'border-[var(--danger)] text-[var(--danger)]' : 'border-[var(--warn)] text-[var(--warn)]'}`}>
          {ctx.mode === 'read_only' ? 'Abonamentul a expirat: contul este doar pentru citire. Datele tale nu au fost șterse.' : 'Perioadă de grație: reînnoiește abonamentul pentru a păstra accesul complet.'} <Link className="underline" href="/billing">Vezi abonamentul</Link></div>}
        <main id="main" className="mx-auto w-full max-w-[1200px] p-4 md:p-6">{children}</main>
      </div>
      <BottomLinks />
    </div>
  );
}
