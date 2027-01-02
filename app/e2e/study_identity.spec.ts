// What identifies a study is said once and holds on every page; nothing is called a study because it splits the data.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { asDownload, confirmStudy, expect, expectNoSidewaysScroll, openSession, robustnessSettings, session, sessionEntry, test, unfold } from './helpers';

const NEEDS = 'Independent study information is required for cross-study validation. Select a study identifier or load additional studies.';
const which = (page: Page) => page.getByLabel('What identifies the study?').filter({ visible: true }), what = (page: Page) => page.getByLabel('What is it?').filter({ visible: true }), needs = (page: Page) => page.getByText(NEEDS, { exact: true }).filter({ visible: true }); // the tabs stay mounted
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();

/** Three cohorts of 24 samples, and sex in all of them. */
function cohorts() {
  let seed = 11; const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const samples = Array.from({ length: 72 }, (_, i) => `s${i}`), taxa = ['Marker', ...Array.from({ length: 9 }, (_, i) => `Genus${i + 1}`)], ill = (i: number) => i % 2 === 1;
  const s = session('ml', { samples, group: samples.map((_, i) => (ill(i) ? 'Case' : 'Control')), taxa, counts: taxa.map((t) => samples.map((_, i) => Math.round((t === 'Marker' && ill(i) ? 900 : 300) * (0.5 + random())))) });
  s.dataset.metaFields = ['group', 'sex', 'cohort'];
  samples.forEach((id, i) => Object.assign(s.dataset.metadata[id], { sex: i % 4 < 2 ? 'f' : 'm', cohort: ['North', 'South', 'West'][Math.floor(i / 24)] }));
  return s;
}

