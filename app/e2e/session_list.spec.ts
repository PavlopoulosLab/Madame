// Several analyses open in one tab: the list in the Session menu, switching, closing, the limits, and what must never be mixed.
import { writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { analysis } from './sessionSteps';
import { expect, expectNoSidewaysScroll, openData, openSession, question, session, sessionEntry, sessionMenu, study, test } from './helpers';

const group = (page: Page) => page.getByRole('menu', { name: 'Session' }).getByRole('group', { name: 'Open analyses' });
const rows = (page: Page) => group(page).getByRole('menuitemradio');
const row = (page: Page, name: string | RegExp) => rows(page).filter({ hasText: name });
const menu = async (page: Page) => { await sessionMenu(page).click(); await expect(page.getByRole('menu', { name: 'Session' })).toBeVisible(); };
/** the first line of each row */
const listed = async (page: Page) => { await menu(page); const all = await rows(page).locator('b').allInnerTexts(); await page.keyboard.press('Escape'); return all; };
const switchTo = async (page: Page, name: string | RegExp) => { await menu(page); await row(page, name).click(); await expect(openData(page)).toContainText(name); };
const note = (page: Page) => page.locator('.restore-note');
async function branch(page: Page, name: string) {
  await page.goto('/#workflow');
  await page.getByLabel('Name for these settings').fill(name);
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('button', { name: `Restore ${name}`, exact: true })).toBeVisible();
}
/** A session file of a small study with this name. */
const file = (name: string, tab = 'composition', more: object = {}) => { const s = session(tab, study()); return { ...s, ...more, dataset: { ...s.dataset, name } }; };
async function openAll(page: Page, names: string[]) { await page.goto('/#composition'); for (const n of names) await openSession(page, file(n)); }

