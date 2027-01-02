// Shared and study-specific taxa on the Meta-analysis page: one file with three cohorts, whose answers are known by construction.
import { readFileSync } from 'node:fs';
import type { Download, Page } from '@playwright/test';
import { confirmStudy, expect, expectNoSidewaysScroll, openSession, session, test, unfold } from './helpers';

const COHORTS = ['North', 'South', 'West'];
/** 3 × 24 samples, half of them Case. Up1 is ten times higher in Case, in every cohort; Local has reads in North only; Rare is in 1 of 24 samples of South and in 6 of West. */
function cohorts() {
  const n = 72, at = (j: number) => Math.floor(j / 24), ill = (j: number) => j % 24 >= 12, noise = (i: number, j: number) => 1 + ((i * 7 + j * 13) % 11) / 20;
  const rows: Record<string, (i: number, j: number) => number> = {
    Up1: (i, j) => (ill(j) ? 400 : 40) * noise(i, j), Local: (i, j) => (at(j) === 0 && j % 2 ? 90 * noise(i, j) : 0), Rare: (_, j) => ((at(j) === 1 && j % 24 === 3) || (at(j) === 2 && j % 4 === 0) ? 60 : 0),
    ...Object.fromEntries(Array.from({ length: 30 }, (_, k) => [`Genus${k + 1}`, (i: number, j: number) => 500 * noise(i, j)])),
  };
  const samples = Array.from({ length: n }, (_, j) => `S${j + 1}`), taxa = Object.keys(rows);
  const s = session('meta', { samples, group: samples.map((_, j) => (ill(j) ? 'Case' : 'Control')), taxa, counts: taxa.map((t, i) => samples.map((_, j) => Math.round(rows[t](i, j)))) });
  s.dataset.metaFields = ['group', 'cohort'];
  samples.forEach((id, j) => Object.assign(s.dataset.metadata[id], { cohort: COHORTS[at(j)] }));
  return { ...s, settings: { ...s.settings, minPrevalence: 0.1 } };
}
const card = (page: Page, name: string | RegExp) => page.locator('main .card').filter({ has: page.getByRole('heading', { name, exact: typeof name === 'string' }) }).first();
const shared = (page: Page) => card(page, 'Shared and study-specific taxa');
async function start(page: Page) {
  await page.goto('/#home');
  await openSession(page, cohorts());
  await page.goto('/#meta');
  await expect(page.getByRole('button', { name: /^Split the current data by/ })).toHaveCount(0); // a name is no proof
  await confirmStudy(page, 'cohort');
  await page.getByRole('button', { name: 'Split the current data by cohort' }).click();
  await expect(shared(page)).toBeVisible();
}
const lines = async (file: Download) => readFileSync(await file.path(), 'utf8').trimEnd().split('\n');

