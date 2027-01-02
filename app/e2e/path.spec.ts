// The way every analysis goes: load files, check them, explore, compare, export.
import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { checkValue, openSection, choose, expect, expectNoSidewaysScroll, next, openData, openSession, openStep, session, slot, steps, study, test } from './helpers';

for (const [device, width, height] of [['a desktop', 1440, 900], ['a phone', 375, 812]] as const) {
  test(`own files go through the five steps with Next on ${device}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const { table, metadata } = study();
    const heading = page.getByRole('heading', { level: 1 }), step = openStep(page);
    await page.goto('/#data');
    await expect(step).toHaveAccessibleName(/^Step 1: Load data/);
    const load = page.getByRole('button', { name: 'Load data', exact: true }).and(page.locator('.btn.big'));
    await expect(load).toBeDisabled();
    await Promise.all([choose(page, 'Abundance table', table), choose(page, 'Sample metadata', metadata)]);
    await expect(slot(page, 'Abundance table')).toHaveClass(/filled/);
    await expect(slot(page, 'Sample metadata')).toHaveClass(/filled/);
    await load.click();
    await expect(page.getByRole('heading', { name: 'Data loaded' })).toBeFocused();
    await expect(page.locator('.loaded-data')).toContainText('S17 (300 reads, below 1,000 reads)');
    await expectNoSidewaysScroll(page, 'Load data');

    await next(page, 'Check data').click();
    await expect(page).toHaveURL(/#check$/);
    await expect(heading).toHaveText('Check data');
    await expect(step).toHaveAccessibleName('Step 2: Check data, needs attention');
    await expect(page.getByRole('main')).toBeFocused();
    await expect(checkValue(page, 'Input quality')).toHaveText(/1 issue$/);
    await expect(checkValue(page, 'Study design')).toHaveText(/Passed$/);
    await expect(checkValue(page, 'Samples retained')).toHaveText(/16\/17$/);
    await expect(page.getByText('1 of 17 samples left out')).toBeVisible();
    await openSection(page, 'Samples left out');
    const out = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Samples left out' }) }).locator('tbody tr');
    await expect(out).toHaveCount(1);
    await expect(out.locator('td')).toHaveText(['S17', '300', 'below 1,000 reads']);
    await expect(page.locator('table.sizes tbody tr')).toHaveText([/^Control.*8$/, /^Case.*8$/]);
    await expectNoSidewaysScroll(page, 'Check data');

    await next(page, 'Explore').click();
    await expect(step).toHaveAccessibleName(/^Step 3: Explore/);
    await expect(page.getByRole('heading', { name: 'Composition: top 15 genus-level taxa' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Stacked bar chart' })).toBeVisible();
    await expectNoSidewaysScroll(page, 'Composition');

    await next(page, 'Diversity').click();
    await expect(heading).toHaveText('Diversity');
    await expect(page.getByRole('img', { name: 'Alpha diversity' })).toBeVisible();
    await page.getByRole('tab', { name: 'Beta diversity' }).click();
    await expect(page.getByRole('img', { name: 'PCoA ordination' })).toBeVisible();
    await expectNoSidewaysScroll(page, 'Diversity');

    await next(page, 'Compare groups').click();
    await expect(step).toHaveAccessibleName(/^Step 4: Compare groups/);
    await expect(page.locator('#da-answer')).toHaveText('2 of 20 taxa meet the agreement rule, Case vs Control');
    await expect(page.locator('.da-side.up')).toContainText('Higher in Case (1)');
    await expect(page.locator('.da-side.up li')).toContainText('Up1');
    await expect(page.locator('.da-side.down li')).toContainText('Down1');
    await expectNoSidewaysScroll(page, 'Compare groups');

    await next(page, 'Report & export').click();
    await expect(page).toHaveURL(/#code$/);
    await expect(step).toHaveAccessibleName(/^Step 5: Report & export/);
    await expect(page.getByText('The differential abundance tests are included.')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Next: / })).toHaveCount(0);
    await expectNoSidewaysScroll(page, 'Report & export');
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download analysis ZIP' }).click();
    const files = unzipSync(readFileSync(await (await pending).path()));
    expect(JSON.parse(strFromU8(files['differential.json']))).toHaveLength(20);
    expect(strFromU8(files['madame_counts.tsv']).split('\n')[0].split('\t')).toEqual(['taxon', ...study().samples.slice(0, 16)]);
    expect(strFromU8(files['madame_analysis.R'])).toContain('adonis2(bc ~ group,');

    // back over the numbered steps
    await expect(steps(page).getByRole('button', { name: 'Step 2: Check data, visited, needs attention' })).toBeVisible();
    await steps(page).getByRole('button', { name: /^Step 1: Load data/ }).click();
    await expect(page.locator('.loaded-data')).toContainText('17');
  });
}

test('metadata added later keeps the settings and the unticked samples', async ({ page }) => {
  await page.goto('/#data');
  const { table, metadata } = study();
  await choose(page, 'Abundance table', table);
  await page.locator('.load-row').getByRole('button', { name: 'Load data' }).click();
  await next(page, 'Check data').click();
  await expect(page.getByText('No sample metadata')).toBeVisible();
  await openSection(page, 'Samples and metadata');
  await page.getByRole('checkbox', { name: 'Use S1', exact: true }).uncheck();
  await page.getByRole('button', { name: 'Add metadata' }).click();
  await choose(page, 'Sample metadata', metadata);
  await page.getByRole('button', { name: 'Add the metadata to the current data' }).click();
  await next(page, 'Check data').click();
  await expect(page.locator('table.sizes tbody tr')).toHaveText([/^Case.*8$/, /^Control.*7$/]);
  await expect(page.getByRole('checkbox', { name: 'Use S1', exact: true })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Use S2', exact: true })).toBeChecked();
});

test('metadata chosen first waits for the table and is not compared with the example', async ({ page }) => {
  await page.goto('/#data');
  const { table, metadata } = study();
  await choose(page, 'Sample metadata', metadata);
  await expect(page.getByText('Now choose the abundance table these files belong to.')).toBeVisible();
  await expect(page.locator('.file-report .error')).toHaveCount(0);
  await choose(page, 'Abundance table', table);
  await expect(page.locator('.load-row').getByRole('button', { name: 'Load data' })).toBeEnabled();
});

test('a table with samples in rows cannot be loaded until it is turned', async ({ page }) => {
  await page.goto('/#data');
  const { samples, taxa, counts, metadata } = study();
  const rows = [['id', ...taxa], ...samples.map((s, j) => [s, ...taxa.map((_, i) => counts[i][j])])].map((r) => r.join('\t')).join('\n');
  await choose(page, 'Abundance table', { name: 'rows.tsv', mimeType: 'text/plain', buffer: Buffer.from(rows) });
  await choose(page, 'Sample metadata', metadata);
  const load = page.locator('.load-row').getByRole('button', { name: 'Load data' });
  await expect(slot(page, 'Sample metadata').locator('.error')).toContainText('samples are in rows');
  await expect(load).toBeDisabled();
  const turn = page.getByRole('checkbox', { name: /Samples are in rows/ });
  await turn.click(); // ticked once the file has been read again
  await expect(turn).toBeChecked();
  await expect(load).toBeEnabled();
  await load.click();
  await expect(page.locator('.loaded-data .stat').first()).toContainText('17');
});

test('a damaged table names the cell and keeps the open data', async ({ page }) => {
  await page.goto('/#data');
  await choose(page, 'Abundance table', { name: 'bad.tsv', mimeType: 'text/plain', buffer: Buffer.from('id\ts1\ts2\nA\t1\t40.5%\nB\t2\t3') });
  await expect(slot(page, 'Abundance table')).toHaveClass(/failed/);
  await expect(slot(page, 'Abundance table').locator('.error')).toContainText('40.5%');
  await expect(page.locator('.load-row').getByRole('button', { name: 'Load data' })).toBeDisabled();
  await expect(openData(page)).toContainText('example data');
});

test('a published study opens on the data check', async ({ page }) => {
  await page.goto('/#data/real');
  await page.getByRole('button', { name: /^Load this study: .*GlobalPatterns/ }).click();
  await expect(page).toHaveURL(/#check$/);
  await expect(openData(page)).toContainText('published study');
  await expect(checkValue(page, 'Input quality')).toBeVisible();
  await expect(checkValue(page, 'Study design')).toBeVisible();
});

test('the example answers which taxa differ, and the table sorts all rows', async ({ page }) => {
  await page.goto('/#differential');
  await expect(page.locator('#da-answer')).toHaveText('26 of 61 taxa meet the agreement rule, IBD vs Control');
  const table = page.locator('table[data-nosort]').filter({ hasText: 'RRA q' });
  await expect(table.locator('tbody tr')).toHaveCount(61);
  const sorted = table.locator('th[aria-sort=ascending]');
  await expect(sorted).toContainText('RRA q');
  await table.getByRole('button', { name: 'log2FC' }).press('Enter');
  await expect(sorted).toContainText('log2FC');
  const changes = (await table.locator('tbody tr td:nth-child(6)').allInnerTexts()).map(Number);
  expect(changes.every(Number.isFinite)).toBe(true);
  expect(changes).toEqual([...changes].sort((a, b) => a - b));
});

test('a long result table draws 300 rows, the selected taxon, and all on request', async ({ page }) => {
  await page.goto('/#data');
  const { samples, group } = study(), taxa = Array.from({ length: 320 }, (_, i) => `Taxon${i + 1}`);
  await openSession(page, session('differential', { samples, group, taxa, counts: taxa.map((_, i) => samples.map((_, j) => 5 + ((i * 7 + j * 11 + i * j * 13) % 97))) }));
  const rows = page.locator('table[data-nosort]').filter({ hasText: 'RRA q' }).locator('tbody tr');
  await expect(rows).toHaveCount(300);
  await page.getByRole('button', { name: /^Show all/ }).click();
  await expect(rows).toHaveCount(320);
  await rows.last().getByRole('button').click();
  await page.getByRole('button', { name: 'Show the first 300' }).click();
  await expect(rows).toHaveCount(301);
});

test('tests that cannot be computed say so instead of showing a number', async ({ page }) => {
  await page.goto('/#data');
  const { samples, group } = study();
  await openSession(page, session('beta', { samples, group, taxa: ['Only'], counts: [samples.map(() => 1000)] }));
  await expect(page.getByText(/cannot be computed/).first()).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/NaN|p = 0\.0010/);
});
