import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { SMTPServer } from 'smtp-server';
import type { AddressInfo } from 'node:net';
import { flushEmail, MAX_ATTEMPTS, toHtml } from '@/server/mailer';
import { register, requestPasswordReset } from '@/server/auth';
import { pool as appPool } from '@/server/db';
import { pool } from '../helpers/db';

const got: { to: string; raw: string }[] = []; let server: SMTPServer; let port = 0; let failNext = 0;
beforeAll(async () => {
  server = new SMTPServer({ authOptional: true, disabledCommands: ['STARTTLS'],
    onRcptTo(addr, _s, cb) { if (failNext > 0) { failNext--; return cb(Object.assign(new Error('451 temporar indisponibil'), { responseCode: 451 })); } cb(); },
    onData(stream, session, cb) { let raw = ''; stream.on('data', (c) => (raw += c)); stream.on('end', () => { got.push({ to: session.envelope.rcptTo.map((r) => r.address).join(','), raw }); cb(); }); } });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); port = (server.server.address() as AddressInfo).port;
});
afterAll(async () => { server.close(); await appPool.end(); await pool.end(); });
afterEach(() => { got.length = 0; });
const qp = (raw: string) => raw.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))); // quoted-printable
const useSmtp = () => { process.env.SMTP_URL = `smtp://127.0.0.1:${port}`; process.env.EMAIL_FROM = 'Relavo <contact@relavo.ro>'; };
const enqueue = async (to: string) => (await pool.query("insert into email_outbox (to_email, subject, body) values ($1,'Test','Salut https://app.relavo.ro/x?token=abc <b>') returning id", [to])).rows[0].id as string;
const row = async (id: string) => (await pool.query('select * from email_outbox where id=$1', [id])).rows[0];

describe('email SMTP', () => {
  it('fără SMTP configurat nu trimite nimic și lasă mesajele în coadă', async () => {
    delete process.env.SMTP_URL; const id = await enqueue('a@test.ro'); expect(await flushEmail()).toMatchObject({ skipped: true }); expect((await row(id)).status).toBe('queued');
  });
  it('trimite mesajele din coadă, o singură dată, cu text și HTML; conținutul este escapat', async () => {
    useSmtp(); const id = await enqueue('b@test.ro'); const r = await flushEmail(); expect(r.sent).toBeGreaterThanOrEqual(1);
    expect(await row(id)).toMatchObject({ status: 'sent', attempts: 1 }); const m = got.find((g) => g.to === 'b@test.ro')!; expect(m.raw).toContain('Content-Type: text/html'); expect(m.raw).toContain('&lt;b&gt;'); expect(m.raw).toContain('From: Relavo <contact@relavo.ro>');
    got.length = 0; await flushEmail(); expect(got.filter((g) => g.to === 'b@test.ro')).toHaveLength(0); // nu se retrimite
  });
  it('eșec temporar: rămâne în coadă cu backoff; se retrimite după scadență', async () => {
    useSmtp(); failNext = 1; const id = await enqueue('c@test.ro'); await flushEmail();
    let r = await row(id); expect(r).toMatchObject({ status: 'queued', attempts: 1 }); expect(r.last_error).toMatch(/451|temporar/); expect(new Date(r.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 60_000);
    await flushEmail(); expect((await row(id)).status).toBe('queued'); // încă nu e scadent
    await pool.query("update email_outbox set next_attempt_at=now() where id=$1", [id]); await flushEmail(); r = await row(id); expect(r).toMatchObject({ status: 'sent', attempts: 2 });
  });
  it('după prea multe încercări mesajul devine „failed" și nu mai este încercat', async () => {
    process.env.SMTP_URL = 'smtp://127.0.0.1:1'; process.env.EMAIL_FROM = 'x@relavo.ro'; const id = await enqueue('d@test.ro');
    for (let i = 0; i < MAX_ATTEMPTS; i++) { await pool.query('update email_outbox set next_attempt_at=now() where id=$1', [id]); await flushEmail(); }
    expect(await row(id)).toMatchObject({ status: 'failed', attempts: MAX_ATTEMPTS }); await flushEmail(); expect((await row(id)).attempts).toBe(MAX_ATTEMPTS);
  });
  it('înregistrarea și resetarea parolei produc emailuri cu linkuri, livrate prin SMTP', async () => {
    useSmtp(); const email = `smtp-${Math.random().toString(36).slice(2, 7)}@test.ro`;
    await register({ email, password: 'parola-sigura-1', name: 'Ana Test' }); await new Promise((r) => setTimeout(r, 400)); await flushEmail();
    const m = got.find((g) => g.to === email); expect(qp(m!.raw)).toMatch(/\/verify\?token=[0-9a-f]{64}/); expect(m?.raw).toContain('Subject: =?UTF-8?') ;
    await requestPasswordReset(email); await new Promise((r) => setTimeout(r, 400)); await flushEmail(); expect(got.filter((g) => g.to === email).some((g) => /\/reset\?token=/.test(qp(g.raw)))).toBe(true);
  });
  it('toHtml: fără injectare de HTML', () => { expect(toHtml('<script>alert(1)</script>')).not.toContain('<script>'); });
});
