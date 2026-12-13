import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';

const DB = 'postgres://relavo:relavo_dev@localhost:5432/relavo_e2e';
async function mailToken(email: string): Promise<string> {
  const c = new pg.Client({ connectionString: DB }); await c.connect();
  const r = await c.query('select body from email_outbox where to_email=$1 order by created_at desc limit 1', [email]); await c.end();
  return (r.rows[0].body as string).match(/token=(\w+)/)![1]!;
}
const noHScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
async function login(page: Page, email: string) {
  await page.goto('/login'); await page.getByLabel('Email').fill(email); await page.getByLabel('Parolă').fill('parola-foarte-sigura-1'); await page.getByRole('button', { name: 'Intră în cont' }).click();
}

test('înregistrare → import → cerere → ofertă → acceptare → proiect → încasare → raport', async ({ page, browser }, info) => {
  const mobile = info.project.name === 'mobile';
  const email = `e2e-${Date.now()}-${info.project.name}@test.ro`;
  page.on('dialog', (d) => d.accept());

  // înregistrare + verificare email + login + onboarding
  await page.goto('/register');
  await page.getByLabel('Nume complet').fill('Ana Test'); await page.getByLabel('Email').fill(email); await page.getByLabel('Parolă (minim 10 caractere)').fill('parola-foarte-sigura-1');
  await page.getByRole('button', { name: 'Creează contul' }).click();
  await expect(page.getByRole('status')).toContainText('Cont creat');
  await page.goto(`/verify?token=${await mailToken(email)}`); await page.getByRole('button', { name: 'Confirmă' }).click();
  await expect(page.getByRole('status')).toContainText('Email confirmat');
  await login(page, email);
  await expect(page).toHaveURL(/onboarding/);
  await page.getByLabel('Numele firmei').fill('Mobilier Test SRL'); await page.getByRole('button', { name: 'Creează organizația' }).click();
  await expect(page).toHaveURL(/today/); await expect(page.getByRole('heading', { level: 1 })).toContainText(/Bună/);

  // layout responsive
  if (mobile) { await expect(page.locator('aside')).toBeHidden(); await expect(page.locator('nav.fixed')).toBeVisible(); } else { await expect(page.locator('aside')).toBeVisible(); }
  await noHScroll(page);

  // import clienți (diacritice, CUI cu prefix RO)
  await page.goto('/import');
  await page.locator('input[type=file]').setInputFiles({ name: 'clienti.csv', mimeType: 'text/csv', buffer: Buffer.from('Denumire;CUI\nȘtefan & Fiii SRL;RO 12345678\nAcme SRL;\n', 'utf8') });
  await page.getByRole('button', { name: 'Importă' }).click();
  await expect(page.getByText('create 2')).toBeVisible();
  await page.goto('/clients'); await expect(page.getByText('Ștefan & Fiii SRL')).toBeVisible();

  // cerere nouă → conversie în oportunitate
  await page.goto('/leads'); await page.getByRole('button', { name: 'Cerere nouă' }).click();
  await page.getByLabel('Nume persoană').fill('Ion Popescu'); await page.getByLabel('Companie').fill('Acme SRL'); await page.getByLabel('Email', { exact: false }).first().fill('ion@acme.ro');
  await page.getByRole('button', { name: 'Salvează' }).click(); await expect(page.getByText('Cerere adăugată')).toBeVisible();
  await page.getByPlaceholder('Valoare (lei)').fill('2142'); await page.getByRole('button', { name: 'Convertește' }).click();
  await expect(page.getByText('convertită în oportunitate')).toBeVisible();
  await expect(page.getByRole('article', { name: 'Acme SRL' })).toBeVisible();

  // catalog + ofertă legată de oportunitate
  await page.goto('/quotes'); await page.getByRole('button', { name: 'Produs nou' }).click();
  await page.getByLabel('Denumire *').fill('Montaj'); await page.getByLabel('Preț (lei) *').fill('1000'); await page.getByRole('button', { name: 'Adaugă în catalog' }).click();
  await expect(page.getByText('Produs adăugat')).toBeVisible(); await page.getByRole('button', { name: 'Ofertă nouă' }).click();
  await page.getByLabel('Client *').selectOption({ label: 'Acme SRL' }); await page.getByLabel('Oportunitate (opțional)').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Creează oferta' }).click(); await expect(page).toHaveURL(/\/quotes\/[0-9a-f-]{36}/);
  await page.getByLabel('Din catalog').selectOption({ label: 'Montaj' }); await page.getByLabel('Cantitate').fill('2'); await page.getByLabel('Discount %').fill('10');
  await page.getByRole('button', { name: 'Adaugă', exact: true }).click();
  await expect(page.getByRole('status').first()).toContainText('Linie adăugată');
  await expect(page.locator('tfoot')).toContainText(/2\.142,00/); // 2×1000 − 10% + TVA 19%
  await page.getByRole('button', { name: 'Trimite și generează link' }).click();
  await expect(page.getByText('Link securizat pentru client')).toBeVisible();
  const link = new URL(page.url()).searchParams.get('link')!; expect(link).toMatch(/^[0-9a-f]{64}$/);

  // clientul (browser separat, fără sesiune) acceptă oferta
  const ctx = await browser.newContext({ ...info.project.use, baseURL: `http://localhost:3100` }); const client = await ctx.newPage(); client.on('dialog', (d) => d.accept());
  await client.goto(`/q/${link}`); await expect(client.getByRole('heading', { name: /Ofertă OF-/ })).toBeVisible(); await noHScroll(client);
  await expect(client.getByText(/cost|marjă/i)).toHaveCount(0);
  await client.getByLabel('Numele tău').fill('Maria Client'); await client.getByLabel('Email').fill('maria@acme.ro'); await client.getByRole('button', { name: 'Accept oferta' }).click();
  await expect(client.getByText('Mulțumim! Oferta a fost acceptată.')).toBeVisible();
  await client.reload(); await expect(client.getByText('acceptată', { exact: false }).first()).toBeVisible(); await ctx.close();

  // oportunitatea e câștigată și proiectul există o singură dată
  await page.goto('/pipeline?show=all'); await expect(page.getByText('câștigat', { exact: true })).toBeVisible();
  await page.goto('/projects'); await expect(page.getByRole('link', { name: 'Acme SRL' })).toHaveCount(1); await expect(page.getByText('5 elemente lipsă')).toBeVisible();
  await page.getByRole('link', { name: 'Acme SRL' }).click(); await expect(page.getByText('Contract / ofertă acceptată')).toBeVisible();
  await page.getByRole('button', { name: 'Pornește execuția' }).click(); await expect(page.getByRole('alert').filter({ hasText: /checklist/i })).toBeVisible();

  // factură externă (manual), încasare parțială, restanță în dashboard
  await page.goto('/invoices'); await page.getByRole('button', { name: 'Factură externă' }).click(); await page.getByLabel('Număr document').fill('F-001'); await page.getByLabel('Valoare totală *').fill('2142'); await page.getByLabel('Scadență *').fill('2020-01-01');
  await page.getByRole('button', { name: 'Salvează' }).click(); await expect(page.getByText('Factură externă înregistrată')).toBeVisible();
  await page.getByPlaceholder('Sumă').fill('1000'); await page.getByRole('button', { name: 'Încasat' }).click(); await expect(page.getByText('Încasare înregistrată')).toBeVisible();
  await expect(page.getByRole('row', { name: /F-001/ })).toContainText(/1\.142,00/);
  await page.goto('/today'); await page.getByRole('tab', { name: /Încasări/ }).click(); await expect(page.getByRole('tabpanel')).toContainText('F-001');
  await page.goto('/reports'); await expect(page.getByRole('heading', { name: 'Venit: câștigat, facturat, încasat' })).toBeVisible();
  const csv = await page.request.get('/reports/export?type=companies'); expect(csv.status()).toBe(200); expect(await csv.text()).toContain('Ștefan & Fiii SRL');

  // persistență după reîncărcare și reconectare
  await page.goto('/clients'); await page.reload(); await expect(page.getByText('Acme SRL').first()).toBeVisible();
  await page.goto('/settings'); await page.locator('summary[aria-label="Profil"]').click(); await page.getByRole('button', { name: 'Deconectare' }).click(); await expect(page).toHaveURL(/login/);
  await page.goto('/clients'); await expect(page).toHaveURL(/login/); // fără sesiune nu se vede nimic
  await login(page, email); await expect(page).toHaveURL(/today/); await page.goto('/clients'); await expect(page.getByText('Ștefan & Fiii SRL')).toBeVisible();
  if (mobile) for (const p of ['/today', '/pipeline', '/quotes', '/clients']) { await page.goto(p); await noHScroll(page); }
});
