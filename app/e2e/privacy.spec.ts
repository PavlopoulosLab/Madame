// Local execution: the analysis of an uploaded table sends nothing. A table whose sample names, taxa and metadata carry a
// marker is loaded, every page is opened and its computations are started, while every request of the browser (pages and
// Web Workers) is recorded. Allowed are only GET requests, without a query and a body, for files of the build, and two
// fixed questions to MADAME's own server about what it offers. What the user can send on purpose is in validation/PRIVACY.md.
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test as plain, type BrowserContext, type Page } from '@playwright/test';
import { TABS, WORKSPACE } from '../src/app/navigation';
import { sessionEntry, choose, expect, study, test, textFile } from './helpers';

const MARK = 'ZQXMARK7';
const BUILD = process.env.MADAME_STATIC || 'dist';
const STATUS = ['/api/v1/r/status', '/api/v1/health'];
/** the headers a browser sets by itself; anything else could carry data */
const USUAL_HEADERS = /^(:.*|sec-.*|accept.*|if-.*|host|connection|user-agent|referer|origin|cache-control|pragma|range|priority|upgrade-insecure-requests|purpose)$/;

interface Sent { method: string; url: string; body: string | null; headers: Record<string, string> }
function record(context: BrowserContext) {
  const sent: Sent[] = [];
  context.on('request', (r) => sent.push({ method: r.method(), url: r.url(), body: r.postDataBuffer()?.toString('latin1') ?? null, headers: r.headers() }));
  const sockets = (p: Page) => p.on('websocket', (w) => sent.push({ method: 'WEBSOCKET', url: w.url(), body: null, headers: {} }));
  context.pages().forEach(sockets); // the page of the test is open already
  context.on('page', sockets);
  return sent;
}

/** Why a request is not one for a file of the app; nothing for a request that is. */
function problems({ method, url, body, headers }: Sent, origin: string): string[] {
  const u = new URL(url);
  if (u.protocol === 'blob:' || u.protocol === 'data:') return []; // made and read inside the browser
  const path = decodeURIComponent(u.pathname), file = join(BUILD, path === '/' ? 'index.html' : path);
  return [
    u.origin !== origin && 'goes to another origin',
    method !== 'GET' && `is a ${method} request`,
    body !== null && 'has a body',
    u.search !== '' && 'has a query',
    !STATUS.includes(path) && !(existsSync(file) && statSync(file).isFile()) && 'is not for a file of the app',
    Object.keys(headers).some((h) => !USUAL_HEADERS.test(h)) && `has other headers than usual: ${Object.keys(headers).filter((h) => !USUAL_HEADERS.test(h))}`,
    (decodeURIComponent(url) + body + JSON.stringify(headers)).toUpperCase().includes(MARK) && 'carries the marker',
  ].filter((x): x is string => !!x).map((x) => `${method} ${url} ${x}`);
}
const allProblems = (sent: Sent[], page: Page) => sent.flatMap((s) => problems(s, new URL(page.url()).origin));

/** The study of the other tests, with the marker in every name, and with subjects, days and a number for the pages that need them. */
async function loadMarked(page: Page) {
  const { samples, group, taxa, counts } = study(), names = samples.map((s) => `${MARK}_${s}`);
  const lineage = (t: string) => `k__Bacteria; p__${MARK}phylum; c__Class; o__Order; f__Family; g__${MARK}${t}`;
  await page.goto('/#data');
  await choose(page, 'Abundance table', textFile(`${MARK}.tsv`, [['#OTU ID', ...names, 'taxonomy'], ...taxa.map((t, i) => [`${MARK}otu${i}`, ...counts[i], lineage(t)])].map((r) => r.join('\t')).join('\n')));
  await choose(page, 'Sample metadata', textFile(`${MARK}_metadata.tsv`, [`sample\tgroup\tbatch\tsubject\tday\tage`,
    ...names.map((s, j) => [s, `${MARK}${group[j]}`, `${MARK}b${(j % 2) + 1}`, `${MARK}P${j % 8}`, j < 8 ? 0 : 7 + (j % 2) * 7, 20 + ((j * 7) % 40)].join('\t'))].join('\n')));
  await page.locator('.load-row').getByRole('button', { name: 'Load data' }).click();
  await expect(page.getByRole('heading', { name: 'Data loaded' })).toBeVisible();
}

