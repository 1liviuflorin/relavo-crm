import { expect, test } from '@playwright/test';
import pg from 'pg';
import { toggleTheme } from './helpers';
const DB = 'postgres://relavo:relavo_dev@localhost:5432/relavo_e2e';
const q = async (sql: string, p: unknown[] = []) => { const c = new pg.Client({ connectionString: DB }); await c.connect(); const r = await c.query(sql, p); await c.end(); return r; };

test('pagina de abonament: planuri, comutator lunar/anual, dialog de plată în pagină', async ({ page }, info) => {
  const email = `bill-${Date.now()}-${info.project.name}@test.ro`;
  await q(`update plans set stripe_price_monthly='price_'||code||'_m', stripe_price_yearly='price_'||code||'_y' where code <> 'enterprise'`);
  await page.goto('/register'); await page.getByLabel('Nume complet').fill('Ana Plată'); await page.getByLabel('Email').fill(email); await page.getByLabel('Parolă (minim 10 caractere)').fill('parola-foarte-sigura-1');
  await page.getByRole('button', { name: 'Creează contul' }).click(); await expect(page.getByRole('status')).toContainText('Cont creat');
  const token = ((await q('select body from email_outbox where to_email=$1 order by created_at desc limit 1', [email])).rows[0].body as string).match(/token=(\w+)/)![1];
  await page.goto(`/verify?token=${token}`); await page.getByRole('button', { name: 'Confirmă' }).click();
  await page.goto('/login'); await page.getByLabel('Email').fill(email); await page.getByLabel('Parolă').fill('parola-foarte-sigura-1'); await page.getByRole('button', { name: 'Intră în cont' }).click();
  await page.getByLabel('Numele firmei').fill('Plată Test SRL'); await page.getByRole('button', { name: 'Creează organizația' }).click(); await expect(page).toHaveURL(/today/);

  await page.goto('/billing'); await expect(page.getByRole('heading', { name: 'Abonament Relavo' })).toBeVisible();
  await expect(page.getByText('Perioadă de probă')).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(4);
  await expect(page.getByRole('article', { name: 'Plan Start' })).toContainText(/129,00/);
  await page.screenshot({ path: `test-results/billing-${info.project.name}-light.png`, fullPage: true });
  await page.getByRole('button', { name: 'Anual' }).click();
  await expect(page.getByRole('article', { name: 'Plan Start' })).toContainText(/1\.290,00/, { timeout: 3000 });
  await expect(page.getByRole('article', { name: 'Plan Business' })).toContainText(/3\.290,00/);
  await expect(page.getByRole('button', { name: 'Anual' })).toHaveAttribute('aria-pressed', 'true');

  // tema întunecată
  await toggleTheme(page); await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.goto('/billing'); await page.screenshot({ path: `test-results/billing-${info.project.name}-dark.png`, fullPage: true });

  // dialogul de plată se deschide ÎN pagină (fără redirect); fără Stripe real ajunge la starea de eroare, nu la un plan activat
  await page.getByRole('button', { name: 'Alege Business' }).click();
  const dlg = page.getByRole('dialog'); await expect(dlg).toBeVisible(); await expect(page).toHaveURL(/\/billing$/);
  await expect(dlg.getByText('Pregătim plata securizată')).toBeVisible();
  await page.screenshot({ path: `test-results/billing-${info.project.name}-dialog-loading.png` });
  await expect(dlg.getByText('Nu am putut continua')).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: `test-results/billing-${info.project.name}-dialog-error.png` });
  await dlg.getByRole('button', { name: 'Închide' }).first().click(); await expect(dlg).toBeHidden();
  expect((await q(`select s.status from subscriptions s join organizations o on o.id=s.organization_id where o.name='Plată Test SRL'`)).rows[0].status).toBe('trialing'); // nimic activat
});
