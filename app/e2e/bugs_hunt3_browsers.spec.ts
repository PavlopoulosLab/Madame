// What only showed in Firefox or Safari, on paper, or with tables larger than the argument list of a function. Every test failed before its fix.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { defaultSettings } from '../src/lib/core/defaults';
import type { Dataset, Settings } from '../src/lib/core/types';
import { expect, openSession, test, textFile } from './helpers';

const TAXA = Array.from({ length: 12 }, (_, k) => `Genus${k + 1}`);
function dataset(n = 12, more: Partial<Dataset> = {}): Dataset {
  const samples = Array.from({ length: n }, (_, k) => `S${k + 1}`);
  return {
    name: 'Small study', source: 'upload', samples, features: TAXA, counts: TAXA.map((_, i) => samples.map((_, j) => ((i * 37 + j * 53 + i * j * 17) % 41) + 5)), isRelative: false,
    taxonomy: Object.fromEntries(TAXA.map((t, i) => [t, ['Bacteria', `Phylum${i % 2}`, `Class${i % 2}`, `Order${i % 3}`, `Family${i % 4}`, t, '']])),
    metaFields: ['group', 'age'], metadata: Object.fromEntries(samples.map((s, j) => [s, { group: j < n / 2 ? 'Control' : 'Case', age: String(20 + j) }])), notes: [], ...more,
  } as Dataset;
}
async function open(page: Page, tab: string, ds = dataset(), settings: Partial<Settings> = {}) {
  await page.goto('/');
  await openSession(page, { madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab, dataset: ds, settings: { ...defaultSettings(ds), groupField: 'group', groupA: 'Control', groupB: 'Case', rank: 'Genus', minPrevalence: 0, minDepth: 0, ...settings } });
}

// ---------- numbers that the browser cannot read: "25,5" in Firefox, "25e" in every browser ----------
test('a limit that is no number keeps the old limit and says so', async ({ page }) => {
  await open(page, 'composition', dataset(), { filters: [{ kind: 'range', field: 'age', min: 25, max: 31 }] });
  await page.getByRole('button', { name: 'All settings' }).click();
  await page.locator('.drawer-tabs').getByRole('button', { name: 'Samples' }).click();
  const rule = page.locator('.filter-rule'), least = rule.getByLabel('age minimum');
  await expect(rule).toContainText('7 of 12 match');
  await least.click();
  await least.press('ControlOrMeta+a');
  await least.pressSequentially('25e');
  await least.press('Enter');
  await expect(rule.getByRole('alert')).toHaveText('Not used: this is not a number. Write it with a point, such as 2.5.');
  await expect(rule).toContainText('7 of 12 match');
  // an empty box still takes the limit away
  await least.press('ControlOrMeta+a');
  await least.press('Backspace');
  await least.press('Enter');
  await expect(rule.getByRole('alert')).toHaveCount(0);
  await expect(rule).toContainText('12 of 12 match');
});

test('an amount of spike-in that is no number is named as the reason', async ({ page }) => {
  await open(page, 'absolute');
  await page.getByRole('button', { name: 'Spike-in', exact: true }).click();
  await page.getByLabel('Find the spike-in taxon').fill('Genus3');
  await page.getByRole('button', { name: /^Genus3/ }).click();
  await page.getByLabel('Cells or copies per sample').click();
  await page.keyboard.type('5e');
  await expect(page.getByText('The amount is not a number. Write it with a point, such as 2.5.')).toBeVisible();
  await page.keyboard.type('6');
  await expect(page.getByText('12 of 12 samples have a positive load')).toBeVisible();
});

// ---------- more values than a function takes as arguments ----------
test('a second table of 150,000 values is correlated', async ({ page }) => {
  const ds = dataset(50);
  await open(page, 'integration', ds);
  const rows = Array.from({ length: 3000 }, (_, i) => [`m${i + 1}`, ...ds.samples.map((_, j) => ((i * 31 + j * 17 + i * j * 7) % 97) + 1)].join('\t'));
  await page.locator('main input[type=file]').first().setInputFiles(textFile('metabolites.tsv', [['metabolite', ...ds.samples].join('\t'), ...rows].join('\n')));
  await expect(page.getByRole('heading', { name: 'Taxon–feature correlations' }).or(page.getByText('This view could not be shown')).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/^Correlating/)).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByText('This view could not be shown')).toHaveCount(0);
});

