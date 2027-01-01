// Figures as they leave the app, and what the style and colour panels do to their legends. Every test failed before its fix.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { defaultSettings } from '../src/lib/core/defaults';
import type { Dataset, Settings } from '../src/lib/core/types';
import { expect, openSession, test } from './helpers';

const TAXA = Array.from({ length: 6 }, (_, k) => `Genus${k + 1}`);
function dataset(taxa = TAXA, n = 12): Dataset {
  const samples = Array.from({ length: n }, (_, k) => `S${k + 1}`);
  return {
    name: 'Small study', source: 'upload', samples, features: taxa, counts: taxa.map((_, i) => samples.map((_, j) => ((i * 37 + j * 53 + i * j * 17) % 41) + 5)), isRelative: false,
    taxonomy: Object.fromEntries(taxa.map((t, i) => [t, ['Bacteria', `Phylum${i % 2}`, 'Class', 'Order', 'Family', t, '']])),
    metaFields: ['group'], metadata: Object.fromEntries(samples.map((s, j) => [s, { group: j < n / 2 ? 'Control' : 'Case' }])), notes: [],
  } as Dataset;
}
async function open(page: Page, tab: string, ds = dataset(), settings: Partial<Settings> = {}) {
  await page.goto('/');
  await openSession(page, { madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab, dataset: ds, settings: { ...defaultSettings(ds), groupField: 'group', groupA: 'Control', groupB: 'Case', rank: 'Genus', minPrevalence: 0, minDepth: 0, ...settings } });
}
const figure = (page: Page) => page.locator('.figure').first();
type Format = 'SVG' | 'PDF' | 'PNG' | 'JPEG' | 'WebP';
async function ask(page: Page, format: Format) {
  await figure(page).getByRole('button', { name: /^Export/ }).click();
  const panel = page.getByRole('dialog', { name: 'Export figure' });
  await panel.getByRole('button', { name: 'No, solid' }).click();
  await panel.getByRole('button', { name: format, exact: true }).click();
  return { panel, go: panel.getByRole('button', { name: 'Download' }) };
}
async function exported(page: Page, format: Format) {
  const { go } = await ask(page, format);
  const [file] = await Promise.all([page.waitForEvent('download'), go.click()]);
  return readFileSync(await file.path());
}

test('the key beside a chart is part of its file, with its colours', async ({ page }) => {
  await open(page, 'composition');
  const legend = figure(page).locator('.legend').first();
  await expect(legend).toContainText('Genus1');
  const svg = (await exported(page, 'SVG')).toString('utf8');
  const read = await page.evaluate((t) => {
    const doc = new DOMParser().parseFromString(t, 'image/svg+xml');
    return { broken: !!doc.querySelector('parsererror'), texts: [...doc.querySelectorAll('text')].map((x) => x.textContent!.trim()), fills: [...doc.querySelectorAll('rect, circle, path')].map((x) => (x as SVGElement).style.fill || x.getAttribute('fill')) };
  }, svg);
  expect(read.broken).toBe(false);
  for (const t of TAXA) expect(read.texts).toContain(t);
  for (const colour of await legend.locator('i').evaluateAll((all) => all.map((i) => getComputedStyle(i).backgroundColor))) expect(read.fills).toContain(colour);

  // and of the figures in the ZIP of the report
  await figure(page).getByRole('button', { name: /^Export/ }).click();
  const panel = page.getByRole('dialog', { name: 'Export figure' });
  const [file] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: /1 column \(85 mm\)/ }).click()]);
  expect(new TextDecoder().decode(unzipSync(readFileSync(await file.path()))['figure.svg'])).toContain('>Genus1<');
});

