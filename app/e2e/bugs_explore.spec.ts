// Bugs found while exploring data by hand: numbers, names and files of the exploring and the specialised pages that did
// not agree with the data. Every test failed before its fix.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { exampleDataset } from '../src/data/example';
import { functionsDataset } from '../src/data/functions';
import { lowBiomassDataset } from '../src/data/lowbiomass';
import { magsExample } from '../src/data/mags';
import { viromeExample } from '../src/data/virome';
import { absoluteExample } from '../src/lib/core/absolute';
import { defaultSettings } from '../src/lib/core/defaults';
import { resistomeExample } from '../src/lib/core/resistome';
import { strainExample } from '../src/lib/core/strains';
import type { Dataset, Settings } from '../src/lib/core/types';
import { expect, openSession, test, unfold } from './helpers';

test.beforeEach(async ({ page }) => { await page.goto('/'); });

const open = (page: Page, tab: string, dataset: Dataset, settings: Partial<Settings> = {}) =>
  openSession(page, { madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab, dataset, settings: { ...defaultSettings(dataset), ...settings } });

const numbered = (n: number, p: string) => Array.from({ length: n }, (_, k) => p + (k + 1));
/** a small table with a metadata column `group` (Control, Case) and a second one, `site` (north, south) */
function table(taxa: string[], samples: string[], value = (i: number, j: number) => ((i * 37 + j * 53 + i * j * 17) % 41) + 5, more: Partial<Dataset> = {}): Dataset {
  return {
    name: 'Small study', source: 'upload', samples, features: taxa, counts: taxa.map((_, i) => samples.map((_, j) => value(i, j))), isRelative: false,
    taxonomy: Object.fromEntries(taxa.map((t, i) => [t, ['Bacteria', `Phylum${i % 4}`, `Class${i % 6}`, `Order${i % 8}`, `Family${i % 10}`, t, '']])),
    metaFields: ['group', 'site'], metadata: Object.fromEntries(samples.map((s, j) => [s, { group: j < samples.length / 2 ? 'Control' : 'Case', site: j % 2 ? 'north' : 'south' }])), notes: [], ...more,
  } as Dataset;
}
const GROUPS = { groupField: 'group', groupA: 'Control', groupB: 'Case', rank: 'Genus', minPrevalence: 0, minDepth: 0 } as Partial<Settings>;
const NONE = { groupField: '', groupA: '', groupB: '' };
const withoutMetadata = <T extends Dataset>(ds: T): T => ({ ...ds, metaFields: [], metadata: Object.fromEntries(ds.samples.map((s) => [s, {}])) });

const figure = (page: Page, title: string | RegExp) => page.locator('.figure').filter({ has: page.getByRole('heading', { name: title }) }).last();
const tipOf = async (page: Page, target: ReturnType<Page['locator']>) => {
  await target.dispatchEvent('mousemove', { clientX: 300, clientY: 300, bubbles: true });
  return page.locator('.tooltip, #tip, [role=tooltip]').first().innerText();
};
async function groupBy(page: Page, field: string) {
  await page.getByRole('button', { name: 'All settings' }).click();
  await page.locator('.drawer-tabs button').nth(1).click();
  await page.getByLabel('Group samples by').selectOption(field);
  await page.keyboard.press('Escape');
}
async function tsv(page: Page, press: () => Promise<void>) {
  const [file] = await Promise.all([page.waitForEvent('download'), press()]);
  return { name: file.suggestedFilename(), rows: readFileSync(await file.path(), 'utf8').trim().split('\n').map((r) => r.split('\t')) };
}
const numbers = (texts: string[]) => texts.map((t) => Number(t.replace(/[%,]/g, '')));

test('measured values are not called reads in the bars', async ({ page }) => {
  await open(page, 'composition', table(numbered(6, 'T'), numbered(6, 'S'), undefined, { isRelative: true, measure: 'intensities' }), { ...GROUPS, normalisation: 'none' });
  await expect(page.getByText(/as measured per sample/)).toBeVisible();
  await expect(page.getByText('Raw counts per sample')).toHaveCount(0);
  expect(await tipOf(page, page.locator('svg[aria-label="Stacked bar chart"] rect').first())).not.toContain('reads');
});

