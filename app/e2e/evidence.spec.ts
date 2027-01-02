// The evidence matrix on the robustness page: what it assesses, what it says when it cannot, and that it can be used on a phone.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, expectNoSidewaysScroll, openSession, resultFigure, robustnessSettings, runRobustness, session, study, test } from './helpers';

/** The test cohort with an age that is higher in the cases, a sex, a centre and a plate that is another name for the groups. */
function cohort(patch: Record<string, unknown> = {}) {
  const s = session('robustness', study());
  s.dataset.metaFields = ['group', 'age', 'sex', 'centre', 'plate'];
  s.dataset.samples.forEach((id, j) => Object.assign(s.dataset.metadata[id], { age: String(40 + ((j * 7) % 13) + (j < 8 ? 0 : 6)), sex: j % 2 ? 'f' : 'm', centre: j % 8 < 4 ? 'North' : 'South', plate: j < 8 ? 'P1' : 'P2' }));
  return { ...s, settings: { ...s.settings, ...patch } };
}
const section = (page: Page, name: string) => page.locator('main .card').filter({ has: page.getByRole('heading', { name, exact: true }) });
/** what is varied, and what came out; the matrix; and the button */
const ready = (page: Page) => section(page, 'How robust are your findings?'), card = (page: Page) => section(page, 'Evidence matrix'), start = runRobustness;
const row = (page: Page, name: string) => card(page).locator('.ev-table tbody tr').filter({ has: page.getByRole('button', { name, exact: true }) });

