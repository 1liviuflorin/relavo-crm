import Link from 'next/link';
import { currentUser } from '@/server/session';
import { acceptInviteAction } from '@/app/(app)/actions';
import { Flash } from '@/ui/kit';
export const metadata = { title: 'Invitație' };
export default async function Invite({ searchParams }: { searchParams: Promise<{ token?: string; err?: string }> }) {
  const sp = await searchParams; const user = await currentUser();
  return (<main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center p-5"><div className="card"><h1 className="mb-2 text-lg font-semibold">Invitație în Relavo</h1><Flash sp={sp} />
    {user ? <form action={acceptInviteAction}><input type="hidden" name="token" value={sp.token ?? ''} /><p className="mb-3 text-sm">Autentificat ca {user.email}. Invitația funcționează doar pentru adresa la care a fost trimisă.</p><button className="btn btn-primary w-full">Acceptă invitația</button></form>
      : <p className="text-sm">Autentifică-te (sau <Link className="underline" href="/register">creează cont</Link>) cu adresa invitată, apoi redeschide acest link. <Link className="underline" href="/login">Autentificare</Link></p>}</div></main>);
}