test('the heatmap of differential taxa does not show other taxa when nothing is compared', async ({ page }) => {
  await open(page, 'composition', withoutMetadata(table(numbered(8, 'T'), numbered(6, 'S'))), { ...GROUPS, ...NONE });
  await page.getByRole('button', { name: 'Differential', exact: true }).click();
  await expect(page.locator('svg[aria-label=Heatmap]')).toHaveCount(0);
  await expect(page.getByText(/These data have no sample metadata/)).toBeVisible();
});

test('hierarchy and Krona follow another grouping field', async ({ page }) => {
  await open(page, 'composition', table(numbered(12, 'T'), numbered(12, 'S')), GROUPS);
  await page.getByLabel('Samples', { exact: true }).selectOption('Case');
  await groupBy(page, 'site');
  await expect.poll(async () => page.locator('svg[aria-label=Treemap] rect').evaluateAll((r) => Math.max(0, ...r.map((x) => Number(x.getAttribute('width')))))).toBeGreaterThan(50);

  await open(page, 'krona', table(numbered(12, 'T'), numbered(12, 'S')), GROUPS);
  await expect(page.locator('svg[aria-label=Sunburst] path').nth(5)).toBeVisible();
  await groupBy(page, 'site');
  await expect(page.getByRole('heading', { name: /Taxonomy of (north|south) and (north|south)/ })).toBeVisible();
  expect(await page.locator('svg[aria-label=Sunburst]').first().locator('path').count()).toBeGreaterThan(5);
});

test('a Sankey diagram with many taxa stays inside its picture', async ({ page }) => {
  const taxa = numbered(200, 'T');
  await open(page, 'composition', table(taxa, numbered(8, 'S'), (i, j) => 60 + ((i * 7 + j * 11) % 30)), GROUPS);
  await page.getByRole('button', { name: 'Sankey' }).click();
  await page.getByLabel('Minimum abundance').selectOption('0.001');
  const svg = page.locator('svg[aria-label="Sankey diagram"]');
  await expect(svg.locator('rect').nth(150)).toBeAttached();
  const { height, bottom, tallest } = await svg.evaluate((s) => { const r = [...s.querySelectorAll('rect')].map((x) => [Number(x.getAttribute('y')), Number(x.getAttribute('height'))]); return { height: (s as SVGSVGElement).viewBox.baseVal.height, bottom: Math.max(...r.map(([y, h]) => y + h)), tallest: Math.max(...r.map(([, h]) => h)) }; });
  expect(bottom).toBeLessThanOrEqual(height);
  expect(tallest).toBeGreaterThan(50); // a phylum of a quarter of the reads
});

test('the hierarchy explains an empty rank and writes a name once', async ({ page }) => {
  await open(page, 'composition', table(numbered(12, 'T'), numbered(8, 'S')), { ...GROUPS, rank: 'Kingdom' });
  await expect(page.getByText(/All of these data belong to one kingdom/)).toBeVisible();
  await page.getByRole('button', { name: 'Sankey' }).click();
  await expect(page.getByText(/undefined/)).toHaveCount(0);
  await open(page, 'composition', table(numbered(12, 'T'), numbered(8, 'S')), { ...GROUPS, rank: 'Phylum' });
  await expect(page.locator('svg[aria-label=Treemap] text').filter({ hasText: 'Phylum1' })).toHaveCount(1);
});

