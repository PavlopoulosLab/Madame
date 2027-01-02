// What is easily lost without a word: figures collected for the ZIP, finished calculations, and what was still being read when another
// analysis was opened. Each either stays, or is named before it goes.
import type { Page } from '@playwright/test';
import { expect, openData, openSession, question, session, sessionEntry, sessionMenu, study, test } from './helpers';

const file = (name: string, tab = 'composition') => { const s = session(tab, study()); return { ...s, dataset: { ...s.dataset, name } }; };
const menu = async (page: Page) => { await sessionMenu(page).click(); await expect(page.getByRole('menu', { name: 'Session' })).toBeVisible(); };
const switchTo = async (page: Page, name: string | RegExp) => { await menu(page); await page.getByRole('menuitemradio').filter({ hasText: name }).click(); await expect(openData(page)).toContainText(name); };
const note = (page: Page) => page.locator('.restore-note');
const collect = async (page: Page) => { await page.locator('main').getByRole('button', { name: 'Add to ZIP' }).first().click(); await page.locator('main').getByRole('button', { name: 'Added' }).first().waitFor(); };
const train = (page: Page) => page.getByRole('button', { name: 'Train and evaluate', exact: true });
/** whether the browser would ask before the page is left */
const asksOnReload = async (page: Page) => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });

