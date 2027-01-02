// Pages that compare groups and studies: what the page shows, what the downloads say and what stays after a change.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { example } from '../src/test/examples';
import { expect, openLiterature, openSession, session, study, test, resultFigure, detailedMethods, unfold } from './helpers';

type Session = ReturnType<typeof session> & { settings: Record<string, unknown> };
/** The test cohort with more metadata fields and other settings. */
function cohort(tab: string, fields: Record<string, (j: number) => string> = {}, settings: Record<string, unknown> = {}): Session {
  const s = session(tab, study()) as Session;
  s.dataset.metaFields = ['group', ...Object.keys(fields)];
  s.dataset.samples.forEach((id, j) => Object.assign(s.dataset.metadata[id], Object.fromEntries(Object.entries(fields).map(([f, of]) => [f, of(j)]))));
  Object.assign(s.settings, settings);
  return s;
}
/** Eight subjects on days 0, 7, 14 and 28, or on named visits. The cases have no sample at the third time. */
function timeCourse(tab: string, times: string[], settings: Record<string, unknown> = {}): Session {
  const taxa = Array.from({ length: 12 }, (_, i) => `Genus${i + 1}`), samples: string[] = [], group: string[] = [], meta: Record<string, string>[] = [];
  for (let s = 0; s < 8; s++) times.forEach((day, t) => {
    if (s >= 4 && t === 2) return;
    samples.push(`P${s + 1}_${t}`); group.push(s < 4 ? 'Control' : 'Case'); meta.push({ subject: `P${s + 1}`, day, moment: day });
  });
  const counts = taxa.map((_, i) => samples.map((_, j) => 200 + ((i * 53 + j * 31 + i * j * 7) % 97) * (i < 3 ? 9 : 3)));
  const out = session(tab, { samples, group, taxa, counts }) as Session;
  out.dataset.metaFields = ['group', 'subject', 'day'];
  samples.forEach((s, j) => Object.assign(out.dataset.metadata[s], { subject: meta[j].subject, day: meta[j].day }));
  Object.assign(out.settings, settings);
  return out;
}
const open = async (page: Page, data: Session, tab: string) => { await page.goto('/#home'); await openSession(page, data); await page.goto(`/#${tab}`); };
const saved = async (page: Page, click: () => Promise<void>, separator = '\t') => {
  const wait = page.waitForEvent('download');
  await click();
  const file = await wait;
  return { name: file.suggestedFilename(), rows: readFileSync(await file.path(), 'utf8').split('\n').filter(Boolean).map((l) => l.split(separator)) };
};
/** Opens the drawer at the groups or the design formula. */
const compare = async (page: Page) => { await page.getByRole('button', { name: /Change the (groups|design formula)$/ }).click(); return page.getByRole('dialog', { name: 'Settings' }); };
/** The same table as proportions: a design formula then has one model and no consensus. */
const proportions = (s: Session): Session => { const total = s.dataset.samples.map((_, j) => s.dataset.counts.reduce((sum, row) => sum + row[j], 0)); s.dataset.counts = s.dataset.counts.map((row) => row.map((v, j) => v / total[j])); s.dataset.isRelative = true; return s; };
const design = (patch: Record<string, unknown> = {}) => ({ design: { enabled: true, main: 'group', covariates: [], block: '', standardise: true, mainAsFactor: false, ...patch } });

test('the robustness page survives groups that become too small and comes back', async ({ page }) => {
  await open(page, cohort('robustness', { solo: (j) => (j ? 'many' : 'alone') }), 'robustness');
  const card = page.getByRole('heading', { name: 'How robust are your findings?' });
  await expect(card).toBeVisible();
  const drawer = await compare(page), field = drawer.getByLabel('Group samples by');
  await field.selectOption('solo');
  await expect(card).toHaveCount(0);
  await expect(page.getByText('This view could not be shown')).toHaveCount(0);
  await field.selectOption('group');
  await expect(card).toBeVisible();
});

