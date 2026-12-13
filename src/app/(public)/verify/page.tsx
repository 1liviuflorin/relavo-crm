import { verifyAction } from '@/app/auth-actions';
export const metadata = { title: 'Confirmare email' };
export default async function Verify({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  // confirmarea se face prin POST, ca scanerele de linkuri din email să nu consume tokenul
  return (<div className="card"><h1 className="mb-3 text-lg font-semibold">Confirmă adresa de email</h1>
    <form action={verifyAction}><input type="hidden" name="token" value={token ?? ''} /><button className="btn btn-primary w-full">Confirmă</button></form></div>);
}
