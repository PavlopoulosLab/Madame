// The parameters of the models: automatic without a click, fixed or searched by hand, wrong values stop the start, and every file says
// what was done. Marker and Helper are higher in Case; three cohorts look alike.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { confirmStudy, expect, expectNoSidewaysScroll, openSession, test, unfold } from './helpers';

function study(n = 30) {
  const taxa = ['Marker', 'Helper', ...Array.from({ length: 10 }, (_, i) => `Genus${i + 1}`)], samples: string[] = [], metadata: Record<string, Record<string, string>> = {}, columns: number[][] = [];
  let seed = 5;
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 2 * n; i++) {
    const id = `S${i + 1}`, ill = i >= n;
    samples.push(id); metadata[id] = { group: ill ? 'Case' : 'Control', cohort: 'ABC'[i % 3], age: String(40 + Math.floor(random() * 30)) };
    columns.push(taxa.map((t) => Math.round((t === 'Marker' ? (ill ? 800 : 300) : t === 'Helper' ? (ill ? 500 : 300) : 400) * (0.3 + 1.4 * random()))));
  }
  return { madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab: 'ml',
    dataset: { name: 'One study', samples, features: taxa, counts: taxa.map((_, t) => columns.map((c) => c[t])), isRelative: false, taxonomy: {}, metaFields: ['group', 'cohort', 'age'], metadata },
    settings: { groupField: 'group', groupA: 'Control', groupB: 'Case', rank: 'Genus', minDepth: 0, minPrevalence: 0 } };
}
const tab = (page: Page, name = 'Compare models') => page.getByRole('tabpanel', { name, exact: true });
async function open(page: Page, name = 'Compare models') {
  await page.goto('/');
  await openSession(page, study());
  await page.getByRole('tab', { name }).click();
}
/** only these models, one repeat */
async function only(page: Page, ...models: string[]) {
  const box = tab(page).getByRole('group', { name: 'Algorithms', exact: true });
  for (const c of await box.getByRole('checkbox').all()) await c.setChecked(false);
  for (const m of models) await box.getByRole('checkbox', { name: new RegExp(`^${m}`) }).check();
  const settings = tab(page).locator('summary', { hasText: 'Advanced settings' });
  await settings.click(); await tab(page).getByLabel('Repeats', { exact: true }).selectOption('1'); // stays open: the parameters stand in it
}
const field = (page: Page, model: string, label: string, where = 'Compare models') => tab(page, where).getByRole('group', { name: `Parameters of ${model}` }).getByRole('group', { name: label, exact: true });
const line = (page: Page, model: string, where = 'Compare models') => tab(page, where).getByRole('button', { name: new RegExp(`^Parameters of ${model}`) }).first();
async function run(page: Page) { await page.getByRole('button', { name: /^(Compare selected models|Run again)$/ }).first().click(); await expect(page.getByRole('heading', { name: 'Performance of each model' })).toBeVisible({ timeout: 60_000 }); }
const saved = async (page: Page, name: string) => { const wait = page.waitForEvent('download'); await page.getByRole('button', { name, exact: true }).click(); return readFileSync((await (await wait).path())!, 'utf8'); };

