import { expect, test } from '@playwright/test';
import { signupDemo, toggleTheme } from './helpers';
import type { Page } from '@playwright/test';
async function scrollAll(page: Page) { const h = await page.evaluate(() => document.body.scrollHeight); for (let y = 0; y < h; y += 500) { await page.mouse.wheel(0, 500); await page.waitForTimeout(120); } await page.waitForTimeout(1600); await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(200); }

test('dashboard demo: grafice animate, file de atenție, paletă Ctrl+K', async ({ page }, info) => {
  const mobile = info.project.name === 'mobile';
  await signupDemo(page, 'vis');
  await expect(page.getByText('Organizație demo: toate datele sunt fictive')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Bună/);
  await expect(page.getByRole('img', { name: /Grafic:/ })).toBeVisible(); await expect(page.getByRole('tablist', { name: 'Categorii' })).toBeVisible();
  await scrollAll(page);
  await page.screenshot({ path: `test-results/today-${info.project.name}-light.png`, fullPage: true });
  // grafic interactiv: tooltip la hover + comutare serii + bare
  if (!mobile) {
    const svg = page.getByRole('img', { name: /Grafic:/ }); const box = (await svg.boundingBox())!; await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5); await expect(page.getByRole('tooltip')).toBeVisible();
    await page.getByRole('button', { name: 'Facturat' }).click(); await expect(page.getByRole('button', { name: 'Facturat' })).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'Bare' }).click(); await page.waitForTimeout(900);
  }
  // file: schimbă categoria
  await page.getByRole('tab', { name: /Promisiuni/ }).click(); await expect(page.getByRole('tab', { name: /Promisiuni/ })).toHaveAttribute('aria-selected', 'true');
  // paletă de comenzi
  await page.keyboard.press('Control+k'); const pal = page.getByRole('dialog', { name: /Căutare globală/ }); await expect(pal).toBeVisible();
  await pal.getByRole('combobox').fill('casa lemnului'); await expect(pal.getByRole('option').first()).toContainText(/Casa Lemnului/i, { timeout: 5000 });
  await page.screenshot({ path: `test-results/palette-${info.project.name}.png` });
  await page.keyboard.press('Enter'); await expect(page).toHaveURL(/\/clients\//);
  await page.goto('/today'); await toggleTheme(page); await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.goto('/today'); await scrollAll(page); await page.screenshot({ path: `test-results/today-${info.project.name}-dark.png`, fullPage: true });
});
