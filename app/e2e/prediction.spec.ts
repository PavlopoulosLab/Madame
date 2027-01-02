// The Prediction page: four tasks, one list of algorithms, one button for each calculation. The numbers are those of the version before
// the page was put in this order, read from its files with the simulated IBD study and the choices that the page starts with.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { analysis } from './sessionSteps';
import { expect, expectNoSidewaysScroll, openSession, test } from './helpers';

const open = async (page: Page) => { await page.goto('/#check'); await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); await page.goto('/#ml'); await expect(page.getByRole('tab', { name: 'Classification' })).toBeVisible(); };
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();
const list = (page: Page) => page.getByLabel('Algorithm', { exact: true });
const train = (page: Page) => page.getByRole('button', { name: 'Train and evaluate', exact: true }).click();
/** The rows of the table behind a figure, without its notes. */
async function rowsOf(page: Page, figure: string) {
  const wait = page.waitForEvent('download');
  await page.locator('.plot-wrap, .figure, figure, .card').filter({ has: page.getByRole('heading', { name: figure, exact: true }) }).last().getByRole('button', { name: 'TSV', exact: true }).first().click();
  return readFileSync((await (await wait).path())!, 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t'));
}
const close = (found: string, stored: number) => expect(Number(found)).toBeCloseTo(stored, 9);

test('every algorithm gives the numbers that it gave before', async ({ page }) => {
  await open(page);
  for (const [id, weight] of [['lasso', 0.3965687658599644], ['enet', 0.44231493782814985], ['ridge', 0.03948498975715368]] as const) {
    await list(page).selectOption(id);
    await train(page);
    await expect(page.getByRole('heading', { name: 'Taxa that drive the prediction' })).toBeVisible({ timeout: 60_000 });
    const row = (await rowsOf(page, 'Taxa that drive the prediction')).find((r) => r[0] === 'Escherichia-Shigella')!;
    close(row[1], weight);
  }
  await list(page).selectOption('forest');
  await train(page);
  await expect(page.getByRole('heading', { name: 'A random forest places 98.0% of samples in the right group' })).toBeVisible({ timeout: 60_000 });
  const taxon = (await rowsOf(page, 'Taxa the forest relies on')).find((r) => r[0] === 'Escherichia-Shigella')!;
  close(taxon[1], 0.12611624220748896); close(taxon[2], 0.05100381077358798);
  await list(page).selectOption('ratio');
  await train(page);
  await expect(page.getByRole('heading', { name: 'Log-ratio signature: 11 against 10 taxa' })).toBeVisible({ timeout: 60_000 });
  close((await rowsOf(page, 'Weight of each taxon in the balance')).find((r) => r[0] === 'Lachnoclostridium')![2], 0.1872995463804783);
});

test('the comparisons give the numbers that they gave before, and Candidate biomarkers reads the same run', async ({ page }) => {
  test.setTimeout(150_000);
  await open(page);
  await tab(page, 'Compare models');
  await expect(page.getByText('4 models, 5 folds, 3 repeats, about 6,810 fits: less than a minute on most computers')).toBeVisible();
  await page.getByRole('button', { name: 'Compare selected models' }).click();
  await expect(page.getByRole('heading', { name: '4 models compared on the same 50 samples' })).toBeVisible({ timeout: 90_000 });
  const values = new Map((await rowsOf(page, 'Performance of each model')).map((r) => [r[0], r]));
  for (const [name, value] of [['Random forest', 0.9989316239316239], ['Elastic net', 0.9893162393162394], ['LASSO', 0.984508547008547], ['Ridge', 0.735576923076923]] as const) close(values.get(name)![1], value);
  close(values.get('Ridge')![2], 0.6500801282051283);
  // nothing trains again: not by the measure, not by the other tab, not by the other question
  await page.getByLabel('Main measure').selectOption('brier');
  await tab(page, 'Candidate biomarkers');
  await expect(page.getByRole('heading', { name: 'Where each model ranks the taxa' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Cancel|Compare selected models)$/ })).toHaveCount(0);
  await tab(page, 'Compare models');
  await page.getByLabel('Main measure').selectOption('auroc');
  await page.getByRole('button', { name: 'Microbiome versus metadata' }).click();
  await expect(page.getByRole('button', { name: 'Compare the three' })).toBeDisabled();
  for (const field of [/^age /, /^sex /]) await page.getByLabel(field).check();
  await page.getByRole('button', { name: 'Compare the three' }).click();
  await expect(page.getByRole('heading', { name: 'What changes' })).toBeVisible({ timeout: 60_000 });
  const sources = new Map((await rowsOf(page, 'Metadata, microbiome and both')).map((r) => [r[0], r]));
  close(sources.get('Metadata only')![1], 0.4874465811965812); close(sources.get('Microbiome and metadata')![1], 0.984508547008547);
  await page.getByRole('button', { name: 'Classification algorithms' }).click();
  await expect(page.getByRole('heading', { name: '4 models compared on the same 50 samples' })).toBeVisible();
});