test('automatic, fixed and searched values: the number of fits follows, and the result and its files say what was done', async ({ page }) => {
  await open(page);
  await only(page, 'Ridge', 'Random forest', 'Linear SVM');
  await expect(line(page, 'Ridge')).toHaveText(/automatic/);
  await expect(page.getByText(/about 990 fits/)).toBeVisible(); // 5 splits × (30 × 5 + 1, and 1, and 9 × 5 + 1)
  await run(page);
  await unfold(page, 'Every measure and the chosen parameters'); await unfold(page, 'Files and text for your paper'); // both stay open
  await expect(page.locator('main').getByRole('heading', { name: /^Every measure/ })).toHaveCount(1);
  const before = await page.locator('.ml-table tbody').innerText();
  await expect(page.getByText(/You have now evaluated/)).toHaveCount(0);

  await line(page, 'Ridge').click();
  await field(page, 'Ridge', 'Penalty (lambda)').getByRole('button', { name: 'Fixed' }).click();
  await field(page, 'Ridge', 'Penalty (lambda)').getByRole('textbox').fill('0,5'); // the decimal comma of many countries
  await expect(field(page, 'Ridge', 'Penalty (lambda)')).toContainText('Uses 0.5 everywhere, no search.');
  await expect(field(page, 'Ridge', 'Number of penalties')).toContainText('Not used while');
  await line(page, 'Linear SVM').click();
  await field(page, 'Linear SVM', 'Cost (C)').getByRole('button', { name: 'Search' }).click();
  await field(page, 'Linear SVM', 'Cost (C)').getByRole('textbox').fill('0.01, 0.1, 0.03');
  await expect(field(page, 'Linear SVM', 'Cost (C)')).toContainText('Searches 0.01, 0.03 and 0.1.');
  await expect(line(page, 'Linear SVM')).toHaveText(/C from 3 values/);
  await expect(page.getByText(/about 115 fits/)).toBeVisible(); // 5 × (6 + 1 + 16)
  await expect(page.getByRole('heading', { name: 'Performance of each model' })).toHaveCount(0); // the old result does not fit any more
  await run(page);
  await expect(page.getByText(/You have now evaluated 2 different choices of settings on these samples/)).toBeVisible();
  const chosen = page.locator('.card').filter({ has: page.locator('.ml-table') }).locator('.ml-chosen-values');
  await expect(chosen.getByRole('row', { name: /Penalty \(lambda\)/ })).toContainText('0.5 not searched');
  await expect(chosen.getByRole('row', { name: /Cost \(C\)/ })).toContainText(/in \d of 5/);

  const record = JSON.parse(await saved(page, 'All settings (JSON)')), of = (id: string) => record.models.find((m: { id: string }) => m.id === id);
  expect(of('ridge').parameters.lambda).toEqual({ fixed: 0.5 }); expect(of('svm_linear').parameters.C).toEqual({ searched: [0.01, 0.03, 0.1] }); expect(of('forest').parameters.trees).toBe('automatic');
  expect(of('ridge').chosen.map((c: { lambda: number }) => c.lambda)).toEqual([0.5, 0.5, 0.5, 0.5, 0.5]);
  expect(record.choicesOfParametersEvaluatedOnTheseSamples).toBe(2);
  const settings = await saved(page, 'Chosen settings (TSV)');
  expect(settings).toContain('0.01, 0.03, 0.1'); expect(settings).toContain('a penalty of 0.5');
  const wait = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Scripts and tables (ZIP)' }).click();
  const files = unzipSync(readFileSync((await (await wait).path())!));
  for (const f of ['compare_models.R', 'compare_models.py']) expect(strFromU8(files[f]), f).toMatch(/a penalty of 0\.5[^]*C of 0\.01, 0\.03 or 0\.1/);
  await page.getByRole('button', { name: 'Text for your paper', exact: true }).click();
  await expect(page.getByText(/Ridge: 1 setting, no search: a penalty of 0\.5\..*2 different choices of settings were evaluated/)).toBeVisible();
  await page.keyboard.press('Escape');

  // back to automatic: the first result, without training again
  for (const m of ['Ridge', 'Linear SVM']) await tab(page).getByRole('group', { name: `Parameters of ${m}` }).getByRole('button', { name: 'All back to automatic' }).click();
  await expect(page.getByRole('heading', { name: 'Performance of each model' })).toBeVisible();
  await expect(page.locator('.ml-table')).toBeVisible();
  expect(await page.locator('.ml-table tbody').innerText()).toBe(before);
});

