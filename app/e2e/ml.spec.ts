// "Compare models" and "Candidate biomarkers" with a made-up study: Marker and Helper are higher in Case, so every model finds them; age says
// nothing, `diagnosis` repeats the group, and cohort C has no age.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { confirmStudy, expect, expectNoSidewaysScroll, openSession, test, runRobustness, unfold } from './helpers';

function study(n = 30) {
  const taxa = ['Marker', 'Helper', 'Rare', ...Array.from({ length: 9 }, (_, i) => `Genus${i + 1}`)], samples: string[] = [], metadata: Record<string, Record<string, string>> = {}, columns: number[][] = [];
  let seed = 11;
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 2 * n; i++) {
    const id = `S${i + 1}`, ill = i >= n, cohort = 'ABC'[i % 3];
    samples.push(id);
    metadata[id] = { group: ill ? 'Case' : 'Control', cohort, age: cohort === 'C' ? '' : String(40 + Math.floor(random() * 30)), diagnosis: ill ? 'yes' : 'no' };
    columns.push(taxa.map((t) => (t === 'Rare' ? (i === 3 ? 90 : 0) : Math.round((t === 'Marker' ? (ill ? 900 : 250) : t === 'Helper' ? (ill ? 500 : 250) : 400) * (0.3 + 1.4 * random())))));
  }
  return { madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab: 'ml',
    dataset: { name: 'One study', samples, features: taxa, counts: taxa.map((_, t) => columns.map((c) => c[t])), isRelative: false, taxonomy: {}, metaFields: ['group', 'cohort', 'age', 'diagnosis'], metadata },
    settings: { groupField: 'group', groupA: 'Control', groupB: 'Case', rank: 'Genus', minDepth: 0, minPrevalence: 0 } };
}
const panelOf = (page: Page) => page.getByRole('tabpanel', { name: 'Compare models' });
const settings = (page: Page) => panelOf(page).locator('summary', { hasText: 'Advanced settings' });
async function open(page: Page, tab = 'Compare models') {
  await page.goto('/');
  await openSession(page, study());
  await page.getByRole('tab', { name: 'Compare models' }).click();
  await settings(page).click();
  await panelOf(page).getByLabel('Repeats', { exact: true }).selectOption('1');
  await settings(page).click();
  await panelOf(page).getByRole('checkbox', { name: /^Ridge/ }).uncheck();
  if (tab !== 'Compare models') await page.getByRole('tab', { name: tab }).click();
}
async function run(page: Page) {
  await page.getByRole('button', { name: 'Compare selected models' }).click();
  await expect(page.getByRole('heading', { name: /models compared on the same 60 samples|important for all|is important for all/ })).toBeVisible({ timeout: 60_000 });
}
const saved = async (page: Page, name: string) => { const wait = page.waitForEvent('download'); await page.getByRole('button', { name, exact: true }).click(); return readFileSync((await (await wait).path())!, 'utf8'); };