/** Waits until no computation of the page is running; a running one shows a Cancel button. */
async function settled(page: Page) {
  await page.waitForTimeout(400); // computations that start with the page need a moment to begin
  await expect(page.locator('main').getByRole('button', { name: /^Cancel/ })).toHaveCount(0, { timeout: 120_000 });
}
const START = /^(Run (?!.* in R$)|Fit |Train |Test |Estimate |Start$|Compare (each|selected models|the three))/;
/** Computations that wait for a button (the others start with the page): these must have been started. */
const STARTED: Record<string, RegExp[]> = {
  batch: [/^Estimate the correction/], network: [/^Test the edges/], sources: [/^Estimate source contributions/], ml: [/^Train and evaluate/, /^Compare selected models/],
  longitudinal: [/^Test trend/, /^Compare each/],
};

/** Opens every section and inner tab of the page and starts every computation it offers. Returns the names of the buttons used. */
async function useEverything(page: Page, id: string): Promise<string[]> {
  const main = page.locator('main'), done = new Set<string>(), pressed: string[] = [];
  const usable = (role: 'button' | 'tab', name: string | RegExp) => main.getByRole(role, { name, exact: typeof name === 'string' }).and(page.locator(':enabled:visible'));
  const open = async () => {
    await expect(page.getByText('Opening the page…')).toHaveCount(0);
    await settled(page);
    await page.evaluate(() => document.querySelectorAll<HTMLElement>('main [data-closed] .fold h2 button, main details:not([open]) > summary').forEach((b) => b.click()));
    for (;;) {
      await settled(page);
      const name = (await usable('button', START).allInnerTexts()).map((x) => x.trim()).find((n) => !done.has(n));
      if (!name) return;
      done.add(name);
      // a computation that began by itself has turned this button into Cancel in the meantime
      if (await usable('button', name).first().click({ timeout: 3000 }).then(() => true, () => false)) pressed.push(name);
      await settled(page);
      if (new URL(page.url()).hash !== `#${id}`) await page.goto(`/#${id}`); // some results open on another page
    }
  };
  await open();
  for (const name of await main.getByRole('tab').and(page.locator(':visible')).allInnerTexts()) {
    const tab = main.getByRole('tab').and(page.locator(':visible')).filter({ hasText: name.split('\n')[0] }).first();
    if (!(await tab.count())) continue;
    await tab.click();
    if (new URL(page.url()).hash === `#${id}`) await open();
    else await page.goto(`/#${id}`); // that tab is a page of its own, visited in its turn
  }
  return pressed;
}

test.describe.configure({ timeout: 300_000 });
test.use({ actionTimeout: 20_000 });

for (const group of WORKSPACE) {
  test(`${group.label}: an uploaded table stays in the browser`, async ({ page, context }, info) => {
    const sent = record(context);
    await loadMarked(page);
    for (const { id } of group.tabs) {
      await page.goto(`/#${id}`);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      if (id === 'meta') for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Add the current dataset' }).click();
      const pressed = await useEverything(page, id);
      for (const name of STARTED[id] ?? []) expect(pressed.some((p) => name.test(p)), `${id}: ${name} was started`).toBe(true);
      if (id === 'differential') await expect(page.locator('#da-answer')).toHaveText(`2 of 20 taxa meet the agreement rule, ${MARK}Case vs ${MARK}Control`);
      if (id === 'meta') await expect(page.getByRole('heading', { name: 'Every pooled taxon' })).toBeVisible();
      await expect(page.locator('main')).not.toContainText(/could not be shown|Something went wrong/i);
      info.annotations.push({ type: id, description: pressed.join('; ') || 'computed on opening, or nothing to compute' });
    }
    expect(allProblems(sent, page)).toEqual([]);
    expect(sent.length).toBeGreaterThan(5);
    info.annotations.push({ type: 'requests', description: `${sent.length}; to the API: ${sent.map((s) => new URL(s.url).pathname).filter((p) => STATUS.includes(p)).join(', ') || 'none'}` });
  });
}