test('the strain distances of 520 samples are drawn', async ({ page }) => {
  const ds = dataset(520), pairs = ds.samples.flatMap((a, i) => ds.samples.slice(i + 1).map((b, j) => ({ a, b, d: ((i * 7 + j * 13) % 100) / 100 }))); // 134,940
  await open(page, 'strains', { ...ds, strains: { measure: 'distance', species: { 'Species one': pairs }, sources: ['pairs.tsv'] } });
  await expect(page.getByRole('heading', { name: 'Distance distribution and threshold' }).or(page.getByText('This view could not be shown')).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('This view could not be shown')).toHaveCount(0);
});

// ---------- paper ----------
test('a page printed on wide paper uses its width, also with the settings open', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await open(page, 'composition');
  await page.emulateMedia({ media: 'print' });
  const width = () => page.locator('main').evaluate((m) => m.getBoundingClientRect().width);
  expect(await width()).toBeGreaterThan(1100);
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('button', { name: 'All settings' }).click();
  await expect(page.locator('.drawer')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.drawer')).toBeHidden();
  expect(await width()).toBeGreaterThan(1100);
});

// ---------- files of figures ----------
async function exporting(page: Page, format: 'PDF' | 'PNG') {
  await page.locator('.figure').first().getByRole('button', { name: /^Export/ }).click();
  const panel = page.getByRole('dialog', { name: 'Export figure' });
  await panel.getByRole('button', { name: 'No, solid' }).click();
  await panel.getByRole('button', { name: format, exact: true }).click();
  return { panel, go: panel.getByRole('button', { name: 'Download' }) };
}
/** The fonts that the texts of a PDF use, such as Helvetica-Bold. */
function fontsIn(pdf: Buffer): string[] {
  const text = pdf.toString('latin1'), names = new Map([...text.matchAll(/\/BaseFont \/([\w-]+)[\s\S]*?endobj/g)].map((m) => [text.slice(0, m.index).match(/(\d+) 0 obj(?![\s\S]* 0 obj)/)![1], m[1]]));
  const fonts = new Map([...text.matchAll(/\/(F\d+) (\d+) 0 R/g)].map((m) => [m[1], names.get(m[2])!]));
  const drawn = [...text.matchAll(/stream\r?\n/g)].map((m) => { const from = m.index + m[0].length; try { return inflateSync(pdf.subarray(from, text.indexOf('endstream', from))).toString('latin1'); } catch { return ''; } }).join('\n');
  return [...new Set([...drawn.matchAll(/\/(F\d+) [\d.]+ Tf/g)].map((m) => fonts.get(m[1])!))].sort();
}
test('every text of a PDF has the font of the page, also the half-bold ones', async ({ page }) => {
  await open(page, 'heattree');
  await expect(page.locator('.figure svg text[font-weight="600"]').first()).toBeVisible();
  const { go } = await exporting(page, 'PDF');
  const [file] = await Promise.all([page.waitForEvent('download'), go.click()]);
  const fonts = fontsIn(readFileSync(await file.path()));
  expect(fonts).toContain('Helvetica-Bold');
  expect(fonts.filter((f) => !f.startsWith('Helvetica'))).toEqual([]);
});

test('a browser that refuses to draw a large picture gives the same advice as the others', async ({ page }) => {
  await page.addInitScript(() => { CanvasRenderingContext2D.prototype.drawImage = () => { throw new DOMException('CanvasRenderingContext2D.drawImage: Canvas exceeds max size.', 'InvalidStateError'); }; }); // as Firefox does
  await open(page, 'composition');
  const { panel, go } = await exporting(page, 'PNG');
  await go.click();
  await expect(panel.getByRole('alert')).toContainText(/The picture would have .* pixels, more than this browser can draw\. Choose a lower resolution/);
});

// ---------- Find ----------
for (const width of [1440, 375]) test(`the Close button of Find keeps its word whole at ${width} px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 });
  await page.goto('/#home');
  await page.getByRole('banner').getByRole('button', { name: 'Find', exact: true }).click();
  const find = page.locator('dialog.find');
  const [button, input] = await Promise.all([find.getByRole('button', { name: 'Close' }).boundingBox(), find.locator('input').boundingBox()]);
  expect(Math.abs(button!.height - input!.height)).toBeLessThanOrEqual(1);
  expect(button!.x + button!.width).toBeLessThanOrEqual(width);
});