test('names that differ in special characters keep their own curved label in Krona', async ({ page }) => {
  await open(page, 'krona', table(['X (IV)', 'X [IV]', 'βγ', 'γδ'], numbered(8, 'S'), undefined, { taxonomy: Object.fromEntries(['X (IV)', 'X [IV]', 'βγ', 'γδ'].map((t) => [t, ['Bacteria', 'P', 'C', 'O', 'F', t, '']])) }), GROUPS);
  await expect(page.locator('svg[aria-label=Sunburst] textPath').first()).toBeAttached();
  const { ids, own } = await page.evaluate(() => {
    const paths = [...document.querySelectorAll('svg[aria-label=Sunburst] path[id]')];
    return { ids: paths.map((p) => p.id), own: [...document.querySelectorAll('svg[aria-label=Sunburst] textPath')].every((t) => document.querySelector(t.getAttribute('href')!.replace(/([^\w#-])/g, '\\$1'))?.parentElement === t.closest('g')) };
  });
  expect(new Set(ids).size).toBe(ids.length);
  expect(own).toBe(true);
});

test('the heat tree names the colours that are drawn', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('madame-div-scale', 'puor'));
  await page.reload();
  const ds = exampleDataset();
  await open(page, 'heattree', ds);
  await expect(page.getByText(/orange is higher in IBD, purple higher in Control/i)).toBeVisible();
});

test('a pattern search with two samples says why it is empty', async ({ page }) => {
  await open(page, 'patterns', table(numbered(5, 'T'), ['S1', 'S2']), GROUPS);
  await expect(page.getByText(/at least four samples/)).toBeVisible();
  await expect(page.getByText(/25 strongest/)).toHaveCount(0);
});

test('zoom buttons of a network do not move it at the limit', async ({ page }) => {
  await open(page, 'network', exampleDataset());
  const zoomIn = page.getByRole('button', { name: 'Zoom in' });
  await zoomIn.click();
  const at = () => page.locator('.netwrap svg > g, svg > g[transform*=scale]').first().getAttribute('transform');
  for (let k = 0; k < 10; k++) await zoomIn.click();
  const limit = await at();
  expect(limit).toContain('scale(6)');
  await zoomIn.click();
  expect(await at()).toBe(limit);
});

test('MAG pages work without groups and without a contamination value', async ({ page }) => {
  const base = magsExample();
  await open(page, 'mags', withoutMetadata(base), NONE);
  await expect(page.getByText(/They make up a median \d+(\.\d+)?% of the reads of a sample/)).toBeVisible();
  await expect(page.getByText(/NaN/)).toHaveCount(0);
  const community = figure(page, 'What the community can do');
  await expect(community.locator('th')).toHaveText(['Module', 'Mean']);
  const means = numbers(await community.locator('tbody tr td:nth-child(2)').allInnerTexts());
  expect(means[0]).toBeGreaterThan(0);
  expect(means).toEqual([...means].sort((a, b) => b - a));

  const first = Object.keys(base.mags!)[0], mags = { ...base.mags!, [first]: { ...base.mags![first], contamination: undefined, quality: undefined } };
  await open(page, 'mags', { ...base, mags });
  const dots = page.locator('svg[aria-label="Completeness vs contamination"] circle');
  await expect(dots).toHaveCount(Object.values(mags).filter((m) => m.contamination !== undefined).length);
  await expect(page.getByText('1 without a contamination value')).toBeVisible();
});

test('the table of the genome view holds the genomes', async ({ page }) => {
  const ds = magsExample();
  await open(page, 'mags', ds);
  const f = figure(page, 'What the community can do');
  await f.getByRole('button', { name: 'Genomes' }).click();
  const { name, rows } = await tsv(page, () => f.getByRole('button', { name: 'TSV' }).click());
  expect(name).toBe('mag_modules.tsv');
  const g = rows[0][1];
  expect(ds.features).toContain(g);
  expect(rows[1].slice(1).map(Number)[0]).toBe(ds.magFunctions!.values[g][0]);
});

test('vOTUs keep their abundance when the pages work on families', async ({ page }) => {
  const ds = viromeExample();
  await open(page, 'virome', ds, { rank: 'Family' });
  await unfold(page, 'Every virus');
  const f = figure(page, 'Every virus');
  const { rows } = await tsv(page, () => f.getByRole('button', { name: 'TSV' }).click());
  const at = rows[0].indexOf('mean_rel_abundance'), means = rows.slice(1).map((r) => Number(r[at]));
  const tot = ds.samples.map((_, j) => ds.counts.reduce((s, r) => s + r[j], 0));
  const best = ds.features.map((n, i) => [n, ds.counts[i].reduce((s, v, j) => s + v / tot[j], 0) / ds.samples.length] as const).sort((a, b) => b[1] - a[1])[0];
  expect(rows[1][0]).toBe(best[0]);
  expect(means[0]).toBeCloseTo(best[1], 6);
  expect(means.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
});

test('names of hosts fit above the matrix of phages and hosts', async ({ page }) => {
  const ds = viromeExample(), long = 'Christensenellaceae R-7 group';
  const virome = Object.fromEntries(Object.entries(ds.virome!).map(([k, v]) => [k, v.host ? { ...v, host: v.host.map((h, r) => (r === 5 && h ? `${long} ${h}` : h)), hosts: undefined } : v]));
  await open(page, 'virome', { ...ds, virome } as Dataset);
  const svg = page.locator('svg[aria-label="Phage–host interaction matrix"]');
  await expect(svg.locator('text').first()).toBeAttached();
  const over = await svg.evaluate((s) => { const box = s.getBoundingClientRect(); return [...s.querySelectorAll('text')].map((t) => t.getBoundingClientRect()).filter((b) => b.right > box.right + 1 || b.top < box.top - 1).length; });
  expect(over).toBe(0);
});

test('the coupling figure names the second table it uses', async ({ page }) => {
  const ds = viromeExample();
  const other = { name: 'Metabolites', features: ['butyrate', 'acetate'], samples: ds.samples, values: [ds.samples.map((_, j) => j), ds.samples.map((_, j) => j * 2)] };
  await open(page, 'virome', { ...ds, omics: [other, ...ds.omics!] });
  await expect(page.getByLabel('Second table')).toHaveValue('1');
});

test('a function with brackets in its name keeps its own taxa', async ({ page }) => {
  const ds = functionsDataset(), [a, b] = ds.features;
  const plain = 'respiration', other = 'respiration (aerobic)';
  const taxonomy = { ...ds.taxonomy, [a]: ds.taxonomy[a].map((x, k, l) => (k === l.length - 1 || x === a ? plain : x)), [b]: ds.taxonomy[b].map((x, k, l) => (k === l.length - 1 || x === b ? other : x)) };
  const contrib = { taxa: ['Only A', 'Only B'], samples: ds.samples, rows: { [a]: [{ t: 0, v: ds.samples.map(() => 1) }], [b]: [{ t: 1, v: ds.samples.map(() => 1) }] } };
  await open(page, 'functions', { ...ds, taxonomy, contrib } as Dataset, { minPrevalence: 0 });
  await page.getByRole('button', { name: other, exact: true }).click();
  await expect(page.getByRole('heading', { name: `Who carries it: ${other}` })).toBeVisible();
  await expect(figure(page, /Who carries it/).locator('.legend')).toHaveText('Only B');
});

test('strain sharing counts the analysed samples and writes a popANI in full', async ({ page }) => {
  const ds = strainExample();
  await open(page, 'strains', ds, { excluded: ds.samples.slice(0, 36) });
  await expect(page.locator('.stat').filter({ hasText: /samples$/ }).locator('b')).toHaveText('36');

  const species = Object.fromEntries(Object.entries(ds.strains!.species).map(([s, p]) => [s, p.map((x) => ({ ...x, d: x.d < 0.01 ? 0.999995 : 1 - x.d / 100 }))]));
  await open(page, 'strains', { ...ds, strains: { ...ds.strains!, measure: 'ani', species } } as Dataset);
  await expect(figure(page, 'Distance distribution and threshold').locator('.legend')).toContainText('threshold 99.999%');
});

test('the resistome shows the analysed samples', async ({ page }) => {
  const ds = resistomeExample(exampleDataset());
  await open(page, 'resistome', ds, { excluded: ds.samples.slice(0, 20) });
  await expect(page.locator('.stat').filter({ hasText: 'samples with resistance genes' }).locator('b')).toHaveText('30 of 30');
  await expect(page.locator('svg[aria-label="Resistance load by group"] circle')).toHaveCount(30);
  const { rows } = await tsv(page, () => figure(page, 'Resistance genes by drug class').getByRole('button', { name: 'TSV' }).click());
  expect(rows.length - 1).toBe(30);
});

test('resistance genes in copies per cell are not rounded away', async ({ page }) => {
  const ds = exampleDataset(), ibd = (s: string) => ds.metadata[s].diagnosis === 'IBD';
  const hits = ds.samples.map((s, j) => ({ gene: 'tetA', drugClass: 'tetracycline', mechanism: 'efflux', family: 'tet', contig: '', owner: s, ownerKind: 'sample' as const, tool: 'ARG table', reads: (ibd(s) ? 0.08 : 0.02) + j * 1e-5 }));
  await open(page, 'resistome', { ...ds, resistome: { hits, plasmids: [], sources: ['table'] } } as Dataset);
  const cells = page.locator('tr').filter({ hasText: /^tetracycline/ }).first().locator('td');
  const [a, b, fc] = numbers(await cells.nth(1).evaluate((c) => [c, c.nextElementSibling!, c.nextElementSibling!.nextElementSibling!].map((x) => x.textContent ?? '')));
  expect(a).toBeCloseTo(0.02, 2); expect(b).toBeCloseTo(0.08, 2);
  expect(fc).toBeGreaterThan(1); // four times as much; it was 0.08 with one read added to both
  const height = await page.locator('svg[aria-label="Resistance genes by drug class"] g > rect').first().evaluate((r) => Number(r.getAttribute('height')));
  expect(height).toBeGreaterThan(20);
});

test('a taxon that is absent from one group has a finite change in amount', async ({ page }) => {
  const ds = absoluteExample(exampleDataset());
  ds.counts[0] = ds.counts[0].map((v, j) => (ds.metadata[ds.samples[j]].diagnosis === 'IBD' ? v : 0));
  await open(page, 'absolute', ds, { absolute: { method: 'load', loadField: 'cells_per_g', unit: 'cells/g' }, normalisation: 'absolute' });
  const { rows } = await tsv(page, () => page.getByRole('heading', { name: /The load changes the conclusion/ }).locator('xpath=ancestor::*[contains(@class,"figure")][1]').getByRole('button', { name: 'TSV' }).click());
  const change = rows.slice(1).map((r) => [Number(r[1]), Number(r[3])]);
  expect(change.every(([p, q]) => Number.isFinite(p) && Math.abs(q) < 40)).toBe(true);
});

test('the mock community is not judged at another rank, and "both" uses the larger score', async ({ page }) => {
  const ds = lowBiomassDataset();
  await open(page, 'qc', ds, { rank: 'Family' });
  await expect(page.getByText(/known per genus/)).toBeVisible();
  await expect(page.getByText('0 of 8')).toHaveCount(0);

  await open(page, 'qc', ds, { rank: 'Genus' });
  await page.getByLabel('Method', { exact: true }).selectOption('both');
  const low = await page.locator('svg[aria-label="Score histogram"] rect[fill="var(--coral)"]').evaluateAll((r) => r.filter((x) => Number(x.getAttribute('height')) > 0).length);
  const { rows } = await tsv(page, () => page.getByRole('button', { name: 'Download the scores (TSV)' }).click());
  const f = rows[0].indexOf('p_freq'), p = rows[0].indexOf('p_prev'), n = (v: string) => (v === 'NA' ? 1 : Number(v));
  const bins = new Set(rows.slice(1).map((r) => Math.floor(Math.max(n(r[f]), n(r[p])) * 25)).filter((k) => (k + 0.5) / 25 < 0.1));
  expect(low).toBe(bins.size);
});

test('a chosen variable is always in the list', async ({ page }) => {
  const ds = exampleDataset(), extra = numbered(14, 'extra');
  const metadata = Object.fromEntries(ds.samples.map((s, j) => [s, { ...Object.fromEntries(extra.map((f, k) => [f, String((j + k) % 3)])), ...ds.metadata[s] }]));
  await open(page, 'batch', { ...ds, metadata, metaFields: [...extra, ...ds.metaFields] });
  await expect(page.getByRole('group', { name: 'Protect these variables' }).getByLabel('diagnosis')).toBeChecked();
  await page.goto('/#drivers');
  await page.getByRole('heading', { name: /Distance-based RDA/ }).click();
  await expect(page.getByRole('group', { name: 'Variables' }).getByLabel('diagnosis')).toBeChecked();
});

test('the coverage plot draws dots of all features and says how many', async ({ page }) => {
  const taxa = numbered(400, 'G'), samples = numbered(20, 'S'), ds = table(taxa, samples);
  await open(page, 'mapping', { ...ds, coverage: { breadth: taxa.map((_, i) => samples.map((_, j) => ((i + j) % 100) / 100)) } } as Dataset, GROUPS);
  await expect(page.getByText(/4,000 of 8,000 dots are drawn/)).toBeVisible();
  await expect(page.locator('svg[aria-label="Breadth of coverage vs reads"] circle')).toHaveCount(4000);
});

test('a large correlation heatmap says what is left out', async ({ page }) => {
  const taxa = numbered(50, 'T'), samples = numbered(24, 'S');
  const ds = table(taxa, samples, (i, j) => Math.round(1000 * Math.exp((i % 2 ? 1 : -1) * (j / 12)) + ((i * 31 + j * 17) % 23)));
  const omics = [{ name: 'Metabolites', features: numbered(40, 'm'), samples, values: numbered(40, 'm').map((_, k) => samples.map((_, j) => 10 + j + ((k * 13 + j * 7) % 5))) }];
  await open(page, 'integration', { ...ds, omics } as Dataset, GROUPS);
  await expect(page.getByText(/Drawn are the \d+ of \d+ taxa and 30 of 40 features/)).toBeVisible();
});

test('two genera of one name keep their results in the iTOL files of a phylogeny', async ({ page }) => {
  const taxa = numbered(8, 'ASV'), samples = numbered(12, 'S');
  const taxonomy = Object.fromEntries(taxa.map((t, i) => [t, ['Bacteria', 'P', 'C', 'O', `Family${i}`, i < 2 ? 'Twin' : `Genus${i}`, '']]));
  await open(page, 'heattree', table(taxa, samples, (i, j) => 100 + ((i * 31 + j * 17) % 23) + (i === 0 && j > 5 ? 900 : 0), { taxonomy, newick: `(${taxa.map((t, i) => `${t}:${i + 1}`).join(',')});` }), GROUPS);
  const card = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Export the tree to iTOL' }) });
  await card.getByRole('heading').first().click();
  await card.getByRole('button', { name: 'Phylogeny' }).click();
  const [file] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name: /zip/i }).click()]);
  const zip = readFileSync(await file.path(), 'latin1'); // stored without compression
  const data = zip.slice(zip.indexOf('log2 effect Case vs Control')).split('DATA\n')[1].split('\n');
  for (const t of taxa) expect(data.some((r) => r.startsWith(`${t}\t`)), t).toBe(true);
});

test('viruses in samples without a group are shown as such', async ({ page }) => {
  const ds = viromeExample(), metadata = Object.fromEntries(ds.samples.map((s, j) => [s, j < 3 ? { ...ds.metadata[s], diagnosis: '' } : ds.metadata[s]]));
  const virome = Object.fromEntries(Object.entries(ds.virome!).map(([k, v], i) => [k, { ...v, provirus: i % 3 === 0 }]));
  await open(page, 'virome', { ...ds, metadata, virome } as Dataset);
  const svg = page.locator('svg[aria-label="Proviral fraction by group"]');
  await expect(svg.locator('circle')).toHaveCount(ds.samples.length);
  await expect(svg.getByText('no value')).toBeVisible();
});

test('a genome that cannot be tested has no q', async ({ page }) => {
  const ds = magsExample(), g = Object.keys(ds.growth!.values)[0], control = ds.samples.filter((s) => ds.metadata[s].diagnosis === 'Control');
  const values = { ...ds.growth!.values, [g]: ds.growth!.values[g].map((_, j) => (control.includes(ds.growth!.samples[j]) ? 0.5 : NaN)) };
  await open(page, 'mags', { ...ds, growth: { ...ds.growth!, values } } as Dataset);
  const { rows } = await tsv(page, () => figure(page, 'Which genomes replicate fastest').getByRole('button', { name: 'TSV' }).click());
  expect(rows.find((r) => r[0] === g)!.slice(3)).toEqual(['NA', 'NA']);
  expect(rows.at(-1)![0]).toBe(g); // after the tested ones
});

test('the names of many groups stay inside the bar chart', async ({ page }) => {
  const samples = numbered(60, 'S'), ds = table(numbered(8, 'T'), samples);
  samples.forEach((s, j) => { ds.metadata[s].group = `A long group name ${j % 30}`; });
  await open(page, 'composition', ds, { ...GROUPS, groupA: 'A long group name 0', groupB: 'A long group name 1' });
  const svg = page.locator('svg[aria-label="Stacked bar chart"]');
  await expect(svg.locator('text').filter({ hasText: '■' })).toHaveCount(30);
  expect(await svg.evaluate((s) => { const r = s.getBoundingClientRect().right; return [...s.querySelectorAll('text')].filter((t) => t.getBoundingClientRect().right > r + 1).length; })).toBe(0);
});

test('a SparCC network without a test is not described as filtered by FDR', async ({ page }) => {
  await open(page, 'network', exampleDataset());
  await page.getByLabel('Association method').selectOption('sparcc');
  await expect(page.getByText('SparCC has no closed-form test')).toBeVisible();
  await page.locator('main').getByRole('button', { name: 'How this works' }).filter({ visible: true }).first().click();
  const here = page.getByRole('dialog').locator('p').filter({ hasText: /^Here: / });
  await expect(here).toContainText('SparCC');
  await expect(here).not.toContainText('FDR');
});