test('three analyses: each keeps its settings, taxa, lists, branches and page, in every order', async ({ page }) => {
  await page.goto('/#composition');
  await menu(page);
  await expect(group(page), 'one analysis needs no list').toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: /^Restore/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  const { taxa } = study(), before = new Map<string, unknown>();
  for (const [i, name] of ['Alpha', 'Beta', 'Gamma'].entries()) {
    await openSession(page, file(name, ['beta', 'network', 'composition'][i], { selected: [taxa[i]], settings: { ...session('', study()).settings, alpha: [0.01, 0.02, 0.1][i] }, figureStyles: { Composition: { text: 1 + i / 10 } }, draft: { text: `Text of ${name}`, source: '' } }));
    before.set(name, await analysis(page));
  }
  expect(await listed(page)).toEqual(['Gamma', 'Beta', 'Alpha', expect.stringContaining('IBD')]);
  const at = { Alpha: 'beta', Beta: 'network', Gamma: 'composition' };
  for (const name of ['Alpha', 'Gamma', 'Beta', 'Alpha', 'Beta', 'Gamma', 'Alpha'] as const) {
    await switchTo(page, name);
    await expect(page).toHaveURL(new RegExp(`#${at[name]}$`));
    await expect(note(page).getByRole('status')).toHaveText(`Switched to “${name}”.`);
    await expect(page.locator('#main')).toBeFocused();
  }
  for (const name of ['Beta', 'Gamma', 'Alpha'] as const) { await switchTo(page, name); expect(await analysis(page)).toEqual(before.get(name)); }
  // what is changed after a switch stays with that analysis
  await branch(page, 'of Alpha');
  await switchTo(page, 'Beta');
  await branch(page, 'of Beta');
  await expect(page.getByRole('button', { name: 'Restore of Alpha' })).toHaveCount(0);
  await menu(page);
  await expect(row(page, 'Alpha')).toContainText('unsaved changes');
  await expect(row(page, 'Gamma')).toContainText('download started');
  await expect(row(page, 'Beta')).toHaveAttribute('aria-checked', 'true');
  await expect(row(page, 'Beta')).toContainText('open now, unsaved changes');
  await page.keyboard.press('Escape');
  await note(page).getByRole('button', { name: 'Restore Alpha' }).click();
  await expect(page.getByRole('button', { name: 'Restore of Alpha' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore of Beta' })).toHaveCount(0);
});

test('the same study twice: two analyses that can be told apart', async ({ page }) => {
  await page.goto('/#composition');
  await branch(page, 'first');
  await sessionEntry(page, /^New analysis/);
  await expect(question(page)).toContainText('it stays in the list “Open analyses” of this tab until the tab is closed or reloaded');
  await question(page).getByRole('button', { name: 'Continue without saving' }).click();
  await expect(note(page).getByRole('button', { name: /^Restore Example.*\(opened \d\d:\d\d(:\d\d)?\)$/ })).toBeVisible();
  await branch(page, 'second');
  await menu(page);
  const all = await rows(page).allInnerTexts();
  expect(all).toHaveLength(2);
  for (const t of all) expect(t).toMatch(/50 samples, opened \d\d:\d\d/);
  await rows(page).nth(1).click();
  await expect(page.getByRole('button', { name: 'Restore first', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore second', exact: true })).toHaveCount(0);
  await sessionEntry(page, /^Restore Example/);
  await expect(page.getByRole('button', { name: 'Restore second', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore first', exact: true })).toHaveCount(0);
});

test('closing: asked with unsaved work only, and the keyboard keeps its place', async ({ page }) => {
  await openAll(page, ['Alpha', 'Beta', 'Gamma']);
  await switchTo(page, 'Alpha');
  await branch(page, 'x');
  await switchTo(page, 'Gamma');
  // without unsaved work: at once, and the menu stays
  await page.keyboard.press('Escape');
  await sessionMenu(page).focus();
  await page.keyboard.press('ArrowDown');
  const close = page.getByRole('menuitem', { name: 'Close Beta' });
  for (let i = 0; i < 20 && !(await close.evaluate((b) => b === document.activeElement)); i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(row(page, 'Beta')).toHaveCount(0);
  await expect(row(page, 'Gamma')).toBeFocused();
  await expect(page.getByText('“Beta” is closed.')).toBeAttached();
  await expect(page.getByRole('menuitem', { name: 'Close Gamma' }), 'not the open one').toHaveCount(0);
  // with unsaved work: a question, and every way out of it
  await page.getByRole('menuitem', { name: 'Close Alpha' }).click();
  const ask = page.getByRole('dialog', { name: 'Close this analysis?' });
  await expect(ask).toContainText(/Alpha.*Not saved yet: 1 branch\./);
  await page.keyboard.press('Escape');
  await expect(ask).toHaveCount(0);
  await expect(sessionMenu(page)).toBeFocused();
  expect(await listed(page)).toContain('Alpha');
  await menu(page);
  await page.getByRole('menuitem', { name: 'Close Alpha' }).click();
  const saved = page.waitForEvent('download');
  await ask.getByRole('button', { name: 'Save and close' }).click();
  expect((await saved).suggestedFilename()).toMatch(/alpha/i);
  await expect(note(page)).toContainText('“Alpha” is closed. The download of its session file was started');
  expect(await listed(page)).toEqual(['Gamma', expect.stringContaining('IBD')]);
  await expect(openData(page)).toContainText('Gamma');
  await menu(page);
  await page.getByRole('menuitem', { name: /^Close Example/ }).click(); // the last one beside the open one: the list goes, the menu stays
  await expect(group(page)).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: /^Save session/ })).toBeFocused();
});

test('the limit: an old analysis without work leaves with a word, one with work is asked about first', async ({ page }) => {
  await openAll(page, ['One', 'Two', 'Three', 'Four', 'Five']);
  expect(await listed(page)).toHaveLength(6);
  await openSession(page, file('Six'));
  await expect(page.getByText(/“Example.*” had no unsaved work and left the open analyses: there is room for 6\./)).toBeVisible();
  expect(await listed(page)).toEqual(['Six', 'Five', 'Four', 'Three', 'Two', 'One']);
  for (const name of ['One', 'Two', 'Three', 'Four', 'Five', 'Six']) { await switchTo(page, name); await branch(page, 'x'); }
  await sessionEntry(page, /^New analysis/);
  await question(page).getByRole('button', { name: 'Continue without saving' }).click();
  const other = page.getByRole('dialog', { name: 'An open analysis has to leave this tab' });
  await expect(other).toContainText('this tab holds 6 open analyses at most');
  await expect(other.locator('.switch-open')).toContainText('One');
  await other.getByRole('button', { name: 'Cancel' }).click();
  await expect(openData(page)).toContainText('Six');
  expect(await listed(page)).toEqual(['Six', 'Five', 'Four', 'Three', 'Two', 'One']);
});

test('data that are too large to stay in memory are never dropped without a question', async ({ page }, info) => {
  test.setTimeout(180_000);
  const big = (name: string) => {
    const samples = Array.from({ length: 4000 }, (_, j) => `S${j}`), features = Array.from({ length: 4000 }, (_, i) => `T${i}`), line = `[${samples.map((_, j) => (j % 9 ? 0 : 5)).join(',')}]`, path = info.outputPath(`${name}.madame.json`);
    const { dataset: d, ...rest } = { ...session('licences', study()), settings: { groupField: '' } };
    writeFileSync(path, `${JSON.stringify({ ...rest, dataset: { ...d, name, samples, features, metadata: {}, metaFields: [] } }).replace(/"counts":\[\[.*?\]\]/, () => `"counts":[${features.map(() => line).join(',')}]`)}`);
    return path;
  };
  const load = (path: string) => page.getByRole('banner').locator('input[type=file]').setInputFiles(path);
  await page.goto('/#licences');
  await load(big('Large one'));
  await expect(openData(page)).toContainText('Large one', { timeout: 60_000 });
  await sessionEntry(page, /^New analysis/); // it fits beside a small one
  await expect(openData(page)).toContainText('IBD');
  expect(await listed(page)).toHaveLength(3);
  await switchTo(page, 'Large one');
  await branch(page, 'work');
  await load(big('Large two'));
  await question(page).getByRole('button', { name: 'Continue without saving' }).click();
  await expect(question(page)).toContainText('too large to be kept in memory', { timeout: 60_000 }); // now that the size is known
  await question(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(openData(page)).toContainText('Large one');
  await expect(page.getByRole('button', { name: 'Restore work', exact: true })).toBeVisible();
  expect(await listed(page)).toHaveLength(3);
});

test('a file that cannot be read changes neither the open analysis nor the list', async ({ page }) => {
  await openAll(page, ['Alpha', 'Beta']);
  await branch(page, 'x');
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({ name: 'broken.madame.json', mimeType: 'application/json', buffer: Buffer.from('{"madame":"session","version":1,"dataset":{}}') });
  await question(page).getByRole('button', { name: 'Continue without saving' }).click();
  await expect(page.getByText(/Could not open the session/)).toBeVisible();
  await expect(openData(page)).toContainText('Beta');
  await expect(page.getByRole('button', { name: 'Restore x', exact: true })).toBeVisible();
  expect(await listed(page)).toEqual(['Beta', 'Alpha', expect.stringContaining('IBD')]);
});

test('a reload asks when only an analysis of the list has unsaved work', async ({ page }) => {
  let asked = 0;
  page.on('dialog', (d) => { asked++; void d.accept(); });
  await openAll(page, ['Alpha']);
  await branch(page, 'x');
  await openSession(page, file('Beta'));
  await expect(sessionMenu(page)).toHaveAccessibleName(/No changes/);
  await page.reload();
  expect(asked).toBe(1);
  await menu(page);
  await expect(group(page), 'the list was in memory').toHaveCount(0);
});

test('a result that comes after a switch is not shown in the other analysis', async ({ page }) => {
  await openAll(page, ['Alpha', 'Beta']);
  await page.goto('/#network');
  // the worker gets its task a little later, so that the switch is always faster
  await page.evaluate(() => { const post = Worker.prototype.postMessage; Worker.prototype.postMessage = function (...a: Parameters<typeof post>) { setTimeout(() => post.apply(this, a), 1500); }; });
  await page.getByRole('button', { name: 'Test the edges' }).click();
  await switchTo(page, 'Alpha');
  await page.waitForTimeout(4000); // long enough for the calculation, if it still ran
  await expect(sessionMenu(page)).toHaveAccessibleName(/No changes/);
  await expect(page.getByText(/calculation you started on another page/)).toHaveCount(0);
  await switchTo(page, 'Beta');
  await expect(sessionMenu(page)).toHaveAccessibleName(/No changes/);

  // a file that is still being read when the analysis is left
  await page.goto('/#mapping');
  await page.evaluate(() => { const text = File.prototype.text, stream = File.prototype.stream, slow = () => new Promise((r) => setTimeout(r, 1500)); File.prototype.text = async function () { await slow(); return text.call(this); }; File.prototype.arrayBuffer = async function () { await slow(); return new Response(stream.call(this)).arrayBuffer(); }; });
  const samples = study().samples;
  await page.locator('main input[type=file]').first().setInputFiles({ name: 'stats.tsv', mimeType: 'text/plain', buffer: Buffer.from(['sample\ttotal_reads\tmapped_reads', ...samples.map((s) => `${s}\t1000\t900`)].join('\n')) });
  await switchTo(page, 'Alpha');
  await page.waitForTimeout(3000);
  await expect(openData(page)).toContainText('Alpha');
  await expect(sessionMenu(page)).toHaveAccessibleName(/No changes/);
});

test('local recovery keeps one copy for each analysis of the list, and its name is written only then', async ({ page }) => {
  await openAll(page, ['Alpha']);
  await branch(page, 'a');
  await openSession(page, file('Beta'));
  const stored = () => page.evaluate(async () => JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage), (await indexedDB.databases()).map((d) => d.name)]));
  expect(await stored()).not.toMatch(/Alpha|Beta|madame-analyses/);
  await sessionEntry(page, /^Local recovery settings/);
  const d = page.getByRole('dialog', { name: /Local recovery/ });
  await d.getByRole('checkbox').first().check();
  await d.getByRole('button', { name: 'Close' }).click();
  await branch(page, 'b');
  await expect(sessionMenu(page)).toHaveAccessibleName(/local copy/i, { timeout: 25_000 });
  for (const name of ['Alpha', 'Beta', 'Alpha', 'Beta']) await switchTo(page, name);
  await sessionEntry(page, /^Recent analyses/);
  const list = page.getByRole('dialog', { name: 'Recent analyses' });
  await expect(list.getByRole('listitem')).toHaveCount(2); // also of the one that was in the list before copies were switched on
  await list.getByRole('group', { name: 'Alpha' }).getByRole('button', { name: 'Open', exact: true }).click(); // it is open here: no second one
  await expect(openData(page)).toContainText('Alpha');
  await page.goto('/#workflow');
  await expect(page.getByRole('button', { name: 'Restore a', exact: true })).toBeVisible();
  expect(await listed(page)).toEqual(['Alpha', 'Beta', expect.stringContaining('IBD')]);
});

for (const width of [320, 390]) test(`the list fits a phone of ${width} px, light and dark`, async ({ page }) => {
  await page.setViewportSize({ width, height: 700 });
  const long = 'The gut microbiome of people with colorectal cancer in five countries, a pooled analysis';
  await openAll(page, [long, 'Beta', long]);
  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') await page.getByRole('button', { name: 'Theme: light' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await menu(page);
    await expect(rows(page)).toHaveCount(4);
    await expectNoSidewaysScroll(page, `menu at ${width}`);
    for (const b of await rows(page).locator('b').all()) expect((await b.boundingBox())!.height, 'two lines at most').toBeLessThan(45);
    for (const b of await group(page).getByRole('menuitem').all()) { const box = (await b.boundingBox())!; expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(43.99); /* Firefox gives 43.99997 for 44 */ expect(box.x + box.width).toBeLessThanOrEqual(width); }
    await page.keyboard.press('End');
    await expect(page.getByRole('menuitem', { name: /^New analysis/ })).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(sessionMenu(page)).toBeFocused();
  }
});

test('another button of the header can open the menu at the list', async ({ page }) => {
  await openAll(page, ['Alpha']);
  await page.evaluate(() => window.dispatchEvent(new Event('madame-open-analyses'))); // what showOpenAnalyses does
  await expect(row(page, 'Alpha')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sessionMenu(page)).toBeFocused();
  await sessionMenu(page).click();
  await expect(page.getByRole('menuitem', { name: /^Save session/ })).toBeFocused();
});

test('figures of the report and the settings history stay with their analysis', async ({ page }) => {
  await openAll(page, ['Alpha']);
  await page.locator('main').getByRole('button', { name: 'Add to ZIP' }).first().click();
  const figures = page.getByRole('button', { name: /^Remove/ }), history = page.locator('details').filter({ hasText: 'Settings history' }).locator('tbody tr');
  await page.goto('/#code');
  await expect(figures).toHaveCount(1);
  await page.goto('/#differential');
  await page.getByRole('button', { name: /Change the groups$/ }).click();
  await page.getByLabel('Reference group', { exact: true }).selectOption('Case');
  await page.keyboard.press('Escape');
  await page.goto('/#workflow');
  await page.getByText('Settings history').click();
  const earlier = await history.count();
  expect(earlier).toBeGreaterThan(1);
  await openSession(page, file('Beta', 'code'));
  await expect(page.getByText('No figures selected yet.')).toBeVisible();
  await page.goto('/#workflow');
  await expect(history).toHaveCount(1);
  await switchTo(page, 'Alpha');
  await expect(history).toHaveCount(earlier);
  await page.goto('/#code');
  await expect(figures).toHaveCount(1);
});

test('the line at the top says nothing about an analysis that is closed or not open any more', async ({ page }) => {
  await openAll(page, ['Alpha', 'Beta']);
  const banner = page.locator('.share-banner');
  await expect(banner.getByRole('button', { name: 'Restore Alpha' })).toBeVisible();
  await menu(page);
  await page.getByRole('menuitem', { name: 'Close Alpha' }).click();
  await page.keyboard.press('Escape');
  await expect(banner).toContainText('Opened the session');
  await expect(banner.getByRole('button', { name: /^Restore/ })).toHaveCount(0);
  await sessionEntry(page, /^New analysis/);
  await expect(openData(page)).toContainText('IBD');
  await expect(banner).toHaveCount(0);
  await expect(note(page).getByRole('button', { name: 'Restore Beta' })).toBeVisible();
});

test('a choice that a page makes after it was left does not reach the other analysis', async ({ page }) => {
  await openAll(page, ['Alpha']);
  await openSession(page, file('Beta', 'integration'));
  await page.evaluate(() => { const text = File.prototype.text, stream = File.prototype.stream, slow = () => new Promise((r) => setTimeout(r, 1500)); File.prototype.text = async function () { await slow(); return text.call(this); }; File.prototype.arrayBuffer = async function () { await slow(); return new Response(stream.call(this)).arrayBuffer(); }; });
  const { samples } = study(), rows = [1, 2, 3, 4, 5].map((k) => [`m${k}`, ...samples.map((_, j) => ((j * k) % 7) + 1)].join('\t'));
  await page.locator('main input[type=file]').first().setInputFiles({ name: 'metabolites.tsv', mimeType: 'text/plain', buffer: Buffer.from([['id', ...samples].join('\t'), ...rows].join('\n')) });
  await switchTo(page, 'Alpha');
  await page.waitForTimeout(3000);
  expect((await analysis(page)).kept).toBeUndefined();
});

test('the summary behind the name of the data leads to the other open analyses', async ({ page }) => {
  await page.goto('/#composition');
  const other = page.getByRole('button', { name: /^Switch analysis/ });
  await openData(page).click();
  await expect(page.getByRole('button', { name: 'Load other data' })).toBeVisible();
  await expect(other, 'one analysis has nothing to switch to').toHaveCount(0);
  await page.keyboard.press('Escape');
  await openSession(page, file('Alpha'));
  await openSession(page, file('Beta'));
  await openData(page).click();
  await expect(other).toHaveText('Switch analysis (3 open)');
  await other.click();
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Load other data' }), 'the summary has closed').toHaveCount(0);
  await row(page, 'Alpha').click();
  await expect(openData(page)).toContainText('Alpha');
});
