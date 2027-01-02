// Numbers on the pages that were never compared with their publications: contributions of taxa to a function,
// virus–host coupling, the test of the phage–host network, strain thresholds and length normalisation.
// Every test failed before its fix.
import type { Page } from '@playwright/test';
import { defaultSettings } from '../src/lib/core/defaults';
import type { StrainPair } from '../src/lib/core/strains';
import type { Dataset, Settings } from '../src/lib/core/types';
import { expect, openSession, test, unfold } from './helpers';

test.beforeEach(async ({ page }) => { await page.goto('/'); });

const open = (page: Page, tab: string, dataset: Dataset, settings: Partial<Settings> = {}) =>
  openSession(page, { madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab, dataset, settings: { ...defaultSettings(dataset), ...settings } });
const figure = (page: Page, title: string | RegExp) => page.locator('.figure').filter({ has: page.getByRole('heading', { name: title }) }).last();
const GROUPS = { groupField: 'group', groupA: 'A', groupB: 'B', minPrevalence: 0, minDepth: 0 } as Partial<Settings>;

/** Eight samples, A and B, B sequenced four times as deep; `meta` carries the group. */
const eight = () => ({
  samples: Array.from({ length: 8 }, (_, j) => `S${j + 1}`),
  depth: Array.from({ length: 8 }, (_, j) => (j < 4 ? 1000 : 4000)),
  meta: (samples: string[]) => Object.fromEntries(samples.map((s, j) => [s, { group: j < 4 ? 'A' : 'B' }])),
});

test('contributions to a function are compared as shares, not as read counts', async ({ page }) => {
  // K1 holds 40.1% of the functions in A and 37.8% in B; both its carriers must fall, although B is four times deeper
  const { samples, depth, meta } = eight();
  const k1 = depth.map((d, j) => (j < 4 ? 0.401 : 0.378) * d);
  const ds = {
    name: 'Functions with different depth', source: 'upload', kind: 'functions', rankNames: ['Type', 'Type', 'Type', 'Type', 'Type', 'Type', 'Function'],
    samples, features: ['K1', 'K2'], counts: [k1, depth.map((d, j) => d - k1[j])], isRelative: false,
    taxonomy: { K1: ['KEGG ortholog', '', '', '', '', '', 'K1'], K2: ['KEGG ortholog', '', '', '', '', '', 'K2'] },
    metadata: meta(samples), metaFields: ['group'], notes: [],
    contrib: { taxa: ['Bacteroides', 'Roseburia', 'Other'], samples, rows: {
      K1: [{ t: 0, v: k1.map((v) => v * 0.75) }, { t: 1, v: k1.map((v) => v * 0.25) }],
      K2: [{ t: 2, v: depth.map((d, j) => d - k1[j]) }],
    } },
  } as unknown as Dataset;
  await open(page, 'functions', ds, GROUPS);
  await page.getByRole('button', { name: 'K1', exact: true }).click();
  const table = page.locator('.card', { has: page.getByRole('heading', { name: 'Who carries it: K1' }) }).locator('table.data').last();
  await expect(table.locator('th').nth(1)).toHaveText('Mean share in A');
  await expect(table.locator('tbody tr').first()).toContainText('30.1%');
  for (const row of [0, 1]) await expect(table.locator('tbody tr').nth(row).locator('td').nth(3)).toContainText('−');
});

/** Three vOTUs, each with one host genus, and a bacterial table of the same shares in read counts of very uneven depth. */
function coupled(): Dataset {
  const samples = Array.from({ length: 20 }, (_, j) => `S${j + 1}`);
  const hosts = ['Bacteroides', 'Roseburia', 'Blautia'];
  const share = hosts.map((_, i) => samples.map((_, j) => 0.05 + 0.03 * (((i * 7 + j * 13) % 11) / 10)));
  const factor = samples.map((_, j) => 10 ** (((j * 7) % 4) + ((j % 3) / 2)));
  const counts = share.map((r) => r.map((v) => Math.round(v * 1e5)));
  return {
    name: 'Coupled phages', source: 'upload', kind: 'virome', rankNames: ['Realm', 'Kingdom', 'Phylum', 'Class', 'Order', 'Family', 'vOTU'],
    samples, features: ['v1', 'v2', 'v3'], counts, isRelative: false,
    taxonomy: Object.fromEntries(['v1', 'v2', 'v3'].map((v) => [v, ['Viruses', '', '', '', '', 'Caudoviricetes', v]])),
    metadata: Object.fromEntries(samples.map((s) => [s, { group: 'A' }])), metaFields: ['group'], notes: [],
    virome: Object.fromEntries(['v1', 'v2', 'v3'].map((v, i) => [v, { host: ['Bacteria', '', '', '', '', hosts[i], ''] }])),
    omics: [{ name: 'Bacteria (reads)', features: hosts, samples, values: counts.map((r, i) => r.map((v, j) => Math.round(v * factor[j]))) }],
  } as unknown as Dataset;
}