test('names with emoji, half an emoji or a control character do not break a file', async ({ page }) => {
  const ds = dataset(['x'.repeat(9) + '🧬'.repeat(30), 'half\ud83d', 'bell\u0007', ...TAXA]);
  ds.metadata['S\u00071'] = ds.metadata.S1; // the samples are named in the chart, the taxa in its key
  ds.samples[0] = 'S\u00071';
  await open(page, 'composition', ds);
  const svg = (await exported(page, 'SVG')).toString('utf8');
  expect(await page.evaluate((t) => new DOMParser().parseFromString(t, 'image/svg+xml').querySelector('parsererror')?.textContent ?? '', svg)).toBe('');
  const png = await exported(page, 'PNG');
  expect(png.toString('latin1', 1, 4)).toBe('PNG');
});

test('a JPEG carries its resolution', async ({ page }) => {
  await open(page, 'composition');
  const jpg = await exported(page, 'JPEG'); // 300 dpi is the default
  expect(jpg.toString('latin1', 6, 10)).toBe('JFIF');
  expect([jpg[13], jpg.readUInt16BE(14), jpg.readUInt16BE(16)]).toEqual([1, 300, 300]);
});

test('a figure too large for a picture says so, and fits in a PDF', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'the largest picture of Safari is larger than this figure');
  await open(page, 'composition', dataset(TAXA, 1600));
  for (const format of ['WebP', 'PNG'] as const) {
    const { panel, go } = await ask(page, format);
    if (format === 'PNG') await panel.getByLabel('Resolution').selectOption('600');
    await go.click();
    await expect(panel.getByRole('alert')).toContainText(/The picture would have .* pixels, more than .* Choose a lower resolution/);
    await panel.getByRole('button', { name: 'Close' }).click();
  }
  const box = (await exported(page, 'PDF')).toString('latin1').match(/\/MediaBox \[([\d. ]+)\]/)![1].trim().split(/\s+/).map(Number);
  expect(Math.max(...box)).toBeLessThanOrEqual(14400); // what Acrobat can show
});

test('the legend goes above the chart, and takes the font and the colours of the figure', async ({ page }) => {
  await open(page, 'composition');
  const legend = figure(page).locator('.legend').filter({ hasText: 'Genus1' }), chart = figure(page).locator('.figure-body svg').last();
  const gap = async () => (await legend.boundingBox())!.y - (await chart.boundingBox())!.y; // the page itself may scroll
  const before = await gap();
  expect(before).toBeGreaterThan(0);
  await figure(page).getByRole('button', { name: /Style/ }).click();
  const style = page.getByRole('dialog', { name: 'Figure style' });
  await style.getByLabel('Legend position').selectOption('top');
  await expect.poll(gap).toBeLessThan(0);
  await style.getByLabel('Font').selectOption('mono');
  expect(await legend.evaluate((e) => getComputedStyle(e).fontFamily)).toMatch(/mono/i);
  await style.getByRole('button', { name: /^Reset/ }).first().click();
  await expect.poll(gap).toBe(before);
  expect(await legend.evaluate((e) => getComputedStyle(e).fontFamily)).not.toMatch(/mono/i);
});

test('the ring in a legend follows the palette of the figure', async ({ page }) => {
  const ds = dataset(Array.from({ length: 14 }, (_, k) => `Genus${k + 1}`), 24);
  // two blocks that rise and fall together, higher in Case
  ds.counts = ds.features.map((_, i) => ds.samples.map((_, j) => Math.round((i < 7 ? 300 * (j < 12 ? 1 : 5) * (1 + ((j * 7) % 5) / 3) : 200 * (1 + ((j * 3) % 7) / 3)) * (1 + ((i * 37 + j * 53) % 11) / 80))));
  await open(page, 'network', ds);
  const rings = figure(page).locator('.legend span', { hasText: 'higher in Case' }).locator('i');
  await expect(rings).toBeVisible({ timeout: 20_000 });
  const colour = () => rings.evaluate((i) => getComputedStyle(i).borderTopColor);
  const before = await colour();
  await figure(page).getByRole('button', { name: 'Colours ▾' }).click();
  await page.getByRole('button', { name: 'Journal: Lancet' }).click();
  await expect.poll(colour).not.toBe(before);
  const drawn = await figure(page).locator('.figure-body svg circle').evaluateAll((all) => all.map((c) => getComputedStyle(c).stroke));
  expect(drawn).toContain(await colour());
});
