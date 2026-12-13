/**
 * Adaptor de autentificare LOCAL (dezvoltare). Pe Supabase se înlocuiește cu Supabase Auth păstrând aceeași interfață.
 * Nu divulgă existența conturilor la înregistrare/resetare; blochează temporar după eșecuri repetate.
 */
import { z } from 'zod';
import { hashPassword, randomToken, sha256, verifyPassword } from '@/lib/password';
import { newTotpSecret, otpauthUri, verifyTotp } from '@/lib/totp';
import { withService } from './db';
import { kickEmail } from './mailer';

const SESSION_DAYS = 30, MAX_FAILS = 5, LOCK_MIN = 15;
export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(10, 'Parola trebuie să aibă cel puțin 10 caractere').max(200),
  name: z.string().trim().min(2).max(100),
});
export type AuthUser = { id: string; email: string; name: string | null };
export class AuthError extends Error { constructor(public code: 'invalid_credentials' | 'locked' | 'unverified' | 'totp_required' | 'totp_invalid' | 'token_invalid', msg?: string) { super(msg ?? code); } }

async function sendMail(tx: import('./db').Tx, to: string, subject: string, body: string) {
  // Adaptor email: în dezvoltare doar se înregistrează în email_outbox. Trimiterea reală (SMTP/API) se conectează în P0-pas 9.
  await tx.query('insert into email_outbox (to_email, subject, body) values ($1,$2,$3)', [to, subject, body]);
}
const appUrl = () => process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

export async function register(input: unknown): Promise<void> {
  const d = registerSchema.parse(input);
  const hash = await hashPassword(d.password);
  await withService(async (tx) => {
    const ex = await tx.query('select id from auth.users where email=$1', [d.email]);
    if (ex.rowCount) { await sendMail(tx, d.email, 'Cont existent', `Cineva a încercat să creeze un cont cu această adresă. Dacă ai fost tu, autentifică-te sau resetează parola: ${appUrl()}/login`); return; }
    const u = await tx.query('insert into auth.users (email, display_name) values ($1,$2) returning id', [d.email, d.name]);
    const id = u.rows[0].id as string;
    await tx.query('insert into auth.credentials (user_id, password_hash) values ($1,$2)', [id, hash]);
    await tx.query('insert into public.profiles (user_id, display_name) values ($1,$2)', [id, d.name]);
    const t = randomToken();
    await tx.query("insert into auth.tokens (user_id, kind, token_hash, expires_at) values ($1,'verify_email',$2, now() + interval '48 hours')", [id, sha256(t)]);
    await sendMail(tx, d.email, 'Confirmă adresa de email', `Bună, ${d.name}!\n\nConfirmă adresa de email pentru contul tău Relavo:\n${appUrl()}/verify?token=${t}\n\nLinkul este valabil 48 de ore. Dacă nu tu ai creat contul, ignoră acest mesaj.`);
  });
  kickEmail();
}

async function consumeToken(tx: import('./db').Tx, kind: string, token: string): Promise<string> {
  const r = await tx.query("update auth.tokens set used_at = now() where token_hash=$1 and kind=$2 and used_at is null and expires_at > now() returning user_id", [sha256(token), kind]);
  if (!r.rowCount) throw new AuthError('token_invalid', 'Link invalid sau expirat');
  return r.rows[0].user_id as string;
}
export async function verifyEmail(token: string): Promise<void> {
  await withService(async (tx) => { const id = await consumeToken(tx, 'verify_email', token); await tx.query('update auth.users set email_confirmed_at = now() where id=$1', [id]); });
}

