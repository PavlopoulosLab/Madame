// Other tabs, sources that do not answer, reloads, and the copies that a user can keep in the browser.
import { test as plain, type Page } from '@playwright/test';
import { analysis } from './sessionSteps';
import { expect, openData, openSession, question, session, sessionEntry, sessionMenu, study, test } from './helpers';

const traces = (page: Page) => page.evaluate(async () => ({ databases: (await indexedDB.databases()).map((d) => d.name), copies: localStorage.getItem('madame-local-copies'), session: Object.keys(sessionStorage) }));
const dialog = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name });
async function keepCopies(page: Page) {
  await sessionEntry(page, /^Local recovery settings/);
  await dialog(page, /Local recovery/i).getByRole('checkbox').first().check();
  await dialog(page, /Local recovery/i).getByRole('button', { name: /^(Close|Done)$/ }).click();
}
const open = async (page: Page) => { await page.goto('/#composition'); await openSession(page, session('composition', study())); };
const branch = async (page: Page, name: string) => { await page.goto('/#workflow'); await page.getByLabel('Name for these settings').fill(name); await page.getByRole('button', { name: 'Save settings' }).click(); };
const copied = (page: Page) => expect(sessionMenu(page)).toHaveAccessibleName(/local copy/i, { timeout: 25_000 });

test('11: an example opens in another tab, and this tab keeps its analysis', async ({ page, context }) => {
  await open(page);
  await branch(page, 'x');
  await page.goto('/#data/tutorial');
  const [other] = await Promise.all([context.waitForEvent('page'), page.getByRole('button', { name: 'Open in another tab: Antibiotic time course' }).click()]);
  await expect(openData(other)).toContainText('time course');
  await expect(other).toHaveURL(/#longitudinal$/);
  await expect(question(other)).toHaveCount(0);
  await expect(openData(page)).toContainText('17');
  await other.reload();
  await expect(openData(other)).toContainText(/IBD/); // the address was used once
});

// the browser itself logs the answer 404, so without the check of the console
plain('14: a study that cannot be reached is said, and nothing is replaced', async ({ page }) => {
  await open(page);
  await page.goto('/#data/real');
  await page.route('https://raw.githubusercontent.com/**', (r) => r.fulfill({ status: 404, body: '' , headers: { 'access-control-allow-origin': '*' } }));
  await page.locator('.study-cards .result').filter({ hasText: 'GitHub' }).first().getByRole('button', { name: /^Load/ }).first().click();
  await expect(page.locator('main').getByRole('alert')).toBeVisible();
  await expect(openData(page)).toContainText('17');
});

test('18: a reload asks when there is unsaved work', async ({ page }) => {
  let asked = 0;
  page.on('dialog', (d) => { asked++; void d.accept(); });
  await page.goto('/#data/tutorial');
  await expect(page.getByRole('button', { name: /^Load and open/ }).first()).toBeVisible(); // Safari reports files that a reload cut off
  await page.reload();
  expect(asked).toBe(0);
  await open(page);
  await branch(page, 'x');
  await page.reload();
  expect(asked).toBe(1);
});

test('20: before the user says yes nothing is stored, and after a no with deletion nothing is left', async ({ page }) => {
  await open(page);
  await branch(page, 'x');
  await page.waitForTimeout(2500);
  expect(await traces(page)).toEqual({ databases: [], copies: null, session: [] });
  await keepCopies(page);
  await copied(page);
  await sessionEntry(page, /^Local recovery settings/);
  const d = dialog(page, /Local recovery/i);
  await d.getByRole('checkbox').first().click();
  await d.getByRole('button', { name: /delete/i }).first().click();
  await expect(d.getByRole('checkbox').first()).not.toBeChecked();
  await expect.poll(async () => page.evaluate(async () => { const names = (await indexedDB.databases()).map((x) => x.name); if (!names.length) return 0; return new Promise((done) => { const r = indexedDB.open('madame-analyses'); r.onsuccess = () => { const all = [...r.result.objectStoreNames]; if (!all.length) return done(0); const t = r.result.transaction(all), counts: number[] = []; all.forEach((s) => { t.objectStore(s).count().onsuccess = (e) => counts.push((e.target as IDBRequest).result); }); t.oncomplete = () => { r.result.close(); done(counts.reduce((a, b) => a + b, 0)); }; }; }); })).toBe(0);
});

test('19, 23, 24: an analysis comes back after a reload, and copies are deleted one by one or all', async ({ page }) => {
  page.on('dialog', (d) => void d.accept());
  await open(page);
  await branch(page, 'Kept');
  const before = await analysis(page);
  await keepCopies(page);
  await branch(page, 'Kept later');
  await copied(page);
  await page.reload();
  await page.goto('/#home');
  const back = page.getByRole('region', { name: 'Continue your analysis' });
  await expect(back).toContainText(/samples, last saved/);
  await back.getByRole('button', { name: 'Recent analyses' }).click();
  await expect(dialog(page, 'Recent analyses').getByRole('listitem')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await back.getByRole('button', { name: 'Resume analysis' }).click();
  await expect(openData(page)).toContainText('17');
  const { snapshots, ...rest } = await analysis(page);
  expect(snapshots.map((s: { name: string }) => s.name)).toEqual(['Kept later', 'Kept']);
  expect({ ...rest, snapshots: before.snapshots }).toEqual(before);
  await sessionEntry(page, /^Recent analyses/);
  const list = dialog(page, 'Recent analyses');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await list.getByRole('button', { name: /^Delete(?! all)/ }).first().click();
  await list.getByRole('group').getByRole('button', { name: /^Delete/ }).click();
  await expect(list.getByRole('listitem')).toHaveCount(0);
});

test('21, 22: without a database, or without room, the analysis stays open and the state says so', async ({ page }) => {
  await page.addInitScript(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...a: Parameters<typeof put>) { if ((window as unknown as { full?: boolean }).full) throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, a); }; });
  await open(page);
  await page.evaluate(() => { (window as unknown as { full: boolean }).full = true; });
  await keepCopies(page);
  await branch(page, 'x');
  await expect(sessionMenu(page)).toHaveAccessibleName(/no local copy|not saved|failed/i, { timeout: 25_000 });
  await expect(openData(page)).toContainText('17');
  await sessionEntry(page, /^Local recovery settings/);
  await expect(dialog(page, /Local recovery/i)).toContainText('The browser has no room left for this local copy');
});

test('25: two tabs keep two copies', async ({ page, context }) => {
  await open(page);
  await branch(page, 'one');
  await keepCopies(page);
  await copied(page);
  const other = await context.newPage();
  await open(other);
  await branch(other, 'two');
  await copied(other);
  await sessionEntry(other, /^Recent analyses/);
  await expect(dialog(other, 'Recent analyses').getByRole('listitem')).toHaveCount(2);
});
