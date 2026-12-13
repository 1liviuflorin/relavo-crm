import { expect, test } from '@playwright/test';
import { signupDemo } from './helpers';

test('antete de securitate, CSP fără încălcări pe paginile principale, endpointuri protejate', async ({ page, request }) => {
  const violations: string[] = [];
  page.on('console', (m) => { if (/Content Security Policy|Refused to (load|execute|apply|connect)/i.test(m.text())) violations.push(m.text().slice(0, 200)); });
  const r1 = await request.get('/login'); const h = r1.headers();
  expect(h['content-security-policy']).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/); expect(h['content-security-policy']).toContain("frame-ancestors 'none'"); expect(h['content-security-policy']).toContain('https://js.stripe.com');
  expect(h['x-content-type-options']).toBe('nosniff'); expect(h['x-frame-options']).toBe('DENY'); expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin'); expect(h['permissions-policy']).toContain('camera=()'); expect(h['x-powered-by']).toBeUndefined();
  const nonce = (x: string) => x.match(/nonce-([^']+)/)![1]; const r2 = await request.get('/login'); expect(nonce(r2.headers()['content-security-policy']!)).not.toBe(nonce(h['content-security-policy']!)); // nonce nou la fiecare cerere
  const html = await r1.text(); expect(html).toContain(`nonce="${nonce(h['content-security-policy']!)}"`); // scripturile Next poartă nonce-ul

  await signupDemo(page, 'sec');
  for (const p of ['/today', '/pipeline', '/clients', '/reports', '/calendar', '/quotes', '/billing', '/settings']) { await page.goto(p); await page.waitForTimeout(500); }
  await page.goto('/clients'); await page.getByRole('button', { name: 'Client nou' }).click(); await page.keyboard.press('Escape'); // panou lateral
  await page.keyboard.press('Control+k'); await page.keyboard.press('Escape'); // paletă
  await page.goto('/billing'); await expect(page.getByRole('heading', { name: 'Abonament Relavo' })).toBeVisible(); // pagina cu Stripe.js încărcat sub CSP
  expect(violations, violations.join('\n')).toEqual([]);

  expect((await request.get('/api/health')).status()).toBe(200);
  expect((await request.get('/api/jobs/email')).status()).toBe(503); // fără CRON_SECRET configurat: dezactivat
  expect((await request.post('/api/stripe/webhook', { data: '{}' })).status()).toBeGreaterThanOrEqual(400); // fără semnătură: respins
  expect((await request.get('/api/search?q=ab')).status()).toBe(401); // fără sesiune
});