test('a file with several studies is split, and its overlap leads to the taxon in every study', async ({ page }) => {
  await start(page);
  await expect(page.getByLabel('Study name')).toHaveCount(3);
  await expect(page.getByRole('button', { name: /^Split the current data/ })).toHaveCount(0); // the same samples twice would count twice
  const box = shared(page);
  // Up1 and 30 others everywhere, Local in one; Rare is found in two, but is common in one only
  await expect(box.getByText('31 of 33 features are found in at least 10% of the samples in all 3 studies, 2 in one only.')).toBeVisible();
  await expect(box).toContainText('is not a replication');
  await expect(box.locator('.upset-col')).toHaveCount(3);
  await box.getByLabel(/belongs to a study/).selectOption('detected');
  await expect(box.getByRole('button', { name: 'South and West only: 1 feature' })).toBeVisible();

  await box.getByRole('button', { name: 'South and West only: 1 feature' }).press('Enter');
  await expect(box.locator('.overlap-picked').getByRole('button', { name: 'Rare' })).toHaveAttribute('aria-pressed', 'true');
  await box.getByLabel('Look at one of them in every study').selectOption('Rare');
  const detail = card(page, 'Rare in every study');
  await expect(detail.getByRole('button', { name: /^North: Control 0%, Case 0%, 0 of 12 and 0 of 12 samples/ })).toBeVisible();
  await expect(detail.getByRole('button', { name: /^West: .*3 of 12 and 3 of 12 samples/ })).toBeVisible();
  await expect(detail).toContainText('This one has no pooled effect');
  await expect(detail.getByRole('button', { name: /^Forest plot/ })).toHaveCount(0);

  await box.getByRole('button', { name: 'Table', exact: true }).click();
  await box.getByRole('button', { name: 'Up1', exact: true }).click();
  await card(page, 'Up1 in every study').getByRole('button', { name: /^Forest plot/ }).click();
  await expect(page.getByRole('heading', { name: 'Up1 in each study' })).toBeInViewport();
  await expect(page.getByRole('img', { name: 'Forest plot' })).toContainText('West');

  await card(page, 'Up1 in every study').getByRole('button', { name: 'Robustness in the open data' }).click();
  await expect(page).toHaveURL(/#robustness$/);
  await page.goto('/#meta');
  await expect(card(page, 'Up1 in every study')).toBeVisible(); // the same taxon on the way back

  // fewer studies, with their own numbers
  await box.getByRole('button', { name: /^North/ }).click();
  await expect(box.getByText(/32 of 33 features are found in at least one of the samples in both studies, 0 in one only/)).toBeVisible();
  await expect(box.locator('.cross-table thead')).not.toContainText('North');
  await box.getByRole('button', { name: /^West/ }).click();
  await expect(box.getByText('Choose at least two studies.')).toBeVisible();
});

test('the comparison inside each study runs on request, and what the filter removed is no “no”', async ({ page }) => {
  await start(page);
  const box = shared(page), rule = box.getByLabel(/belongs to a study/);
  await expect(rule.locator('option[value=up]')).toBeDisabled();
  await box.getByRole('button', { name: 'Test each study' }).click();
  await expect(rule.locator('option[value=up]')).toBeEnabled();
  await rule.selectOption('up');
  await expect(box.getByText('1 of 33 features is higher in Case in all 3 studies, 0 in one only.')).toBeVisible();
  await expect(box).toContainText('does not replace the pooled result');
  await expect(box.getByText(/because the filters removed them before the test/)).toContainText('North 1 of 33, South 2 of 33, West 1 of 33');
  await rule.selectOption('down');
  await expect(box.getByText('No feature is lower in Case in any study.')).toBeVisible();

  await rule.selectOption('detected');
  await box.getByRole('button', { name: 'Table', exact: true }).click();
  const row = (name: string) => box.locator('.cross-table tbody tr').filter({ has: page.getByRole('button', { name, exact: true }) });
  await expect(row('Rare').locator('td').nth(2)).toContainText('0 of 24, no reads');
  await expect(row('Rare').locator('td').nth(3)).toContainText('1 of 24 (4.17%)removed by a filter before the test');
  await expect(row('Rare').locator('td').nth(4)).toContainText('no clear difference');
  await expect(row('Up1').locator('td').nth(2)).toContainText('higher in Case');

  const saved = page.waitForEvent('download');
  await box.locator('.cross-view').getByRole('button', { name: 'TSV' }).click();
  const text = await lines(await saved), notes = text.filter((l) => l.startsWith('#')).join('\n'), [head, ...body] = text.filter((l) => !l.startsWith('#')).map((l) => l.split('\t'));
  for (const part of ['North (Control n = 12, Case n = 12)', 'found in at least one of its samples', 'FDR < 0.05', "in at least 10% of a study's samples", 'does not replace the pooled estimate']) expect(notes).toContain(part);
  expect(body).toHaveLength(33);
  expect(body.every((l) => l.length === head.length)).toBe(true);
  const rare = Object.fromEntries(head.map((h, k) => [h, body.find((l) => l[0] === 'Rare')![k]]));
  expect(rare).toMatchObject({ 'member of': '2', 'North: member': 'no', 'North: found in': '0', 'North: samples': '24', 'South: member': 'yes', 'South: found in': '1', 'South: test': 'removed by a filter before the test', 'West: test': 'no clear difference' });

  // another threshold needs the tests again; they are not run by themselves
  await rule.selectOption('significant');
  await box.getByLabel('FDR (all pages)').selectOption('0.1');
  await expect(box.getByText('This needs the comparison inside each study')).toBeVisible();
  await box.locator('.empty').getByRole('button', { name: 'Test each study' }).click();
  await expect(row('Up1')).toContainText('3 of 3');
  // the choices stay while another page is open
  await page.goto('/#composition');
  await page.goto('/#meta');
  await expect(rule).toHaveValue('significant');
  await expect(row('Up1')).toContainText('3 of 3');
});

test('the pooled result with another test, and without one study', async ({ page }) => {
  await start(page);
  await unfold(page, 'How does the pooled result change?');
  const box = card(page, 'How does the pooled result change?');
  await expect(box).toContainText('The pooled effect of every taxon is the same on both sides');
  await expect(box.getByLabel('Quantity').locator('option')).toHaveText(['FDR', '−log10 FDR', 'Rank']); // the estimate is the same, so it is not offered
  await expect(box).toContainText('Both sides use 72 samples.');
  await box.getByLabel('What to compare').selectOption('West');
  await expect(box.getByLabel('Quantity').locator('option')).toContainText(['Effect']);
  await expect(box).toContainText('72 on the left, 48 on the right');
});

test('studies from different tables: what is not in a table is not a zero', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Try an example' }).click();
  const box = shared(page);
  await expect(box.getByText('Before you compare').locator('..')).toContainText('The groups have different names: Case vs Control; IBD vs Control');
  await box.getByLabel('In at least').selectOption('1');
  await box.getByRole('button', { name: 'Heatmap' }).click();
  await box.getByLabel('Rows').selectOption('150');
  const local = box.getByRole('button', { name: /^Local\. / });
  await expect(local).toHaveAttribute('aria-label', /North: 12 of 24 \(50\.0%\), belongs to it; South: 0 of 24, no reads; .*Cohort A \(Greece\): not in this table/);
  await expect(box.getByText('not in the table of the study')).toBeVisible();
  await local.click();
  await expect(card(page, 'Local in every study').locator('.bell-row').filter({ hasText: 'Cohort A (Greece)' })).toContainText('not in this table');
});