test('with one model, the downloads name the same hits as the page', async ({ page }) => {
  await open(page, proportions(cohort('differential', {}, design())), 'differential');
  const card = (title: string) => page.locator('main .card').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await expect(card('All results').locator('tbody tr').filter({ hasText: 'Up1' })).toContainText('↑');
  const table = await saved(page, () => card('All results').getByRole('button', { name: 'Download TSV' }).click());
  expect(table.rows.filter((r) => ['Up1', 'Down1'].includes(r[0])).map((r) => [r[0], r.at(-1)]).sort()).toEqual([['Down1', 'down'], ['Up1', 'up']]);
  await resultFigure(page, 'Heatmap');
  const heat = page.locator('.figure').filter({ has: page.getByRole('heading', { name: 'Every method, taxon by taxon' }) });
  const plot = await saved(page, () => heat.getByRole('button', { name: /TSV|CSV|data/i }).first().click());
  expect(plot.rows.find((r) => r[0] === 'Up1')!.at(-1)).toBe('up');
});

test('a list table and its CSV give the same result with one model', async ({ page }) => {
  await open(page, { ...proportions(cohort('lists', {}, design())), lists: [{ id: 'l1', name: 'First', taxa: ['Up1', 'Down1', 'Genus1'], color: '#1B7F79' }, { id: 'l2', name: 'Second', taxa: ['Up1', 'Genus2'], color: '#D9674E' }] } as Session, 'lists');
  const row = page.getByRole('row').filter({ has: page.getByRole('button', { name: 'Up1', exact: true }) });
  await expect(row).toContainText('↑');
  const file = await saved(page, () => page.getByRole('button', { name: 'Download CSV' }).click(), ',');
  expect(file.rows.find((r) => r[0] === 'Up1')!.at(-1)).toBe('up');
  expect(file.rows.find((r) => r[0] === 'Genus1')!.at(-1)).toBe('ns');
});

test('another variable of interest starts with a valid model', async ({ page }) => {
  await open(page, cohort('differential', { age: (j) => String(40 + ((j * 7) % 5)), bmi: (j) => String(20 + ((j * 5) % 9)), subject: (j) => `P${j % 8}` }, design()), 'differential');
  const drawer = await compare(page), main = drawer.getByLabel('Variable of interest');
  await main.selectOption('age');
  await drawer.getByRole('checkbox', { name: /^Treat age as groups/ }).check();
  await main.selectOption('bmi');
  await expect(drawer.locator('.formula code')).toHaveText('~ bmi');
  await expect(drawer.getByRole('checkbox', { name: /^Treat bmi as groups/ })).not.toBeChecked();
  // the field that marks the repeated samples can become the variable of interest
  await drawer.getByLabel('Paired or repeated samples').selectOption('subject');
  await main.selectOption('subject');
  await expect(drawer.locator('.formula code')).toHaveText('~ subject');
});

test('time buttons compare two different times and use the last one', async ({ page }) => {
  await open(page, timeCourse('longitudinal', ['0', '7', '14', '28']), 'longitudinal');
  await page.getByLabel('Baseline time').selectOption('14');
  await page.getByRole('button', { name: /with baseline \(paired\)/ }).click();
  await expect(page.getByRole('heading', { name: 'Differential abundance' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Change the design formula$/ })).toHaveText('~ day + subject');
});

test('a trend is offered only over a time in numbers', async ({ page }) => {
  await open(page, timeCourse('longitudinal', ['v1 start', 'v2 week', 'v3 month', 'v4 year']), 'longitudinal');
  await expect(page.getByRole('button', { name: /with baseline \(paired\)/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Test trend over/ })).toHaveCount(0);
  await page.getByRole('button', { name: /with baseline \(paired\)/ }).click();
  await expect(page.getByRole('button', { name: /Change the design formula$/ })).toHaveText('~ day + subject');
  await open(page, timeCourse('longitudinal', ['0', '7', '14', '28']), 'longitudinal');
  await page.getByRole('button', { name: /^Test trend over/ }).click();
  await expect(page.getByRole('button', { name: /Change the design formula$/ })).toHaveText('~ day + subject');
});

