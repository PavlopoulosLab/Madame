// Bugs of the machine learning page found in the second search: leaks through repeated subjects, choices that were lost or not checked,
// figures without the keyboard, and sentences that did not fit what was shown. The table is made up: 20 people with three samples each.
import type { Page } from '@playwright/test';
import { analysis } from './sessionSteps';
import { confirmStudy, expect, expectNoSidewaysScroll, openSession, test, unfold } from './helpers';

/** Marker is higher in Case. Every person has their own level of the other taxa. Two studies, and a batch that goes with the group. */
function people(change: { numeric?: boolean; clear?: boolean } = {}) {
  const taxa = ['Marker', ...Array.from({ length: 11 }, (_, i) => `Genus${i + 1}`)], samples: string[] = [], metadata: Record<string, Record<string, string>> = {}, columns: number[][] = [];
  let seed = 23;
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let p = 0; p < 20; p++) {
    const own = taxa.map(() => 100 * 20 ** random()), ill = p % 2 === 1, bmi = 20 + 15 * random();
    for (let k = 0; k < 3; k++) {
      const id = `S${samples.length + 1}`;
      samples.push(id);
      metadata[id] = { group: ill ? 'Case' : 'Control', subject_id: `P${p + 1}`, study: p < 10 ? 'North' : 'South', batch: (ill ? p < 16 : p < 4) ? 'b1' : 'b2', age: String(Math.round(30 + 40 * random())), bmi: (bmi + random()).toFixed(1) };
      columns.push(taxa.map((t, i) => Math.round(own[i] * (t === 'Marker' && ill ? (change.clear ? 400 : 4) : 1) * (0.8 + 0.4 * random()))));
    }
  }
  return { madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab: 'ml',
    dataset: { name: 'Twenty people', samples, features: taxa, counts: taxa.map((_, t) => columns.map((c) => c[t])), isRelative: false, taxonomy: {}, metaFields: ['group', 'subject_id', 'study', 'batch', 'age', 'bmi'], metadata },
    settings: { groupField: 'group', groupA: 'Control', groupB: 'Case', rank: 'Genus', minDepth: 0, minPrevalence: 0, ...(change.numeric && { groupField: 'bmi', design: { enabled: true, main: 'bmi', covariates: [], block: '', standardise: true } }) } };
}
const open = async (page: Page, data: object = people()) => { await page.goto('/'); await openSession(page, data); };
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();
const classifier = (page: Page) => page.getByRole('tabpanel', { name: 'Classification' });
const algorithm = (page: Page, id: string) => classifier(page).getByLabel('Algorithm', { exact: true }).selectOption(id);
const advanced = (page: Page) => classifier(page).locator('summary', { hasText: 'Advanced settings' });
async function train(page: Page, model = 'lasso') {
  const own = classifier(page);
  await advanced(page).click();
  await algorithm(page, model);
  await own.getByLabel('Repeats').selectOption('3');
  await own.getByRole('button', { name: 'Train and evaluate' }).click();
  await expect(own.getByRole('heading', { name: 'Taxa that drive the prediction' })).toBeVisible({ timeout: 60_000 });
}

test('a saved session brings back the settings of the two-group classifier', async ({ page }) => {
  await open(page);
  const own = classifier(page), summary = advanced(page);
  await expect(own.getByText('5-fold cross-validation, repeated 5 times, subject_id kept together')).toBeVisible(); // the guess
  await expect(summary).toContainText('all at their defaults');
  await train(page, 'enet');
  await own.getByLabel('Outer folds').selectOption('3');
  await own.getByLabel('Keep samples together by').selectOption('');
  await own.getByRole('button', { name: 'Train and evaluate' }).click();
  await own.getByRole('button', { name: 'PR', exact: true }).click({ timeout: 60_000 });
  const saved = await analysis(page);
  expect(saved.kept['prediction block']).toBe('');
  await open(page, { ...saved, version: 2, created: '2026-01-02T00:00:00.000Z', tab: 'ml', made: { version: 'x', revision: 'x' } });
  await expect(summary).toHaveText('Advanced settings changed: 3 folds, 3 repeats, no samples kept together');
  await expect(own.getByLabel('Algorithm', { exact: true })).toHaveValue('enet');
  await page.goto('/#home'); await page.goto('/#ml'); // and another page leaves them alone
  await expect(summary).toContainText('3 folds');
});