test('the simulated IBD example offers no study; sex can be used, and is called a subgroup', async ({ page }) => {
  await page.goto('/#check'); // the example is open until other data are loaded
  await page.goto('/#ml');
  await tab(page, 'Cross-study validation');
  await expect(needs(page)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Test across/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Load additional studies' })).toBeVisible();
  await tab(page, 'Compare models');
  await page.getByRole('combobox', { name: 'Validation' }).selectOption({ label: 'Leave one study out' });
  await expect(needs(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Compare selected models' })).toBeDisabled();
  await page.getByRole('button', { name: 'Microbiome versus metadata' }).click();
  await expect(needs(page)).toBeVisible();
  const add = page.locator('main .card').filter({ has: page.getByRole('heading', { name: 'Does the microbiome add predictive information?' }) });
  await expect(add.getByLabel(/^sex/)).toBeVisible();
  await expect(add.locator('label', { hasText: /^sex/ })).not.toContainText('study');
  await page.goto('/#robustness');
  await robustnessSettings(page);
  await expect(needs(page)).toBeVisible();
  await which(page).selectOption('sex');
  await expect(what(page)).toHaveValue('subgroup');
  await page.goto('/#ml');
  await tab(page, 'Cross-study validation');
  await expect(page.getByRole('heading', { name: 'Subgroup validation' })).toBeVisible();
  await expect(page.getByText('Subgroups are parts of the same samples, not independent studies.').filter({ visible: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Test across subgroups' })).toBeEnabled();
});

test('a cohort is suggested and runs after one click; another definition takes the result away on every page', async ({ page }) => {
  await page.goto('/');
  await openSession(page, cohorts());
  await tab(page, 'Cross-study validation');
  await expect(page.getByText('The field cohort is named like a study.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Test across studies' })).toHaveCount(0);
  await confirmStudy(page, 'cohort');
  await page.getByRole('checkbox', { name: 'Within each study' }).uncheck();
  await page.getByRole('button', { name: 'Test across studies' }).click();
  await expect(page.getByRole('heading', { name: 'AUROC across studies' })).toBeVisible({ timeout: 60_000 });
  // the same values as domains: the old result is gone at once, and nothing is called a study in the new one
  await what(page).selectOption('domain');
  await expect(page.getByRole('heading', { name: 'AUROC across studies' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Cross-domain validation' })).toBeVisible();
  await page.getByRole('button', { name: 'Test across domains' }).click();
  await expect(page.getByRole('heading', { name: 'AUROC across domains' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Each domain predicted by all the others' })).toBeVisible();
  // the other pages know it
  await tab(page, 'Compare models');
  await page.getByRole('combobox', { name: 'Validation' }).selectOption({ label: 'Leave one domain out' });
  await expect(which(page)).toHaveValue('cohort');
  await page.goto('/#robustness');
  await robustnessSettings(page);
  await expect(which(page)).toHaveValue('cohort'); await expect(what(page)).toHaveValue('domain');
  // changed here, so the models of the other page do not count any more
  await which(page).selectOption('sex');
  await page.goto('/#ml');
  await tab(page, 'Cross-study validation');
  await expect(page.getByRole('heading', { name: 'Subgroup validation' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^AUROC across/ })).toHaveCount(0);
  await page.goto('/#meta');
  await page.getByRole('button', { name: 'Split the current data by sex' }).click();
  await expect(page.getByRole('heading', { name: 'Analysis across subgroups: which taxa differ?' })).toBeVisible();
  // the file says it too
  await unfold(page, 'Every pooled taxon');
  const saved = page.waitForEvent('download');
  await page.locator('main .card').filter({ has: page.getByRole('heading', { name: 'Every pooled taxon' }) }).getByRole('button', { name: 'TSV', exact: true }).click();
  const lines = readFileSync(await (await saved).path(), 'utf8').split('\n');
  expect(lines[1]).toBe('# split kind: subgroup');
  expect(lines[3]).toMatch(/^taxon\tnames_matched\tk\t/);
});

test('two filters of one table, added one after the other, are no independent studies', async ({ page }) => {
  await page.goto('/');
  for (const sex of ['f', 'm']) {
    const s = cohorts();
    await openSession(page, { ...s, tab: 'meta', settings: { ...s.settings, filters: [{ field: 'sex', kind: 'in', values: [sex] }] } });
    await page.getByRole('button', { name: 'Add the current dataset' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Analysis across subgroups: which taxa differ?' })).toBeVisible();
  // a field that only contains the word "study" is not offered as the batch either
  const s = cohorts(); s.dataset.metaFields = ['group', 'study_condition', 'sex']; for (const m of Object.values(s.dataset.metadata)) Object.assign(m, { study_condition: m.group });
  await openSession(page, { ...s, tab: 'batch' });
  await expect(page.getByLabel('Batch', { exact: true })).toHaveValue('');
});

test('the five cohorts of colorectal cancer are known from their source', async ({ page }) => {
  await page.goto('/#data/real');
  await page.getByRole('button', { name: 'Load this study: Colorectal cancer, 5 cohorts' }).click();
  await expect(page).toHaveURL(/#check$/);
  await page.goto('/#ml');
  await tab(page, 'Cross-study validation');
  await expect(which(page)).toHaveValue('study'); await expect(what(page)).toHaveValue('study');
  await expect(page.getByRole('button', { name: 'Test across studies' })).toBeEnabled();
  await page.goto('/#meta');
  await expect(page.getByRole('button', { name: 'Split the current data by study' })).toBeVisible();
});

test('a choice of an older session counts as the user\'s, with the kind of its name', async ({ page }) => {
  await page.goto('/');
  await openSession(page, { ...cohorts(), version: 2, made: { version: 'x', revision: 'x' }, kept: { 'evidence choices': { source: 'cohort' } } });
  await tab(page, 'Cross-study validation');
  await expect(which(page)).toHaveValue('cohort'); await expect(what(page)).toHaveValue('study');
  await expect(page.getByRole('button', { name: 'Test across studies' })).toBeEnabled();
});

test('the choice is saved with the session, also a kind other than that of the name', async ({ page, context }) => {
  await asDownload(context);
  await page.goto('/');
  await openSession(page, cohorts());
  await tab(page, 'Cross-study validation');
  await confirmStudy(page, 'cohort');
  await what(page).selectOption('domain');
  const saved = page.waitForEvent('download');
  await sessionEntry(page, /^Save session/);
  const file = JSON.parse(readFileSync(await (await saved).path(), 'utf8'));
  expect(file.kept['study identity']).toEqual({ field: 'cohort', kind: 'domain' });
  await page.goto('/#home'); await page.reload();
  await openSession(page, file);
  await page.goto('/#ml');
  await tab(page, 'Cross-study validation');
  await expect(which(page)).toHaveValue('cohort'); await expect(what(page)).toHaveValue('domain');
});

test('the control fits narrow and wide screens', async ({ page }) => {
  await page.goto('/');
  await openSession(page, cohorts());
  await tab(page, 'Cross-study validation');
  for (const width of [320, 390, 768, 1440]) { await page.setViewportSize({ width, height: 844 }); await expectNoSidewaysScroll(page, `suggestion at ${width} px`); }
  await confirmStudy(page, 'cohort');
  for (const width of [320, 390, 768, 1440]) { await page.setViewportSize({ width, height: 844 }); await expectNoSidewaysScroll(page, `choice at ${width} px`); }
});
