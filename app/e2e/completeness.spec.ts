// "How many samples can be analysed?" on the check page: a preview that follows the chosen fields, and the same count in Settings.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { checkValue, expect, expectNoSidewaysScroll, openSession, session, study, test } from './helpers';

const card = (page: Page) => page.locator('main .card').filter({ has: page.getByRole('heading', { name: 'How many samples can be analysed?' }) });
const field = (page: Page, name: string) => card(page).getByRole('group', { name: 'Adjust for' }).getByRole('button', { name: new RegExp(`^${name}`) });
const row = (page: Page, name: string) => card(page).locator('.avail-row').filter({ hasText: name });

/** The test cohort in two places; the age is not recorded in South, and the sex of S1 is not known. */
function cohort() {
  const s = session('check', study());
  s.dataset.metaFields = ['group', 'age', 'sex', 'centre'];
  s.dataset.samples.forEach((id, j) => Object.assign(s.dataset.metadata[id], { age: j % 8 < 5 ? String(40 + ((j * 7) % 13)) : 'NA', sex: j === 0 ? '' : j % 2 ? 'f' : 'm', centre: j % 8 < 5 ? 'North' : 'South' }));
  return s;
}

test('the five cohorts: the samples that are left, the studies that are lost, and the change of the model', async ({ page }) => {
  await page.goto('/#data/real');
  await page.getByRole('button', { name: 'Load this study: Colorectal cancer, 5 cohorts' }).click();
  await expect(page).toHaveURL(/#check$/, { timeout: 30_000 });
  const box = card(page), now = box.locator('.available');
  await expect(now).toContainText('551 of 551 samples can be used without other fields');
  await expect(box.locator('.loss-notes')).toHaveCount(0);
  await field(page, 'age').click();
  await field(page, 'gender').click();
  await expect(now).toContainText('368 of 551 samples can be used with age and gender');
  await expect(box.locator('.loss-notes')).toContainText(/Hannigan\w* and Yu\w* lose every sample: age and gender are not recorded there/);
  await expect(row(page, 'Hannigan')).toHaveAttribute('aria-label', /: 0 used, 55 missing metadata/);
  await field(page, 'BMI').click();
  await expect(now).toContainText('361 of 551');
  await expect(box).toContainText('This is a preview. Your comparison adjusts for nothing.');

  // the file has the same numbers, and says how they were counted
  const saved = page.waitForEvent('download');
  await box.getByRole('button', { name: 'TSV' }).first().click();
  const lines = readFileSync(await (await saved).path(), 'utf8').split('\n');
  expect(lines.some((l) => l.startsWith('# fields of the model: study_condition, age, gender, BMI'))).toBe(true);
  expect(lines.find((l) => l.startsWith('All samples'))!.split('\t').slice(1, 6)).toEqual(['551', '361', '190', '0', '0']);

  // the matrix and the overlap of the gaps
  await box.getByText('Which values are missing?').click();
  await expect(box.getByRole('img', { name: /Missing values: study_condition 0, age 183, gender 183, BMI 190/ })).toBeVisible();
  await box.getByText('Which fields are missing in the same samples?').click();
  await expect(box.getByRole('button', { name: 'all 3: age, gender and BMI: 183 samples' })).toBeVisible();

  await box.getByRole('button', { name: 'Use in the comparison' }).click();
  await expect(box.getByRole('button', { name: 'Use in the comparison' })).toHaveCount(0);
  await expect(now).toContainText('361 of 551');
  await page.goto('/#differential');
  await page.getByRole('button', { name: /Change the design formula/ }).click();
  await expect(page.getByText('361 of 551 samples have a value for every field of the model.')).toBeVisible();
});

test('the preview changes nothing until it is used, and works with the keyboard', async ({ page }) => {
  await page.goto('/#home');
  await openSession(page, cohort());
  await page.goto('/#check');
  const box = card(page), now = box.locator('.available');
  await expect(now).toContainText('17 of 17 samples');
  await expect(box.getByLabel('One row for each')).toHaveValue('group'); // a centre is not taken for a study
  await box.getByLabel('One row for each').selectOption('centre');
  await field(page, 'age').focus();
  await page.keyboard.press('Enter');
  await expect(field(page, 'age')).toHaveAttribute('aria-pressed', 'true');
  await expect(now).toContainText('11 of 17');
  await expect(box.locator('.loss-notes')).toContainText('South loses every sample: age is not recorded there');
  await field(page, 'sex').click();
  await expect(now).toContainText('10 of 17');
  await box.getByRole('button', { name: 'Percent' }).click();
  await expect(row(page, 'South')).toContainText('0%');
  await box.getByLabel('One row for each').selectOption('group');
  await expect(row(page, 'Control')).toHaveAttribute('aria-label', 'Control: 4 used, 4 missing metadata, 0 in another group, 0 left out by your filters');
  // one tab stop for the bars, the arrows move between them and show the numbers
  await box.locator('.avail-row').first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(box.locator('.avail-row').nth(1)).toBeFocused();
  await expect(page.locator('#tip')).toContainText('of 9 used');
  // another page and back: the preview is kept, and the results were not touched
  await page.goto('/#composition');
  await page.goto('/#check');
  await expect(now).toContainText('10 of 17');
  await box.getByRole('button', { name: 'Back to your settings' }).click();
  await expect(now).toContainText('17 of 17');
});

test('without two groups there is no such card, and every width fits in both themes', async ({ page }) => {
  await page.goto('/#home');
  const s = cohort();
  await openSession(page, { ...s, dataset: { ...s.dataset, metaFields: [], metadata: {} }, settings: { ...s.settings, groupField: '', groupA: '', groupB: '' } });
  await page.goto('/#check');
  await expect(checkValue(page, 'Input quality')).toBeVisible();
  await expect(card(page)).toHaveCount(0);

  await openSession(page, s);
  await page.goto('/#check');
  await field(page, 'age').click();
  await field(page, 'sex').click();
  await card(page).getByText('Which values are missing?').click();
  for (const theme of ['light', 'dark']) for (const width of [320, 390, 768, 1280, 1920]) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.setViewportSize({ width, height: 900 });
    await expect(card(page).locator('.available')).toBeVisible();
    await expectNoSidewaysScroll(page, `the check page at ${width} px, ${theme}`);
  }
});