export async function login(email: string, password: string, opts: { totp?: string; userAgent?: string } = {}): Promise<{ token: string; user: AuthUser }> {
  const e = email.trim().toLowerCase();
  return withService(async (tx) => {
    const fails = await tx.query("select count(*)::int n from auth.login_attempts where email=$1 and not ok and at > now() - make_interval(mins => $2)", [e, LOCK_MIN]);
    if (fails.rows[0].n >= MAX_FAILS) throw new AuthError('locked', 'Prea multe încercări. Reîncearcă în câteva minute.');
    const r = await tx.query('select u.id, u.email, u.display_name, u.email_confirmed_at, c.password_hash, c.totp_secret, c.totp_enabled from auth.users u join auth.credentials c on c.user_id=u.id where u.email=$1', [e]);
    const row = r.rows[0];
    const ok = await verifyPassword(password, row?.password_hash ?? 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='); // timp constant și când contul lipsește
    if (!row || !ok) { await tx.query('insert into auth.login_attempts (email, ok) values ($1,false)', [e]); await tx.query('commit'); await tx.query('begin'); throw new AuthError('invalid_credentials', 'Email sau parolă incorecte'); }
    if (!row.email_confirmed_at) throw new AuthError('unverified', 'Confirmă adresa de email înainte de autentificare');
    if (row.totp_enabled) {
      if (!opts.totp) throw new AuthError('totp_required', 'Introdu codul din aplicația de autentificare');
      if (!verifyTotp(row.totp_secret, opts.totp)) { await tx.query('insert into auth.login_attempts (email, ok) values ($1,false)', [e]); await tx.query('commit'); await tx.query('begin'); throw new AuthError('totp_invalid', 'Cod invalid'); }
    }
    await tx.query('insert into auth.login_attempts (email, ok) values ($1,true)', [e]);
    await tx.query('delete from auth.login_attempts where email=$1 and not ok', [e]);
    const token = randomToken();
    await tx.query("insert into auth.sessions (user_id, token_hash, expires_at, user_agent) values ($1,$2, now() + make_interval(days => $3), $4)", [row.id, sha256(token), SESSION_DAYS, opts.userAgent ?? null]);
    return { token, user: { id: row.id, email: row.email, name: row.display_name } };
  });
}

export async function getSession(token: string | undefined): Promise<AuthUser | null> {
  if (!token) return null;
  return withService(async (tx) => {
    const r = await tx.query('select u.id, u.email, u.display_name from auth.sessions s join auth.users u on u.id=s.user_id where s.token_hash=$1 and s.revoked_at is null and s.expires_at > now()', [sha256(token)]);
    return r.rows[0] ? { id: r.rows[0].id, email: r.rows[0].email, name: r.rows[0].display_name } : null;
  });
}
export const logout = (token: string) => withService((tx) => tx.query('update auth.sessions set revoked_at = now() where token_hash=$1', [sha256(token)]).then(() => undefined));
export const revokeAllSessions = (userId: string) => withService((tx) => tx.query('update auth.sessions set revoked_at = now() where user_id=$1 and revoked_at is null', [userId]).then(() => undefined));
export const listSessions = (userId: string) => withService((tx) => tx.query('select id, user_agent, created_at, expires_at from auth.sessions where user_id=$1 and revoked_at is null and expires_at > now() order by created_at desc', [userId]).then((r) => r.rows));

export async function requestPasswordReset(email: string): Promise<void> {
  const e = email.trim().toLowerCase();
  await withService(async (tx) => {
    const u = await tx.query('select id from auth.users where email=$1', [e]);
    if (!u.rowCount) return; // răspuns identic: nu divulgăm existența contului
    const t = randomToken();
    await tx.query("insert into auth.tokens (user_id, kind, token_hash, expires_at) values ($1,'reset_password',$2, now() + interval '1 hour')", [u.rows[0].id, sha256(t)]);
    await sendMail(tx, e, 'Resetare parolă', `Ai cerut resetarea parolei Relavo:\n${appUrl()}/reset?token=${t}\n\nLinkul este valabil 1 oră. Dacă nu tu ai cerut, ignoră mesajul; parola ta rămâne neschimbată.`);
  });
  kickEmail();
}
export async function resetPassword(token: string, newPassword: string): Promise<void> {
  z.string().min(10).max(200).parse(newPassword);
  const hash = await hashPassword(newPassword);
  await withService(async (tx) => {
    const id = await consumeToken(tx, 'reset_password', token);
    await tx.query('update auth.credentials set password_hash=$2, updated_at=now() where user_id=$1', [id, hash]);
    await tx.query('update auth.sessions set revoked_at = now() where user_id=$1 and revoked_at is null', [id]); // deconectează toate sesiunile
    await tx.query("update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id=$1", [id]);
  });
}

export async function beginTotpSetup(userId: string, email: string): Promise<{ secret: string; uri: string }> {
  const secret = newTotpSecret();
  await withService((tx) => tx.query('update auth.credentials set totp_secret=$2, totp_enabled=false where user_id=$1', [userId, secret]));
  return { secret, uri: otpauthUri(secret, email) };
}
export async function confirmTotp(userId: string, code: string): Promise<void> {
  await withService(async (tx) => {
    const r = await tx.query('select totp_secret from auth.credentials where user_id=$1', [userId]);
    if (!r.rows[0]?.totp_secret || !verifyTotp(r.rows[0].totp_secret, code)) throw new AuthError('totp_invalid', 'Cod invalid');
    await tx.query('update auth.credentials set totp_enabled=true where user_id=$1', [userId]);
  });
}
export const disableTotp = (userId: string) => withService((tx) => tx.query('update auth.credentials set totp_enabled=false, totp_secret=null where user_id=$1', [userId]).then(() => undefined));
