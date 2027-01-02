// Differential abundance: the order of the page, one figure at a time, and from a taxon to everything about it and back to the same place.
import type { Page } from '@playwright/test';
import { expect, expectNoSidewaysScroll, openSession, resultFigure, session, study, test } from './helpers';

/** 120 genera, so that the table scrolls by itself. */
function large(settings: Record<string, unknown> = {}, kept?: Record<string, unknown>) {
  const s = study(), more = Array.from({ length: 100 }, (_, i) => `More${i + 1}`);
  const d = session('differential', { ...s, taxa: [...s.taxa, ...more], counts: [...s.counts, ...more.map((_, i) => s.counts[2 + (i % 18)].map((v, j) => v + ((i * 7 + j * 3) % 11)))] });
  d.dataset.metaFields = ['group', 'sex'];
  d.dataset.samples.forEach((id, j) => Object.assign(d.dataset.metadata[id], { sex: j % 2 ? 'f' : 'm' }));
  return { ...d, settings: { ...d.settings, ...settings }, ...(kept && { version: 2, made: { version: 'x', revision: 'x' }, kept }) };
}
const open = async (page: Page, data: unknown) => { await page.goto('/#home'); await openSession(page, data); await page.goto('/#differential'); await expect(page.locator('#da-answer')).toBeVisible({ timeout: 30_000 }); };
const bar = (page: Page) => page.getByRole('region', { name: 'Selected taxon' });
const results = (page: Page) => page.locator('main .card').filter({ has: page.getByRole('heading', { name: 'All results' }) });
const shown = (page: Page) => page.locator('#da-figure .figure h2');