test('figures collected for the ZIP are unsaved work until a ZIP has them', async ({ page }) => {
  await page.goto('/#composition');
  await openSession(page, file('Alpha'));
  await expect(sessionMenu(page)).toHaveAccessibleName(/No changes/);
  expect(await asksOnReload(page)).toBe(false);
  await collect(page); await collect(page);
  await expect(sessionMenu(page)).toHaveAccessibleName(/Unsaved changes/);
  expect(await asksOnReload(page)).toBe(true);
  // a session file does not hold them, and MADAME does not pretend that it does
  const saved = page.waitForEvent('download');
  await sessionEntry(page, /^Save session/);
  await saved;
  await expect(note(page)).toContainText('A session file does not hold the collected figures. The analysis ZIP does.');
  await expect(sessionMenu(page)).toHaveAccessibleName(/Unsaved changes/);
  await sessionMenu(page).click();
  await expect(page.getByRole('menuitem', { name: /^Save session/ })).toContainText('Not in a file: 2 figures collected for the ZIP');
  await page.keyboard.press('Escape');
  // another analysis: the question names them, and both go on
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({ name: 'b.madame.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file('Beta'))) });
  await expect(question(page)).toContainText('Not saved yet: 2 figures collected for the ZIP.');
  await question(page).getByRole('button', { name: 'Continue without saving' }).click();
  await expect(openData(page)).toContainText('Beta');
  await expect(sessionMenu(page)).toHaveAccessibleName(/No changes/);
  expect(await asksOnReload(page), 'those of the other analysis').toBe(true);
  // closing: the way to the ZIP is one click away
  await menu(page);
  await page.getByRole('menuitem', { name: 'Close Alpha' }).click();
  const close = page.getByRole('dialog', { name: 'Close this analysis?' });
  await expect(close).toContainText('2 figures collected for the ZIP');
  await close.getByRole('button', { name: 'Go to “Download analysis ZIP”' }).click();
  await expect(openData(page)).toContainText('Alpha');
  await expect(page).toHaveURL(/#code$/);
  await expect(page.getByRole('button', { name: /^Remove/ })).toHaveCount(2);
  const zip = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download analysis ZIP' }).click();
  expect((await zip).suggestedFilename()).toBe('MADAME-analysis.zip');
  await expect(sessionMenu(page)).not.toHaveAccessibleName(/Unsaved changes/);
  expect(await asksOnReload(page)).toBe(false);
  await switchTo(page, 'Beta');
  await menu(page);
  await page.getByRole('menuitem', { name: 'Close Alpha' }).click();
  await expect(close).toHaveCount(0);
});

test('a ZIP without the figures does not count for them', async ({ page }) => {
  await page.goto('/#composition');
  await collect(page);
  await page.goto('/#code');
  await page.getByRole('checkbox', { name: /^Include the saved figure/ }).uncheck();
  const zip = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download analysis ZIP' }).click();
  await zip;
  await page.waitForTimeout(300);
  await expect(sessionMenu(page)).toHaveAccessibleName(/Unsaved changes/);
  await page.getByRole('button', { name: /^Remove/ }).click();
  await expect(sessionMenu(page)).not.toHaveAccessibleName(/Unsaved changes/);
});

test('figures stay when the data are changed, and say what they show', async ({ page }) => {
  await page.goto('/#composition');
  await collect(page);
  await page.goto('/#types');
  await page.getByRole('button', { name: /metadata/i }).first().click();
  await expect(sessionMenu(page)).toHaveAccessibleName(/Unsaved changes/);
  await page.goto('/#code');
  await expect(page.getByRole('row').filter({ has: page.getByRole('button', { name: /^Remove/ }) })).toContainText('(before you changed the data)');
});

test('a finished prediction is there again after another analysis was open, and never with other settings', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/#ml');
  const result = page.getByRole('heading', { name: 'Taxa that drive the prediction' }), plot = page.locator('.figure').filter({ has: result });
  await train(page).click();
  await expect(result).toBeVisible({ timeout: 60_000 });
  const numbers = async () => (await plot.innerText()).replace(/\s+/g, ' '), before = await numbers();
  await expect(sessionMenu(page)).toHaveAccessibleName(/Unsaved changes/);
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({ name: 'b.madame.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file('Beta', 'ml'))) });
  await expect(question(page)).toContainText('1 finished calculation (prediction)');
  await question(page).getByRole('button', { name: 'Continue without saving' }).click();
  await expect(openData(page)).toContainText('Beta');
  await expect(train(page)).toBeVisible();
  await expect(result, 'the result of other data').toHaveCount(0);
  await train(page).click();
  await expect(result).toBeVisible({ timeout: 60_000 });
  const other = await numbers();
  expect(other).not.toBe(before);
  for (const [name, mine] of [[/IBD/, before], ['Beta', other], [/IBD/, before]] as const) {
    await switchTo(page, name);
    await expect(result).toBeVisible({ timeout: 2000 }); // at once: nothing trains again
    expect(await numbers()).toBe(mine);
  }
  // the same data with another filter: the result is not shown; with the filter put back it is
  await page.getByRole('button', { name: 'genus level. Change the taxonomic level and filters' }).click();
  const rank = page.locator('#settings').getByLabel('Taxonomic level');
  await rank.selectOption('Family');
  await expect(result).toHaveCount(0);
  await rank.selectOption('Genus');
  await expect(result).toBeVisible({ timeout: 5000 });
  expect(await numbers()).toBe(before);
  // and it is what these data and settings give when everything is calculated again
  await page.getByRole('button', { name: 'Run again', exact: true }).click();
  await expect(result).toHaveCount(0);
  await expect(result).toBeVisible({ timeout: 60_000 });
  expect(await numbers()).toBe(before);
});

test('a prediction that is still running when another analysis is opened is stopped, and one line says so', async ({ page }) => {
  await page.goto('/#composition');
  await openSession(page, file('Beta', 'ml'));
  await page.evaluate(() => { const post = Worker.prototype.postMessage; Worker.prototype.postMessage = function (...a: Parameters<typeof post>) { setTimeout(() => post.apply(this, a), 1500); }; });
  await train(page).click();
  await switchTo(page, /IBD/);
  await expect(note(page)).toContainText('The calculation that was still running was stopped.');
  await switchTo(page, 'Beta');
  await expect(note(page)).not.toContainText('was stopped');
  await expect(sessionMenu(page)).toHaveAccessibleName(/No changes/);
});

test('a study that is still being read when another analysis is opened is named', async ({ page, context }) => {
  await context.route('https://raw.githubusercontent.com/**', async (r) => { await new Promise((go) => setTimeout(go, 3000)); await r.fallback(); });
  await page.goto('/#composition');
  await openSession(page, file('Alpha', 'meta'));
  await page.getByRole('button', { name: 'Load another study' }).click();
  await page.goto('/#data/real');
  const card = page.locator('.study-cards .result').filter({ hasText: 'GitHub' }).first(), name = await card.getByRole('heading').innerText();
  await card.getByRole('button').first().click();
  await expect(page.locator('.loading-over')).toBeVisible();
  await switchTo(page, /IBD/);
  await expect(note(page)).toContainText(`“${name}” was still being read, so it was not opened.`);
  await page.waitForTimeout(4000);
  await expect(openData(page)).toContainText('IBD');
});

test('a file that is still being read when another analysis is opened is named', async ({ page }) => {
  await page.goto('/#composition');
  await openSession(page, file('Alpha'));
  await openSession(page, file('Beta', 'mapping'));
  await page.evaluate(() => { const text = File.prototype.text, buffer = File.prototype.arrayBuffer, slow = () => new Promise((r) => setTimeout(r, 1500)); File.prototype.text = async function () { await slow(); return text.call(this); }; File.prototype.arrayBuffer = async function () { await slow(); return buffer.call(this); }; });
  await page.locator('main input[type=file]').first().setInputFiles({ name: 'stats.tsv', mimeType: 'text/plain', buffer: Buffer.from(['sample\ttotal_reads\tmapped_reads', ...study().samples.map((s) => `${s}\t1000\t900`)].join('\n')) });
  await switchTo(page, 'Alpha');
  await expect(note(page)).toContainText('What was still being read for the analysis before was not added.');
  await expect(note(page)).toContainText('Switched to “Alpha”.');
  await expect(sessionMenu(page)).toHaveAccessibleName(/No changes/);
});