test('a wrong value is named at once and stops the start on both tabs, unless its model is not chosen', async ({ page }) => {
  await open(page);
  await only(page, 'Ridge', 'Gradient boosting');
  await line(page, 'Gradient boosting').click();
  const depth = field(page, 'Gradient boosting', 'Levels of splits'), start = page.getByRole('button', { name: 'Compare selected models' });
  await depth.getByRole('button', { name: 'Search' }).click();
  for (const [text, says] of [['2, two', /“two” is not a number/], ['1, 99', /99 is outside the range from 1 to 8/], ['1.5', /1\.5 is not a whole number/], ['', /Enter at least one number/]] as const) {
    await depth.getByRole('textbox').fill(text);
    await expect(depth).toContainText(says); await expect(depth.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true'); await expect(start).toBeDisabled();
  }
  await expect(page.getByText(/^Gradient boosting\. Levels of splits: enter at least one number/)).toBeVisible();
  await page.getByRole('tab', { name: 'Candidate biomarkers' }).click();
  await expect(page.getByText(/Correct it in Compare models/)).toBeVisible();
  await page.getByRole('tab', { name: 'Compare models' }).click();
  await tab(page).getByRole('checkbox', { name: /^Gradient boosting/ }).uncheck();
  await expect(start).toBeEnabled();
  // the text is still there when the model comes back; long lists are counted
  await tab(page).getByRole('checkbox', { name: /^Gradient boosting/ }).check();
  await depth.getByRole('textbox').fill('1, 2, 3, 4');
  const panel = tab(page).getByRole('group', { name: 'Parameters of Gradient boosting' });
  await expect(panel).toContainText(/40 settings will be compared.*more than the usual 30/);
  for (const p of ['Learning rate', 'L2 penalty']) await field(page, 'Gradient boosting', p).getByRole('button', { name: 'Search' }).click();
  await expect(panel).toContainText(/These lists give 360 combinations\. At most 200/); await expect(start).toBeDisabled();
});

test('settings that all models share change the run and are written down', async ({ page }) => {
  await open(page);
  await only(page, 'Ridge', 'Random forest');
  await tab(page).getByLabel('Best means').selectOption('ap');
  await tab(page).getByLabel('Platt scaling').selectOption('platt');
  await tab(page).getByLabel('Positive from a probability of').selectOption('own');
  for (const [label, value] of [['Probability', '0.3'], ['Inner folds', '3'], ['At most (0: all taxa)', '4'], ['Draws for the intervals', '300']]) { const f = tab(page).getByRole('spinbutton', { name: label, exact: true }); await f.fill(value); await f.press('Enter'); }
  await expect(page.getByText(/about 460 fits/)).toBeVisible(); // 5 × (30 × 3 + 1 + 1)
  await run(page);
  await unfold(page, 'Files and text for your paper'); await unfold(page, 'One model in detail');
  const record = JSON.parse(await saved(page, 'All settings (JSON)'));
  expect([record.threshold, record.calibration, record.settingsChosenBy, record.preparation.top, record.intervals.resamples, record.splits[0][0].inner.length]).toEqual([0.3, 'platt', 'average precision of the inner folds', 4, 300, 3]);
  await expect(page.getByText(/Called Case from a probability of 0\.3/)).toBeVisible();
  await expect(page.getByText(/^Taking the model with the best inner average precision/)).toBeVisible();
});

test('the keyboard reaches every choice, and the metadata question uses the same parameters', async ({ page, browserName }) => {
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'; // Safari: Tab stops at buttons only with Option
  await open(page);
  await only(page, 'LASSO');
  await line(page, 'LASSO').focus(); await page.keyboard.press('Enter');
  await expect(line(page, 'LASSO')).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press(tab); // the explanation of the first parameter
  await page.keyboard.press(tab); await page.keyboard.press(tab); await expect(field(page, 'LASSO', 'Penalty (lambda)').getByRole('button', { name: 'Search' })).toBeFocused();
  await page.keyboard.press(tab); await page.keyboard.press('Space');
  await page.keyboard.press(tab); await expect(field(page, 'LASSO', 'Penalty (lambda)').getByRole('textbox')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type('0.05');
  await page.getByRole('button', { name: 'Microbiome versus metadata' }).click();
  const card = page.getByRole('tabpanel', { name: 'Compare models' }); // its settings stay open
  await card.getByLabel(/^age/).check();
  await expect(card.getByRole('button', { name: /^Parameters of LASSO/ })).toHaveText(/lambda 0\.05/);
  await card.getByRole('button', { name: 'Compare the three' }).click();
  await expect(card.getByRole('heading', { name: 'What changes' })).toBeVisible({ timeout: 60_000 });
  await card.locator('summary', { hasText: 'What training chose for the three' }).click();
  await expect(card.locator('.ml-chosen-values').getByText('0.05').first()).toBeVisible();
});

test('across studies: the same fields, their own choices, and the record of the run', async ({ page }) => {
  await open(page, 'Cross-study validation');
  const where = 'Cross-study validation', cross = tab(page, where);
  await confirmStudy(page, 'cohort');
  await cross.getByRole('checkbox', { name: 'From one study to another' }).uncheck(); await cross.getByRole('checkbox', { name: 'Within each study' }).uncheck();
  await cross.locator('summary', { hasText: 'Advanced settings' }).click();
  await line(page, 'Random forest', where).click();
  await field(page, 'Random forest', 'Number of trees', where).getByRole('button', { name: 'Fixed' }).click();
  await field(page, 'Random forest', 'Number of trees', where).getByRole('textbox').fill('5');
  await expect(cross.getByRole('button', { name: 'Test across studies' })).toBeDisabled();
  await field(page, 'Random forest', 'Number of trees', where).getByRole('textbox').fill('60');
  await cross.getByRole('button', { name: 'Test across studies' }).click();
  await expect(page.getByRole('heading', { name: 'AUROC across studies' })).toBeVisible({ timeout: 60_000 });
  await unfold(page, 'Trained on all other studies, tested on A');
  await cross.locator('summary', { hasText: 'What training chose' }).click();
  await expect(cross.getByRole('row', { name: /Number of trees/ })).toContainText('60 not searched');
  const wait = page.waitForEvent('download');
  await cross.getByRole('button', { name: 'Settings', exact: true }).click();
  const record = JSON.parse(readFileSync((await (await wait).path())!, 'utf8'));
  expect(record.options.params).toEqual({ forest: { trees: [60] } }); expect(record.options.cut).toBeUndefined(); expect(record.options).toMatchObject({ unit: 'study', splitBy: 'cohort' }); expect(record.parameters.find((m: { model: string }) => m.model === 'forest').search).toContain('60 trees');
  await page.getByRole('tab', { name: 'Compare models' }).click();
  await tab(page).locator('summary', { hasText: 'Advanced settings' }).click();
  await expect(line(page, 'Random forest')).toHaveText(/automatic/);
});

test('the older classifier mixes LASSO and ridge freely, and the forest for several groups takes its parameters', async ({ page }) => {
  await open(page, 'Classification');
  const own = page.getByRole('tabpanel', { name: 'Classification' });
  await own.locator('summary', { hasText: 'Advanced settings' }).click();
  await expect(own.getByRole('spinbutton', { name: 'Mix (alpha)' })).toHaveCount(0);
  await own.getByLabel('Algorithm', { exact: true }).selectOption('enet');
  await expect(own.getByRole('spinbutton', { name: 'Mix (alpha)' })).toHaveValue('0.5');
  await own.getByRole('spinbutton', { name: 'Mix (alpha)' }).fill('0.2'); await own.getByRole('spinbutton', { name: 'Mix (alpha)' }).press('Enter');
  await own.getByLabel('Repeats').selectOption('1');
  await own.getByRole('button', { name: 'Train and evaluate' }).click();
  await own.getByRole('button', { name: 'Text for your paper' }).click({ timeout: 60_000 });
  await expect(page.getByRole('dialog').getByText(/Elastic net \(α = 0\.2\) logistic regression/)).toBeVisible();
  await page.keyboard.press('Escape');
  await own.getByLabel('Algorithm', { exact: true }).selectOption('forest');
  const forest = own, go = forest.getByRole('button', { name: /^(Train and evaluate|Run again)$/ });
  await go.click();
  await expect(forest.getByText(/\(500 trees, 3 taxa tried per split\)/)).toBeVisible({ timeout: 60_000 });
  const tries = forest.getByRole('group', { name: 'Taxa tried per split', exact: true });
  await expect(tries.getByRole('button', { name: 'Search' })).toHaveCount(0); // its error comes from the same samples, so nothing may be searched there
  await tries.getByRole('button', { name: 'Fixed' }).click(); await tries.getByRole('textbox').fill('7');
  await expect(forest.getByText(/The choices above changed since the last run/)).toBeVisible(); // nothing trains by itself
  await go.click();
  await expect(forest.getByText(/\(500 trees, 7 taxa tried per split\)/)).toBeVisible({ timeout: 60_000 });
});

test('the open fields fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open(page);
  await tab(page).locator('summary', { hasText: 'Advanced settings' }).click();
  for (const m of ['Elastic net', 'Random forest']) await line(page, m).click();
  await field(page, 'Elastic net', 'Mix of LASSO and ridge (alpha)').getByRole('button', { name: 'Search' }).click();
  await expectNoSidewaysScroll(page, 'parameters');
});
