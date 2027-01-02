// Cross-study validation: three made-up studies. Marker is high in the cases of A and B and says nothing in C, so a model moves from A to
// B and fails in C. Only A and B have the genus Local.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { confirmStudy, expect, expectNoSidewaysScroll, openSession, test } from './helpers';

/** `n` samples per group and study; `copies` samples of A stand in C again under other names. */
function threeStudies(n = 16, copies = 0) {
  const taxa = ['Marker', 'Local', ...Array.from({ length: 10 }, (_, i) => `Genus${i + 1}`)], samples: string[] = [], metadata: Record<string, Record<string, string>> = {}, columns: number[][] = [];
  let seed = 7;
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (const study of ['A', 'B', 'C']) for (let i = 0; i < 2 * n; i++) {
    const id = `${study}${i + 1}`, ill = i >= n;
    samples.push(id); metadata[id] = { study, group: ill ? 'Case' : 'Control' };
    columns.push(taxa.map((t) => Math.round((t === 'Marker' ? (ill && study !== 'C' ? 900 : 150) : t === 'Local' ? (study === 'C' ? 0 : 300) : 400) * (0.5 + random()))));
    if (study === 'C' && i < copies) columns[columns.length - 1] = columns[i];
  }
  return { madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab: 'ml',
    dataset: { name: 'Three studies', samples, features: taxa, counts: taxa.map((_, t) => columns.map((c) => c[t])), isRelative: false, taxonomy: {}, metaFields: ['study', 'group'], metadata },
    settings: { groupField: 'group', groupA: 'Control', groupB: 'Case', rank: 'Genus', minDepth: 0, minPrevalence: 0 } };
}
const start = async (page: Page, data = threeStudies()) => {
  await page.goto('/');
  await openSession(page, data);
  await page.getByRole('tab', { name: 'Cross-study validation' }).click();
};
const run = async (page: Page) => { const ask = page.getByRole('button', { name: 'Yes, use study' }), go = page.getByRole('button', { name: 'Test across studies' }); await expect(ask.or(go)).toBeVisible(); if (await ask.isVisible()) await confirmStudy(page, 'study'); await page.getByRole('button', { name: 'Test across studies' }).click(); await expect(page.getByRole('heading', { name: 'AUROC across studies' })).toBeVisible({ timeout: 90_000 }); };
const square = (page: Page, name: RegExp) => page.locator('.cross-cell').and(page.getByRole('button', { name }));
const valueOf = async (page: Page, name: RegExp) => Number(/ (\d\.\d+),/.exec((await square(page, name).getAttribute('aria-label'))!)![1]);

test('a model moves between two studies that agree and fails in the third', async ({ page }) => {
  await start(page);
  await expect(page.getByRole('button', { name: 'Test across studies' })).toHaveCount(0); // only suggested
  await confirmStudy(page, 'study');
  await expect(page.getByLabel('What is it?')).toHaveValue('study');
  await run(page);
  await expect(page.locator('.cross-cell')).toHaveCount(12);
  expect(await valueOf(page, /^Trained on A, tested on B/)).toBeGreaterThan(0.95);
  expect(await valueOf(page, /^Trained on A, tested on C/)).toBeLessThan(0.75);
  expect(await valueOf(page, /^Cross-validation within A/)).toBeGreaterThan(0.95);
  await expect(page.getByRole('heading', { name: 'Trained on all other studies, tested on A' })).toBeVisible();
  await square(page, /^Trained on A, tested on C/).click();
  await expect(page.getByRole('heading', { name: 'Trained on A, tested on C' })).toBeVisible();
  // Local has a row without a read in C: a zero, not an unknown
  await page.getByText('Taxa of this model').click();
  await expect(page.getByRole('row', { name: /without a read in any sample of C/ })).toContainText('1');
  await expect(page.getByRole('row', { name: /Offered, without a row in the table of C/ })).toContainText('0');
  await expect(page.getByRole('button', { name: /^Marker, rank 1, points to Case/ })).toBeVisible();
});

test('model and measure change without training again; the keyboard moves between squares', async ({ page }) => {
  await start(page);
  await run(page);
  await page.getByLabel('Measure').selectOption('brier');
  await expect(page.getByRole('heading', { name: 'Brier score across studies' })).toBeVisible();
  const lasso = await valueOf(page, /^Trained on A, tested on B/);
  await page.locator('select[aria-label=Model]:visible').first().selectOption('forest');
  expect(await valueOf(page, /^Trained on A, tested on B/)).not.toBe(lasso);
  await expect(page.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
  await square(page, /^Cross-validation within A/).focus();
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Cross-validation within B' })).toBeVisible();
  const wait = page.waitForEvent('download');
  await page.getByRole('button', { name: 'All measures' }).click();
  const text = readFileSync((await (await wait).path())!, 'utf8');
  expect(text).toContain('# taxa of a model: taxa found in at least 10% of the training samples');
  expect(text.split('\n').filter((l) => l.startsWith('left-out study')).length).toBe(3 * 2 * 10);
});

test('samples that stand in two studies are left out of training, and this is said', async ({ page }) => {
  await start(page, threeStudies(16, 4));
  await run(page);
  await expect(page.getByText(/^4 samples have the same measurements in A and C/)).toBeVisible();
  await square(page, /^Trained on A, tested on C/).click();
  await expect(page.getByText('4 training samples were left out of training')).toBeVisible();
});

test('studies of the Meta-analysis page are tables of their own: a taxon without a row is counted, not called absent', async ({ page }) => {
  const whole = threeStudies(), d = whole.dataset, part = (name: string, drop = '') => {
    const at = d.samples.flatMap((s, i) => (s[0] === name ? [i] : [])), rows = d.features.flatMap((f, t) => (f === drop ? [] : [t]));
    return { name: `Study ${name}`, samples: at.map((i) => d.samples[i]), features: rows.map((t) => d.features[t]), counts: rows.map((t) => at.map((i) => d.counts[t][i])), isRelative: false, taxonomy: {}, metaFields: ['group'], metadata: Object.fromEntries(at.map((i) => [d.samples[i], { group: d.metadata[d.samples[i]].group }])) };
  };
  await page.goto('/');
  for (const dataset of [part('A'), part('B', 'Marker'), part('C')]) {
    await openSession(page, { ...whole, tab: 'meta', dataset });
    await page.getByRole('button', { name: 'Add the current dataset' }).click();
  }
  await page.goto('/#ml');
  await page.getByRole('tab', { name: 'Cross-study validation' }).click();
  await expect(page.getByLabel('What identifies the study?')).toHaveValue(' loaded');
  await run(page);
  await square(page, /^Trained on Study A, tested on Study B/).click();
  await expect(page.getByText(/^1 taxon of the model has no row in the table of Study B\. It is taken as zero there/)).toBeVisible();
  await page.getByText('Taxa of this model').click();
  await expect(page.getByRole('row', { name: /Offered, without a row in the table of Study B/ })).toContainText('taken as zero, although nothing is known');
});

test('the page fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await start(page);
  await run(page);
  await expectNoSidewaysScroll(page, 'cross-study validation');
});
