import { createDemoOrgAction, createOrgAction } from '@/app/(app)/actions';
import { requireUser } from '@/server/session';
import { Field, Flash } from '@/ui/kit';
export const metadata = { title: 'Începe cu firma ta' };
export default async function Onboarding({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  await requireUser(); const sp = await searchParams;
  return (<main id="main" className="mx-auto max-w-md pt-10"><div className="card"><h1 className="mb-1 text-lg font-semibold">Creează organizația ta</h1>
    <p className="mb-3 text-sm text-[var(--muted)]">Pornim cu pipeline-ul pentru firme de servicii și o perioadă de probă de 14 zile (+7 zile de grație). Poți schimba oricând etapele și datele firmei din Setări.</p><Flash sp={sp} />
    <form action={createOrgAction} className="space-y-3"><Field label="Numele firmei" name="name" required /><Field label="Domeniu de activitate" name="industry" placeholder="ex. mobilier la comandă, instalații, service" />
      <button className="btn btn-primary w-full">Creează organizația</button></form>
      <div className="my-4 flex items-center gap-3 text-xs text-[var(--muted)]"><span className="h-px flex-1 bg-[var(--border)]" />sau<span className="h-px flex-1 bg-[var(--border)]" /></div>
      <form action={createDemoOrgAction}><button className="btn w-full">✦ Încearcă cu o organizație demo</button><p className="mt-1 text-center text-[11px] text-[var(--muted)]">Date fictive (clienți, oferte, facturi pe 6 luni), separate de firma ta reală.</p></form></div></main>);
}
