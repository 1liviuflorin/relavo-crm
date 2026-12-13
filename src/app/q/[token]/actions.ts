'use server';
import { redirect } from 'next/navigation';
import { withAnon } from '@/server/db';
import { clientIp } from '@/server/session';
import { str } from '@/server/actions-util';
import { limit } from '@/server/ratelimit';

export async function respondQuoteAction(f: FormData) {
  const token = str(f, 'token'); const action = str(f, 'action'); let msg = '';
  if (!(await limit(`quote-respond:${await clientIp()}`, 20, 3600))) redirect(`/q/${token}?err=${encodeURIComponent('Prea multe încercări. Încearcă mai târziu.')}`);
  try {
    const r = (await withAnon(async (tx) => tx.query('select public_quote_respond($1,$2,$3,$4,$5) as r', [token, action, str(f, 'name'), str(f, 'email'), await clientIp()]))).rows[0].r as string;
    msg = r === 'expired' ? 'Oferta a expirat.' : r === 'accepted' ? 'Mulțumim! Oferta a fost acceptată.' : 'Ai refuzat oferta.';
  } catch (e) {
    const m = e instanceof Error ? e.message : '';
    msg = /name and valid email/.test(m) ? 'Introdu numele și o adresă de email validă.' : /not open/.test(m) ? 'Această ofertă a primit deja un răspuns sau nu mai este activă.' : 'Link invalid sau expirat.';
    redirect(`/q/${token}?err=${encodeURIComponent(msg)}`);
  }
  redirect(`/q/${token}?ok=${encodeURIComponent(msg)}`);
}
