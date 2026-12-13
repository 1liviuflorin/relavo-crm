import { expect, type Page } from '@playwright/test';
import pg from 'pg';
export const DB = 'postgres://relavo:relavo_dev@localhost:5432/relavo_e2e';
export async function q(sql: string, p: unknown[] = []) { const c = new pg.Client({ connectionString: DB }); await c.connect(); const r = await c.query(sql, p); await c.end(); return r; }
export const PASS = 'parola-foarte-sigura-1';
/** Înregistrează, confirmă emailul și se autentifică; rămâne pe /onboarding. */
export async function signup(page: Page, label: string) {
  const email = `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@test.ro`;
  await page.goto('/register'); await page.getByLabel('Nume complet').fill('Ana Test'); await page.getByLabel('Email').fill(email); await page.getByLabel('Parolă (minim 10 caractere)').fill(PASS);
  await page.getByRole('button', { name: 'Creează contul' }).click(); await expect(page.getByRole('status').filter({ hasText: 'Cont creat' })).toBeVisible();
  const token = ((await q('select body from email_outbox where to_email=$1 order by created_at desc limit 1', [email])).rows[0].body as string).match(/token=(\w+)/)![1];
  await page.goto(`/verify?token=${token}`); await page.getByRole('button', { name: 'Confirmă' }).click();
  await page.goto('/login'); await page.getByLabel('Email').fill(email); await page.getByLabel('Parolă').fill(PASS); await page.getByRole('button', { name: 'Intră în cont' }).click();
  await expect(page).toHaveURL(/onboarding/); return email;
}
export async function signupDemo(page: Page, label: string) {
  const email = await signup(page, label); await page.getByRole('button', { name: /organizație demo/ }).click(); await expect(page).toHaveURL(/today/); return email;
}

/** Comută tema: butonul din bară (desktop) sau din meniul de profil (telefon). */
export async function toggleTheme(page: Page) {
  const bar = page.locator('header form button[aria-label="Schimbă tema"]');
  if (await bar.isVisible()) await bar.click(); else { await page.locator('summary[aria-label="Profil"]').click(); await page.getByRole('button', { name: /Temă (întunecată|luminoasă)/ }).click(); }
}
