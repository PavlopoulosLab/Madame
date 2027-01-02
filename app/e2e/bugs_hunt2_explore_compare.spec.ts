// Second hunt through Explore and Compare: pictures and sentences that did not agree with the tests beside them.
// Small made-up data; every test failed before its fix.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { defaultSettings } from '../src/lib/core/defaults';
import type { Dataset, Settings } from '../src/lib/core/types';
import { processDataset } from '../src/lib/core/process';
import { TWO_GROUP_METHODS, hitDirection, runDA } from '../src/lib/methods/da';
import { mulberry32, randNormal } from '../src/lib/stats/stats';
import { expect, expectNoSidewaysScroll, openSession, test, resultFigure, runRobustness } from './helpers';

test.beforeEach(async ({ page }) => { await page.goto('/'); });

const open = (page: Page, tab: string, dataset: Dataset, settings: Partial<Settings> = {}) =>
  openSession(page, { madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab, dataset, settings: { ...defaultSettings(dataset), groupField: 'group', groupA: 'Control', groupB: 'CaseA', rank: 'Genus', minPrevalence: 0, minDepth: 0, ...settings } });

/**
 * 20 samples in each group. Genus1 and Genus2 are four times higher in CaseA. Often is in 9 samples of CaseA and nowhere
 * else, so that its median is 0 in every group. OnlyB is in CaseB alone. Two families have a genus called Dup.
 * Filler gives every sample the same depth, so that the other taxa do not fall where these rise.
 */
function made(groups = ['Control', 'CaseA', 'CaseB'], n = 20): Dataset {
  const samples = groups.flatMap((g) => Array.from({ length: n }, (_, j) => `${g}_${j + 1}`)), group = (j: number) => groups[Math.floor(j / n)];
  const taxa = [...Array.from({ length: 36 }, (_, i) => `Genus${i + 1}`), 'Often', 'OnlyB', 'DupX', 'DupY', 'Filler'];
  const counts = taxa.map((t, i) => samples.map((_, j) => {
    if (t === 'Often') return group(j) === 'CaseA' && j % n < 9 ? 300 : 0;
    if (t === 'Filler') return 0;
    if (t === 'OnlyB') return group(j) === 'CaseB' ? 200 + j : 0;
    return Math.round((i < 2 && group(j) === 'CaseA' ? 2000 : 500) * (0.8 + ((i * 37 + j * 53 + i * j * 17) % 41) / 100));
  }));
  samples.forEach((_, j) => { counts[taxa.length - 1][j] = 60_000 - counts.reduce((a, r) => a + r[j], 0); });
  return {
    name: 'Small study', source: 'upload', samples, features: taxa, counts, isRelative: false, notes: [],
    taxonomy: Object.fromEntries(taxa.map((t, i) => [t, ['Bacteria', `Phylum${i % 3}`, `Class${i % 3}`, `Order${i % 5}_${i % 3}`, `Family${i}`, t.startsWith('Dup') ? 'Dup' : t, '']])),
    metaFields: ['group', 'age'], metadata: Object.fromEntries(samples.map((s, j) => [s, { group: group(j), age: String(30 + ((j * 7) % 41)) }])),
  } as Dataset;
}
const ALONG_AGE: Partial<Settings> = { design: { enabled: true, main: 'age', covariates: [], block: '', standardise: false } };

const figure = (page: Page, title: string | RegExp) => page.locator('.figure').filter({ has: page.getByRole('heading', { name: title }) }).last();
const tipOf = async (page: Page, target: ReturnType<Page['locator']>) => {
  await target.dispatchEvent('mousemove', { clientX: 300, clientY: 300, bubbles: true });
  return page.locator('.tooltip, #tip, [role=tooltip]').first().innerText();
};
/** how far a drawn colour is from white, 0 to 255 */
const strength = (page: ReturnType<Page['locator']>) => page.evaluate((e) => 255 - Math.min(...getComputedStyle(e).fill.match(/\d+/g)!.slice(0, 3).map(Number)));

test('the heat tree colours a taxon with equal medians by its ranks', async ({ page }) => {
  await open(page, 'heattree', made());
  const tree = figure(page, 'Differential heat tree');
  const label = tree.locator('svg text', { hasText: /^Often$/ });
  await expect(label).toHaveCount(1);
  const circles = tree.locator('svg circle'), n = await circles.count();
  let seen = '';
  for (let k = 0; k < n && !seen; k++) { const t = await tipOf(page, circles.nth(k)); if (/Often/.test(t)) { seen = t; expect(await strength(circles.nth(k))).toBeGreaterThan(25); } }
  expect(seen).toMatch(/higher ranks in CaseA/);
  await tree.getByRole('button', { name: 'More about this' }).first().focus(); // the details stand behind the question mark
  await expect(tree.getByText(/significant taxa have a ratio near 0, for example because both medians are 0/)).toBeVisible();
});

