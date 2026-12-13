'use server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { AuthError, login, logout, register, requestPasswordReset, resetPassword, verifyEmail } from '@/server/auth';
import { SESSION_COOKIE, ORG_COOKIE, THEME_COOKIE, cookieOpts, requireUser } from '@/server/session';
import { friendly, str } from '@/server/actions-util';
import { withUser } from '@/server/db';
import { assertRate, RateLimitError } from '@/server/ratelimit';
import { clientIp } from '@/server/session';
import { headers } from 'next/headers';

const go = (path: string, kind: 'ok' | 'err', msg: string): never => redirect(`${path}${path.includes('?') ? '&' : '?'}${kind}=${encodeURIComponent(msg)}`);

export async function registerAction(f: FormData) {
  try { await assertRate(`register:${await clientIp()}`, 6, 3600); await register({ email: str(f, 'email'), password: str(f, 'password'), name: str(f, 'name') }); }
  catch (e) { go('/register', 'err', e instanceof RateLimitError ? e.message : e instanceof Error && e.name === 'ZodError' ? 'Verifică datele: nume, email valid și parolă de minim 10 caractere.' : friendly(e)); }
  go('/login', 'ok', 'Cont creat. Ți-am trimis un email de confirmare.');
}
export async function verifyAction(f: FormData) {
  try { await verifyEmail(str(f, 'token')); } catch (e) { go('/login', 'err', friendly(e)); }
  go('/login', 'ok', 'Email confirmat. Te poți autentifica.');
}
export async function loginAction(f: FormData) {
  const email = str(f, 'email'); let token: string;
  try { await assertRate(`login:${await clientIp()}`, 30, 600); ({ token } = await login(email, String(f.get('password') ?? ''), { totp: str(f, 'totp') || undefined, userAgent: (await headers()).get('user-agent') ?? undefined })); }
  catch (e) {
    if (e instanceof AuthError && e.code === 'totp_required') go(`/login?need2fa=1&email=${encodeURIComponent(email)}`, 'ok', 'Introdu codul din aplicația de autentificare');
    go('/login', 'err', e instanceof AuthError || e instanceof RateLimitError ? e.message : friendly(e));
  }
  (await cookies()).set(SESSION_COOKIE, token!, cookieOpts(60 * 60 * 24 * 30));
  redirect('/today');
}
export async function logoutAction() {
  const c = await cookies(); const t = c.get(SESSION_COOKIE)?.value; if (t) await logout(t);
  c.delete(SESSION_COOKIE); c.delete(ORG_COOKIE); redirect('/login');
}
export async function forgotAction(f: FormData) { try { await assertRate(`forgot:${await clientIp()}`, 6, 3600); await requestPasswordReset(str(f, 'email')); } catch (e) { if (e instanceof RateLimitError) go('/forgot', 'err', e.message); throw e; } go('/login', 'ok', 'Dacă adresa există, ai primit un email cu instrucțiuni.'); }
export async function resetAction(f: FormData) {
  try { await resetPassword(str(f, 'token'), String(f.get('password') ?? '')); } catch (e) { go(`/reset?token=${encodeURIComponent(str(f, 'token'))}`, 'err', friendly(e)); }
  go('/login', 'ok', 'Parola a fost schimbată. Autentifică-te din nou.');
}
export async function switchOrgAction(f: FormData) {
  const user = await requireUser(); const id = str(f, 'org');
  const ok = await withUser(user, async (tx) => (await tx.query('select 1 from memberships where organization_id=$1 and user_id=auth.uid() and status=$2', [id, 'active'])).rowCount);
  if (ok) (await cookies()).set(ORG_COOKIE, id, cookieOpts(60 * 60 * 24 * 365));
  redirect('/today');
}
export async function setThemeAction(f: FormData) {
  (await cookies()).set(THEME_COOKIE, str(f, 'theme') === 'dark' ? 'dark' : 'light', { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
  redirect(str(f, 'back') || '/today');
}

import { beginTotpSetup, confirmTotp, disableTotp, revokeAllSessions } from '@/server/auth';
export async function beginTotpAction() { const u = await requireUser(); await beginTotpSetup(u.id, u.email); redirect('/settings?ok=' + encodeURIComponent('Scanează secretul în aplicația de autentificare și confirmă cu un cod.')); }
export async function confirmTotpAction(f: FormData) {
  const u = await requireUser();
  try { await confirmTotp(u.id, str(f, 'code')); } catch (e) { go('/settings', 'err', friendly(e)); }
  go('/settings', 'ok', 'Autentificarea în doi pași este activă.');
}
export async function disableTotpAction() { const u = await requireUser(); await disableTotp(u.id); go('/settings', 'ok', 'Autentificarea în doi pași a fost dezactivată.'); }
export async function revokeSessionsAction() { const u = await requireUser(); await revokeAllSessions(u.id); (await cookies()).delete(SESSION_COOKIE); redirect('/login'); }
