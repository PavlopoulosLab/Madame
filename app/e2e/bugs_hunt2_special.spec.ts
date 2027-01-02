// Report & export and the advanced analyses: what the second hunt found there. Every test failed before its fix.
import type { Page } from '@playwright/test';
import { expect, openData, openSection, openSession, question, session, study, test, textFile, unfold } from './helpers';

const go = (page: Page, tab: string) => page.goto(`/#${tab}`);
const main = (page: Page) => page.locator('main');
const field = (page: Page, name: string | RegExp) => main(page).getByLabel(name, { exact: true });
const figure = (page: Page, title: string | RegExp) => page.locator('.figure').filter({ has: page.getByRole('heading', { name: title }) }).last();
const stat = (page: Page, label: RegExp) => main(page).locator('.stat').filter({ hasText: label }).first().locator('b');
const item = (page: Page, id: string) => page.locator('table.storms tbody tr').filter({ has: page.locator('td', { hasText: new RegExp(`^${id.replace('.', '\\.')} `) }) }).locator('td').nth(1);
const names = (page: Page, label: string | RegExp) => field(page, label).locator('option').allTextContents();

/** `data`: a word of the name that the open data then have */
async function tutorial(page: Page, title: string, data: RegExp) {
  await go(page, 'data/tutorial');
  await page.locator('.result').filter({ has: page.getByRole('heading', { name: title }) }).getByRole('button', { name: /^Load and open/ }).click();
  await expect(openData(page).or(question(page)).first()).toBeVisible();
  await expect(async () => {
    if (await question(page).isVisible()) await question(page).getByRole('button', { name: 'Continue without saving' }).click();
    await expect(openData(page)).toContainText(data, { timeout: 500 });
  }).toPass();
}
/** The study of the helpers, with other settings or another dataset. */
async function open(page: Page, tab: string, settings: object = {}, dataset: object = {}) {
  const s = session(tab, study());
  await page.goto('/');
  await openSession(page, { ...s, dataset: { ...s.dataset, ...dataset }, settings: { ...s.settings, ...settings } });
}
const oneGroup = { filters: [{ kind: 'in', field: 'group', values: ['Case'] }], groupA: '', groupB: 'Case' };
const noMetadata = [{ groupField: '', groupA: '', groupB: '' }, { metaFields: [], metadata: {} }] as const;