test('named times keep their names in the downloads, and a time without samples has no values', async ({ page }) => {
  await open(page, timeCourse('longitudinal', ['v1 start', 'v2 week', 'v3 month', 'v4 year']), 'longitudinal');
  const figure = (title: string) => page.locator('main .card').filter({ has: page.getByRole('heading', { name: title }) }).last();
  for (const [title, column] of [['Alpha diversity over time', 2], ['Distance from baseline', 2], ['Trajectories in ordination space', 2], ['Taxa over time', 3], ['Composition over time', 1]] as const) {
    const file = await saved(page, () => figure(title).getByRole('button', { name: /TSV|CSV|data/i }).first().click());
    expect(new Set(file.rows.slice(1).map((r) => r[column])), title).toEqual(new Set(['v1 start', 'v2 week', 'v3 month', 'v4 year']));
  }
  const svg = page.getByRole('img', { name: 'Composition over time, Case' });
  await svg.locator('path').first().hover();
  await expect(page.locator('#tip, .tip').first()).toContainText('v3 month: no samples');
});

test('the disturbance window follows the time field', async ({ page }) => {
  const s = timeCourse('longitudinal', ['0', '7', '14', '28']);
  s.dataset.metaFields.push('week');
  for (const m of Object.values(s.dataset.metadata) as Record<string, string>[]) m.week = String(100 + Number(m.day) / 7);
  await open(page, s, 'longitudinal');
  const box = page.locator('main .card').filter({ has: page.getByRole('heading', { name: 'Stability after a disturbance' }) });
  await unfold(page, 'Stability after a disturbance');
  await box.getByLabel('Disturbance from').selectOption('7');
  await page.getByLabel('Time', { exact: true }).selectOption('week');
  await expect(box.getByLabel('Disturbance from')).toHaveValue('101');
  await expect(box.locator('svg circle').first()).toBeVisible();
});

test('several groups use a field that exists after samples are left out', async ({ page }) => {
  await open(page, cohort('groups', { site: (j) => ['gut', 'skin', 'oral'][j % 3] }, { filters: [{ kind: 'in', field: 'group', values: ['Case'] }] }), 'groups');
  await expect(page.getByLabel('Groups from')).toHaveValue('site');
  await expect(page.getByRole('heading', { name: /between \w+, \w+ and \w+$/ })).toBeVisible();
});

