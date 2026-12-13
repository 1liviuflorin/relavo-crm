import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getSession, type AuthUser } from './auth';
import { withUser } from './db';

export const SESSION_COOKIE = 'relavo_session', ORG_COOKIE = 'relavo_org', THEME_COOKIE = 'relavo_theme';
export const cookieOpts = (maxAge: number) => ({ httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: '/', maxAge });

export async function currentUser(): Promise<AuthUser | null> { return getSession((await cookies()).get(SESSION_COOKIE)?.value); }
export async function requireUser(): Promise<AuthUser> { const u = await currentUser(); if (!u) redirect('/login'); return u; }

export interface OrgCtx { user: AuthUser; orgId: string; orgName: string; role: string; mode: string; currency: string; isDemo: boolean; hasDemo: boolean; orgs: { id: string; name: string; demo: boolean }[] }
export async function requireOrg(): Promise<OrgCtx> {
  const user = await requireUser();
  const orgs = await withUser(user, async (tx) => (await tx.query("select o.id, o.name, o.currency, o.is_demo, m.role, org_access_mode(o.id) as mode from memberships m join organizations o on o.id=m.organization_id where m.user_id=auth.uid() and m.status='active' and o.deleted_at is null order by o.created_at")).rows);
  if (!orgs.length) redirect('/onboarding');
  const want = (await cookies()).get(ORG_COOKIE)?.value;
  const cur = orgs.find((o) => o.id === want) ?? orgs[0]!;
  return { user, orgId: cur.id, orgName: cur.name, role: cur.role, mode: cur.mode, currency: cur.currency, isDemo: cur.is_demo, hasDemo: orgs.some((o) => o.is_demo), orgs: orgs.map((o) => ({ id: o.id, name: o.name, demo: o.is_demo })) };
}
export async function clientIp(): Promise<string | null> { return (await headers()).get('x-forwarded-for')?.split(',')[0]?.trim() ?? null; }
