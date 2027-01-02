// Loading files as a user does: odd layouts, wrong files beside good ones, and names that repeat.
import { zipSync } from 'fflate';
import { newBiom, oldBiom } from '../src/test/biomFiles';
import { choose, expect, slot, study, test, textFile } from './helpers';

const load = (page: import('@playwright/test').Page) => page.getByRole('button', { name: 'Load data', exact: true });
const moreFiles = (page: import('@playwright/test').Page, title: string) => page.locator('.more-files .file-slot').filter({ has: page.locator('.drop b', { hasText: title }) });

test('a KrakenTools table keeps its sample names and its counts', async ({ page }) => {
  await page.goto('/#data');
  await choose(page, 'Abundance table', textFile('combined.txt', '#Classification\tA1\tA2\nk__Bacteria\t9000\t8000\nk__Bacteria|p__P|g__G|s__G_a\t5000\t3000\nk__Bacteria|p__P|g__G|s__G_b\t4000\t5000\n'));
  await expect(slot(page, 'Abundance table')).toContainText('Read 2 features × 2 samples');
  await expect(page.getByLabel('What the values are')).toHaveValue('counts');
  await load(page).click();
  await expect(page.locator('.loaded-data .data-stats')).toContainText('8,000 to 9,000');
});

test('a wrong file beside good viral tables is named, and the good ones count', async ({ page }) => {
  await page.goto('/#data');
  await choose(page, 'Abundance table', textFile('votus.tsv', 'id\ts1\ts2\nv1\t100\t200\nv2\t300\t50\n'));
  await page.getByText('More files (optional)').click();
  const viral = moreFiles(page, 'Viral annotation');
  const checkv = textFile('quality_summary.tsv', 'contig_id\tcheckv_quality\tcompleteness\nv1\tComplete\t100\nv2\tLow-quality\t10\n');
  const long = textFile('hosts.tsv', 'id\thost\n' + Array.from({ length: 20000 }, (_, i) => `v${i + 1}\tBlautia`).join('\n'));
  await viral.locator('.drop input[type=file]').setInputFiles([textFile('notes.pdf', '%PDF-1.4'), long, checkv]);
  await expect(viral).toContainText('CheckV (2)');
  await expect(viral).toContainText('annotation table (20000)');
  await expect(viral).toContainText('notes.pdf was left out');
  await expect(load(page)).toBeEnabled();
  await viral.locator('.drop input[type=file]').setInputFiles(textFile('bad.tsv', 'a\tb\n1\t2'));
  await expect(viral).toContainText('bad.tsv was left out');
  await expect(load(page)).toBeEnabled();
});

test('a lone wrong viral table makes room for the right one', async ({ page }) => {
  await page.goto('/#data');
  await page.getByText('More files (optional)').click();
  const viral = moreFiles(page, 'Viral annotation'), input = viral.locator('.drop input[type=file]');
  await input.setInputFiles(textFile('bad.tsv', 'a\tb\n1\t2'));
  await expect(viral).toContainText('No viral annotation columns');
  await input.setInputFiles(textFile('q.tsv', 'contig_id\tcheckv_quality\nv1\tComplete'));
  await expect(viral).toContainText('CheckV (1)');
  await expect(viral).not.toContainText('bad.tsv');
});

test('the taxonomy browser selects the right one of two genera with the same name', async ({ page }) => {
  const { samples, counts, metadata } = study();
  const lineages = counts.map((_, i) => `k__Bacteria; p__P${i % 2}; c__C${i % 2}; o__O${i % 2}; f__F${i % 2}; g__${i < 2 ? 'Twin' : 'G' + i}`);
  await page.goto('/#data');
  await choose(page, 'Abundance table', textFile('t.tsv', [['id', ...samples, 'taxonomy'], ...counts.map((c, i) => [`o${i}`, ...c, lineages[i]])].map((r) => r.join('\t')).join('\n')));
  await choose(page, 'Sample metadata', metadata);
  await load(page).click();
  await expect(page.getByRole('heading', { name: 'Data loaded' })).toBeFocused();
  await page.goto('/#check');
  await page.locator('main summary', { hasText: 'Taxonomy browser' }).click();
  await page.getByPlaceholder('Name or part of it').fill('Twin');
  const twins = page.locator('.tax-tree tbody tr').filter({ hasText: 'Twin' });
  await expect(twins).toHaveCount(2);
  await twins.first().getByRole('button').click();
  await expect(page.locator('.tax-tree tr.sel')).toHaveCount(1);
  await page.goto('/#taxon');
  await expect(page.locator('main')).toContainText('Twin (F1)');
});

test('a large table of one sample keeps its features when it is reduced', async ({ page }) => {
  await page.goto('/#data');
  await choose(page, 'Abundance table', textFile('genes.tsv', 'id\ts1\n' + Array.from({ length: 45000 }, (_, i) => `gene${i}\t${1 + (i % 7)}`).join('\n')));
  await expect(slot(page, 'Abundance table')).toContainText('very large table');
  await load(page).click();
  await expect(page.locator('.loaded-data .data-stats')).toContainText('20,000');
});

test('a taxonomy and a tree with underscores are added to the open table', async ({ page }) => {
  await page.goto('/#data');
  await choose(page, 'Abundance table', textFile('t.tsv', 'id\ts1\ts2\nBlautia obeum\t1000\t2000\nBlautia wexlerae\t3000\t400\n'));
  await load(page).click();
  await page.getByText('More files (optional)').click();
  await moreFiles(page, 'Taxonomy').locator('.drop input[type=file]').setInputFiles(textFile('tax.tsv', 'Taxon\tLineage\nBlautia obeum\tk__Bacteria; g__Blautia; s__obeum\nBlautia wexlerae\tk__Bacteria; g__Blautia; s__wexlerae\n'));
  await moreFiles(page, 'Phylogenetic tree').locator('.drop input[type=file]').setInputFiles(textFile('t.nwk', '(Blautia_obeum:1,Blautia_wexlerae:2);'));
  await page.getByRole('button', { name: 'Add the taxonomy and tree to the current data' }).click();
  await expect(page.locator('.loaded-data')).toContainText('Taxonomy file matched 2 of 2 features');
  await expect(page.locator('.loaded-data')).toContainText('Tree: 2 of 2 features matched a tip');
});

test('a BIOM 2 file (HDF5) is read, also inside a ZIP archive, and the user chooses among several', async ({ page }) => {
  await page.goto('/#data');
  const table = slot(page, 'Abundance table'), zip = (files: Record<string, Uint8Array>) => ({ name: 'tables.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) });
  await choose(page, 'Abundance table', { name: 'feature-table.biom', mimeType: 'application/octet-stream', buffer: Buffer.from(newBiom()) });
  await expect(table).toContainText('Read 6 features × 12 samples');
  await choose(page, 'Abundance table', zip({ 'a/old.biom': oldBiom(), 'b/new.biom': newBiom() }));
  await expect(table).toContainText('Choose one');
  await expect(load(page)).toBeDisabled();
  await table.getByRole('button', { name: 'Use a/old.biom' }).click();
  await expect(table).toContainText('✓ old.biom');
  await load(page).click();
  await expect(page.locator('.loaded-data .data-stats')).toContainText('12samples');
  await choose(page, 'Abundance table', { name: 'cut.biom', mimeType: 'application/octet-stream', buffer: Buffer.from(oldBiom().subarray(0, 9000)) });
  await expect(table).toContainText('damaged or incomplete');
});