test('the cladogram puts a clade with equal medians in the group with the higher ranks', async ({ page }) => {
  await open(page, 'heattree', made());
  await page.getByRole('tab', { name: /Cladogram/ }).click();
  const clado = figure(page, /Cladogram/);
  await clado.getByRole('combobox').first().selectOption('0');
  await expect(clado.getByRole('row', { name: /Family36/ })).toContainText('CaseA');
});

test('a tree of two groups says that a numeric design formula is not in it', async ({ page }) => {
  await open(page, 'heattree', made(), ALONG_AGE);
  await expect(figure(page, 'Differential heat tree').getByText(/not the change with age of your design formula/)).toBeVisible();
});

test('a taxon that is absent from the compared samples is in none of the other plots', async ({ page }) => {
  await open(page, 'differential', made());
  const plots = page.locator('#da-figure .figure');
  await resultFigure(page, 'Bars');
  await plots.scrollIntoViewIfNeeded();
  await plots.getByLabel('Taxa', { exact: true }).selectOption('all');
  await plots.getByLabel('Top N').selectOption('60');
  for (const view of ['Bars', 'Bubble', 'Bump', 'Forest'] as const) {
    await resultFigure(page, view);
    await expect(plots.locator('svg text', { hasText: /^Genus1$/ }).first()).toBeVisible();
    await expect(plots.locator('svg text', { hasText: 'OnlyB' })).toHaveCount(0);
    expect(await plots.locator('svg').first().innerHTML()).not.toContain('NaN');
    await expect(plots.getByText(/1 taxon is not drawn/)).toBeVisible();
  }
});

test('the volcano plot and the table say that an absent taxon was not tested', async ({ page }) => {
  await open(page, 'differential', made());
  await expect(page.getByText('1 taxon is not drawn: absent from every compared sample, so not tested.').first()).toBeVisible();
  const row = page.getByRole('row', { name: /OnlyB/ }).first();
  await expect(row).toContainText('not tested');
  await expect(row).not.toContainText('0.00');
});

test('the differential rows of the heatmap are the hits', async ({ page }) => {
  // noise of real size: in the tidy data above, every taxon falls a little where two rise, and is a hit
  const ds = made(), rng = mulberry32(3), noisy = { ...ds, counts: ds.counts.map((r) => r.map((v) => Math.round(v * Math.exp(0.7 * randNormal(rng))))) };
  const proc = processDataset(noisy, { ...defaultSettings(noisy), groupField: 'group', rank: 'Genus', minPrevalence: 0, minDepth: 0 }), of = (from: number) => Array.from({ length: 20 }, (_, k) => from + k);
  const hits = runDA(proc, of(0), of(40)).filter((x) => hitDirection(x, TWO_GROUP_METHODS, 0.05) !== 'ns').map((x) => x.taxon);
  expect(hits).toContain('OnlyB');
  expect(hits.length).toBeLessThan(5);
  await open(page, 'composition', noisy, { groupB: 'CaseB' });
  const map = figure(page, 'Heatmap');
  await map.scrollIntoViewIfNeeded();
  await map.getByRole('button', { name: 'Differential', exact: true }).click();
  await expect(map.locator('svg text', { hasText: /^OnlyB$/ }).first()).toBeVisible();
  const drawn = await map.locator('svg text').allTextContents();
  expect(proc.taxa.filter((t) => drawn.includes(t)).sort()).toEqual([...hits].sort());
});

test('thirty taxa of the composition have thirty colours', async ({ page }) => {
  await open(page, 'composition', made(), { topN: 30 });
  const bars = figure(page, /^Composition: top 30/);
  const keys = bars.locator('.legend i, .legend .dot, .legend .sw');
  await expect(keys.nth(29)).toBeVisible();
  const colours = await keys.evaluateAll((es) => es.map((e) => getComputedStyle(e).backgroundColor));
  expect(colours.length).toBeGreaterThanOrEqual(30);
  expect(new Set(colours).size).toBe(colours.length);
});

test('a genus of a name that occurs twice is selected by its own name in Krona', async ({ page }) => {
  await open(page, 'krona', made());
  await page.getByText('The same as a table').click();
  const table = page.locator('details table.data');
  for (const clade of ['Bacteria', 'Phylum2', 'Class2', 'Order3_2', 'Family38']) await table.getByRole('button', { name: new RegExp(`^${clade}`) }).press('Enter');
  const leaf = table.getByRole('button', { name: /^Dup/ });
  await expect(leaf).toHaveCount(1);
  await leaf.press('Enter');
  await expect(leaf).toHaveAttribute('aria-pressed', 'true');
  expect(await leaf.innerText()).toMatch(/Dup.+/); // "Dup" alone is not the name of a taxon of the app
});