test('the taxa selected on another page can be looked at alone, and the selection can be cleared', async ({ page }) => {
  await start(page);
  const box = shared(page), rows = box.locator('.cross-table tbody tr');
  await box.getByRole('button', { name: 'Table', exact: true }).click();
  const all = await rows.count(), search = box.getByRole('searchbox');
  await search.fill((await rows.first().getByRole('button').innerText()).trim());
  await box.getByRole('button', { name: /^Select these / }).click();
  await search.fill('');
  await box.getByLabel(/Selected only/).check();
  expect(await rows.count()).toBeLessThan(all);
  await box.getByRole('button', { name: 'Heatmap' }).click();
  await expect(box.locator('.cross-row')).toHaveCount(await box.getByLabel(/Selected only/).evaluate((x) => Number(x.parentElement!.textContent!.match(/\d+/)![0])));
  await box.getByRole('button', { name: 'Table', exact: true }).click();
  await box.getByRole('button', { name: 'Clear the selection' }).click();
  await expect(rows).toHaveCount(all);
});

for (const width of [320, 390, 768, 1920]) test(`nothing is wider than a screen of ${width} px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await start(page);
  for (const view of ['UpSet', 'Heatmap', 'Table']) { await shared(page).getByRole('button', { name: view, exact: true }).click(); await expectNoSidewaysScroll(page, view); }
});