test('the page goes from the findings to the methods, and shows one figure at a time', async ({ page }) => {
  await open(page, large());
  await expect(page.locator('.page > .card > h2, .page > .card > .figure-head h2, .page > .card summary > h2')).toHaveText([/meet the agreement rule/, 'How robust is each finding?', 'Figures', 'All results', 'Detailed methods']);
  await expect(shown(page)).toHaveText(['Volcano plot']);
  const titles = { Bars: 'Change per taxon', Bubble: 'Every method as bubbles', Forest: 'Effect sizes with intervals', Bump: 'Ranks in every method', Overlap: 'Agreement between methods', Heatmap: 'Every method, taxon by taxon', Prevalence: 'Compare prevalence and abundance' } as const;
  for (const [name, title] of Object.entries(titles)) { await resultFigure(page, name as keyof typeof titles); await expect(shown(page)).toHaveText([title]); }
  // the figure is the same after another page, and the arrows change it
  await page.goto('/#composition'); await page.goto('/#differential');
  await expect(shown(page)).toHaveText(['Compare prevalence and abundance']);
  await page.getByRole('tab', { name: 'Prevalence' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(shown(page)).toHaveText(['Every method, taxon by taxon']);
  for (const width of [320, 390, 768, 1440]) { await page.setViewportSize({ width, height: 844 }); await expectNoSidewaysScroll(page, `the results at ${width} px`); }
});

test('the plot chosen in an older session is the plot of that name', async ({ page }) => {
  await open(page, large({}, { 'differential view': 'bump', 'view changes evidence comparison': 'filter_in_at_least_30_of_samples' }));
  await expect(shown(page)).toHaveText(['Volcano plot']);
  await page.evaluate(() => { location.hash = 'home'; });
  await open(page, large({}, { 'differential view': 'forest', 'view differential figure': 'plots' }));
  await expect(shown(page)).toHaveText(['Effect sizes with intervals']);
});

test('the search of the site opens the figure that it names', async ({ page }) => {
  await open(page, large());
  await page.getByRole('banner').getByRole('button', { name: 'Find' }).click();
  await page.keyboard.type('UpSet');
  await page.getByRole('button', { name: /^Agreement between methods/ }).first().click();
  await expect(shown(page)).toHaveText(['Agreement between methods']);
  await expect(shown(page)).toBeFocused();
});

for (const way of ['the button', 'the browser'] as const) test(`a taxon leads to its other pages, and ${way} leads back to the same place`, async ({ page }) => {
  await open(page, large());
  await expect(bar(page)).toHaveCount(0);
  const table = results(page), box = table.locator('.scroll'), before = await page.locator('#da-answer').textContent();
  await table.getByRole('button', { name: /^LinDA q/ }).click();
  const names = await table.locator('tbody .row-btn').allTextContents();
  await box.scrollIntoViewIfNeeded();
  await box.evaluate((e) => { e.scrollTop = 260; });
  await table.locator('tbody tr').nth(12).getByRole('button').first().click();
  const taxon = (await table.locator('tbody tr').nth(12).getByRole('button').first().textContent())!;
  await expect(bar(page)).toContainText(taxon);
  await expect(page.locator('#da-answer')).toHaveText(before!); // selecting changes no result
  const y = await page.evaluate(() => scrollY), inner = await box.evaluate((e) => e.scrollTop);
  expect(y).toBeGreaterThan(300); expect(inner).toBeGreaterThan(200);
  await bar(page).getByRole('button', { name: 'Abundance' }).click();
  await expect(page).toHaveURL(/#taxon$/);
  await expect(page.locator('main')).toContainText(taxon);
  if (way === 'the button') await page.getByRole('button', { name: 'Back to Differential abundance' }).click(); else await page.goBack();
  await expect(page).toHaveURL(/#differential$/);
  await expect(bar(page)).toContainText(taxon);
  await expect.poll(async () => Math.abs((await page.evaluate(() => scrollY)) - y)).toBeLessThanOrEqual(2);
  await expect.poll(() => box.evaluate((e) => e.scrollTop)).toBe(inner);
  expect(await table.locator('tbody .row-btn').allTextContents()).toEqual(names);
  await expect(table.getByRole('columnheader', { name: /^LinDA q/ })).toHaveAttribute('aria-sort', 'ascending');
  // opened in another way, the page starts at the top
  await page.goto('/#composition'); await page.goto('/#differential');
  await expect(bar(page)).toBeVisible();
  await page.waitForTimeout(500);
});

test('back of the browser finds the place again while the next page is still on its way', async ({ page }) => {
  await page.route(/assets\/Profiles-.*\.js/, () => {}); // never arrives
  await open(page, large());
  const table = results(page), box = table.locator('.scroll');
  await box.scrollIntoViewIfNeeded();
  await box.evaluate((e) => { e.scrollTop = 260; });
  await table.locator('tbody tr').nth(12).getByRole('button').first().click();
  await expect(bar(page)).toBeVisible();
  const inner = await box.evaluate((e) => e.scrollTop);
  expect(inner).toBeGreaterThan(200);
  // where the page stands at the moment of leaving: the card above may still change its height until then
  await page.evaluate(() => addEventListener('click', () => { document.documentElement.dataset.left = String(scrollY); }, { capture: true, once: true }));
  await bar(page).getByRole('button', { name: 'Abundance' }).click();
  await expect(page.getByText('Opening the page…')).toBeVisible();
  const y = Number(await page.locator('html').getAttribute('data-left'));
  expect(y).toBeGreaterThan(300);
  await page.goBack();
  await expect(bar(page)).toBeVisible();
  await expect.poll(async () => Math.abs((await page.evaluate(() => scrollY)) - y)).toBeLessThanOrEqual(2);
  await expect.poll(() => box.evaluate((e) => e.scrollTop)).toBe(inner);
});

test('the bar offers what exists for the taxon, and shows it on this page', async ({ page }) => {
  await open(page, large());
  const table = results(page);
  await table.getByRole('button', { name: 'Up1', exact: true }).click();
  await expect(bar(page).getByRole('button')).toHaveText(['Inspect robustness', 'Abundance', 'Prevalence', 'Agreement of methods', 'Forest plot', 'Clear']); // no study is known and no model was calculated
  await bar(page).getByRole('button', { name: 'Forest plot' }).click();
  await expect(shown(page)).toHaveText(['Effect sizes with intervals']);
  await expect(page.locator('#da-figure').getByLabel('Taxa', { exact: true })).toHaveValue('selected');
  await bar(page).getByRole('button', { name: 'Prevalence' }).click();
  await expect(page.locator('#da-figure .bell-row')).toHaveCount(1);
  // a second taxon: the last one is in the bar, and the other can be chosen
  await table.getByRole('button', { name: 'Genus3', exact: true }).click();
  await expect(bar(page).getByLabel('Selected taxon')).toHaveValue('Genus3');
  await expect(bar(page).getByRole('button', { name: 'Inspect robustness' })).toHaveCount(0); // it is no finding
  await bar(page).getByLabel('Selected taxon').selectOption('Up1');
  await bar(page).getByRole('button', { name: 'Inspect robustness' }).click();
  await expect(page).toHaveURL(/#robustness$/);
  await expect(page.getByRole('region', { name: 'Evidence for Up1' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Back to Differential abundance' }).click();
  await expect(bar(page).getByLabel('Selected taxon')).toHaveValue('Up1');
  await bar(page).getByRole('button', { name: 'Clear' }).click();
  await expect(bar(page)).toHaveCount(0);
});

test('the design points open in one popup, whose actions lead to the setting', async ({ page }) => {
  const s = large(); s.dataset.samples.forEach((id, j) => Object.assign(s.dataset.metadata[id], { sex: j < 8 ? 'm' : 'f' }));
  await open(page, s);
  const line = page.getByRole('region', { name: 'Study design checks' });
  await expect(line).toContainText('sex');
  await line.getByRole('button', { name: 'Review concerns' }).press('Enter'); // by key: Safari gives no focus to a button that is clicked, so none could come back
  const dialog = page.getByRole('dialog', { name: 'Study design checks' });
  await expect(dialog.locator('li.point').first()).toContainText('sex');
  await expect(dialog).toContainText('or rule out confounding');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(line.getByRole('button', { name: 'Review concerns' })).toBeFocused();
});

test('robustness says what came out, section by section', async ({ page }) => {
  await open(page, large());
  await page.goto('/#robustness');
  const run = page.getByRole('button', { name: 'Run robustness analysis' });
  const matrix = page.getByRole('heading', { name: 'Evidence matrix' });
  await expect(run.or(matrix)).toBeVisible(); // the summary beside the results may have calculated it
  if (await run.isVisible()) await run.click();
  await expect(page.locator('.page > .card > h2')).toHaveText(['How robust are your findings?', 'Evidence matrix', 'Filter sensitivity', 'Covariate sensitivity', 'Study consistency', 'Predictive evidence'], { timeout: 30_000 });
  await expect(page.getByRole('list', { name: 'What came out' })).toContainText(/Metadata adjustment: \d+ of \d+( testable)? findings hold with the one field tested/);
  await page.getByRole('button', { name: 'Select a study identifier' }).click();
  await expect(page.getByLabel('What identifies the study?')).toBeFocused();
});