test('Krona follows the compared groups', async ({ page }) => {
  await open(page, 'krona', made());
  await expect(page.getByLabel('Right panel')).toHaveValue('group:CaseA');
  await page.getByRole('button', { name: 'All settings' }).click();
  await page.locator('.drawer-tabs button').nth(1).click();
  await page.getByLabel('Comparison group').first().selectOption('CaseB');
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Right panel')).toHaveValue('group:CaseB');
});

test('Krona says when a clade is not in a panel', async ({ page }) => {
  await open(page, 'krona', made());
  await page.getByText('The same as a table').click();
  const table = page.locator('details table.data');
  for (const clade of ['Bacteria', 'Phylum0', 'Class0', 'Order1_0', 'Family36']) await table.getByRole('button', { name: new RegExp(`^${clade}`) }).press('Enter');
  await expect(table.getByRole('button', { name: /^Often/ })).toBeVisible();
  // in Control this family has nothing: the panel says so and does not show the whole community instead
  await expect(page.locator('svg[aria-label=Sunburst]').first()).toContainText('Not found here');
  await expect(page.locator('svg[aria-label=Sunburst]').first()).toContainText('Family36');
});

test('the iTOL files of a numeric main variable do not name two groups', async ({ page }) => {
  const ds = made(), along = { ...ds, counts: ds.counts.map((r, i) => r.map((v, j) => (i < 3 ? 15 * (+ds.metadata[ds.samples[j]].age + (j % 5)) : v))) };
  await open(page, 'heattree', along, ALONG_AGE);
  const card = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Export the tree to iTOL' }) });
  await card.getByRole('heading').first().click();
  const text = async (name: RegExp) => { const [file] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name }).click()]); return readFileSync(await file.path(), 'utf8'); };
  const effects = await text(/^Log2FC heatmap/);
  expect(effects).toContain('per unit of age');
  expect(effects).not.toContain('CaseA');
  const colours = (await text(/^Differential label colours/)).split('DATA\n')[1].match(/#[0-9a-f]{6}/gi)!;
  expect(new Set(colours.map((c) => c.toUpperCase()))).toEqual(new Set(['#E11D48'])); // those of the heatmap beside them, not of a group
});

test('with eight groups the tables of the dispersion test do not leave one column empty', async ({ page }) => {
  await open(page, 'beta', made(Array.from({ length: 8 }, (_, k) => `G${k + 1}`), 6), { groupA: 'G1', groupB: 'G2' });
  const pairs = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'p (permutation)' }) });
  await expect(pairs).toBeVisible({ timeout: 20_000 });
  expect((await pairs.locator('..').boundingBox())!.height).toBeLessThanOrEqual(345);
});

test('no two ticks of an axis have the same number when the distances are small', async ({ page }) => {
  await open(page, 'beta', made(Array.from({ length: 8 }, (_, k) => `G${k + 1}`), 6), { groupA: 'G1', groupB: 'G2' });
  for (const title of [/^Beta diversity/, /^Dispersion test/, /^Sample clustering/]) {
    const plot = figure(page, title);
    await expect(plot.locator('svg .axis text').first()).toBeVisible({ timeout: 20_000 });
    // ticks of one axis share their x or their y
    const twice = await plot.locator('svg .axis text').evaluateAll((es) => {
      const at = es.map((e) => `${e.getAttribute('text-anchor')} ${e.getAttribute(e.getAttribute('text-anchor') === 'end' ? 'x' : 'y')} ${e.textContent}`);
      return at.filter((t, i) => at.indexOf(t) !== i);
    });
    expect(twice, String(title)).toEqual([]);
  }
});

test('the table of pairs fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await open(page, 'groups', made());
  await page.getByRole('tab', { name: 'Whole communities' }).click();
  await expect(page.getByRole('columnheader', { name: 'R²' })).toBeVisible({ timeout: 20_000 });
  await expectNoSidewaysScroll(page, 'Multiple groups');
});

test('the threshold explorer writes no minus before zero', async ({ page }) => {
  await open(page, 'robustness', made());
  await runRobustness(page);
  const table = page.locator('table').filter({ has: page.getByRole('columnheader', { name: /\(yours\)/ }) });
  await expect(table).toBeVisible({ timeout: 20_000 });
  const cells = await table.locator('td').allTextContents();
  expect(cells.some((t) => /0\.00/.test(t))).toBe(true);
  expect(cells.filter((t) => /-0\.00/.test(t))).toEqual([]);
});
