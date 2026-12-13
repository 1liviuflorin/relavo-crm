import { describe, expect, it } from 'vitest';
import { redact, redactString } from './log';
import { checkEnv } from './env';
describe('loguri cu mascare', () => {
  it('maschează parole, tokenuri, chei Stripe și emailuri; păstrează restul', () => {
    const o = redact({ user: 'ana@firma.ro', password: 'x', nested: { token: 'abc', note: 'ok', k: 'sk_live_abcdefghijklmnop' }, hex: 'a'.repeat(64), list: [{ cookie: 'c' }] }) as Record<string, unknown>;
    expect(JSON.stringify(o)).not.toMatch(/ana@firma|sk_live|aaaaaaaa|"x"|"abc"/); expect(JSON.stringify(o)).toContain('a***@firma.ro'); expect((o.nested as { note: string }).note).toBe('ok');
    expect(redactString('Cont ion.popescu@x.ro token=' + 'f'.repeat(48))).toBe('Cont i***@x.ro token=[token]');
  });
  it('erorile își maschează mesajul', () => { expect(JSON.stringify(redact(new Error('eșec pentru ana@firma.ro')))).toContain('a***@firma.ro'); });
});
describe('validare configurare', () => {
  const ok = { NODE_ENV: 'production', DATABASE_URL: 'postgres://relavo_app:s3cret@db.example.com:5432/relavo', NEXT_PUBLIC_APP_URL: 'https://app.relavo.ro', SMTP_URL: 'smtps://u:p@smtp.example.com:465', EMAIL_FROM: 'Relavo <contact@relavo.ro>', CRON_SECRET: 'x'.repeat(32) } as unknown as NodeJS.ProcessEnv;
  it('acceptă o configurare de producție corectă', () => { expect(checkEnv(ok)).toMatchObject({ ok: true, errors: [] }); });
  it('refuză http, rol privilegiat, DB de dezvoltare, Stripe fără secret de webhook', () => {
    expect(checkEnv({ ...ok, NEXT_PUBLIC_APP_URL: 'http://app.relavo.ro' }).ok).toBe(false);
    expect(checkEnv({ ...ok, DATABASE_URL: 'postgres://postgres:x@db.example.com/relavo' }).errors.join()).toMatch(/privilegiat/);
    expect(checkEnv({ ...ok, DATABASE_URL: 'postgres://relavo:relavo_dev@localhost:5432/relavo' }).ok).toBe(false);
    expect(checkEnv({ ...ok, STRIPE_SECRET_KEY: 'sk_live_abc' }).errors.join()).toMatch(/WEBHOOK/);
  });
  it('avertizează (nu blochează) pentru email lipsă sau chei de test', () => {
    const r = checkEnv({ ...ok, SMTP_URL: undefined, STRIPE_SECRET_KEY: 'sk_test_abc', STRIPE_WEBHOOK_SECRET: 'whsec_x' } as NodeJS.ProcessEnv); expect(r.ok).toBe(true); expect(r.warnings.length).toBe(2);
  });
});
