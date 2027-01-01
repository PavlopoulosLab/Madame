// Bugs in parts that several pages share: the export of figures, the settings, the lists and the API. Every test failed before its fix.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { unzlibSync } from 'fflate';
import { defaultSettings } from '../src/lib/core/defaults';
import type { Dataset, Settings } from '../src/lib/core/types';
import { expect, openSession, test } from './helpers';

const samples = Array.from({ length: 12 }, (_, k) => `S${k + 1}`);
function dataset(taxa: string[]): Dataset {
  return {
    name: 'Small study', source: 'upload', samples, features: taxa, counts: taxa.map((_, i) => samples.map((_, j) => ((i * 37 + j * 53 + i * j * 17) % 41) + 5)), isRelative: false,
    taxonomy: Object.fromEntries(taxa.map((t, i) => [t, ['Bacteria', `Phylum${i % 2}`, 'Class', 'Order', 'Family', t, '']])),
    metaFields: ['group', 'site'], metadata: Object.fromEntries(samples.map((s, j) => [s, { group: j < 6 ? 'Control' : 'Case', site: j % 2 ? 'north' : 'south' }])), notes: [],
  } as Dataset;
}
const TAXA = Array.from({ length: 6 }, (_, k) => `Genus${k + 1}`);
async function open(page: Page, tab: string, ds = dataset(TAXA), settings: Partial<Settings> = {}) {
  await page.goto('/');
  await openSession(page, { madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab, dataset: ds, settings: { ...defaultSettings(ds), groupField: 'group', groupA: 'Control', groupB: 'Case', rank: 'Genus', minPrevalence: 0, minDepth: 0, ...settings } });
}
async function exported(page: Page, format: 'SVG' | 'PDF' | 'PNG') {
  const figure = page.locator('.figure').first();
  await figure.getByRole('button', { name: /^Export/ }).click();
  const panel = page.getByRole('dialog', { name: 'Export figure' });
  await panel.getByRole('button', { name: 'Yes, transparent' }).click();
  await panel.getByRole('button', { name: format, exact: true }).click();
  const [file] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download' }).click()]);
  return readFileSync(await file.path());
}

test('a figure with two panels is exported with both, each under its name', async ({ page }) => {
  await open(page, 'krona');
  const charts = page.locator('.figure svg[aria-label=Sunburst]');
  await expect(charts).toHaveCount(2);
  const text = (await exported(page, 'SVG')).toString('utf8');
  const read = await page.evaluate((t) => {
    const svg = new DOMParser().parseFromString(t, 'image/svg+xml').documentElement, box = svg.getAttribute('viewBox')!.split(' ').map(Number);
    const panels = [...svg.children].filter((c) => c.tagName === 'svg').map((c) => ['x', 'y', 'width', 'height'].map((a) => Number(c.getAttribute(a))));
    return { box, panels, names: [...svg.children].filter((c) => c.tagName === 'text').map((c) => c.textContent) };
  }, text);
  expect(read.panels).toHaveLength(2);
  expect(read.names).toHaveLength(2);
  expect(read.names[0]).toContain('Control');
  expect(read.names[1]).toContain('Case');
  const [[x0, , w0], [x1]] = read.panels;
  expect(x1).toBeGreaterThanOrEqual(x0 + w0); // side by side, as on the page
  for (const [x, y, w, h] of read.panels) { expect(x + w).toBeLessThanOrEqual(read.box[2] + 0.01); expect(y + h).toBeLessThanOrEqual(read.box[3] + 0.01); }
  const png = await exported(page, 'PNG');
  expect(png.readUInt32BE(16) / png.readUInt32BE(20)).toBeCloseTo(read.box[2] / read.box[3], 1);
});

test('a PDF of Krona has the curved names', async ({ page }) => {
  await open(page, 'krona');
  await expect(page.locator('.figure svg[aria-label=Sunburst] textPath').first()).toBeAttached();
  await page.getByRole('button', { name: 'Single panel' }).click();
  const letters = (await page.locator('.figure svg[aria-label=Sunburst] textPath').allTextContents()).join('').replace(/\s/g, '').length;
  // the only kingdom fills its ring, and its name is on it
  await expect(page.locator('.figure svg[aria-label=Sunburst] textPath').first()).toHaveText('Bacteria');
  expect((await page.locator('.figure svg[aria-label=Sunburst] text', { has: page.locator('textPath') }).first().boundingBox())!.width).toBeGreaterThan(20);
  const pdf = (await exported(page, 'PDF')).toString('latin1');
  let drawn = 0;
  for (const m of pdf.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    try { drawn += (Buffer.from(unzlibSync(Buffer.from(m[1], 'latin1'))).toString('latin1').match(/\bTj\b/g) ?? []).length; } catch { /* a font, not the page */ }
  }
  expect(letters).toBeGreaterThan(10);
  expect(drawn).toBeGreaterThanOrEqual(letters);
});

test('the design formula follows another grouping field', async ({ page }) => {
  await open(page, 'differential', dataset(TAXA), { design: { enabled: true, main: 'group', covariates: ['site'], block: '', standardise: true } });
  await page.getByRole('button', { name: 'All settings' }).click();
  await page.locator('.drawer-tabs button').nth(1).click();
  await page.getByLabel('Group samples by').selectOption('site');
  await page.keyboard.press('Escape');
  await expect(page.getByText(/~ site/).first()).toBeVisible();
  await expect(page.getByText(/~ group|has no samples/)).toHaveCount(0);
});

test('a taxon may be called constructor', async ({ page }) => {
  await open(page, 'enrichment', dataset(['constructor', 'toString', ...TAXA]));
  await expect(page.getByRole('heading', { name: 'Taxon-set enrichment', exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Something went wrong|This page stopped/)).toHaveCount(0);
});

test('lists saved in one tab reach the other', async ({ page, context }) => {
  await open(page, 'lists');
  const other = await context.newPage();
  await other.goto('/');
  await other.evaluate(() => localStorage.setItem('madame-lists', JSON.stringify([{ id: 'a', name: 'From the other tab', taxa: ['Genus1', 'Genus2'], source: 'test' }])));
  await expect(page.getByRole('checkbox', { name: 'Compare From the other tab' })).toBeVisible();
});

test('the API gives the direction of a single model', async ({ request }) => {
  const names = Array.from({ length: 16 }, (_, j) => `s${j}`), shares = names.map((_, j) => (j < 8 ? 0.1 : 0.6) + 0.01 * ((j * 7) % 5));
  const rows = [['id', ...names], ['up', ...shares], ...[0.5, 0.3, 0.2].map((part, i) => [`rest${i}`, ...shares.map((v, j) => (1 - v) * (part + (i ? -0.01 : 0.02) * ((j * 3) % 4) / 3))])];
  const answer = await request.post('/api/v1/differential', { data: { table: rows.map((r) => r.join('\t')).join('\n'), metadata: ['id\tgroup\tage', ...names.map((n, j) => `${n}\t${j < 8 ? 'A' : 'B'}\t${20 + ((j * 5) % 13)}`)].join('\n'),
    settings: { groupField: 'group', groupA: 'A', groupB: 'B', rank: 'Species', minPrevalence: 0, minDepth: 0, design: { enabled: true, main: 'group', block: '', covariates: ['age'], standardise: true } } } });
  const body = await answer.json();
  expect(answer.status(), JSON.stringify(body).slice(0, 300)).toBe(200);
  expect(body.methods).toHaveLength(1);
  const up = body.results.find((r: { taxon: string }) => r.taxon === 'up');
  expect(up.call).toBe('up');
  expect(body.consensus.up).toContain('up');
});