test('four tasks in one row, and an algorithm shows only the controls that it understands', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const tabs = page.getByRole('tab'), tops = async () => new Set(await tabs.evaluateAll((all) => all.map((t) => Math.round(t.getBoundingClientRect().top)))).size;
  await expect(tabs).toHaveText(['Classification', 'Compare models', 'Candidate biomarkers', 'Cross-study validation']);
  expect(await tops()).toBe(1);
  await expect(list(page).getByRole('option')).toHaveText(['LASSO', 'Elastic net', 'Ridge', 'Random forest', 'Log-ratio signature']);
  const box = page.getByRole('tabpanel', { name: 'Classification' }), advanced = box.locator('details.choices'), names = { mix: 'Mix (alpha)', trees: 'Number of trees', penalty: 'Penalty (λ)', repeats: 'Repeats' };
  await expect(advanced).toHaveJSProperty('open', false);
  await expect(advanced.locator('summary')).toContainText('all at their defaults');
  await advanced.locator('summary').click();
  for (const [id, shown] of [['lasso', ['repeats']], ['enet', ['mix', 'repeats']], ['forest', ['trees']], ['ratio', ['penalty']]] as const) {
    await list(page).selectOption(id);
    for (const [key, label] of Object.entries(names)) await expect(advanced.getByText(label, { exact: true }), `${label} of ${id}`).toHaveCount((shown as readonly string[]).includes(key) ? 1 : 0);
    await expect(advanced).toHaveJSProperty('open', true); // what was opened stays open
    await expect(box.getByRole('button', { name: 'Train and evaluate' })).toHaveCount(1); // and nothing started by itself
    await expect(box.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
  }
  // the keyboard stays on a control that puts another card in place of its own
  await list(page).focus();
  await list(page).selectOption('lasso');
  await expect(list(page)).toBeFocused();
  await tab(page, 'Compare models');
  await page.getByRole('button', { name: 'Microbiome versus metadata' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Microbiome versus metadata', pressed: true })).toBeFocused();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await tops()).toBe(2);
  for (const name of ['Classification', 'Compare models', 'Candidate biomarkers', 'Cross-study validation']) { await tab(page, name); await expectNoSidewaysScroll(page, name); }
});

test('the choices of an older file open the same algorithm with the same settings', async ({ page }) => {
  await open(page);
  const now = await analysis(page), kept = { ...now.kept, 'prediction setup': { model: 'ridge', mix: 0.5, norm: 'clr.std', folds: 3, repeats: 1, seed: 9 }, 'forest parameters': { 'forest trees': 'fixed 60' }, 'balances taxa': 40 };
  delete (kept as Record<string, unknown>)['prediction method']; // older files have no such entry
  await openSession(page, { ...now, kept, version: 2, created: '2026-01-02T00:00:00.000Z', tab: 'ml', made: { version: 'x', revision: 'x' } });
  const summary = page.getByRole('tabpanel', { name: 'Classification' }).locator('details.choices > summary');
  await expect(list(page)).toHaveValue('ridge');
  await expect(summary).toContainText('changed: CLR abundances, 3 folds, 1 repeat, seed 9');
  await list(page).selectOption('forest');
  await expect(summary).toContainText('changed: number of trees 60');
  await list(page).selectOption('ratio');
  await expect(summary).toContainText('changed: 40 taxa');
});

test('Find opens an algorithm and a question inside a task', async ({ page }) => {
  await open(page);
  const find = async (words: string, label: string) => { await page.getByRole('button', { name: 'Find', exact: true }).click(); await page.getByRole('textbox', { name: 'Find' }).fill(words); await page.getByRole('dialog', { name: 'Find' }).getByText(label, { exact: true }).first().click(); };
  await find('log-ratio signature', 'Log-ratio signature');
  await expect(list(page)).toHaveValue('ratio');
  await find('random forest', 'Random forest');
  await expect(list(page)).toHaveValue('forest');
  await find('added value', 'Does the microbiome add to the metadata?');
  await expect(page.getByRole('heading', { name: 'Does the microbiome add predictive information?' })).toBeFocused();
});
