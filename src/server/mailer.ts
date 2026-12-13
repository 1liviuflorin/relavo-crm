/**
 * Adaptor email prin SMTP (orice furnizor: Brevo, Postmark, SES, Mailgun, Google Workspace...).
 * Mesajele se scriu în `email_outbox`; acest modul le trimite cu retry exponențial. Livrare "cel puțin o dată":
 * dacă procesul cade între trimitere și marcarea ca trimis, mesajul poate ajunge de două ori (acceptat pentru emailuri tranzacționale).
 */
import nodemailer, { type Transporter } from 'nodemailer';
import { withService } from './db';
import { log } from './log';

export const MAX_ATTEMPTS = 6;
const backoffMinutes = (attempt: number) => Math.min(360, 2 ** attempt); // 2, 4, 8, … max 6 ore
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export function toHtml(body: string): string {
  const linked = esc(body).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#4338ff">$1</a>').replace(/\n/g, '<br>');
  return `<!doctype html><html><body style="margin:0;background:#f7f7fb;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif"><div style="max-width:520px;margin:24px auto;background:#fff;border:1px solid #e4e3ee;border-radius:14px;padding:28px;color:#0f0d24;line-height:1.55"><p style="font-size:20px;font-weight:700;color:#4338ff;margin:0 0 16px">Relavo</p><p style="margin:0">${linked}</p></div><p style="text-align:center;color:#8a88a5;font-size:12px">Relavo CRM · mesaj automat</p></body></html>`;
}
let transport: Transporter | null = null; let transportKey = '';
function getTransport() {
  const url = process.env.SMTP_URL; if (!url) return null;
  if (!transport || transportKey !== url) { transport = nodemailer.createTransport(url); transportKey = url; }
  return transport;
}
export const mailConfigured = () => Boolean(process.env.SMTP_URL && process.env.EMAIL_FROM);

/** Trimite până la `max` mesaje scadente. Rândurile sunt blocate (SKIP LOCKED): instanțe paralele nu trimit același mesaj. */
export async function flushEmail(max = 20): Promise<{ sent: number; failed: number; skipped: boolean }> {
  const t = getTransport(); const from = process.env.EMAIL_FROM; if (!t || !from) return { sent: 0, failed: 0, skipped: true };
  return withService(async (tx) => {
    const rows = (await tx.query("select id, to_email, subject, body, attempts from email_outbox where status='queued' and next_attempt_at <= now() order by created_at limit $1 for update skip locked", [max])).rows;
    let sent = 0, failed = 0;
    for (const m of rows) {
      try {
        await t.sendMail({ from, to: m.to_email, subject: m.subject, text: m.body, html: toHtml(m.body) });
        await tx.query("update email_outbox set status='sent', sent_at=now(), attempts=attempts+1, last_error=null where id=$1", [m.id]); sent++;
      } catch (e) {
        const attempts = m.attempts + 1; const dead = attempts >= MAX_ATTEMPTS; failed++;
        await tx.query("update email_outbox set attempts=$2, status=$3, last_error=$4, next_attempt_at = now() + make_interval(mins => $5) where id=$1", [m.id, attempts, dead ? 'failed' : 'queued', (e instanceof Error ? e.message : String(e)).slice(0, 300), backoffMinutes(attempts)]);
        log(dead ? 'error' : 'warn', 'email nelivrat', { id: m.id, attempts, error: e });
      }
    }
    return { sent, failed, skipped: false };
  });
}
/** După ce un mesaj este pus în coadă: încercare imediată, fără a bloca răspunsul. */
export function kickEmail() { if (mailConfigured()) void flushEmail().catch((e) => log('error', 'flushEmail a eșuat', { error: e })); }
