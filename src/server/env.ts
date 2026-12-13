import { z } from 'zod';
/** Validare la pornire: în producție aplicația refuză să ruleze cu o configurare incompletă sau nesigură. */
const base = z.object({
  DATABASE_URL: z.string().url(),
  NEXT_PUBLIC_APP_URL: z.string().url(),
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: z.string().startsWith('pk_').optional(),
  STRIPE_SECRET_KEY: z.string().regex(/^(sk|rk)_/).optional(),
  STRIPE_WEBHOOK_SECRET: z.string().startsWith('whsec_').optional(),
  SMTP_URL: z.string().regex(/^smtps?:\/\//).optional(),
  EMAIL_FROM: z.string().min(3).optional(),
  CRON_SECRET: z.string().min(24).optional(),
});
export function checkEnv(env: NodeJS.ProcessEnv = process.env): { ok: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [], warnings: string[] = []; const p = base.safeParse(env);
  if (!p.success) p.error.issues.forEach((i) => errors.push(`${i.path.join('.')}: ${i.message}`));
  if (env.NODE_ENV === 'production') {
    if (!(env.NEXT_PUBLIC_APP_URL ?? '').startsWith('https://')) errors.push('NEXT_PUBLIC_APP_URL trebuie să fie https în producție');
    if (/relavo_dev|localhost/.test(env.DATABASE_URL ?? '')) errors.push('DATABASE_URL pare a fi de dezvoltare');
    if (/^postgres(ql)?:\/\/(postgres|relavo):/.test(env.DATABASE_URL ?? '') && !env.ALLOW_PRIVILEGED_DB) errors.push('DATABASE_URL folosește un rol privilegiat; folosește rolul relavo_app (vezi docs/DEPLOYMENT.md)');
    if (!env.SMTP_URL || !env.EMAIL_FROM) warnings.push('Email neconfigurat: verificările de cont și invitațiile rămân în coadă');
    if (!env.CRON_SECRET) warnings.push('CRON_SECRET lipsește: /api/jobs/email este dezactivat');
    if (env.STRIPE_SECRET_KEY && !env.STRIPE_WEBHOOK_SECRET) errors.push('STRIPE_WEBHOOK_SECRET lipsește (abonamentele nu s-ar activa)');
    if (env.STRIPE_SECRET_KEY?.startsWith('sk_test') ) warnings.push('Cheie Stripe de TEST în producție');
  }
  return { ok: errors.length === 0, errors, warnings };
}