test('every kind of evidence has its own column, a row opens its numbers, and the table can be saved', async ({ page }) => {
  await page.goto('/#home');
  await openSession(page, cohort());
  await page.goto('/#robustness');
  const box = card(page), setup = ready(page);
  // before it has run: what can be checked, from these data, and nothing about columns that are not there yet
  await expect(setup.getByText('There is no overall score.')).toBeVisible();
  await expect(setup.getByRole('listitem')).toHaveText([/Sensitivity to filtering: available/, /Metadata adjustment: 3 eligible fields/, /Independent study validation: additional studies required Load additional studies/, /Predictive evidence: not calculated Open Prediction/]);
  await expect(box).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(/column/i);
  await setup.getByRole('button', { name: 'More: Five kinds of evidence' }).click();
  for (const text of ['Statistical significance', 'Method agreement', 'Robustness', 'Predictive importance', 'Replication']) await expect(page.getByRole('dialog').getByText(text, { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await robustnessSettings(page);
  await expect(setup.getByText('Cannot be separated from the groups')).toContainText('plate');
  await expect(setup.getByRole('checkbox', { name: /^plate/ })).toHaveCount(0);
  // three fields split these data, and none is taken for a study; a centre that is chosen is called a domain
  await expect(setup.getByText('Independent study information is required for cross-study validation. Select a study identifier or load additional studies.', { exact: true })).toBeVisible();
  await setup.getByLabel('What identifies the study?').selectOption('centre');
  await expect(setup.getByLabel('What is it?')).toHaveValue('domain');
  await expect(setup.getByText('so they are not independent studies')).toBeVisible();
  await start(page);
  await box.getByRole('button', { name: 'More: How to read the columns' }).click();
  for (const text of ['they are not independent confirmations', 'not independent of it either', 'may only mean less power', 'there is no overall score']) await expect(page.getByRole('dialog').getByText(text)).toBeVisible();
  await page.keyboard.press('Escape');
  const table = box.locator('.ev-table');
  await expect(table.getByRole('columnheader')).toHaveText(['Same samples', 'Across domains', /^Feature/, 'Methods', 'Direction', 'Filters', 'Covariates', 'Possible confounders', 'Domains', 'Leave one domain out', 'Heterogeneity']);
  await expect(row(page, 'Up1')).toContainText('higher in Case');
  await expect(row(page, 'Up1').locator('td').nth(1)).toHaveText('4 of 4');
  await expect(row(page, 'Up1').locator('td').nth(6)).toContainText('2 of 2');
  await expect(row(page, 'Up1').locator('td').nth(7)).toContainText('not assessed'); // needs three studies
  await expect(row(page, 'Up1').locator('td').nth(8)).toContainText(/\d+% (low|moderate|substantial|high)/);

  // the keyboard sorts a column and opens a row
  const sort = table.getByRole('button', { name: /^Feature/ }), names = table.locator('tbody .row-btn');
  const before = await names.allInnerTexts();
  await sort.focus();
  await page.keyboard.press('Enter');
  await expect(table.getByRole('columnheader', { name: /^Feature/ })).toHaveAttribute('aria-sort', 'descending');
  expect(await names.allInnerTexts()).toEqual([...before].reverse());
  const open = row(page, 'Up1').getByRole('button');
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(open).toHaveAttribute('aria-expanded', 'true');
  const detail = page.getByRole('region', { name: 'Evidence for Up1' });
  await expect(detail).toBeInViewport();
  // the keyboard goes to the numbers and back to the row
  await expect(detail.getByRole('heading', { name: /^Up1/ })).toBeFocused();
  await expect(detail.locator('.ev-why')).toContainText('4 of 4 methods');
  await expect(detail.locator('.ev-why')).toContainText('the same direction in 2 of 2 domains');
  await expect(detail.locator('.ev-why')).toContainText(/Not assessed.*predictive models/);
  await detail.getByRole('button', { name: 'Close' }).press('Enter');
  await expect(open).toBeFocused();
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  for (const text of ['your settings', 'age', 'sex', 'North', 'South']) await expect(detail.getByRole('cell', { name: text, exact: true })).toBeVisible();

  const saved = page.waitForEvent('download');
  await box.getByRole('button', { name: 'Download TSV' }).click();
  const file = await saved, all = readFileSync(await file.path(), 'utf8').replace(/\n$/, '').split('\n'), lines = all.filter((l) => !l.startsWith('# ')).map((l) => l.split('\t'));
  expect(file.suggestedFilename()).toBe('evidence_Case_vs_Control.tsv');
  // the names of the columns are the same for every split, and a line of its own says that these are domains
  expect(all).toContain('# split kind: domain');
  expect(lines.length).toBe(before.length + 1);
  expect(lines.every((l) => l.length === lines[0].length)).toBe(true);
  expect(lines[0]).toEqual(expect.arrayContaining(['votes_for', 'votes_against', 'age: change', 'study North: log2FC']));
  expect(lines[0].filter((h) => !h.startsWith('machine learning, ')).join()).not.toMatch(/score|confidence|rank/i); // the ranks of the models stand in columns of their own

  // the choices are kept while other pages are open, and so is the result
  await page.goto('/#composition');
  await page.goto('/#robustness');
  await expect(row(page, 'Up1')).toBeVisible();
  // without covariates and studies the columns say so instead of showing a zero
  await robustnessSettings(page);
  await setup.getByRole('checkbox', { name: /^age/ }).uncheck();
  await setup.getByRole('checkbox', { name: /^sex/ }).uncheck();
  await setup.getByRole('checkbox', { name: /^centre/ }).uncheck();
  await setup.getByLabel('What identifies the study?').selectOption({ label: 'Not included' });
  await start(page);
  for (const k of [4, 5, 6, 7, 8]) await expect(row(page, 'Up1').locator('td').nth(k)).toHaveText('not assessed');
  // the way to what is missing stands once: in its section, no longer in the list above it
  for (const name of ['Load additional studies', 'Open Prediction']) await expect(page.locator('main').getByRole('button', { name, exact: true })).toHaveCount(1);
  await section(page, 'Study consistency').getByRole('button', { name: 'Load additional studies' }).click();
  await expect(page).toHaveURL(/#meta$/);
  // studies loaded there can be used here, with a reminder where their groups have other names
  await page.getByRole('button', { name: 'Try an example' }).click();
  await page.goto('/#robustness');
  await robustnessSettings(page);
  await setup.getByLabel('What identifies the study?').selectOption({ label: '4 studies of Meta-analysis' });
  await expect(setup.getByText('Check that these mean Case vs Control')).toContainText('IBD vs Control in Cohort A');
  await start(page);
  await expect(row(page, 'Up1').locator('td').nth(6)).toContainText('in too few studies');
});

test('the columns about studies give the true reason and do not call an uncorrected P a finding', async ({ page }) => {
  await page.goto('/#data/real');
  await page.getByRole('button', { name: 'Load this study: Colorectal cancer, 5 cohorts' }).click();
  await expect(page).toHaveURL(/#check$/);
  await page.goto('/#robustness');
  await start(page);
  const nameless = row(page, 'unclassified Eubacteriales');
  await expect(nameless).toBeVisible();
  await expect(page.locator('main').getByText(/These data hold (proportions|relative)/)).toHaveCount(1);
  for (const k of [6, 7, 8]) await expect(nameless.locator('td').nth(k)).toContainText('unclassified groups are not pooled');
  await nameless.click();
  await expect(page.getByRole('region', { name: 'Evidence for unclassified Eubacteriales' })).toContainText('can hold different taxa in each study');
  // four of five pooled effects have P < 0.05, but all studies together do not pass the FDR cut-off
  await expect(row(page, 'Anaerostipes').locator('td').nth(7)).toContainText(/4 of 5\s*all studies: FDR\s0\.069/);
  await row(page, 'Anaerostipes').click();
  const detail = page.getByRole('region', { name: 'Evidence for Anaerostipes' });
  await expect(detail.getByRole('cell', { name: 'P < 0.05, same direction' })).toHaveCount(4);
  await expect(detail).not.toContainText('still found');
  await expect(detail).toContainText('not corrected for the number of taxa');
});

test('batches named by numbers are groups, and studies that cannot be used are named', async ({ page }) => {
  const s = cohort();
  s.dataset.metaFields.push('batch');
  s.dataset.samples.forEach((id, j) => Object.assign(s.dataset.metadata[id], { batch: String(1 + (j % 4)), centre: j > 14 ? 'West' : j % 8 < 4 ? 'North' : 'South' }));
  await page.goto('/#home');
  await openSession(page, s);
  await page.goto('/#robustness');
  await robustnessSettings(page);
  await expect(ready(page).locator('.ev-covs label', { hasText: 'batch' })).toContainText('(4 groups)');
  await ready(page).getByLabel('What identifies the study?').selectOption('centre');
  await expect(ready(page).getByText('Domains left out: West')).toContainText('at least three samples in both groups');
});

test('a design formula, a number and a comparison without findings are answered, not failed', async ({ page }) => {
  await page.goto('/#home');
  const design = { enabled: true, main: 'group', covariates: ['sex'], block: '', standardise: true };
  await openSession(page, cohort({ design }));
  await page.goto('/#robustness');
  await expect(ready(page).getByRole('checkbox', { name: /^sex/, includeHidden: true })).toHaveCount(0); // already in the model
  await start(page);
  await expect(row(page, 'Up1')).toBeVisible();

  await openSession(page, cohort({ design: { ...design, main: 'age', mainAsFactor: false } }));
  await page.goto('/#robustness');
  await expect(ready(page).getByText('needs two groups')).toBeVisible();
  await expect(ready(page).getByLabel('What identifies the study?')).toHaveCount(0);

  await openSession(page, cohort({ alpha: 1e-9 }));
  await page.goto('/#robustness');
  await start(page);
  await expect(ready(page).getByText('so there is nothing to check here')).toBeVisible();
});

test('the matrix fits every width in both themes', async ({ page }) => {
  await page.goto('/#home');
  // a long name without spaces, as in tables of representative sequences
  const long = 'Candidatus_Methanomassiliicoccus_uncultured_bacterium_clone_ELU0038-T0';
  await openSession(page, JSON.parse(JSON.stringify(cohort()).replaceAll('Up1', long)));
  await page.goto('/#robustness');
  await start(page);
  await row(page, long).click();
  for (const theme of ['light', 'dark']) for (const width of [320, 375, 768, 1024, 1440, 1920]) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole('region', { name: `Evidence for ${long}` })).toBeVisible();
    await expectNoSidewaysScroll(page, `the evidence at ${width} px, ${theme}`);
  }
});

test('a finding leads to its robustness and back, and what can explain the difference is said first', async ({ page }) => {
  await page.goto('/#home');
  await openSession(page, cohort());
  await page.goto('/#differential');
  // the plate is another name for the groups: it is named above the findings, and on the pages that build on them
  const caution = page.getByRole('region', { name: 'Study design checks' });
  await expect(caution).toContainText('plate');
  await expect(caution).toContainText('its effect cannot be separated from that of the groups');
  const headline = page.getByRole('heading', { name: /meet the agreement rule/ });
  await expect(headline).toBeVisible();
  await expect.poll(async () => ((await caution.boundingBox())?.y ?? Infinity) < ((await headline.boundingBox())?.y ?? 0)).toBe(true);
  const brief = page.locator('main .card').filter({ has: page.getByRole('heading', { name: 'How robust is each finding?' }) });
  await expect(brief.locator('tbody tr')).toHaveCount(2);
  await expect(brief.getByRole('columnheader', { name: 'Filters' })).toBeVisible();
  await expectNoSidewaysScroll(page, 'the short table');
  await brief.getByRole('button', { name: 'Inspect robustness of Down1' }).click();
  await expect(page).toHaveURL(/#robustness/);
  await expect(page.locator('main')).toContainText('Read with care');
  await expect(card(page).locator('[aria-expanded=true]').filter({ hasText: 'Down1' })).toBeVisible();
});

test('studies inside the open data show consistency, not independent validation', async ({ page }) => {
  await page.goto('/#home');
  await openSession(page, cohort());
  await page.goto('/#robustness');
  const setup = ready(page), last = setup.getByRole('listitem').nth(2);
  await expect(last).toContainText('Independent study validation: additional studies required');
  await robustnessSettings(page);
  await setup.getByLabel('What identifies the study?').selectOption('centre');
  await expect(last).toContainText('Domain consistency: 2 domains');
  await setup.getByLabel('What is it?').selectOption('study');
  await expect(last).toContainText('Study consistency: 2 studies');
});

test('total confounding is named first, also beside repeated samples', async ({ page }) => {
  const s = cohort(), { dataset } = s;
  dataset.metaFields.push('subject');
  dataset.samples.forEach((name, j) => { (dataset.metadata[name] as Record<string, string>).subject = `P${Math.floor(j / 2)}`; });
  await page.goto('/#home');
  await openSession(page, s);
  await page.goto('/#beta');
  await expect(page.locator('.caution-line')).toContainText(/Read with care: The groups share no value of plate\. Some subjects gave more than one sample/);
  await page.goto('/#differential');
  await expect(page.getByRole('region', { name: 'Study design checks' }).getByRole('alert')).toContainText(/The groups share no value of plate\. Some subjects gave more than one sample/);
});

const change = (page: Page) => section(page, 'Covariate sensitivity'), filters = (page: Page) => section(page, 'Filter sensitivity');
/** The test cohort, with a genus that is only in a fifth of the samples. */
function withRare() {
  const s = cohort();
  s.dataset.features.push('Rare');
  s.dataset.counts.push(s.dataset.samples.map((_, j) => (j > 7 && j < 12 ? 900 : 0)));
  return s;
}

test('one decision before and after: lines, what cannot be compared, the shared selection and the file', async ({ page }) => {
  await page.goto('/#home');
  await openSession(page, withRare());
  await page.goto('/#robustness');
  await expect(change(page)).toHaveCount(0);
  await start(page);
  const box = change(page), menu = box.getByLabel('What is changed');
  await expect(box).toContainText('Both sides use 17 samples.');
  await expect(menu.locator('option').first()).toHaveText(/^Without and with age/);
  await expect(box.locator('.slope')).not.toHaveCount(0);
  await expect(box.getByRole('button', { name: 'Before and after a batch correction' })).toBeVisible();
  await expect(box.locator('.ev-lost tbody tr')).toHaveText([/^age17/, /^sex17/, /^centre17/]);

  // the filter removes a genus: it is named with its reason, and no line is drawn for it
  await filters(page).getByText('Before and after one filter').click();
  await filters(page).getByLabel('Which filter').selectOption({ label: 'Filter: in at least 30% of samples' });
  await expect(filters(page)).toContainText('The number of tests that the FDR is corrected for differs: 21 on the left, 20 on the right');
  await expect(filters(page).locator('.changes-apart')).toContainText('1 removed by the other filter');
  await expect(filters(page).locator('.changes-apart').getByRole('button', { name: 'Rare' })).toBeVisible();
  await filters(page).getByLabel('Which features').selectOption('all');
  await expect(filters(page).locator('.slope')).toHaveCount(20);
  await expect(filters(page).locator('.slope', { hasText: 'Rare' })).toHaveCount(0);

  await menu.selectOption({ index: 0 });
  // the keyboard moves between the lines and selects one; the table above can show the selected ones alone
  await box.getByLabel('Find a feature').fill('up1');
  await expect(box.locator('.slope')).toHaveCount(1);
  await box.locator('.slope').focus();
  await page.keyboard.press('Enter');
  await expect(box.locator('.slope')).toHaveAttribute('aria-pressed', 'true');
  await box.getByLabel('Find a feature').fill('');
  const names = card(page).locator('.ev-table tbody tr');
  expect(await names.count()).toBeGreaterThan(1);
  await card(page).getByRole('checkbox', { name: 'Selected only (1)' }).check();
  await expect(names).toHaveCount(1);
  await expect(names).toContainText('Up1');

  const saved = page.waitForEvent('download');
  await filters(page).getByRole('button', { name: 'TSV' }).click();
  const lines = readFileSync(await (await saved).path(), 'utf8').split('\n'), rare = lines.find((l) => l.startsWith('Rare\t'))!.split('\t');
  expect(rare.slice(5, 9)).toEqual(['NA', 'NA', 'NA', 'NA']);
  expect(lines.find((l) => l.startsWith('Up1\t'))).toMatch(/yes$/);
  await box.getByRole('button', { name: 'Clear the selection' }).click();
  await expect(names).not.toHaveCount(1);

  // effects are offered where they mean the same on both sides
  await menu.selectOption({ index: 0 });
  await box.getByLabel('Quantity').selectOption('effect');
  await expect(box.locator('svg[aria-label^="How does"]')).toContainText('log2 change');
  for (const theme of ['light', 'dark']) for (const width of [320, 390, 768, 1280, 1920]) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.setViewportSize({ width, height: 900 });
    await expect(box.locator('.slope').first()).toBeVisible();
    await expectNoSidewaysScroll(page, `the slopegraph at ${width} px, ${theme}`);
  }
});
