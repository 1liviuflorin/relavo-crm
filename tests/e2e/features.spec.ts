import { expect, test, type Page } from '@playwright/test';
import { q, signupDemo } from './helpers';

async function scrollAll(page: Page) { const h = await page.evaluate(() => document.body.scrollHeight); for (let y = 0; y < h; y += 500) { await page.mouse.wheel(0, 500); await page.waitForTimeout(100); } await page.waitForTimeout(1500); await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(200); }

test('funcții noi (organizație demo): Kanban drag&drop, acțiuni în masă, vizualizări, fuziune, calendar, rapoarte, pipeline, fișiere', async ({ page }, info) => {
  const mobile = info.project.name === 'mobile'; page.on('dialog', (d) => d.accept());
  await signupDemo(page, 'feat');

  // ---- Kanban: drag & drop (desktop) sau selector de etapă (telefon)
  await page.goto('/pipeline'); await expect(page.getByRole('listitem', { name: 'Cerere nouă' })).toBeVisible();
  const src = page.getByRole('listitem', { name: 'Cerere nouă' }).getByRole('article').first(); const title = (await src.getByRole('link').first().innerText()).trim();
  if (!mobile) { await dragByMouse(page, src, page.getByRole('listitem', { name: 'Contactat' })); } else { await src.getByRole('combobox').selectOption({ label: 'Contactat' }); }
  await expect(page.getByRole('status').filter({ hasText: 'Mutat în „Contactat"' })).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Contactat' }).getByRole('link', { name: title }).first()).toBeVisible();
  await page.screenshot({ path: `test-results/pipeline-${info.project.name}.png` });
  // persistă după reîncărcare
  await page.reload(); await expect(page.getByRole('listitem', { name: 'Contactat' }).getByRole('link', { name: title }).first()).toBeVisible();
  // detaliu oportunitate
  await page.getByRole('listitem', { name: 'Contactat' }).getByRole('link', { name: title }).first().click(); await expect(page).toHaveURL(/\/pipeline\/[0-9a-f-]{36}/); await expect(page.getByRole('list', { name: 'Etapele oportunității' })).toBeVisible();
  await page.screenshot({ path: `test-results/opportunity-${info.project.name}.png`, fullPage: true });

  // ---- Clienți: selecție, etichetă în masă, filtru pe etichetă, vizualizare salvată, coloane persistente
  await page.goto('/clients'); const boxes = page.getByRole('checkbox', { name: /Selectează (?!tot)/ }); await boxes.nth(0).check(); await boxes.nth(1).check();
  await expect(page.getByRole('toolbar', { name: 'Acțiuni în masă' })).toBeVisible();
  const bar = page.getByRole('toolbar', { name: 'Acțiuni în masă' }); await bar.getByPlaceholder('Etichetă…').fill('Prioritar'); await bar.getByRole('button', { name: /Adaugă/ }).click(); await expect(page.getByRole('status').filter({ hasText: 'Eticheta „Prioritar" adăugată la 2' })).toBeVisible();
  await page.goto('/clients?tag=Prioritar'); await expect(page.getByRole('row')).toHaveCount(3); // antet + 2
  await page.getByText('Salvează filtrul curent').click(); await page.getByLabel('Nume vizualizare').fill('Prioritari'); await page.getByRole('button', { name: 'Salvează', exact: true }).click(); await expect(page.getByRole('status').filter({ hasText: 'Vizualizare salvată' })).toBeVisible();
  await page.goto('/clients'); await expect(page.getByRole('link', { name: 'Prioritari' })).toBeVisible();
  await page.getByText('Coloane').click(); await page.getByRole('checkbox', { name: 'CUI' }).uncheck(); await page.reload(); await expect(page.getByRole('columnheader', { name: 'CUI' })).toHaveCount(0); // preferința rămâne
  await page.screenshot({ path: `test-results/clients-${info.project.name}.png` });

  // ---- Fuziune duplicate cu previzualizare
  const org = (await q("select o.id from organizations o join memberships m on m.organization_id=o.id join auth.users u on u.id=m.user_id order by o.created_at desc limit 1")).rows[0].id;
  await q("insert into companies (organization_id,name) values ($1,'Duplicat Test SRL'),($1,'duplicat test srl')", [org]);
  await page.goto('/clients'); await page.getByRole('link', { name: 'Compară și unește' }).first().click(); await expect(page.getByText('Ce se mută la clientul păstrat')).toBeVisible();
  await page.getByRole('button', { name: 'Confirmă unirea' }).click(); await expect(page.getByRole('status').filter({ hasText: 'Clienții au fost uniți' })).toBeVisible();

  // ---- Fișiere: încărcare + descărcare cu acces verificat
  await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}/);
  await page.locator('input[type=file]').setInputFiles({ name: 'contract.txt', mimeType: 'text/plain', buffer: Buffer.from('Conținut contract', 'utf8') }); await page.getByRole('button', { name: 'Încarcă' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Fișier încărcat' })).toBeVisible(); const href = await page.getByRole('link', { name: /contract\.txt/ }).getAttribute('href');
  const dl = await page.request.get(href!); expect(dl.status()).toBe(200); expect(await dl.text()).toContain('Conținut contract'); expect(dl.headers()['content-disposition']).toContain('attachment');
  expect((await (await browserlessFetch(page, href!)).status())).toBe(401); // fără sesiune: refuzat

  // ---- Calendar, rapoarte, editor pipeline
  await page.goto('/calendar'); await expect(page.getByRole('heading', { level: 2 })).toBeVisible(); await scrollAll(page); await page.screenshot({ path: `test-results/calendar-${info.project.name}.png`, fullPage: true });
  await page.goto('/reports'); await expect(page.getByRole('heading', { name: 'Surse de cereri' })).toBeVisible(); await scrollAll(page); await page.screenshot({ path: `test-results/reports-${info.project.name}.png`, fullPage: true });
  await page.goto('/reports?m=12'); await expect(page.getByRole('link', { name: '12 luni' })).toHaveAttribute('aria-current', 'true');
  await page.goto('/settings/pipeline'); await page.getByLabel('Denumire *').fill('Vizită tehnică'); await page.getByRole('button', { name: 'Adaugă', exact: true }).first().click(); await expect(page.getByRole('status').filter({ hasText: 'Etapă adăugată' })).toBeVisible();
  await page.goto('/pipeline'); await expect(page.getByRole('listitem', { name: 'Vizită tehnică' })).toBeVisible();
  await page.screenshot({ path: `test-results/settings-pipeline-${info.project.name}.png`, fullPage: true });
});

/** Drag & drop ca un utilizator real: mișcări în pași, ca să se emită dragover înainte de drop. */
async function dragByMouse(page: Page, from: import('@playwright/test').Locator, to: import('@playwright/test').Locator) {
  const a = (await from.boundingBox())!, b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + 20); await page.mouse.down(); await page.mouse.move(a.x + a.width / 2 + 12, a.y + 28, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + 60, { steps: 14 }); await page.mouse.move(b.x + b.width / 2 + 3, b.y + 66, { steps: 3 }); await page.mouse.up();
}
async function browserlessFetch(page: Page, url: string) { const ctx = await page.context().browser()!.newContext({ baseURL: 'http://localhost:3100' }); const r = await ctx.request.get(url); await ctx.close(); return r; }
