// Nothing that took work is replaced without a question, and what was replaced can be brought back. The numbers are those of
// section 17 of the specification. "Intact" compares the session file from before with the one from after.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { analysis } from './sessionSteps';
import { choose, expect, expectNoSidewaysScroll, openData, openSession, question, session, sessionEntry, sessionMenu, study, test } from './helpers';

const answer = (page: Page, name: string) => question(page).getByRole('button', { name }).click();
async function branch(page: Page, name: string) {
  await page.goto('/#workflow');
  await page.getByLabel('Name for these settings').fill(name);
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('button', { name: `Restore ${name}` })).toBeVisible();
}
async function loadTutorial(page: Page, title = 'Antibiotic time course') {
  await page.goto('/#data/tutorial');
  await page.locator('.result').filter({ hasText: title }).getByRole('button', { name: /^Load and open/ }).click();
}
async function own(page: Page) {
  const { table, metadata } = study();
  await page.goto('/#data');
  await choose(page, 'Abundance table', table); await choose(page, 'Sample metadata', metadata);
  await page.getByRole('button', { name: 'Load data', exact: true }).and(page.locator('.btn.big')).click();
  await expect(page.getByRole('heading', { name: 'Data loaded' })).toBeFocused();
}

test('1, 7, 9, 10: own data are replaced only after an answer, and come back whole', async ({ page }) => {
  await own(page);
  await branch(page, 'Mine');
  const saved = await analysis(page);
  await branch(page, 'Later'); // after a download that was started nothing is asked; this is new
  const intact = async () => { const now = await analysis(page); expect(now.snapshots.map((s: { name: string }) => s.name)).toEqual(['Later', 'Mine']); expect({ ...now, snapshots: saved.snapshots }).toEqual(saved); };
  await loadTutorial(page);
  await expect(question(page)).toContainText(/Not saved yet: .*branch.* will take its place/);
  await expect(question(page).getByRole('button', { name: 'Save and continue' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(question(page)).toHaveCount(0);
  await expect(openData(page)).toContainText('table');
  await expect(page.getByRole('button', { name: 'Restore Later' })).toHaveCount(0); // that page is not open
  await loadTutorial(page);
  await answer(page, 'Continue without saving');
  await expect(openData(page)).toContainText('time course');
  await expect(page).toHaveURL(/#longitudinal$/);
  await page.locator('.restore-note').getByRole('button', { name: 'Restore previous analysis' }).click();
  await expect(openData(page)).toContainText('table');
  await intact();
  await sessionEntry(page, /^Restore previous analysis/); // and the other way round
  await expect(openData(page)).toContainText('time course');
});

test('2, 28: figure styles, colours and taxon lists stay with their analysis', async ({ page }) => {
  const data = study();
  await page.goto('/#composition');
  await openSession(page, { ...session('composition', data), lists: [{ id: 'l1', name: 'Mine', taxa: [data.taxa[0]], source: 'by hand' }], figureStyles: { Composition: { text: 1.4 } }, figureColors: { Composition: { palette: 'okabe' } } });
  const before = await analysis(page);
  expect(before.figureStyles).toEqual({ Composition: { text: 1.4 } });
  await branch(page, 'x');
  await loadTutorial(page);
  await answer(page, 'Continue without saving');
  await expect(openData(page)).toContainText('time course');
  await page.goto('/#composition'); // the next analysis starts with the styles of this tab, and gets another one
  await page.locator('main').getByRole('button', { name: /Style/ }).first().click();
  await page.getByRole('slider', { name: 'All labels' }).fill('1.2');
  expect((await analysis(page)).figureStyles).toEqual({ ...before.figureStyles, composition_bars: { text: 1.2 } });
  await sessionEntry(page, /^Restore previous analysis/);
  await expect(openData(page)).toContainText('Test cohort');
  const { snapshots, ...after } = await analysis(page);
  expect(snapshots).toHaveLength(1);
  expect({ ...after, snapshots: before.snapshots }).toEqual(before);
});

test('3: a changed comparison is asked about, and its results come back the same', async ({ page }) => {
  await page.goto('/#differential');
  await page.getByRole('button', { name: /Change the groups$/ }).click();
  await page.getByLabel('Reference group', { exact: true }).selectOption({ index: 1 });
  await page.keyboard.press('Escape');
  const rows = page.locator('main table tbody').first();
  await expect(rows).toContainText(/\d/);
  const results = await rows.innerText();
  await loadTutorial(page);
  await expect(question(page)).toContainText(/Not saved yet: .*settings/);
  await answer(page, 'Continue without saving');
  await expect(openData(page)).toContainText('time course');
  await sessionEntry(page, /^Restore previous analysis/);
  await page.goto('/#differential');
  await expect.poll(() => rows.innerText()).toBe(results);
});

test('4, 5, 17: a calculation that the user started counts as work, also while it runs', async ({ page }) => {
  await page.goto('/#ml');
  await page.getByRole('button', { name: 'Train and evaluate', exact: true }).click();
  await expect(page.getByText(/approximate 95% interval/).first()).toBeVisible({ timeout: 20000 });
  await loadTutorial(page);
  await expect(question(page)).toContainText('prediction');
  await answer(page, 'Cancel');
  await page.goto('/#ml');
  await expect(page.getByText(/approximate 95% interval/).first()).toBeVisible(); // nothing was thrown away
  await page.goto('/#network');
  await page.getByRole('button', { name: 'Test the edges' }).click();
  await loadTutorial(page); // the worker is still busy
  await answer(page, 'Continue without saving');
  await expect(openData(page)).toContainText('time course');
  await page.goto('/#composition');
  await expect(page.getByRole('img', { name: 'Stacked bar chart' })).toBeVisible();
});

test('8: save and continue writes the file first, and a failure keeps everything', async ({ page }) => {
  await own(page);
  await page.evaluate(() => { (window as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker = async () => { throw Object.assign(new Error('The disk is full'), { name: 'QuotaExceededError' }); }; });
  await loadTutorial(page);
  await answer(page, 'Save and continue');
  await expect(question(page).getByRole('alert')).toContainText('The analysis was not saved. There is not enough space on the disk.');
  await expect(openData(page)).toContainText('table');
  await page.evaluate(() => { Reflect.deleteProperty(window, 'showSaveFilePicker'); });
  const file = page.waitForEvent('download');
  await answer(page, 'Save and continue');
  expect(JSON.parse(readFileSync(await (await file).path(), 'utf8')).dataset.samples).toHaveLength(17);
  await expect(openData(page)).toContainText('time course');
});

test('15, 16: a download that was cancelled, or overtaken by another request, changes nothing later', async ({ page }) => {
  await page.goto('/#data/real');
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  await page.route('https://raw.githubusercontent.com/**', async (r) => { await held; await r.fallback(); });
  await page.locator('.study-cards .result').nth(1).getByRole('button', { name: /^Load/ }).first().click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(openData(page)).toContainText(/IBD/i);
  await page.locator('.study-cards .result').nth(1).getByRole('button', { name: /^Load/ }).first().click();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await page.evaluate(() => { location.hash = '#open=timecourse'; }); // not an address of MADAME: said, and nothing else
  release();
  await expect(openData(page)).not.toContainText('time course');
});

test('29, 30: looking around in an example never asks, and the question fits every screen', async ({ page }) => {
  await page.goto('/#home');
  for (const tab of ['check', 'composition', 'beta', 'differential', 'network', 'code']) { await page.goto(`/#${tab}`); await expect(page.locator('main h1')).toBeVisible(); }
  await loadTutorial(page);
  await expect(openData(page)).toContainText('time course');
  await loadTutorial(page, 'Pathway profiles');
  await expect(openData(page)).toContainText(/pathway/i);
  await expect(question(page)).toHaveCount(0);
  await branch(page, 'x');
  await sessionEntry(page, /^New analysis/);
  for (const [width, height] of [[390, 700], [820, 1100], [1920, 1000]]) {
    await page.setViewportSize({ width, height });
    await expectNoSidewaysScroll(page, `question at ${width}`);
    for (const b of await question(page).getByRole('button').all()) await expect(b).toBeInViewport();
  }
  await answer(page, 'Continue without saving');
  await expect(openData(page)).toContainText(/IBD/);
  await expect(sessionMenu(page)).toHaveAccessibleName(/^Session/);
});