test('a settings link, a session, tables and the ZIP are made in the browser', async ({ page, context }) => {
  const sent = record(context);
  await loadMarked(page);
  await page.goto('/#code');
  for (const name of [/^Download analysis ZIP/, /Save session/]) {
    const file = page.waitForEvent('download');
    if (name.source.includes('session')) await sessionEntry(page, name); else await page.getByRole('button', { name }).first().click();
    expect((await file).url()).toMatch(/^blob:/);
  }
  await page.getByRole('button', { name: /^Share/ }).first().click();
  await expect(page.getByRole('textbox', { name: /^Link \(/ })).toHaveValue(/#s=1\./);
  expect(allProblems(sent, page)).toEqual([]);
});

// The pages for other kinds of data have no use for a small taxon table: here they compute on their own examples.
for (const [id, button] of [['mapping', 'Load the genome example'], ['qc', 'Load the low-biomass example'], ['absolute', 'Load an example with loads'], ['functions', 'Load the functional example'], ['resistome', 'Load the simulated example'],
  ['mags', 'Load the MAG example'], ['strains', /^Load the simulated mother/], ['virome', 'Load the IBD virome example'], ['crispr', /^Load the /], ['integration', /^Load the 16S/]] as const) {
  if (!TABS.some((t) => t.id === id)) continue; // a page that this version does not offer
  test(`${id}: the example of the page is computed in the browser`, async ({ page, context }) => {
    const sent = record(context);
    await page.goto(`/#${id}`);
    const open = page.getByRole('banner').locator('.data-badge'), before = await open.innerText();
    await page.locator('main').getByRole('button', { name: button }).first().click();
    await expect(open).not.toHaveText(before, { useInnerText: true });
    await page.goto(`/#${id}`);
    await useEverything(page, id);
    expect(allProblems(sent, page)).toEqual([]);
  });
}

/** Opens the network of the marked study, whose buttons send it to other tools. */
async function openNetwork(page: Page) {
  await loadMarked(page);
  await page.goto('/#network');
  await settled(page);
  await expect(page.getByRole('button', { name: 'Open in Arena3D' }).first()).toBeEnabled();
}

test('a network leaves the browser only after a question, and goes to the named tool only', async ({ page, context }) => {
  await openNetwork(page);
  // files of the app itself may still arrive while the browser is idle (fetchAhead); everything else counts
  const all = record(context), asked: string[] = [], origin = new URL(page.url()).origin, left = () => all.filter((s) => problems(s, origin).length > 0);
  let agree = false;
  page.on('dialog', (d) => { asked.push(d.message()); void (agree ? d.accept() : d.dismiss()); });
  const headers = { 'access-control-allow-origin': '*' };
  await context.route('https://www.arena3d.org/**', (route) => route.fulfill({ headers, json: { url: 'https://www.arena3d.org/?f=1' } }));
  await context.route('https://normaviz.org/**', (route) => route.fulfill({ headers, json: { url: 'https://normaviz.org/?t=1', expiresInHours: 24 } }));
  await page.getByRole('button', { name: 'Open in Arena3D' }).first().click();
  await page.getByRole('button', { name: 'Open in NORMA' }).first().click();
  expect(asked).toHaveLength(2);
  for (const q of asked) expect(q).toMatch(/straight from your browser .* sees your internet address/);
  expect(left(), 'nothing is sent when the user says no').toEqual([]);

  agree = true;
  await page.getByRole('button', { name: 'Open in Arena3D' }).first().click();
  await expect(page.getByRole('link', { name: 'Open the network in Arena3D' })).toHaveAttribute('href', 'https://www.arena3d.org/?f=1');
  await page.getByRole('button', { name: 'Open in NORMA' }).first().click();
  await expect(page.getByRole('link', { name: 'Open the network in NORMA' })).toHaveAttribute('href', 'https://normaviz.org/?t=1');
  const sent = left();
  expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual(['POST https://www.arena3d.org/api/open', 'POST https://normaviz.org/api/external']);
  const [arena, norma] = sent.map((s) => JSON.parse(s.body!));
  expect(Object.keys(arena).sort()).toEqual(['edges', 'layout']);
  expect(Object.keys(norma).sort()).toEqual(['edges', 'groups', 'name']);
  for (const s of sent) expect(s.headers.referer, 'the tool does not see the address of the page').toBeUndefined();
});

// not the quiet test: a refusal is an error in the console of every browser
plain('the refusal of a tool is shown in its own words', async ({ page }) => {
  await openNetwork(page);
  page.on('dialog', (d) => d.accept());
  await page.route('https://normaviz.org/**', (route) => route.fulfill({ status: 429, headers: { 'access-control-allow-origin': '*' }, json: { message: 'Too many networks are held for your address.' } }));
  await page.getByRole('button', { name: 'Open in NORMA' }).first().click();
  await expect(page.getByRole('alert').filter({ hasText: 'Too many networks are held for your address.' })).toBeVisible();
});

test('a search of MGnify sends the search words, and nothing of the open data', async ({ page, context }) => {
  await loadMarked(page);
  const sent = record(context);
  await page.route('**/relay/mgnify/**', (route) => route.fulfill({ json: { count: 0, items: [] } }));
  await page.goto('/#public');
  await page.getByLabel('Keywords or accession').fill('gut');
  await page.getByRole('button', { name: 'Search MGnify' }).click();
  await expect(page.getByText('No study matches')).toBeVisible();
  const asked = sent.filter((s) => s.url.includes('/relay/'));
  expect(asked).toHaveLength(1);
  expect(problems(asked[0], new URL(page.url()).origin).map((x) => x.split(asked[0].url)[1])).toEqual([' has a query', ' is not for a file of the app']);
  expect(allProblems(sent.filter((s) => !s.url.includes('/relay/')), page)).toEqual([]);
});

// Without these, the tests above could pass because the recorder sees nothing.
plain('the recorder notices what must not happen, and the server lets no page call another site', async ({ page, context }) => {
  const sent = record(context);
  await page.goto('/#data');
  await context.route('**/leak**', (route) => route.fulfill({ body: 'ok' }));
  const before = sent.length;
  await page.evaluate(async (mark) => {
    await fetch('/leak', { method: 'POST', body: mark });
    await fetch(`/leak?x=${mark}`);
    await fetch('/leak', { headers: { 'X-Note': mark } });
    const code = `fetch(${JSON.stringify(`${location.origin}/leak/${mark}`)}).finally(() => postMessage(1))`;
    await new Promise((r) => { new Worker(URL.createObjectURL(new Blob([code]))).onmessage = r; });
    navigator.sendBeacon('/leak', mark);
    await new Promise((r) => { new WebSocket(`ws://${location.host}/leak/${mark}`).onclose = r; });
  }, MARK);
  await expect.poll(() => sent.slice(before).filter((s) => s.url.includes('/leak')).length).toBe(6);
  const seen = sent.slice(before).filter((s) => s.url.includes('/leak')).map((s) => problems(s, new URL(page.url()).origin).join(' | '));
  expect(seen[0]).toMatch(/is a POST request.*has a body.*carries the marker/);
  expect(seen[1]).toMatch(/has a query.*carries the marker/);
  expect(seen[2]).toMatch(/other headers than usual: x-note.*carries the marker/);
  expect(seen[3]).toMatch(/not for a file of the app.*carries the marker/);
  // the browser sends a beacon when it likes, before or after the socket
  const [socket, beacon] = seen.slice(4).sort((a, b) => Number(b.includes('WEBSOCKET')) - Number(a.includes('WEBSOCKET')));
  expect(beacon).toMatch(/is a POST request.*has a body.*carries the marker/);
  expect(socket).toMatch(/goes to another origin.*is a WEBSOCKET request.*carries the marker/);
  // .invalid is reserved and never exists; the Content Security Policy refuses the call before that matters
  const refused = page.evaluate(() => new Promise<string>((r) => { document.addEventListener('securitypolicyviolation', (e) => r(e.effectiveDirective)); fetch('https://madame.invalid/').catch(() => undefined); }));
  expect(await refused).toBe('connect-src');
});
