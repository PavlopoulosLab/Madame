// Bugs of the same kind as those in bugs_compare and bugs_explore, found while checking those fixes: charts that left out
// one direction, counts of samples that are not analysed, and choices that could not be used.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { exampleDataset } from '../src/data/example';
import { defaultSettings } from '../src/lib/core/defaults';
import { viromeExample } from '../src/data/virome';
import { resistomeExample } from '../src/lib/core/resistome';
import type { Dataset, Settings } from '../src/lib/core/types';
import { expect, openSession, session, study, test } from './helpers';

test.beforeEach(async ({ page }) => { await page.goto('/'); });

const open = (page: Page, tab: string, dataset: Dataset, settings: Partial<Settings> = {}) =>
  openSession(page, { madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab, dataset, settings: { ...defaultSettings(dataset), ...settings } });
const figure = (page: Page, title: string | RegExp) => page.locator('.figure').filter({ has: page.getByRole('heading', { name: title }) }).last();
async function tsv(page: Page, press: () => Promise<void>) {
  const [file] = await Promise.all([page.waitForEvent('download'), press()]);
  return readFileSync(await file.path(), 'utf8').trim().split('\n').map((r) => r.split('\t'));
}
const numbered = (n: number, p: string) => Array.from({ length: n }, (_, k) => p + (k + 1));
/** Two groups of samples; the first `up` taxa are higher in Case, the next `down` taxa lower. */
function table(up: number, down: number, same: number, fields: Record<string, (j: number) => string> = {}, n = 16) {
  const samples = numbered(n, 'S'), taxa = [...numbered(up, 'Up'), ...numbered(down, 'Down'), ...numbered(same, 'Same')];
  const s = session('home', { samples, taxa, group: samples.map((_, j) => (j < n / 2 ? 'Control' : 'Case')),
    counts: taxa.map((_, i) => samples.map((_, j) => Math.round((500 + ((i * 37 + (j % (n / 2)) * 53 + i * (j % (n / 2)) * 17) % 41) * 3) * (i < up ? (j < n / 2 ? 1 : 8) : i < up + down ? (j < n / 2 ? 8 : 1) : 1)))) });
  s.dataset.metaFields = ['group', ...Object.keys(fields)];
  samples.forEach((id, j) => Object.assign(s.dataset.metadata[id], Object.fromEntries(Object.entries(fields).map(([f, of]) => [f, of(j)]))));
  return s;
}

test('the chart of every method shows both directions when there are many hits', async ({ page }) => {
  await openSession(page, table(70, 20, 60)); await page.goto('/#differential');
  await page.getByRole('heading', { name: 'How sure is this? Methods and checks' }).click();
  const heat = figure(page, 'Every method, taxon by taxon');
  await expect(heat.locator('svg text').filter({ hasText: /^Down\d+$/ }).first()).toBeVisible();
  await expect(heat).toContainText(/60 of \d+/);
  const rows = await tsv(page, () => heat.getByRole('button', { name: 'TSV' }).click());
  expect(rows.filter((r) => /^Down/.test(r[0]) && r.at(-1) === 'down')).toHaveLength(20);
});

test('the chart of published studies shows both directions', async ({ page }) => {
  const dataset = JSON.parse(readFileSync('public/examples/crc_zeller.json', 'utf8'));
  await openSession(page, { ...session('enrichment', study()), dataset, settings: { groupField: 'Group', groupA: 'Control', groupB: 'CRC', rank: 'Genus', minDepth: 0, minPrevalence: 0.05 } });
  await page.getByRole('tab', { name: 'Published studies' }).click();
  await expect(page.getByRole('heading', { name: /hits agree with published studies/ })).toBeVisible();
  const box = page.getByLabel('Add a condition');
  for (const c of ["Crohn's disease", 'Obesity', 'Type II diabetes mellitus', "Parkinson's disease", 'COVID-19']) { await box.fill(c); await box.press('Enter'); }
  const card = figure(page, 'Replication in the literature');
  const rows = (await tsv(page, () => card.getByRole('button', { name: 'TSV' }).click())).slice(1);
  const drawn = rows.filter((r) => r[4] !== 'ns' || +r[1] + +r[2] >= 3);
  expect(drawn.length).toBeGreaterThan(40);
  const names = await card.locator("svg g > text[text-anchor=end]").allTextContents();
  const most = [...drawn].sort((a, b) => (+b[2] - +b[1]) - (+a[2] - +a[1]))[0]; // the one reported decreased most often
  expect(+most[2]).toBeGreaterThan(+most[1]);
  expect(names).toContain(most[0]);
  await expect(card).toContainText(`40 of ${drawn.length}`);
});