test('two parts of one dataset stay two parts in the meta-analysis, called domains', async ({ page }) => {
  await open(page, cohort('meta', { country: (j) => (j % 2 ? 'Greece' : 'France') }, { filters: [{ kind: 'in', field: 'country', values: ['Greece'] }] }), 'meta');
  await expect(page.getByText('added with its comparison, Case vs Control')).toBeVisible();
  const add = page.getByRole('button', { name: 'Add the current dataset' });
  await add.click();
  await page.getByRole('button', { name: /^\d+ of \d+ samples. Change the samples/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Settings' });
  await drawer.getByRole('button', { name: /^Greece/ }).click();
  await drawer.getByRole('button', { name: /^France/ }).click();
  await page.keyboard.press('Escape');
  await add.click();
  await expect(page.getByRole('heading', { name: 'Analysis across domains: which taxa differ?' })).toBeVisible();
  const batch = page.locator('main .card').filter({ has: page.getByRole('heading', { name: 'Do samples group by domain or by condition?' }) });
  await expect(batch.locator('.legend span')).toHaveText(['Test cohort', 'Test cohort (2)']);
  await expect(batch).not.toContainText('cannot be computed');
});

test('a study that is not ready can be corrected, and does not shift the colours of the others', async ({ page }) => {
  await open(page, cohort('meta', { site: (j) => (j % 2 ? 'gut' : 'skin') }, { filters: [{ kind: 'in', field: 'group', values: ['Case'] }] }), 'meta');
  await page.getByRole('button', { name: 'Add the current dataset' }).click();
  await page.getByRole('button', { name: 'Try an example' }).click();
  const rows = page.locator('main table.data').filter({ has: page.getByLabel('Study name') }).locator('tbody tr');
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(0)).toContainText('not ready');
  const name = await rows.nth(1).getByLabel('Study name').inputValue();
  const inTable = await rows.nth(1).locator('td').first().locator('span').evaluate((e) => getComputedStyle(e).color);
  const label = page.getByRole('img', { name: 'Forest plot' }).locator('text').filter({ hasText: name.slice(0, 12) }).first().locator('tspan');
  expect(await label.evaluate((e) => getComputedStyle(e).fill)).toBe(inTable);
  await rows.nth(0).getByLabel(/^Compare by/).selectOption('site');
  await expect(rows.nth(0)).not.toContainText('not ready');
});

test('the strongest confounder stands first', async ({ page }) => {
  const samples = Array.from({ length: 80 }, (_, j) => `S${j + 1}`), group = samples.map((_, j) => (j < 40 ? 'Control' : 'Case'));
  const taxa = Array.from({ length: 6 }, (_, i) => `Genus${i + 1}`), s = session('ml', { samples, group, taxa, counts: taxa.map((_, i) => samples.map((_, j) => 100 + ((i * 31 + j * 17) % 53))) }) as Session;
  s.dataset.metaFields = ['group', 'weak', 'barcode'];
  samples.forEach((id, j) => Object.assign(s.dataset.metadata[id], { weak: String((j * 7) % 40 + (j < 40 ? 0 : 6)), barcode: String((j % 40) + (j < 40 ? 0 : 1e13)) }));
  await open(page, s, 'ml');
  const card = page.locator('main .card').filter({ has: page.getByRole('heading', { name: /metadata fields? differs? between/ }) });
  await expect(card.locator('tbody tr').first()).toContainText('barcode');
});

test('a random forest names the groups it leaves out', async ({ page }) => {
  await open(page, cohort('ml', { site: (j) => (j === 0 ? 'soil' : ['gut', 'skin', 'oral'][j % 3]) }, { groupField: 'site', groupA: 'gut', groupB: 'oral' }), 'ml');
  await page.getByLabel('Algorithm', { exact: true }).selectOption('forest');
  await expect(page.getByLabel('Prediction target')).toHaveText(/All 3 groups of site/);
  await expect(page.getByText('Groups with a single sample are left out: soil.')).toBeVisible();
});

test('a filter on numbers starts at the smallest number, not at 0 for a missing value', async ({ page }) => {
  await open(page, cohort('differential', { age: (j) => (j === 3 ? '' : String(41 + j)) }), 'differential');
  await page.getByRole('button', { name: /Change the samples$/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Settings' });
  await drawer.getByRole('button', { name: 'Filter samples' }).click();
  await drawer.getByLabel('Add a filter rule').selectOption('age');
  await expect(drawer.getByLabel('age minimum')).toHaveValue('41');
});

test('other plots say when there is nothing to show for the choice', async ({ page }) => {
  await open(page, cohort('differential'), 'differential');
  await resultFigure(page, 'Bars');
  const plots = page.locator('.figure').filter({ has: page.getByRole('heading', { name: 'Change per taxon' }) });
  await plots.getByLabel('Taxa').selectOption('selected');
  await expect(plots).toContainText('No taxon is selected, so all taxa are used.');
  await plots.getByLabel('Taxa').selectOption('hits');
  await expect(plots).not.toContainText('so all taxa are used');
});

test('a lost connection ends the job in R with a message', async ({ page }) => {
  const methods = [{ id: 'linda', name: 'LinDA', pkg: 'MicrobiomeStat', note: '', version: '1.2', available: true }];
  await page.route('**/api/v1/r/status', (r) => r.fulfill({ json: { available: true, methods } }));
  let polls = 0;
  await page.route('**/api/v1/r/jobs', (r) => r.fulfill({ json: { id: 'job1', status: 'queued', position: 1 } }));
  await page.route('**/api/v1/r/jobs/job1', (r) => { polls++; return r.fulfill({ status: 200, body: '<html>', contentType: 'text/html' }); });
  await open(page, cohort('differential'), 'differential');
  await detailedMethods(page).click();
  await page.getByRole('checkbox', { name: /^LinDA/ }).check();
  await page.getByRole('checkbox', { name: /^Send the processed count table/ }).check();
  await page.getByRole('button', { name: /^Run \d+ packages? in R/ }).click();
  await expect(page.getByText(/could not be reached/)).toBeVisible({ timeout: 10000 });
  await expect(page.getByRole('button', { name: /^Run \d+ packages? in R/ })).toBeEnabled();
  const before = polls;
  await page.waitForTimeout(2500);
  expect(polls).toBe(before);
});

test('subjects without a sample at the chosen baseline are left out everywhere', async ({ page }) => {
  await open(page, timeCourse('longitudinal', ['0', '7', '14', '28']), 'longitudinal');
  await page.getByLabel('Baseline time').selectOption('14'); // the four cases have none
  await unfold(page, 'Trajectory clusters');
  const card = page.locator('main .card').filter({ has: page.getByRole('heading', { name: 'Trajectory clusters' }) }).last();
  const file = await saved(page, () => card.getByRole('button', { name: /TSV|CSV|data/i }).first().click());
  expect(file.rows.slice(1).map((r) => r[0])).toEqual(['P1', 'P2', 'P3', 'P4']);
});

test('data without any spread give a sentence instead of numbers that cannot be computed', async ({ page }) => {
  const s = cohort('power');
  s.dataset.counts = s.dataset.counts.map((row) => row.map(() => 100));
  await open(page, s, 'power');
  await expect(page.getByRole('heading', { name: 'The sample size cannot be estimated' })).toBeVisible();
  // every genus is in every sample: abundances vary, presence does not
  await open(page, cohort('power'), 'power');
  await page.getByRole('tab', { name: 'Whole community' }).click();
  await page.getByLabel('Distance').selectOption('Jaccard');
  await expect(page.getByText('all samples have the same profile, so there is no difference to plan for')).toBeVisible();
  await open(page, s, 'groups');
  await page.goto('/#groups');
  await page.getByRole('tab', { name: 'Whole communities' }).click();
  await expect(page.getByText('All samples have the same profile')).toBeVisible();
  await page.goto('/#ml');
  await page.getByLabel('Algorithm', { exact: true }).selectOption('ratio');
  await page.getByRole('button', { name: 'Train and evaluate' }).click();
  await expect(page.getByText('No log-ratio was selected')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/NaN|Infinity/);
});

test('published studies: with the condition as the reference, the page says that the hits point the other way', async ({ page }) => {
  const dataset = example('crc_zeller');
  const data = (groupA: string, groupB: string) => ({ ...cohort('enrichment'), dataset, settings: { groupField: 'Group', groupA, groupB, rank: 'Genus', minDepth: 0, minPrevalence: 0.1 } }) as unknown as Session;
  const note = page.getByText('Your hits say what is higher in Control');
  await open(page, data('CRC', 'Control'), 'enrichment');
  await openLiterature(page);
  const box = page.getByLabel('Add a condition');
  await box.fill('colorectal cancer');
  await box.press('Enter');
  await expect(page.getByRole('heading', { name: /hits agree with published studies/ })).toBeVisible();
  await expect(note).toBeVisible();
  await open(page, data('Control', 'CRC'), 'enrichment');
  await page.getByRole('tab', { name: 'Published studies' }).click();
  await expect(page.getByRole('heading', { name: /hits agree with published studies/ })).toBeVisible();
  await expect(note).toHaveCount(0);
});