test('the log-ratio signature keeps a person in one fold, and the field can be changed there', async ({ page }) => {
  await open(page);
  await algorithm(page, 'ratio');
  const own = classifier(page);
  await expect(own.getByText('10-fold cross-validation, subject_id kept together')).toBeVisible();
  await advanced(page).click();
  await own.getByLabel('Keep samples together by').selectOption('batch');
  await expect(own.getByText(/batch names 2 independent units here\. This needs at least 10, one per fold, and three in each group/)).toBeVisible();
  await algorithm(page, 'lasso');
  await expect(advanced(page)).toContainText('changed: batch kept together');
});

test('there is one place for other studies, and with two of them its legend is whole', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('heading', { name: 'Cross-study validation' })).toHaveCount(0);
  await tab(page, 'Cross-study validation');
  await confirmStudy(page, 'study');
  await page.getByRole('button', { name: 'Test across studies' }).click();
  const figure = page.getByRole('group', { name: /^AUROC by training and test study/ });
  await expect(figure).toBeVisible({ timeout: 60_000 });
  for (const width of [1280, 360]) {
    await page.setViewportSize({ width, height: 800 });
    const over = await figure.evaluate((svg: SVGSVGElement) => Math.max(...[...svg.querySelectorAll('text')].map((t) => t.getBoundingClientRect().right)) - svg.getBoundingClientRect().right);
    expect(over, `words outside the figure at ${width} px`).toBeLessThanOrEqual(1);
    await expectNoSidewaysScroll(page, `cross-study at ${width}`);
  }
});

test('the taxa in the figures of the three methods can be chosen with the keyboard', async ({ page }) => {
  await open(page);
  await train(page);
  for (const [name, figure] of [['lasso', 'Model weights'], ['forest', 'Random forest feature importance'], ['ratio', 'Log-ratio signature: taxon weights in the balance']]) {
    await algorithm(page, name);
    if (name !== 'lasso') await page.getByRole('button', { name: 'Train and evaluate' }).click();
    const rows = page.getByRole('group', { name: figure }).getByRole('button'), first = rows.first();
    await expect(first).toBeVisible({ timeout: 60_000 });
    await expect(first).toHaveAttribute('tabindex', '0');
    const before = await first.getAttribute('aria-pressed');
    await first.press('Enter');
    await expect(first).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
    await first.press(' ');
    await expect(first).toHaveAttribute('aria-pressed', before!);
    await first.press('ArrowDown');
    await expect(rows.nth(1)).toBeFocused();
  }
});

test('ridge claims no selection of taxa, and says that its probabilities are cautious', async ({ page }) => {
  await open(page);
  await train(page, 'ridge');
  const own = classifier(page);
  await expect(own.getByText(/Ridge selects no taxa/)).toBeVisible();
  await expect(own.getByText(/Ridge often gives probabilities that are too cautious/)).toBeVisible();
  await expect(own.getByText(/taxa selected in/)).toHaveCount(0);
  await expect(own.getByRole('button', { name: 'Select the steady taxa' })).toHaveCount(0);
  await own.getByRole('button', { name: 'About this interval' }).click();
  await expect(page.getByText(/from the mean of 3 predictions per sample/)).toBeVisible();
  await algorithm(page, 'lasso');
  await own.getByRole('button', { name: 'Train and evaluate' }).click();
  await expect(own.getByRole('button', { name: 'Select the steady taxa' })).toBeVisible({ timeout: 60_000 });
});