test('genes on plasmids are counted in the analysed samples', async ({ page }) => {
  const ds = resistomeExample(exampleDataset()), out = ds.samples.slice(0, 20), left = ds.resistome!.hits.filter((h) => !out.includes(h.owner));
  await open(page, 'resistome', ds, { excluded: out });
  const rows = await tsv(page, () => figure(page, 'Mobile resistance: genes on plasmids').getByRole('button', { name: 'TSV' }).click());
  expect(rows.slice(1).reduce((s, r) => s + Number(r[1]), 0)).toBe(left.filter((h) => h.contig).length);
});

test('a group is never source and sink at once', async ({ page }) => {
  await openSession(page, table(2, 2, 10, { body_site: (j) => (j < 8 ? 'baby' : 'mother gut') })); await page.goto('/#sources');
  await page.getByLabel('Metadata field').selectOption('body_site');
  await expect(page.getByLabel('Sinks')).toHaveValue('baby');
  await expect(page.getByRole('button', { name: 'Estimate source contributions (8 source samples, 8 sinks)' })).toBeEnabled();
  // the sinks are filtered out: the choice must not fall on the sources
  await openSession(page, { ...table(2, 2, 10, { site: (j) => ['a', 'b', 'c'][j % 3] }, 18) }); await page.goto('/#sources');
  await page.getByLabel('Metadata field').selectOption('site');
  await page.getByRole('button', { name: 'b', exact: true }).click();
  await expect(page.getByLabel('Sinks')).toHaveValue('a');
});

test('a field and a group with two spaces in the name can be chosen', async ({ page }) => {
  const s = table(3, 3, 12, { 'body  site': (j) => ['left  arm', 'right arm', 'leg'][j % 3], subject: (j) => `P${j % 4}`, 'day  no': (j) => String(Math.floor(j / 4)) }, 24);
  await openSession(page, s); await page.goto('/#groups');
  await page.getByLabel('Groups from').selectOption({ index: 1 });
  await expect(page.getByRole('heading', { name: /between .*left {1,2}arm/ })).toBeVisible();
  await page.goto('/#sources');
  await page.getByLabel('Metadata field').selectOption({ index: 1 });
  await page.getByLabel('Sinks').selectOption({ label: 'left arm' });
  await expect(page.getByRole('button', { name: /Estimate source contributions .*8 sinks/ })).toBeVisible();
  await page.goto('/#meta');
  await page.getByRole('button', { name: 'Add the current dataset' }).click();
  await page.getByLabel(/^Compare by/).selectOption({ index: 1 });
  await page.getByLabel(/^Reference \(A\)/).selectOption({ label: 'left arm' });
  await expect(page.locator('td').filter({ hasText: /^\d+ \/ \d+$/ })).toHaveText('8 / 8');
});

test('samples without a group are called so on the taxon and the sample page', async ({ page }) => {
  const s = table(2, 2, 10); s.dataset.samples.slice(0, 2).forEach((id) => { s.dataset.metadata[id].group = ''; });
  await openSession(page, s); await page.goto('/#taxon');
  await expect(page.getByText(/mean in no value|samples without a value/)).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/\bNA\b/);
  await page.goto('/#samples');
  await expect(page.locator('main h2').first()).toHaveText(/^S1(, no value)?$/);
});