test('virus–host coupling compares shares, whatever the depth of the host table', async ({ page }) => {
  await open(page, 'virome', coupled(), { minPrevalence: 0, minDepth: 0 });
  const fig = figure(page, 'Virus–host coupling');
  await expect(fig).toContainText('both as shares of their sample');
  await expect(fig).toContainText('3 of 3 pairs are significantly positive');
});

test('the phage–host network says when the null model cannot change anything', async ({ page }) => {
  await open(page, 'virome', coupled(), { minPrevalence: 0, minDepth: 0 });
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Phage–host network structure' }) });
  await unfold(page, 'Phage–host network structure');
  await card.getByRole('button', { name: 'Test against null models' }).click();
  await expect(card).toContainText('Every vOTU has one predicted host', { timeout: 60_000 });
  await expect(card).not.toContainText('z = NaN');
});

test('a strain threshold from too few unrelated pairs says where it comes from', async ({ page }) => {
  const samples = ['P1_t1', 'P1_t2', 'P1_t3', 'P2_t1', 'P2_t2', 'P2_t3'];
  const pairs: StrainPair[] = [];
  let k = 0;
  for (let i = 0; i < samples.length; i++) for (let j = i + 1; j < samples.length; j++) {
    const same = samples[i].slice(0, 2) === samples[j].slice(0, 2);
    pairs.push({ a: samples[i], b: samples[j], d: same ? 0.0001 + 0.0001 * (k++ % 5) : 0.15 + 0.005 * (k++ % 10) });
  }
  const ds = {
    name: 'Two people over time', source: 'upload', samples, features: ['Bacteroides uniformis'], counts: [samples.map(() => 500)], isRelative: false,
    taxonomy: { 'Bacteroides uniformis': ['Bacteria', '', '', '', '', 'Bacteroides', 'Bacteroides uniformis'] },
    metadata: Object.fromEntries(samples.map((s) => [s, { subject: s.slice(0, 2) }])), metaFields: ['subject'], notes: [],
    strains: { measure: 'distance', species: { 'Bacteroides uniformis': pairs }, sources: ['test'] },
  } as unknown as Dataset;
  await open(page, 'strains', ds, { minDepth: 0 });
  const fig = figure(page, 'Distance distribution and threshold');
  await expect(fig).toContainText('fewer than 10 unrelated pairs');
  await expect(fig).toContainText('threshold 0.15');
  // all six pairs of one person keep their strain, so the mean rate of "same person" is 100%
  await expect(page.locator('.stat').filter({ hasText: 'same person' }).locator('b')).toHaveText('100.0%');
});

test('reads per kb names the features it leaves out', async ({ page }) => {
  const ds = {
    name: 'Genomes without every length', source: 'upload', samples: ['S1', 'S2'], features: ['a', 'b'], counts: [[100, 120], [900, 880]], isRelative: false,
    taxonomy: { a: ['', '', '', '', '', '', 'a'], b: ['', '', '', '', '', '', 'b'] },
    metadata: { S1: { group: 'A' }, S2: { group: 'B' } }, metaFields: ['group'], notes: [],
    coverage: { source: 'CheckM2', lengths: { a: 2_000_000 } },
  } as unknown as Dataset;
  await open(page, 'mapping', ds, { minDepth: 0, minPrevalence: 0, lengthNorm: true });
  await expect(page.getByText('1 feature has no known length, so it is left out (b).')).toBeVisible();
});

test('a community-type table with small expected counts is tested by permutation', async ({ page }) => {
  // two clear types; the group "few" holds one sample of each, so the expected counts are far below five
  const samples = Array.from({ length: 32 }, (_, j) => `S${j + 1}`);
  const taxa = Array.from({ length: 12 }, (_, i) => `Genus${i + 1}`);
  const counts = taxa.map((_, i) => samples.map((_, j) => {
    const second = j >= 16, base = 40 + ((i * 17 + j * 7) % 11);
    if (i === 0) return second ? base : 4000;
    if (i === 1) return second ? 4000 : base;
    return base;
  }));
  const ds = {
    name: 'Two community types', source: 'upload', samples, features: taxa, counts, isRelative: false,
    taxonomy: Object.fromEntries(taxa.map((t) => [t, ['Bacteria', '', '', '', '', t, '']])),
    metadata: Object.fromEntries(samples.map((s, j) => [s, { group: j === 0 || j === 16 ? 'few' : 'many' }])), metaFields: ['group'], notes: [],
  } as unknown as Dataset;
  await open(page, 'types', ds, { groupField: 'group', groupA: 'few', groupB: 'many', minPrevalence: 0, minDepth: 0 });
  const fig = figure(page, /community types?$/);
  await expect(fig).toContainText('permutations of the labels, because some expected counts are below 5');
  await expect(fig).toContainText('do not clearly go with group');
});
