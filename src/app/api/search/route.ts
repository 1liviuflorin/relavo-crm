import { NextResponse } from 'next/server';
import { currentUser, ORG_COOKIE } from '@/server/session';
import { withUser } from '@/server/db';
import { cookies } from 'next/headers';
import { limit } from '@/server/ratelimit';

export async function GET(req: Request) {
  const user = await currentUser(); if (!user) return NextResponse.json([], { status: 401 });
  if (!(await limit(`search:${user.id}`, 90, 60))) return NextResponse.json([], { status: 429 });
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 80); if (q.length < 2) return NextResponse.json([]);
  const want = (await cookies()).get(ORG_COOKIE)?.value; const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
  const out = await withUser(user, async (tx) => {
    // organizația vine din membership-urile reale ale utilizatorului, nu doar din cookie
    const orgs = (await tx.query("select organization_id from memberships where user_id=auth.uid() and status='active' order by created_at")).rows.map((r) => r.organization_id as string);
    const org = orgs.includes(want ?? '') ? want! : orgs[0]; if (!org) return [];
    const c = await tx.query('select id, name, cui from companies where organization_id=$1 and deleted_at is null and (name ilike $2 or cui ilike $2) order by name limit 5', [org, like]);
    const p = await tx.query("select c.id, c.last_name || coalesce(' ' || c.first_name, '') as name, (select company_id from contact_company_links where contact_id=c.id limit 1) as company_id from contacts c where c.organization_id=$1 and c.deleted_at is null and (c.last_name ilike $2 or c.first_name ilike $2 or exists (select 1 from contact_emails e where e.contact_id=c.id and e.value ilike $2)) limit 5", [org, like]);
    const o = await tx.query('select id, title, status from opportunities where organization_id=$1 and title ilike $2 limit 5', [org, like]);
    const qu = await tx.query('select id, number from quotes where organization_id=$1 and number ilike $2 limit 5', [org, like]);
    return [
      ...c.rows.map((x) => ({ id: `co${x.id}`, label: x.name, hint: x.cui ?? 'client', href: `/clients/${x.id}`, group: 'Clienți', icon: '◉' })),
      ...p.rows.map((x) => ({ id: `pe${x.id}`, label: x.name, hint: 'persoană', href: x.company_id ? `/clients/${x.company_id}` : '/clients', group: 'Persoane', icon: '☺' })),
      ...o.rows.map((x) => ({ id: `op${x.id}`, label: x.title, hint: x.status, href: `/pipeline/${x.id}`, group: 'Oportunități', icon: '▤' })),
      ...qu.rows.map((x) => ({ id: `qu${x.id}`, label: x.number, hint: 'ofertă', href: `/quotes/${x.id}`, group: 'Oferte', icon: '❏' })),
    ];
  });
  return NextResponse.json(out);
}
