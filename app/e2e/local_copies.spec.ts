// Local copies in the IndexedDB of real browsers. The two modules run in an empty page on the address of the app, without the app
// around them; what they do with a fake IndexedDB is in src/test/bugs_local.ts.
import type { BrowserContext, Page } from '@playwright/test';
import { build } from 'esbuild';
import type { Autosave } from '../src/app/workspace/autosave';
import type { Workspace } from '../src/app/workspace/types';
import type * as Local from '../src/lib/io/localAnalyses';
import { expect, test } from './helpers';

/** What the page has as globals. `w` is the open workspace; `change` changes it and says so to the autosave. */
interface Lab {
  local: typeof Local; auto: Autosave; w: Workspace;
  workspace: (name: string, rows?: number, cols?: number) => Workspace;
  change: (more: Partial<Workspace>) => void; start: () => void; state: () => string;
}
type LabWindow = Window & { lab: Lab };

const SOURCE = `
  import * as local from './src/lib/io/localAnalyses';
  import { createAutosave } from './src/app/workspace/autosave';
  import { defaultSettings } from './src/lib/core/defaults';
  const auto = createAutosave({ rest: 150, most: 600, retry: 600 });
  let told = () => {};
  const lab = window.lab = {
    local, auto, w: null,
    workspace(name, rows = 4, cols = 6) {
      let seed = 1; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
      const features = Array.from({ length: rows }, (_, i) => 't' + i), samples = Array.from({ length: cols }, (_, j) => 's' + j);
      const dataset = { name, source: 'x.tsv', samples, features, counts: features.map(() => samples.map(() => (rnd() < 0.7 ? 0 : Math.floor(rnd() * 5000)))), isRelative: false, notes: [], ref: { kind: 'upload' },
        taxonomy: Object.fromEntries(features.map((f) => [f, ['Bacteria', 'Phylum', 'Class', 'Order', 'Family', 'Genus ' + f, '']])), metadata: Object.fromEntries(samples.map((s, j) => [s, { group: j % 2 ? 'x' : 'y' }])), metaFields: ['group'] };
      return { dataset, settings: defaultSettings(dataset), tab: 'beta', selected: [], branches: [], lists: [], palette: 'a', kept: {}, figureStyles: {}, figureColors: {}, texts: {}, studies: [], rResults: null };
    },
    change(more) { lab.w = { ...lab.w, ...more }; told(); },
    start() { auto.start(() => lab.w, (f) => { told = f; return () => {}; }); },
    state: () => auto.status().state,
  };`;