test('models are compared on the same samples, and no winner is named without a clear difference', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'More: How the models are compared' }).click();
  await expect(page.getByRole('dialog').getByText(/5-fold cross-validation\. Every model gets the same samples/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText(/^3 models, 5 folds, 1 repeat, about 1,515 fits: /)).toBeVisible(); // 5 splits × (30 penalties × 5 inner folds + 1) × 2 models, and the forest once per split
  await run(page);
  const plot = page.getByRole('group', { name: 'AUROC of 3 models' });
  await expect(plot.getByRole('button')).toHaveCount(3);
  const aside = page.locator('aside').filter({ hasText: 'Report every model you compared' });
  await expect(aside).toContainText(/includes 0|leaves out 0|do not tell it apart/);
  await aside.getByRole('button', { name: 'How far to trust these values' }).click();
  await expect(page.getByRole('dialog')).toContainText('Reporting only the best row is too favourable');
  await page.keyboard.press('Escape');
  // another measure only draws again
  await page.getByLabel('Main measure').selectOption('brier');
  await expect(page.getByRole('group', { name: 'Brier score of 3 models' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run again' })).toBeVisible();
  // the table of a model that is chosen in the plot
  await page.getByRole('group', { name: 'Brier score of 3 models' }).getByRole('button', { name: /^Random forest/ }).press('Enter');
  await expect(panelOf(page).getByLabel('Model', { exact: true })).toHaveValue('forest');
  await expect(page.getByText(/^Probabilities by Platt scaling, fitted on training samples/)).toBeVisible();
  // a choice that changes the result takes the old one away and says so; the choice before finds it again
  await settings(page).click();
  await panelOf(page).getByLabel('Class weights').selectOption('balanced');
  await expect(page.getByText(/The choices above changed since the last run/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Performance of each model' })).toHaveCount(0);
  await panelOf(page).getByLabel('Class weights').selectOption('none');
  await expect(page.getByRole('heading', { name: 'Performance of each model' })).toBeVisible();
});

test('the folds, the settings and the scripts can be saved', async ({ page }) => {
  await open(page);
  await run(page);
  await unfold(page, 'Files and text for your paper');
  const folds = await saved(page, 'Folds, with every sample (TSV)'), rows = folds.split('\n').filter((l) => l && !l.startsWith('#'));
  expect(folds).toContain('Case (30 samples) against Control (30 samples)');
  for (const s of ['S1', 'S60']) expect(rows.filter((r) => r.split('\t').includes(s)).length, `rows of ${s}`).toBe(1); // tested once in the one repeat
  const record = JSON.parse(await saved(page, 'All settings (JSON)'));
  expect(JSON.stringify(record)).toContain('MADAME');
  expect(JSON.stringify(record)).toContain('inner');
  const wait = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Scripts and tables (ZIP)' }).click();
  expect((await wait).suggestedFilename()).toBe('ml_scripts.zip');
  await expect(page.getByText(/close to these, not identical/)).toBeVisible();
});

test('the metadata are chosen by hand, and a field that gives the group away says why', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Microbiome versus metadata' }).click();
  const card = panelOf(page);
  await expect(card.getByRole('heading', { name: 'Does the microbiome add predictive information?' })).toBeVisible();
  await expect(card.getByRole('group', { name: 'Algorithms' })).toHaveCount(0); // only the controls of this question
  await expect(card.getByText('Choose at least one metadata field.')).toBeVisible();
  await expect(card.getByText('Tick one only if it is known before Case is.')).toBeVisible();
  await expect(card.locator('.ml-doubt', { hasText: 'diagnosis' })).toContainText(/separates Case from Control almost perfectly/);
  await card.getByLabel(/^age/).check();
  await expect(card.getByText('40 of 60 with a value for every field')).toBeVisible();
  await expect(card.getByText(/^20 samples are left out of all three models/)).toBeVisible();
  await expect(card.getByText(/^C loses every sample: age is not recorded there/)).toBeVisible();
  // the time is measured with real fits, not taken from a formula: 3 models × 5 training sets × (30 penalties × 5 inner folds + 1)
  await expect(card.getByText(/^3 models, 5 folds, 1 repeat, about 2,265 fits: (less than a minute|up to \d+ minutes) on this computer$/)).toBeVisible();
  await card.getByRole('button', { name: 'Compare the three' }).click();
  await expect(card.getByText(/^The microbiome adds to the metadata: AUROC rises/)).toBeVisible({ timeout: 60_000 });
  await expect(card.getByRole('group', { name: 'AUROC of 3 models' })).toBeVisible();
  await card.getByLabel(/^cohort/).check();
  await expect(card.getByText(/^The microbiome adds/)).toHaveCount(0);
});

test('biomarkers: one rule in words, and a taxon is selected everywhere with the way to its evidence', async ({ page }) => {
  await open(page, 'Candidate biomarkers');
  await run(page);
  await page.getByRole('spinbutton', { name: 'Number of features' }).fill('2');
  await page.getByRole('spinbutton', { name: 'Number of features' }).press('Enter');
  await expect(page.getByText(/is among the 2 features with the best median rank over the 5 training sets/)).toBeVisible();
  await expect(page.getByText(/their agreement is not independent evidence/)).toBeVisible();
  await page.getByRole('group', { name: /^Ranks of/ }).getByRole('button', { name: /^Marker/ }).click();
  const panel = page.getByRole('region', { name: 'Marker' });
  await expect(panel.getByRole('row', { name: /^LASSO/ })).toContainText('important');
  await expect(page.getByText('1 taxon selected')).toBeVisible();
  // Rare is in one sample, so no model was offered it: it is in no ranking
  await unfold(page, 'Full ranking of the taxa');
  await expect(page.locator('main').getByRole('heading', { name: /ranking of the taxa/i })).toHaveCount(1); // the section and its table share one title
  await expect(page.locator('.ml-ranking')).toContainText('Marker');
  await expect(page.locator('.ml-ranking')).not.toContainText('Rare');
  await page.getByRole('button', { name: /^In all models/ }).click();
  await expect(page.getByText(/Saved as the list Important for all 3 models/)).toBeVisible();
  await page.getByLabel('Rule').selectOption('frequency');
  await expect(page.getByText(/is left out: it gives every taxon/)).toBeVisible();
  await panel.getByRole('button', { name: 'Its abundance' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Taxon explorer');
  // the run is still there on the way back
  await page.goto('/#ml');
  await page.getByRole('tab', { name: 'Candidate biomarkers' }).click();
  await expect(page.getByRole('heading', { name: 'Where each model ranks the taxa' })).toBeVisible();
});

test('a run can be stopped, and nothing is wider than a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.getByRole('button', { name: 'Compare selected models' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Compare selected models' })).toBeVisible();
  await run(page);
  await expectNoSidewaysScroll(page, 'Compare models');
  await page.getByRole('tab', { name: 'Candidate biomarkers' }).click();
  await expect(page.getByRole('heading', { name: 'Where each model ranks the taxa' })).toBeVisible();
  await expectNoSidewaysScroll(page, 'Candidate biomarkers');
});

test('the robustness page reads what the models said about a finding, and forgets it when the settings change', async ({ page }) => {
  await open(page);
  await page.goto('/#robustness');
  const detail = page.getByRole('region', { name: 'Evidence for Marker' }), part = detail.locator('.ev-models'), marker = page.locator('.ev-table').getByRole('button', { name: 'Marker', exact: true });
  await runRobustness(page);
  await marker.click();
  await expect(part).not.toHaveAttribute('open', '');
  await part.locator('summary').click();
  await expect(part.getByText(/^Not calculated for these data, settings and models/)).toHaveCount(2);
  await part.getByRole('button', { name: 'Prediction page' }).first().click();
  await page.getByRole('tab', { name: 'Compare models' }).click();
  await run(page);
  await page.getByRole('tab', { name: 'Cross-study validation' }).click();
  await confirmStudy(page, 'cohort');
  await page.getByRole('button', { name: 'Test across studies' }).click();
  await expect(page.getByRole('heading', { name: 'Each study predicted by all the others' })).toBeVisible({ timeout: 60_000 });
  await page.goto('/#robustness');
  await runRobustness(page); // the studies are known now, so the evidence takes them in
  await expect(detail).toBeVisible(); // the taxon looked at last is open
  const [models, studies] = [part.locator('.ev-parts > div').nth(0), part.locator('.ev-parts > div').nth(1)];
  await expect(models.getByRole('row', { name: /^LASSO/ })).toContainText('5 of 5'); // it stayed open
  await expect(models.getByRole('row', { name: /^LASSO/ })).toContainText('Case');
  await expect(models.getByRole('row', { name: /^LASSO/ })).toContainText('supports');
  await expect(studies.getByRole('row', { name: /^LASSO/ })).toContainText('3 of 3');
  await expect(part).toContainText('this is not independent evidence');
  await expect(part).not.toContainText(/score/i);
  // the same results in short for all findings, and one click away from the taxon on the page of the results
  const short = page.locator('main .card').filter({ has: page.getByRole('heading', { name: 'Predictive evidence' }) });
  await expect(short.getByRole('row', { name: /^LASSO/ }).getByRole('cell')).toHaveText([/^LASSO/, /^[1-9] of \d+$/, /^[1-9] of \d+$/]);
  await page.goto('/#differential');
  await page.locator('.da-side').getByRole('button', { name: 'Marker', exact: true }).click();
  await page.getByRole('region', { name: 'Selected taxon' }).getByRole('button', { name: 'Predictive evidence' }).click();
  await expect(models.getByRole('row', { name: /^LASSO/ })).toBeVisible();
  // another choice for the models has no result yet, so the old one is not shown
  await page.goto('/#ml');
  await page.getByRole('tab', { name: 'Compare models' }).click();
  await panelOf(page).getByRole('checkbox', { name: /^Ridge/ }).check();
  await page.goto('/#robustness');
  await expect(models).toContainText('Not calculated');
  await expect(studies.getByRole('row', { name: /^LASSO/ })).toBeVisible();
});