test('long tables say what they leave out', async ({ page }) => {
  await openSession(page, table(60, 60, 330)); await page.goto('/#groups');
  await expect(page.getByText(/300 .*of 450/)).toBeVisible();
  await expect(figure(page, 'Where each taxon is higher or lower')).toContainText(/40 of \d+/);
  await page.goto('/#power');
  await page.getByRole('heading', { name: /^Samples needed for each/ }).click();
  await expect(page.getByText(/400 of 450/)).toBeVisible();
});

test('subjects that do not differ share none of the variance, not less than none', async ({ page }) => {
  // the same course of time in every subject: all variance lies within the subjects
  const s = table(0, 0, 12, { subject: (j) => `P${(j % 4) + 1}`, day: (j) => String(Math.floor(j / 4) * 7) });
  s.dataset.counts = s.dataset.counts.map((row, i) => row.map((_, j) => 500 + ((i * 37 + Math.floor(j / 4) * 53 + i * Math.floor(j / 4) * 17) % 41) * 20));
  await openSession(page, s); await page.goto('/#longitudinal');
  await expect(page.getByText(/of a taxon's variance lies between subjects/)).toHaveText(/^On average 0(\.0)?% of/);
});

test('charts of many lists and of many viral families say what is not named', async ({ page }) => {
  // taxon k is in the lists of the bits of k + 1, so there are 40 combinations of six lists
  const s = table(0, 0, 40), lists = numbered(6, 'List').map((name, b) => ({ id: name, name, source: 'test', taxa: s.dataset.features.filter((_, k) => ((k + 1) >> b) & 1) }));
  await openSession(page, { ...s, lists }); await page.goto('/#lists');
  for (const l of lists) await page.getByRole('checkbox', { name: new RegExp(`${l.name}\\b`) }).check();
  await expect(figure(page, 'Overlap')).toContainText('The 30 largest of 40 combinations are drawn');

  const ds = viromeExample();
  Object.values(ds.virome!).forEach((v, i) => { v.taxonomy = ['Viruses', '', '', '', '', `Family${i % 20}viridae`, '']; });
  await open(page, 'virome', ds);
  await expect(figure(page, 'Virus–host network').locator('.legend').last()).toContainText(/and \d+ more/);
});

test('two features of one name stay two features', async ({ page }) => {
  const samples = numbered(24, 'S'), taxa = numbered(12, 'T');
  const s = session('integration', { samples, taxa, group: samples.map((_, j) => (j < 12 ? 'Control' : 'Case')), counts: taxa.map((_, i) => samples.map((_, j) => Math.round(1000 * Math.exp((i % 2 ? 1 : -1) * (j / 12)) + ((i * 31 + j * 17) % 23)))) });
  // one peak of glucose rises with the taxa, the other falls
  const omics = [{ name: 'Metabolites', features: ['glucose', 'glucose', 'urea'], samples, values: [samples.map((_, j) => 10 + j), samples.map((_, j) => 40 - j), samples.map((_, j) => 10 + j + ((j * 3) % 4))] }];
  await openSession(page, { ...s, dataset: { ...s.dataset, omics } });
  const labels = page.locator('svg[aria-label="Taxon–feature network"] text');
  await expect(labels.filter({ hasText: /^glucose$/ })).toHaveCount(1);
  await expect(labels.filter({ hasText: /^glucose \(2\)$/ })).toHaveCount(1);
  const rows = await tsv(page, () => figure(page, 'Taxon–feature correlations').getByRole('button', { name: 'TSV' }).click());
  const r = (feature: string) => Number(rows.find((x) => x[0] === 'T2' && x[1] === feature)![2]);
  expect(r('glucose')).toBeGreaterThan(0.9); expect(r('glucose (2)')).toBeLessThan(-0.9);
});
