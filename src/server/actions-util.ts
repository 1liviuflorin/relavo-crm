import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';

export const str = (f: FormData, k: string): string => String(f.get(k) ?? '').trim();
export const opt = (f: FormData, k: string): string | null => str(f, k) || null;

const FIELD_RO: Record<string, string> = { value_minor: 'valoare', expected_close_date: 'închidere estimată', next_step: 'pas următor', company_id: 'client' };
const KNOWN: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/demo_exists/, () => 'Ai deja o organizație demo.'],
  [/project readiness checklist incomplete/, () => 'Checklist-ul de pregătire este incomplet: bifează elementele sau aprobă o excepție cu motiv.'],
  [/field (\w+) is required for stage (.+)/, (m) => `Câmpul „${FIELD_RO[m[1]!] ?? m[1]}" este obligatoriu pentru etapa „${m[2]}".`],
  [/loss reason is required/, () => 'Alege un motiv de pierdere.'],
  [/reason is required/, () => 'Motivul este obligatoriu.'],
  [/opportunity is already closed/, () => 'Oportunitatea este deja închisă.'],
  [/quote has no items/, () => 'Oferta nu are nicio linie.'],
  [/not editable|only drafts can be sent|immutable/, () => 'Versiunea trimisă este stabilă și nu mai poate fi modificată. Creează o versiune nouă.'],
  [/a draft version already exists/, () => 'Există deja o versiune în lucru.'],
  [/invalid or expired invitation/, () => 'Invitație invalidă sau expirată.'],
  [/invitation is for a different email/, () => 'Invitația este pentru o altă adresă de email.'],
  [/use move_opportunity|use postpone/, () => 'Folosește acțiunile dedicate din interfață pentru această modificare.'],
  [/organization must keep at least one owner/, () => 'Organizația trebuie să aibă cel puțin un owner.'],
  [/currency must match/, () => 'Moneda încasării trebuie să fie aceeași cu a facturii.'],
];
export function friendly(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  for (const [re, f] of KNOWN) { const x = m.match(re); if (x) return f(x); }
  if (/row-level security|permission denied|forbidden/.test(m)) return 'Nu ai permisiunea pentru această acțiune sau abonamentul este în modul doar-citire.';
  if (/plan_limit_users/.test(m)) return 'Limita de utilizatori a planului a fost atinsă.';
  if (/plan_limit/.test(m)) return 'Limita planului a fost atinsă.';
  if (/duplicate key|unique/.test(m)) return 'Există deja o înregistrare cu aceste date.';
  if (/ZodError|invalid input/.test(m)) return 'Datele introduse nu sunt valide.';
  return m.replace(/^error: /i, '').slice(0, 300);
}
/** Rulează o acțiune și redirecționează cu mesaj de succes/eroare (feedback vizibil după salvare). */
export async function run(back: string, fn: () => Promise<string | void>, revalidate: string[] = [back.split('?')[0]!], okTo?: () => string): Promise<never> {
  let kind = 'ok', msg = 'Salvat';
  try { msg = (await fn()) ?? 'Salvat'; } catch (e) { if (e && typeof e === 'object' && 'digest' in e && String((e as { digest: string }).digest).startsWith('NEXT_REDIRECT')) throw e; kind = 'err'; msg = friendly(e); }
  for (const p of revalidate) revalidatePath(p);
  if (okTo && kind === 'ok') redirect(okTo());
  redirect(`${back}${back.includes('?') ? '&' : '?'}${kind}=${encodeURIComponent(msg)}`);
}