test('a numeric field of interest is the outcome of the signature, and no forest takes its numbers for groups', async ({ page }) => {
  await open(page, people({ numeric: true }));
  await expect(page.getByText('The variable of interest is numeric. Classification needs two groups.')).toBeVisible();
  await expect(page.getByLabel('Prediction target')).toHaveValue('bmi');
  await expect(page.getByLabel('Prediction target').getByRole('option')).toHaveText(['age', 'bmi']);
  await expect(page.getByRole('heading', { name: /random forest/i })).toHaveCount(0);
  await expect(page.getByLabel('Algorithm', { exact: true }).getByRole('option')).toHaveText(['Log-ratio signature']);
  await page.getByRole('button', { name: 'More: How it works: Log-ratio signature' }).click();
  await expect(page.getByText(/to have a higher bmi/)).toBeVisible();
});

test('the metadata card looks at its own samples, and every set of fields counts as a try', async ({ page }) => {
  await open(page);
  await tab(page, 'Compare models');
  await page.getByRole('button', { name: 'Microbiome versus metadata' }).click();
  const card = page.getByRole('tabpanel', { name: 'Compare models' });
  const doubtful = card.getByRole('group', { name: 'May already contain the answer (target leakage)' });
  await expect(doubtful.getByRole('checkbox', { name: /^batch/ })).toBeVisible();
  await expect(card.getByText('It names the study or the batch.', { exact: false }).first()).toBeVisible();
  await card.getByRole('checkbox', { name: /^age/ }).check();
  await expect(card.getByText(/The groups are mixed up with batch/)).toBeVisible();
  for (const field of ['', 'bmi']) {
    if (field) await card.getByRole('checkbox', { name: new RegExp(`^${field}`) }).check();
    await card.getByRole('button', { name: 'Compare the three' }).click();
    await expect(card.getByRole('heading', { name: 'What changes' })).toBeVisible({ timeout: 60_000 });
  }
  await expect(page.getByText(/You have now evaluated 2 different choices of settings/)).toBeVisible();
});

test('only samples in the wrong group are called far from the truth', async ({ page }) => {
  for (const clear of [false, true]) {
    await open(page, people({ clear }));
    await tab(page, 'Compare models');
    await page.getByRole('button', { name: 'Compare selected models' }).click();
    await expect(page.getByRole('heading', { name: 'Performance of each model' })).toBeVisible({ timeout: 60_000 });
    await unfold(page, 'One model in detail');
    await expect(page.getByRole('heading', { name: 'Furthest from the truth' })).toBeVisible({ timeout: 60_000 });
    await page.getByRole('tabpanel', { name: 'Compare models' }).getByLabel('Model', { exact: true }).selectOption('forest');
    const wrong = await page.locator('.ml-wrong li').allTextContents();
    for (const text of wrong) { const [, group, p] = /(Case|Control), probability of Case (\d\.\d+)/.exec(text)!; expect(group === 'Case' ? +p <= 0.5 : +p >= 0.5, text).toBe(true); }
    if (clear) { expect(wrong).toEqual([]); await expect(page.getByText('No sample was put in the wrong group in most repeats.')).toBeVisible(); } else expect(wrong.length).toBeGreaterThan(0);
  }
});

test('the mark of a pooled effect that depends on one study stands only at taxa that are significant', async ({ page }) => {
  await page.goto('/#meta');
  await page.getByRole('button', { name: 'Try an example' }).click();
  const figure = page.getByRole('img', { name: 'Pooled effects' });
  await expect(figure).toBeVisible({ timeout: 60_000 });
  const marked = figure.locator('text').filter({ hasText: / †$/ }), bold = figure.locator('text[font-weight="700"]');
  expect(await marked.evaluateAll((all) => all.every((t) => t.getAttribute('font-weight') === '700'))).toBe(true);
  expect(await bold.count()).toBeGreaterThan(0);
  await unfold(page, 'Every pooled taxon');
  const rows = page.locator('table').filter({ has: page.getByRole('columnheader', { name: 'Holds without any one study' }) }).locator('tbody tr');
  const seen = await rows.evaluateAll((all) => all.map((r) => [(r.children[5] as HTMLElement).style.fontWeight, r.lastElementChild!.textContent!]));
  expect(seen.filter(([weight]) => weight !== '700').length).toBeGreaterThan(0);
  for (const [weight, word] of seen) expect(word).toMatch(weight === '700' ? /^(yes|no|not assessed)$/ : /^(not significant|not assessed)$/);
});
