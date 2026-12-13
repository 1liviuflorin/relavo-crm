import { forgotAction } from '@/app/auth-actions';
import { Field } from '@/ui/kit';
export const metadata = { title: 'Resetare parolă' };
export default function Forgot() {
  return (<div className="card"><h1 className="mb-3 text-lg font-semibold">Resetare parolă</h1>
    <form action={forgotAction} className="space-y-3"><Field label="Email" name="email" type="email" required /><button className="btn btn-primary w-full">Trimite instrucțiuni</button></form></div>);
}
