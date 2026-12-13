import { resetAction } from '@/app/auth-actions';
import { Field, Flash } from '@/ui/kit';
export const metadata = { title: 'Parolă nouă' };
export default async function Reset({ searchParams }: { searchParams: Promise<{ token?: string; err?: string }> }) {
  const sp = await searchParams;
  return (<div className="card"><h1 className="mb-3 text-lg font-semibold">Alege o parolă nouă</h1><Flash sp={sp} />
    <form action={resetAction} className="space-y-3"><input type="hidden" name="token" value={sp.token ?? ''} />
      <Field label="Parolă nouă (minim 10 caractere)" name="password" type="password" required /><button className="btn btn-primary w-full">Schimbă parola</button></form></div>);
}
