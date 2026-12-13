import Link from 'next/link';
import { registerAction } from '@/app/auth-actions';
import { Field, Flash } from '@/ui/kit';
export const metadata = { title: 'Creează cont' };
export default async function Register({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  return (<div className="card"><h1 className="mb-3 text-lg font-semibold">Creează cont Relavo</h1><Flash sp={sp} />
    <form action={registerAction} className="space-y-3">
      <Field label="Nume complet" name="name" required /><Field label="Email" name="email" type="email" required />
      <Field label="Parolă (minim 10 caractere)" name="password" type="password" required />
      <button className="btn btn-primary w-full">Creează contul</button></form>
    <p className="mt-4 text-sm">Ai deja cont? <Link className="underline" href="/login">Autentifică-te</Link></p></div>);
}
