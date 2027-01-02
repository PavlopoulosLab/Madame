import { readFileSync } from 'node:fs';
import { choose, expect, session, study, test, openSession } from './helpers';

const own = async (page: import('@playwright/test').Page) => { await page.goto('/#data'); await openSession(page, session('check', study())); };

test('the files of a published study can be seen before it is loaded', async ({ page }) => {
  await page.goto('/#data/real');
  const before = await page.locator('.data-badge').textContent();
  await page.getByRole('button', { name: /^Preview: .*[Ss]mok/ }).click();
  const box = page.getByRole('dialog', { name: /^Preview of/ });
  await expect(box.getByRole('columnheader', { name: 'Feature' })).toBeVisible({ timeout: 25_000 });
  await box.getByRole('button', { name: 'Sample metadata' }).click();
  await expect(box.getByRole('columnheader', { name: 'Sample' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  expect(await page.locator('.data-badge').textContent(), 'a preview changes nothing').toBe(before);
  await page.getByRole('button', { name: /^Preview: .*[Ss]mok/ }).click();
  await box.getByRole('button', { name: 'Load this study' }).click();
  await expect(page).toHaveURL(/#check/);
  await page.locator('main summary', { hasText: 'What is in the files' }).click();
  await expect(page.locator('.data-files table')).toBeVisible();
});

test('a value is changed, listed, applied and put back', async ({ page }) => {
  await own(page);
  await page.locator('main summary', { hasText: 'What is in the files' }).click();
  const files = page.locator('.data-files');
  await files.getByRole('button', { name: 'Edit the values' }).click();
  const cell = files.getByLabel('S1 of Up1', { exact: true }), old = await cell.inputValue();
  await cell.fill('-5'); await cell.press('Tab');
  await expect(files.getByRole('alert')).toContainText('not a number of 0 or more');
  await expect(cell).toHaveValue(old);
  await cell.fill('4321'); await cell.press('Enter');
  await expect(files.getByText('Not applied yet: 1 abundance value.')).toBeVisible();
  await expect(files.getByLabel('S1 of Down1', { exact: true })).toBeFocused();
  // a block from a spreadsheet
  await files.getByLabel('S2 of Up1', { exact: true }).evaluate((el) => { const e = new Event('paste', { bubbles: true, cancelable: true }); Object.defineProperty(e, 'clipboardData', { value: { getData: () => '11\t12\n13\t14' } }); el.dispatchEvent(e); });
  await expect(files.getByLabel('S3 of Down1', { exact: true })).toHaveValue('14');
  await files.getByRole('button', { name: 'Sample metadata' }).click();
  await files.getByLabel('Name of a new field').fill('treatment');
  await files.getByRole('button', { name: 'Add field' }).click();
  await files.getByLabel('treatment of S1', { exact: true }).fill('drug');
  await files.getByLabel('treatment of S1', { exact: true }).press('Tab');
  await files.getByRole('button', { name: 'Apply the changes' }).click();
  const opened = page.locator('.data-files');
  if (!(await opened.isVisible())) await page.locator('main summary', { hasText: 'What is in the files' }).click();
  await expect(opened.getByText('These data were changed by hand: 5 abundance values, 1 metadata entry and 1 new metadata field.')).toBeVisible();
  const [list] = await Promise.all([page.waitForEvent('download'), opened.getByRole('button', { name: 'Download the list of changes' }).click()]);
  expect(readFileSync(await list.path(), 'utf8')).toContain(`abundance\tUp1\tS1\t${old}\t4321`);
  await opened.getByRole('button', { name: 'Put the original values back' }).click();
  if (!(await opened.isVisible())) await page.locator('main summary', { hasText: 'What is in the files' }).click();
  if (await opened.getByRole('button', { name: 'Abundance table' }).getAttribute('class').then((c) => !c?.includes('on'))) await opened.getByRole('button', { name: 'Abundance table' }).click();
  await expect(opened.getByRole('row').nth(1)).toContainText(Number(old).toLocaleString('en'));
});

test('own files have a preview, and changes made there are loaded', async ({ page }) => {
  const s = study();
  await page.goto('/#data');
  await choose(page, 'Abundance table', s.table);
  await choose(page, 'Sample metadata', s.metadata);
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const box = page.getByRole('dialog', { name: /^Preview of/ });
  await box.getByRole('button', { name: 'Sample metadata' }).click();
  await box.getByRole('button', { name: 'Edit the values' }).click();
  await box.getByLabel('group of S1', { exact: true }).fill('Case');
  await box.getByLabel('group of S1', { exact: true }).press('Tab');
  await box.getByRole('button', { name: 'Load data with my changes' }).click();
  await page.getByText('See and edit what is in the files').click();
  await expect(page.locator('.data-files').getByText('1 metadata entry')).toBeVisible();
});
