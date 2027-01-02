// Check data: four values that lead to their sections, and every finding once, the most serious first.
import type { Page } from '@playwright/test';
import { checkValue, expect, expectNoSidewaysScroll, openSession, session, study, test } from './helpers';

const findings = (page: Page) => page.locator('.findings'), group = (page: Page, name: string) => findings(page).locator('.finding-group').filter({ has: page.getByRole('heading', { name: new RegExp(`^${name}`), includeHidden: true }) });
/** A shallow sample, no taxonomy, and a subtype that follows the groups. */
function worrying() {
  const s = study(), base = session('check', s);
  const metadata = Object.fromEntries(s.samples.map((n, j) => [n, { group: s.group[j], subtype: s.group[j] }]));
  return { ...base, dataset: { ...base.dataset, metaFields: ['group', 'subtype'], metadata }, settings: { ...base.settings, minDepth: 1000 } };
}

test('each of the four values leads to its section', async ({ page }) => {
  await page.goto('/#check');
  await expect(checkValue(page, 'Input quality')).toHaveText(/Passed$/);
  await expect(checkValue(page, 'Study design')).toHaveText(/2 concerns$/);
  await expect(checkValue(page, 'Samples retained')).toHaveText(/50\/50$/);
  await expect(checkValue(page, 'Metadata coverage')).toHaveText(/100%$/);
  // the input has no problem, so its first passed check is unfolded and shown
  await expect(group(page, 'Passed checks').locator('li').first()).toBeHidden();
  await checkValue(page, 'Input quality').click();
  await expect(group(page, 'Passed checks').locator('li').first()).toBeFocused();
  await checkValue(page, 'Study design').click();
  await expect(group(page, 'Important warnings').locator('li').first()).toBeFocused();
  await checkValue(page, 'Samples retained').click();
  await expect(page.getByRole('heading', { name: 'Samples and metadata' })).toBeFocused();
  await expect(page.getByRole('checkbox', { name: /^Use / }).first()).toBeVisible();
  await checkValue(page, 'Metadata coverage').click();
  await expect(page.getByRole('heading', { name: 'How many samples can be analysed?' })).toBeFocused();
  await expect(page.locator('.available')).toBeVisible();
});

test('the findings are sorted by severity, each stands once, and the others open with one button', async ({ page }) => {
  await page.goto('/#data');
  await openSession(page, worrying());
  await expect(group(page, 'Blocking')).toHaveCount(0);
  await expect(group(page, 'Important warnings').locator('b')).toContainText(['1 of 17 samples left out', 'The groups share no value of subtype']);
  await expect(group(page, 'Recommendations').locator('b')).toContainText(['No taxonomy']);
  await expect(group(page, 'Recommendations').locator('li').first()).toBeHidden();
  await page.getByRole('button', { name: 'Show all checks' }).click();
  await expect(group(page, 'Recommendations').locator('li').first()).toBeVisible();
  await expect(group(page, 'Passed checks').locator('li').first()).toBeVisible();
  const titles = await findings(page).locator('.check-list b').allTextContents();
  expect(new Set(titles).size).toBe(titles.length);
  await page.getByRole('button', { name: 'Show fewer checks' }).click();
  await expect(group(page, 'Passed checks').locator('li').first()).toBeHidden();
  // the whole text of a warning opens beside it
  await group(page, 'Important warnings').getByRole('button', { name: /^More: The groups share/ }).click();
  await expect(page.getByRole('dialog', { name: 'The groups share no value of subtype' })).toContainText('does not by itself show a batch effect');
});

test('when no sample is left, this is blocking and stands first', async ({ page }) => {
  await page.goto('/#data');
  const data = worrying();
  await openSession(page, { ...data, settings: { ...data.settings, minDepth: 1e9 } });
  await expect(findings(page).locator('h3').first()).toHaveText('Blocking (1)');
  await expect(group(page, 'Blocking')).toContainText('No sample is left to analyse');
  await expect(checkValue(page, 'Samples retained')).toHaveText(/0\/17$/);
  await expect(group(page, 'Blocking').getByRole('button', { name: 'Change the cut-offs' })).toBeVisible();
});

test('the line on other pages leads to the warnings', async ({ page }) => {
  await page.goto('/#diversity');
  await page.locator('.caution-line').getByRole('button', { name: 'What to do' }).click();
  await expect(page.getByRole('heading', { name: 'Important warnings (2)' })).toBeFocused();
});

for (const width of [320, 390, 768, 1440]) test(`the page fits at ${width} px with all checks open`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/#check');
  await page.getByRole('button', { name: 'Show all checks' }).click();
  await expectNoSidewaysScroll(page, `Check data at ${width}`);
  // the text has the width of the page on a phone: the buttons stand below it
  if (width < 760) expect((await findings(page).locator('.check-list li > div').first().boundingBox())!.width).toBeGreaterThan(width * 0.6);
  if (width < 760) for (const b of await page.getByRole('group', { name: 'Overview of the checks' }).getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('the list of sections names every section, and opens one that is worked out only on demand', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#check');
  const list = page.getByRole('list', { name: 'On this page' });
  for (const name of ['Findings', 'What is in the files', 'Rarefaction curves', 'Taxonomy browser', 'Checks that depend on your experiment']) await expect(list.getByRole('button', { name, exact: true })).toBeVisible();
  const part = page.locator('main details').filter({ has: page.locator('summary', { hasText: 'Taxonomy browser' }) });
  await expect(part).not.toHaveAttribute('open');
  await list.getByRole('button', { name: 'Taxonomy browser', exact: true }).click();
  await expect(part).toHaveAttribute('open');
  await expect(part.getByText('Features with a name at each level')).toBeVisible();
});