test('absolute abundance: an amount can be typed as 1e9 or 0.5, and the unit can be left empty', async ({ page }) => {
  await tutorial(page, 'IBD with microbial loads', /load/i);
  await main(page).getByRole('button', { name: 'Back to relative' }).click();
  await main(page).getByRole('button', { name: 'Spike-in', exact: true }).click();
  const amount = field(page, 'Cells or copies per sample'), said = main(page).locator('p[role=status]').filter({ hasText: /median|Choose/ });
  const median = async () => { const [, m, e] = (await said.innerText()).match(/median of ([\d.]+) × 10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)/)!; return Number(m) * 10 ** Number([...e].map((c) => (c === '⁻' ? '-' : '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c))).join('')); };
  await amount.fill('');
  await amount.pressSequentially('1');
  const one = await median();
  for (const [text, value] of [['1e9', 1e9], ['1.5e8', 1.5e8], ['0.5', 0.5]] as const) {
    await amount.fill('');
    await expect(amount).toHaveValue('');
    await expect(said).toHaveText(/^Choose the spike-in taxon and the amount/);
    await amount.pressSequentially(text);
    await expect(amount).toHaveValue(text);
    expect((await median()) / one / value).toBeCloseTo(1, 1);
  }
  await field(page, 'Unit shown').fill('');
  await main(page).getByRole('button', { name: 'Use absolute abundances' }).click();
  await expect(main(page).getByText(/^The load comes from the spike-in\. /)).toBeVisible();
  await go(page, 'composition');
  await expect(main(page).getByText(/Absolute abundance/).first()).toBeVisible();
  await expect(main(page)).not.toContainText('(absolute)');
});

test('contamination: what is ticked is what is removed, and no claim is made that the filters do not keep', async ({ page }) => {
  await tutorial(page, 'Low-biomass study with blanks', /low-biomass/i);
  const text = main(page).getByText(/^Contaminant features were identified/);
  await expect(text).toContainText(/using 8 negative controls and DNA concentrations/);
  await field(page, 'Method').selectOption('frequency');
  await expect(text).toContainText(/, using DNA concentrations \(/);
  await field(page, 'Method').selectOption('auto');
  await main(page).getByRole('button', { name: /^Remove 9 flagged/ }).click();
  await expect(main(page).getByText(/Flagged features are removed\./)).toBeVisible();
  await page.getByRole('checkbox', { name: 'Flag Acinetobacter' }).uncheck();
  await expect(main(page).getByText(/^9 features are removed, from an earlier choice\./)).toBeVisible();
  await main(page).getByRole('button', { name: 'Apply the new choice: remove 8 flagged taxa from the analysis' }).click();
  await expect(main(page).getByRole('button', { name: 'Restore 8 removed features' })).toBeVisible();
  await expect(main(page).getByText(/Flagged features are removed\./)).toBeVisible();

  // a rule on the sample type that keeps every value leaves nothing out
  const values = await page.evaluate(() => [...document.querySelectorAll('main .field label')].map((l) => /^(.+) \(\d+ samples?\)$/.exec(l.textContent!.trim())?.[1]).filter(Boolean) as string[]);
  expect(values.length).toBeGreaterThan(2);
  await page.getByRole('button', { name: 'All settings' }).click();
  await page.getByRole('button', { name: 'Filter samples' }).click();
  await page.getByLabel('Add a filter rule').selectOption('sample_type');
  await page.keyboard.press('Escape');
  await expect(main(page).getByText(/Blanks and mocks are left out/)).toHaveCount(0);
  await main(page).getByRole('button', { name: 'Leave blanks and mocks out of the analysis' }).click();
  await expect(main(page).getByText(/Blanks and mocks are left out\./)).toBeVisible();
});

test('community types: a type without a tested sample does not count in the test', async ({ page }) => {
  await tutorial(page, 'Low-biomass study with blanks', /low-biomass/i);
  await go(page, 'types');
  const types = figure(page, /community types?$/);
  await expect(types).toBeVisible();
  const held = await types.locator('table.data').evaluate((t) => { const rows = [...t.querySelectorAll('tbody tr')].map((r) => [...r.querySelectorAll('td')].slice(1).map((c) => Number(c.textContent))); return { groups: rows.length, types: rows[0].filter((_, k) => rows.some((r) => r[k])).length, all: rows[0].length }; });
  expect(held.all).toBeGreaterThan(held.types);
  const df = (held.groups - 1) * (held.types - 1);
  await expect(types).toContainText(df ? `df = ${df},` : /cannot be computed: it needs at least two groups, and two types that hold their samples/);
});

test('pattern search: a trend over days runs in the order of the days, whatever is compared', async ({ page }) => {
  const s = study(), day = s.samples.map((_, j) => String([0, 3, 7, 14, 28, 56][j % 6]));
  await open(page, 'patterns', { groupField: 'day', groupA: '0', groupB: '56' }, { metaFields: ['day'], metadata: Object.fromEntries(s.samples.map((x, j) => [x, { day: day[j] }])) });
  await field(page, 'Find taxa that follow').selectOption('trend');
  await expect(main(page).getByRole('heading', { name: 'Correlated with day: 0, 3, 7, 14, 28, 56' })).toBeVisible();
});

test('networks: the table of hubs names each group, and a group that is not there is not offered', async ({ page }) => {
  await open(page, 'network', { groupA: 'Control', groupB: 'Case' });
  await field(page, 'Samples').selectOption('compare');
  await expect(main(page).getByText('Each column has the value in Control, then in Case', { exact: false })).toBeVisible();
  const row = main(page).locator('.card').filter({ has: page.getByRole('heading', { name: 'Hubs' }) }).locator('tbody tr').first();
  await expect(row.locator('td').nth(1)).toHaveText(/^(\d+|–) \/ (\d+|–)$/);
  await expect(row.locator('td').nth(3)).toHaveText(/^([\d.]+%|–) \/ ([\d.]+%|–)$/);
  await field(page, 'Samples').selectOption('A');
  await main(page).locator('.field').filter({ hasText: '|association| ≥' }).locator('input').fill('0.9');
  await expect(main(page)).not.toContainText('disease-driven');

  await open(page, 'network', oneGroup);
  await expect.poll(() => names(page, 'Samples')).toEqual(['All samples', 'Case only']);
  await open(page, 'network', ...noMetadata);
  await expect.poll(() => names(page, 'Samples')).toEqual(['All samples']);
});

test('sample explorer: sample B stays when sample A changes', async ({ page }) => {
  await open(page, 'samples');
  const a = field(page, 'Sample A'), b = field(page, 'Sample B');
  const [first, second] = [await a.inputValue(), await b.inputValue()];
  await a.selectOption('S5');
  await expect(b).toHaveValue(second);
  await a.selectOption(second); // the two change places only when A takes the sample of B
  await expect(b).toHaveValue('S5');
  expect(first).not.toBe(second);
});

test('levels: only those of the table are offered, each once, on every page', async ({ page }) => {
  await tutorial(page, 'Pathway profiles (HUMAnN-like)', /pathway/i);
  for (const tab of ['workflow', 'samples']) {
    await go(page, tab);
    await expect(field(page, 'Level')).toBeVisible();
    const offered = await names(page, 'Level');
    expect(new Set(offered).size, tab).toBe(offered.length);
    expect(offered, tab).not.toContain('Class');
    expect(offered.at(-1), tab).toBe('Function');
  }
  await go(page, 'taxon');
  await expect(main(page).getByText(/mean in/).first()).toBeVisible();
  await expect(main(page)).not.toContainText('NCBI Taxonomy'); // a pathway is no organism
});

test('the checklist and the methods say what was filtered and tested, and nothing else', async ({ page }) => {
  // no test without a comparison
  await open(page, 'storms', oneGroup);
  for (const id of ['6.1', '6.2']) await expect(item(page, id)).toHaveText('Not known');
  await go(page, 'code');
  await expect(main(page).getByText(/Differential abundance is not described: no groups are compared\./)).toBeVisible();
  await expect(main(page)).not.toContainText('not finished');
  await open(page, 'storms', ...noMetadata);
  for (const id of ['3.4', '6.1', '6.2']) await expect(item(page, id)).toHaveText('Not known');
  // with one, the tests are described once they have run
  await open(page, 'storms', { minPrevalence: 0.125 });
  await expect(item(page, '5.3')).toContainText('detected in fewer than 12.5% of samples');
  await expect(item(page, '6.2')).toContainText('exploratory agreement');
  await expect(item(page, '6.1')).toHaveText('Not known');
  await go(page, 'diversity');
  await expect(main(page).getByText(/^Shannon of each sample/)).toBeVisible();
  await go(page, 'storms');
  await expect(item(page, '6.1')).toHaveText(/^Alpha diversity \(Shannon, Simpson, observed, Chao1, evenness.*\) with Wilcoxon, in MADAME$/);

  // filters of genomes and viruses, and words for what is no taxon
  await tutorial(page, 'Genome-resolved (MAGs)', /MAG|genome/i);
  await main(page).getByRole('button', { name: 'High only' }).click();
  await go(page, 'mapping');
  await main(page).getByLabel('Length normalisation').selectOption('on');
  for (const tab of ['storms', 'code']) {
    await go(page, tab);
    await expect(main(page)).toContainText('genomes below high MIMAG quality removed');
    await expect(main(page)).toContainText('reads divided by the length of each feature (reads per kb)');
  }
  await expect(main(page)).toContainText('Reads per kb are not read counts');
  await tutorial(page, 'IBD virome (vOTUs)', /virome/i);
  await field(page, 'Minimum CheckV quality').selectOption('High-quality');
  await go(page, 'workflow');
  await field(page, 'Name for these settings').fill('high');
  await main(page).getByRole('button', { name: 'Save settings' }).click();
  await go(page, 'virome');
  await field(page, 'Minimum CheckV quality').selectOption('Medium-quality');
  await go(page, 'workflow');
  await expect(main(page).getByText('Also differs in: viral quality filter.').first()).toBeVisible();
  await go(page, 'storms');
  await expect(item(page, '5.3')).toContainText('only vOTUs with CheckV quality “Medium quality” or better');
  await expect(item(page, '5.3')).toContainText('vOTU-level features');
  await expect(item(page, '5.3')).not.toContainText(/taxa|votu/);
  await tutorial(page, 'Pathway profiles (HUMAnN-like)', /pathway/i);
  await go(page, 'storms');
  await expect(item(page, '5.3')).toHaveText(/^Features detected in/);
  await expect(item(page, '7.1')).not.toContainText(/taxa|depth/);
});

test('meta-analysis: samples that count twice are noticed, and two studies have no leave-one-out text', async ({ page, browserName }) => {
  await tutorial(page, 'Antibiotic time course', /time course/);
  await go(page, 'meta');
  const add = main(page).getByRole('button', { name: 'Add the current dataset' }), split = main(page).getByRole('button', { name: /^Split the current data by/ });
  // parts of one study are offered only when the user says what they are, and are not called studies
  await expect(split).toHaveCount(0);
  await main(page).locator('summary', { hasText: 'Split the current data' }).click();
  await expect(main(page).getByText('Independent study information is required for cross-study validation.')).toBeVisible();
  await main(page).getByLabel('What identifies the study?').selectOption('sex');
  await expect(main(page).getByLabel('What is it?')).toHaveValue('subgroup');
  await expect(split).toBeVisible();
  await add.click();
  await expect(split).toHaveCount(0);
  await add.click();
  await expect(main(page).getByText(/share 96 samples, which count twice here, so the p values are too small/)).toBeVisible();
  await main(page).getByRole('button', { name: 'Clear all' }).click();
  await split.click();
  await expect(main(page).getByText(/subgroups, \d+ samples compared/)).toBeVisible();
  await expect(main(page).getByRole('heading', { name: 'Analysis across subgroups: which taxa differ?' })).toBeVisible();
  await expect(main(page).getByText('not independent studies').first()).toBeVisible();
  await expect(main(page).getByText(/count twice here/)).toHaveCount(0);

  await main(page).getByRole('button', { name: 'Clear all' }).click();
  await main(page).getByRole('button', { name: 'Try an example' }).click();
  await main(page).getByRole('button', { name: /^Remove / }).nth(3).click();
  await main(page).getByRole('button', { name: /^Remove / }).nth(2).click();
  await expect(stat(page, /^\d+studies,/)).toHaveText('2');
  await unfold(page, 'Every pooled taxon');
  await main(page).getByRole('button', { name: 'Methods text for your paper' }).click();
  const text = page.getByRole('dialog').getByText(/^Per-study differential abundance/);
  await expect(text).toContainText('each of 2 studies');
  await expect(text).not.toContainText(/leave-one|robust|prediction interval/);
  await page.keyboard.press('Escape');

  // copying says that it worked
  if (browserName === 'chromium') await page.context().grantPermissions(['clipboard-read', 'clipboard-write']); // the others have no such permission to give
  const copy = main(page).getByRole('button', { name: 'Copy methods text' });
  await copy.click();
  await expect(main(page).getByRole('button', { name: 'Copied' })).toBeVisible();
  if (browserName === 'chromium') expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Per-study differential abundance/);
  await expect(copy).toBeVisible();

  await open(page, 'meta', oneGroup);
  await expect(main(page).getByText('The current data have no two groups to compare yet.')).toBeVisible();
});

test('multi-omics: a table with negative values is used as it is, and the count names both limits', async ({ page }) => {
  await open(page, 'integration');
  const s = study(), reads = s.samples.map((_, j) => s.counts.reduce((t, r) => t + r[j], 0));
  // below zero in every sample, in the order of the share of Up1
  const score = s.samples.map((_, j) => s.counts[0][j] / reads[j] - 1);
  await main(page).locator('input[type=file]').first().setInputFiles(textFile('scores.tsv', [['id', ...s.samples], ['score', ...score], ['mixed', ...score.map((v) => v + 0.95)]].map((r) => r.join('\t')).join('\n')));
  await expect(main(page).getByText(/This table has negative values/)).toBeVisible();
  await expect(field(page, 'Transform the second table')).toHaveValue('none');
  await expect(field(page, 'Transform the second table').locator('option[value=log]')).toBeDisabled();
  await expect(stat(page, /associations/)).not.toHaveText('0');
  await expect(main(page).getByText('associations (FDR < 0.05, |r| ≥ 0.30)')).toBeVisible();
});

test('longitudinal: the window does not end before it starts, and selected taxa of another level are not claimed', async ({ page }) => {
  await tutorial(page, 'Antibiotic time course', /time course/);
  await go(page, 'longitudinal');
  await unfold(page, 'Stability after a disturbance');
  const from = field(page, 'Disturbance from'), to = field(page, 'Disturbance to');
  await to.selectOption('7');
  await from.selectOption('28');
  await expect(to).toHaveValue('28');
  await expect(to.locator('option[value="7"]')).toBeDisabled();
  await expect(figure(page, 'Taxa over time')).toContainText('The taxa that change most from baseline');
  const s = session('longitudinal', study()), ids = s.dataset.samples;
  await page.goto('/');
  await openSession(page, { ...s, selected: ['not in this table'], dataset: { ...s.dataset, metaFields: ['group', 'subject', 'day'], metadata: Object.fromEntries(ids.map((x, j) => [x, { group: j < 8 ? 'Control' : 'Case', subject: `P${j >> 1}`, day: String(j % 2) }])) } });
  await expect(figure(page, 'Taxa over time')).toContainText('The taxa that change most from baseline');
});

test('marker genes: sequences of other features do not count, and one feature is one feature', async ({ page }) => {
  const s = study(), tax = Object.fromEntries(s.taxa.map((t, i) => [t, ['Bacteria', 'P', i ? 'C' : 'Chloroplast', 'O', 'F', t, i % 2 ? 'x' : '']])), base = 'ACGT'.repeat(20);
  await open(page, 'marker', { rank: 'Species', marker: { minConfidence: 0.7 } }, { taxonomy: tax, taxConfidence: Object.fromEntries(s.taxa.map((t, i) => [t, i ? 0.9 : 0.5])), sequences: Object.fromEntries([...s.taxa.slice(0, 5), ...Array.from({ length: 40 }, (_, k) => `other${k}`)].map((t) => [t, base])),
    copyNumbers: Object.fromEntries(s.taxa.map((t, i) => [t, { cn: 1 + (i % 5), rank: 'Genus', name: t }])), copyNumberTable: { release: '5.10', sha256: 'a'.repeat(64) } });
  // the numbers about the sequences open with the explanation of their section
  const dialog = page.getByRole('dialog'), section = (name: RegExp) => main(page).locator('.card').filter({ has: page.getByRole('heading', { name }) });
  await section(/^16S rRNA gene/).getByRole('button', { name: /^More/ }).click();
  await expect(dialog.getByText(/with a sequence for 5 of them\./)).toBeVisible();
  await page.keyboard.press('Escape');
  await openSection(page, 'Compare ASVs with another study');
  await section(/^Compare ASVs/).getByRole('button', { name: 'How this works' }).click();
  await expect(dialog.getByText(/5 of 20 have a sequence/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(main(page).getByRole('heading', { name: '1 feature is reported one rank higher' })).toBeVisible();
  await expect(main(page).getByText(/Remove chloroplasts and mitochondria \(1 feature, /)).toBeVisible();
  await expect(main(page).getByText(/Share of all reads at genus level/)).toBeVisible();
});

test('genomes and strains: no ranking by p and no missing field are claimed', async ({ page }) => {
  await tutorial(page, 'Genome-resolved (MAGs)', /MAG|genome/i);
  await page.getByRole('button', { name: 'All settings' }).click();
  await page.getByRole('button', { name: 'Filter samples' }).click();
  const rule = page.locator('.filter-rule');
  await page.getByLabel('Add a filter rule').selectOption('diagnosis');
  await rule.getByRole('button', { pressed: true }).first().click();
  await page.keyboard.press('Escape');
  await go(page, 'mags');
  const growth = figure(page, 'Which genomes replicate fastest');
  await expect(growth).toContainText('The 20 with the highest rate of');
  await expect(growth).not.toContainText(/lowest p|q –/);
  await tutorial(page, 'Mother–infant strain sharing', /strain/i);
  await expect(main(page).getByText(/Related vs unrelated: Wilcoxon p/)).toBeVisible();
  await field(page, 'Related people (family, pair)').selectOption('subject');
  await expect(main(page).getByText(/No two people share a value of subject/)).toBeVisible();
});

test('strain and mapping files about other samples are refused with the reason', async ({ page }) => {
  await open(page, 'strains');
  const files = main(page).locator('input[type=file]').first();
  await files.setInputFiles(textFile('s__A_b.tre', '((Q1:1,Q2:1):1,Q3:2);'));
  await expect(main(page).getByText(/no two loaded samples are compared in it/)).toBeVisible();
  await expect(main(page).getByRole('heading', { name: 'Strain comparisons are missing' })).toBeVisible();
  await go(page, 'mapping');
  await expect(main(page).getByRole('heading', { name: 'Add coverage, mapping or assembly tables' })).toBeVisible();
  await files.setInputFiles(textFile('flagstat.tsv', 'sample\ttotal_reads\tmapped_reads\nQ1\t100\t90\nQ2\t100\t80\n'));
  await expect(main(page).getByText(/No row or column has the name of a loaded sample \(found Q1, Q2\)/)).toBeVisible();
  await files.setInputFiles(textFile('flagstat.tsv', 'sample\ttotal_reads\tmapped_reads\nS1\t100\t90\nS2\t100\t80\n'));
  await expect(main(page).getByRole('heading', { name: 'Reads that map to the reference' })).toBeVisible();
});

test('batch correction: a table in percent keeps its rare taxa', async ({ page }) => {
  const s = study(), counts = s.counts.map((r, i) => r.map((v) => v / 2 ** i)), total = s.samples.map((_, j) => counts.reduce((t, r) => t + r[j], 0));
  await open(page, 'batch', {}, { isRelative: true, counts: counts.map((r) => r.map((v, j) => (100 * v) / total[j])), metaFields: ['group', 'run'], metadata: Object.fromEntries(s.samples.map((x, j) => [x, { group: s.group[j], run: `r${j % 2}` }])) });
  await main(page).getByRole('button', { name: 'Estimate the correction' }).click();
  await main(page).getByRole('button', { name: 'Use the corrected table for the whole analysis' }).click();
  await go(page, 'samples');
  await expect(main(page).locator('tr, .stat, p').filter({ hasText: /observed/ }).first()).toContainText('20'); // of 20 features
});