let script = '';
test.beforeAll(async () => {
  const out = await build({ stdin: { contents: SOURCE, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, format: 'iife', target: 'es2022', write: false, logLevel: 'warning' });
  script = out.outputFiles[0].text;
});

const serve = (context: BrowserContext) => context.route('**/local-copies-lab*', (r) => r.fulfill(r.request().url().endsWith('.js')
  ? { body: script, contentType: 'text/javascript' } : { body: '<!doctype html><meta charset="utf-8"><title>lab</title><script src="/local-copies-lab.js"></script>', contentType: 'text/html' }));
async function lab(context: BrowserContext, name = 'Gut study') {
  const page = await context.newPage();
  await page.goto('/local-copies-lab');
  await page.evaluate((n) => { const { lab } = window as unknown as LabWindow; lab.w = lab.workspace(n); lab.start(); }, name);
  return page;
}
const on = (page: Page, yes = true) => page.evaluate((v) => (window as unknown as LabWindow).lab.local.setLocalSetting({ on: v, days: '7' }), yes);
const state = (page: Page, is: string) => expect.poll(() => page.evaluate(() => (window as unknown as LabWindow).lab.state())).toBe(is);
const change = (page: Page, palette: string) => page.evaluate((p) => (window as unknown as LabWindow).lab.change({ palette: p }), palette);
const list = (page: Page) => page.evaluate(() => (window as unknown as LabWindow).lab.local.list());
const traces = (page: Page) => page.evaluate(async () => ({ databases: (await indexedDB.databases()).map((d) => d.name), local: Object.keys(localStorage), session: Object.keys(sessionStorage), caches: await caches.keys() }));
const NOTHING = { databases: [], local: [], session: [], caches: [] };

test.beforeEach(({ context }) => serve(context));

test('while the setting is off nothing is written: no database, no key, no name', async ({ context }) => {
  const page = await lab(context);
  for (const p of ['b', 'c']) { await change(page, p); await page.waitForTimeout(300); }
  await page.evaluate(async () => {
    const { lab } = window as unknown as LabWindow;
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pagehide'));
    await lab.auto.flush(); await lab.local.list(); await lab.local.sizes(); await lab.local.expire(); await lab.local.localSupport(); await lab.local.removeAll();
    lab.local.setLocalSetting({ on: false, days: '30' });
  });
  expect(await traces(page)).toEqual(NOTHING);
  expect(await page.evaluate(() => (window as unknown as LabWindow).lab.local.put('x', (window as unknown as LabWindow).lab.w).catch((e) => e.kind))).toBe('off');
  await page.reload();
  expect(await traces(page)).toEqual(NOTHING);
});

test('a copy outlives a reload, opens as it was, and goes when it is switched off', async ({ context }) => {
  const page = await lab(context);
  await on(page);
  await state(page, 'local');
  await change(page, 'b'); await state(page, 'local');
  const id = await page.evaluate(() => (window as unknown as LabWindow).lab.auto.current());
  await page.reload();
  const back = await page.evaluate(async () => {
    const { lab } = window as unknown as LabWindow, mine = lab.auto.current()!, { workspace, notes } = await lab.local.get(mine), w = lab.workspace('Gut study');
    lab.w = workspace; lab.start();
    return { mine, notes, adopted: await lab.auto.adopt(mine, workspace), same: JSON.stringify(workspace.dataset.counts) === JSON.stringify(w.dataset.counts), palette: workspace.palette, settings: JSON.stringify(workspace.settings) === JSON.stringify(w.settings) };
  });
  expect(back).toEqual({ mine: id, notes: [], adopted: true, same: true, palette: 'b', settings: true });
  await change(page, 'c'); await state(page, 'local');
  const all = await list(page);
  expect(all.map((e) => [e.id, e.name, e.samples, e.features, e.inUse])).toEqual([[id, 'Gut study', 6, 4, undefined]]);
  await on(page, false);
  await state(page, 'off');
  expect((await list(page)).length, 'switched off, the copies stay until they are deleted').toBe(1);
  await page.evaluate(() => (window as unknown as LabWindow).lab.local.removeAll());
  await change(page, 'd'); await page.waitForTimeout(300);
  expect(await traces(page)).toEqual(NOTHING);
});

test('what changed just before the page is left is in the copy', async ({ context }) => {
  const page = await lab(context), other = await lab(context, 'Other');
  await on(page);
  await state(page, 'local');
  await page.evaluate(() => { (window as unknown as LabWindow).lab.change({ palette: 'last' }); location.href = '/local-copies-lab?next'; });
  await page.waitForURL(/next/);
  const palettes = () => other.evaluate(async () => { const { lab } = window as unknown as LabWindow, all = await lab.local.list(); return Promise.all(all.filter((e) => e.name === 'Gut study').map(async (e) => (await lab.local.get(e.id)).workspace.palette)); });
  await expect.poll(palettes).toEqual(['last']);
});

test('tabs keep copies of their own, also a duplicated one, and hear of each other', async ({ context }) => {
  const one = await lab(context, 'One');
  await on(one); await state(one, 'local');
  // a tab opened by a page starts with its sessionStorage, as a duplicated tab does
  const [two] = await Promise.all([context.waitForEvent('page'), one.evaluate(() => { window.open('/local-copies-lab'); })]);
  await two.waitForFunction(() => 'lab' in window);
  const first = await one.evaluate(() => (window as unknown as LabWindow).lab.auto.current());
  expect(await two.evaluate(() => (window as unknown as LabWindow).lab.auto.current()), 'the duplicate remembers the same copy').toBe(first);
  await two.evaluate(() => { const { lab } = window as unknown as LabWindow; lab.w = lab.workspace('Two'); lab.start(); });
  await state(two, 'local');
  expect(await two.evaluate((id) => (window as unknown as LabWindow).lab.auto.adopt(id!), first), 'in use in the first tab').toBe(false);
  await change(one, 'b'); await state(one, 'local');
  expect((await list(two)).map((e) => [e.name, e.inUse]).sort()).toEqual([['One', true], ['Two', undefined]]);

  // old, but open in a tab
  expect(await two.evaluate(() => (window as unknown as LabWindow).lab.local.expire(Date.now() + 9 * 864e5))).toBe(0);
  // deleted in one tab: the other writes all of it again with its next change
  await two.evaluate((id) => (window as unknown as LabWindow).lab.local.remove(id!), first);
  await state(one, 'unsaved');
  await change(one, 'c'); await state(one, 'local');
  expect(await two.evaluate(async (id) => (await (window as unknown as LabWindow).lab.local.get(id!)).workspace.palette, first)).toBe('c');
  // a name given in another tab stays
  await two.evaluate((id) => (window as unknown as LabWindow).lab.local.rename(id!, 'My name'), first);
  await change(one, 'd'); await state(one, 'local');
  expect((await list(two)).find((e) => e.id === first)?.name).toBe('My name');

  // switched off in one tab: the other stops, and its open connection does not hold up the deletion
  await on(two, false);
  await state(one, 'off');
  await two.evaluate(() => (window as unknown as LabWindow).lab.local.removeAll());
  await change(one, 'e'); await one.waitForTimeout(300);
  expect(await traces(one)).toEqual(NOTHING);
  await two.close();
  // the lock of a closed tab is free again
  await on(one); await state(one, 'local');
});

test('a closed tab frees its copy for another one', async ({ context }) => {
  const one = await lab(context, 'One'), two = await lab(context, 'Two');
  await on(one); await state(one, 'local'); await state(two, 'local');
  const id = (await list(two)).find((e) => e.name === 'One')!.id;
  await one.close();
  await expect.poll(async () => (await list(two)).find((e) => e.id === id)?.inUse).toBe(undefined);
  expect(await two.evaluate((x) => (window as unknown as LabWindow).lab.auto.adopt(x), id)).toBe(true);
});

test('a deleted database, a newer one and a full one', async ({ context, browserName }) => {
  const page = await lab(context), other = await lab(context, 'Other');
  // room for small copies only; Chrome looks at the limit before the database is opened
  if (browserName === 'chromium') await (await context.newCDPSession(page)).send('Storage.overrideQuotaForOrigin', { origin: new URL(page.url()).origin, quotaSize: 1_000_000 });
  await on(page); await state(page, 'local'); await state(other, 'local');
  await other.evaluate(() => new Promise((done, fail) => { const r = indexedDB.deleteDatabase('madame-analyses'); r.onsuccess = done; r.onerror = fail; }));
  await change(page, 'b'); await state(page, 'local');
  expect((await list(page)).map((e) => e.name)).toEqual(['Gut study']);

  // full: the older copy stays
  const id = (await list(page))[0].id;
  if (browserName !== 'chromium') await page.evaluate(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...a) { if (this.name === 'state') throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, a); }; });
  const save = (to: string) => page.evaluate(async (x) => { const { lab } = window as unknown as LabWindow; return lab.local.put(x, { ...lab.workspace('Large', 1500, 500), palette: 'z' }).then(() => 'written', (e) => e.kind); }, to);
  expect(await save(id)).toBe('quota');
  expect((await list(other)).map((e) => e.name)).toEqual(['Gut study']);
  expect(await other.evaluate(async (x) => (await (window as unknown as LabWindow).lab.local.get(x)).workspace.palette, id)).toBe('b');

  // a newer MADAME in another tab raises the version: this tab lets it, and says so
  await other.evaluate(() => new Promise<void>((done, fail) => { const r = indexedDB.open('madame-analyses', 2); r.onsuccess = () => { r.result.close(); done(); }; r.onerror = () => fail(r.error); }));
  await change(page, 'c'); await state(page, 'unavailable');
  expect(await page.evaluate(() => (window as unknown as LabWindow).lab.auto.status().problem)).toContain('newer version');
});

