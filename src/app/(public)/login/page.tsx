import Link from 'next/link';
import { loginAction } from '@/app/auth-actions';
import { Field, Flash } from '@/ui/kit';
export const metadata = { title: 'Autentificare' };
export default async function Login({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; need2fa?: string; email?: string }> }) {
  const sp = await searchParams;
  return (<div className="card"><h1 className="mb-3 text-lg font-semibold">Autentificare</h1><Flash sp={sp} />
    <form action={loginAction} className="space-y-3">
      <Field label="Email" name="email" type="email" required defaultValue={sp.email} />
      <Field label="Parolă" name="password" type="password" required />
      {sp.need2fa && <Field label="Cod de autentificare (2FA)" name="totp" required placeholder="123456" />}
      <button className="btn btn-primary w-full">Intră în cont</button></form>
    <p className="mt-4 flex justify-between text-sm"><Link className="underline" href="/forgot">Ai uitat parola?</Link><Link className="underline" href="/register">Creează cont</Link></p></div>);
}
