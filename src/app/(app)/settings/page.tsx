import { requireOrg } from '@/server/session';
import { withService, withUser } from '@/server/db';
import { listSessions } from '@/server/auth';
import { beginTotpAction, confirmTotpAction, disableTotpAction, revokeSessionsAction } from '@/app/auth-actions';
import { changeRoleAction, inviteAction, saveOrgProfileAction } from '../actions';
import { Field, Flash, PageHead, fmtDate, fmtDateTime } from '@/ui/kit';
export const metadata = { title: 'Setări' };
const roles = ['admin', 'manager', 'sales', 'operations', 'support', 'viewer'];
export default async function Settings({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const ctx = await requireOrg(); const sp = await searchParams; const admin = ['owner', 'admin'].includes(ctx.role);
  const d = await withUser(ctx.user, async (tx) => ({
    org: (await tx.query('select * from organizations where id=$1', [ctx.orgId])).rows[0],
    sub: (await tx.query('select s.*, p.name as plan_name, p.price_minor, p.included_users from subscriptions s join plans p on p.code=s.plan_code where s.organization_id=$1', [ctx.orgId])).rows[0],
    invites: admin ? (await tx.query('select email, role, expires_at from invitations where organization_id=$1 and accepted_at is null and revoked_at is null and expires_at > now() order by created_at desc', [ctx.orgId])).rows : [],
  }));
  const sec = await withService(async (tx) => ({ members: (await tx.query("select m.user_id, m.role, m.status, u.email, u.display_name from memberships m join auth.users u on u.id=m.user_id where m.organization_id=$1 order by m.created_at", [ctx.orgId])).rows, cred: (await tx.query('select totp_secret, totp_enabled from auth.credentials where user_id=$1', [ctx.user.id])).rows[0] }));
  const sessions = await listSessions(ctx.user.id);
  const s = d.sub;
  return (<><PageHead title="Setări" /><Flash sp={sp} />
    <div className="grid gap-4 md:grid-cols-2">
      <section className="card"><h2 className="mb-2 text-sm font-semibold">Abonament Relavo</h2>{s ? <dl className="space-y-1 text-sm"><div>Plan: <b>{s.plan_name}</b> ({s.included_users} utilizatori incluși)</div><div>Stare: <b>{s.status}</b> · acces: <b>{ctx.mode}</b></div>{s.trial_ends_at && <div>Perioadă de probă până la {fmtDate(s.trial_ends_at)} (+7 zile de grație, apoi doar-citire)</div>}</dl> : <p className="text-sm">—</p>}
        <p className="mt-2 text-xs text-[var(--muted)]">Statusul abonamentului se activează doar din confirmări Stripe verificate. Limitele (utilizatori) se aplică în baza de date; depășirea nu șterge date. <a className="underline" href="/billing">Plătește sau gestionează abonamentul →</a></p></section>
      <section className="card"><h2 className="mb-2 text-sm font-semibold">Profilul firmei</h2><form action={saveOrgProfileAction} className="grid gap-2 sm:grid-cols-2"><Field label="Denumire legală" name="legal_name" defaultValue={d.org.legal_name ?? ''} /><Field label="CUI" name="cui" defaultValue={d.org.cui ?? ''} /><Field label="Nr. Reg. Com." name="reg_com" defaultValue={d.org.reg_com ?? ''} /><Field label="Adresă" name="address" defaultValue={d.org.address ?? ''} />
        <label className="block"><span className="label">Monedă implicită</span><select name="currency" className="input" defaultValue={d.org.currency}><option>RON</option><option>EUR</option></select></label><Field label="Fus orar" name="timezone" defaultValue={d.org.timezone} />{admin ? <div><button className="btn btn-primary">Salvează</button></div> : <p className="text-xs">Doar owner/admin pot modifica.</p>}</form></section>
      <section className="card md:col-span-2"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-semibold">Pipeline de vânzări</h2><p className="text-xs text-[var(--muted)]">Etape, câmpuri obligatorii, sarcini automate și motive de pierdere.</p></div><a className="btn" href="/settings/pipeline">Configurează pipeline →</a></div></section>
      <section className="card md:col-span-2"><h2 className="mb-2 text-sm font-semibold">Echipă</h2><div className="overflow-x-auto"><table className="tbl"><caption className="sr-only">Membri</caption><thead><tr><th>Utilizator</th><th>Rol</th>{admin && <th></th>}</tr></thead><tbody>{sec.members.map((m) => <tr key={m.user_id}><td>{m.display_name ?? ''} <span className="text-[var(--muted)]">{m.email}</span></td><td><span className="badge">{m.role}</span></td>
        {admin && <td>{m.role !== 'owner' && m.user_id !== ctx.user.id ? <form action={changeRoleAction} className="flex gap-1"><input type="hidden" name="user" value={m.user_id} /><label className="sr-only" htmlFor={`r${m.user_id}`}>Rol</label><select id={`r${m.user_id}`} name="role" defaultValue={m.role} className="input !min-h-8 w-36">{roles.map((r) => <option key={r}>{r}</option>)}</select><button className="btn !min-h-8">Schimbă</button></form> : null}</td>}</tr>)}</tbody></table></div>
        {admin && <><form action={inviteAction} className="mt-3 grid gap-2 sm:grid-cols-3"><Field label="Email invitat" name="email" type="email" required /><label className="block"><span className="label">Rol</span><select name="role" className="input">{roles.map((r) => <option key={r}>{r}</option>)}</select></label><div className="self-end"><button className="btn btn-primary">Trimite invitația</button></div></form>
          {d.invites.length > 0 && <p className="mt-2 text-xs text-[var(--muted)]">Invitații active: {d.invites.map((i) => `${i.email} (${i.role}, expiră ${fmtDate(i.expires_at)})`).join('; ')}</p>}</>}</section>
      <section className="card"><h2 className="mb-2 text-sm font-semibold">Autentificare în doi pași (TOTP)</h2>{sec.cred?.totp_enabled ? <form action={disableTotpAction}><p className="mb-2 text-sm">Activă.</p><button className="btn btn-danger" data-confirm="Dezactivezi 2FA?">Dezactivează</button></form>
        : sec.cred?.totp_secret ? <form action={confirmTotpAction} className="space-y-2"><p className="break-all text-sm">Secret pentru aplicație: <code>{sec.cred.totp_secret}</code></p><Field label="Cod de 6 cifre" name="code" required /><button className="btn btn-primary">Confirmă și activează</button></form>
        : <form action={beginTotpAction}><button className="btn">Configurează 2FA</button></form>}</section>
      <section className="card"><h2 className="mb-2 text-sm font-semibold">Sesiuni active ({sessions.length})</h2><ul className="mb-2 text-xs text-[var(--muted)]">{sessions.slice(0, 5).map((x) => <li key={x.id}>{fmtDateTime(x.created_at)} · {String(x.user_agent ?? '').slice(0, 60)}</li>)}</ul><form action={revokeSessionsAction}><button className="btn btn-danger" data-confirm="Te deconectezi de pe toate dispozitivele?">Deconectează toate sesiunile</button></form></section></div></>);
}