test('a browser without the storage says so and goes on', async ({ context }) => {
  await context.addInitScript(() => Object.defineProperty(window, 'indexedDB', { get() { throw new DOMException('no', 'SecurityError'); } }));
  const page = await lab(context);
  await on(page);
  await state(page, 'unavailable');
  expect(await page.evaluate(() => (window as unknown as LabWindow).lab.auto.status().problem)).toContain('private window');
});

test('a table of 2,000 by 1,000 does not stop the page', async ({ context }, info) => {
  const page = await lab(context);
  await on(page); await state(page, 'local');
  const r = await page.evaluate(async () => {
    const { lab } = window as unknown as LabWindow, w = lab.workspace('Large', 2000, 1000);
    // the longest time that the page could not do anything else
    const watch = async <T,>(work: () => Promise<T>) => {
      let going = true, longest = 0, before = performance.now(); const began = before, c = new MessageChannel();
      c.port1.onmessage = () => { const t = performance.now(); longest = Math.max(longest, t - before); before = t; if (going) c.port2.postMessage(0); else c.port1.close(); };
      c.port2.postMessage(0);
      const out = await work(); await new Promise((d) => setTimeout(d, 20)); going = false;
      return { out, pause: Math.round(longest), all: Math.round(performance.now() - began - 20) };
    };
    const save = await watch(() => lab.local.put('large', w)), again = await watch(() => lab.local.put('large', { ...w, palette: 'b' })), open = await watch(() => lab.local.get('large'));
    const t = performance.now(), last = lab.local.put('last', w, { atOnce: true }), atOnce = Math.round(performance.now() - t);
    await last;
    return { bytes: save.out.bytes, save: [save.pause, save.all], again: [again.pause, again.all], open: [open.pause, open.all], atOnce, same: open.out.workspace.dataset.counts.every((row, i) => row.every((v, j) => v === w.dataset.counts[i][j])) };
  });
  console.log(`${info.project.name || 'browser'} 2,000 x 1,000, [longest pause, all] in ms: save ${r.save}, save again ${r.again}, open ${r.open}; on leaving the page ${r.atOnce}; ${r.bytes} bytes`);
  expect(r.same).toBe(true);
  expect(r.save[0], 'longest pause while it is saved').toBeLessThan(400);
  expect(r.again[0], 'longest pause when only a choice changed').toBeLessThan(200);
});
