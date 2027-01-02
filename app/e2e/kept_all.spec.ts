// Choices on all pages together. A session file may come from anybody: kept choices of a wrong type, with unknown words or with very
// long texts must not break a page or change what it shows. And looking at pages, with any data, is no work that could be lost.
import { readdirSync, readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { TABS } from '../src/app/navigation';
import { analysis } from './sessionSteps';
import { expect, openData, openSession, question, session, sessionMenu, study, test } from './helpers';

const SRC = new URL('../src', import.meta.url);
/** every name that a page gives to useKept; the changing part of a name is filled with the titles of figures */
const NAMES = (() => {
  const code = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(new URL(`src/${f}`, new URL('..', import.meta.url)), 'utf8')).join('\n');
  const found = [...code.matchAll(/use(?:Kept|Choice)\b[^\n(]{0,200}?\((?:!pair, )?(?:'([^'\n]+)'|`([^`\n]+)`)/g)].map((m) => m[1] ?? m[2]);
  const titles = ['Network', 'List–taxon network', 'Taxon–feature network', 'Virus–host network', 'Strain-sharing network', 'rpca_biplot', 'dbrda_Bray–Curtis', 'dbrda_Aitchison', 'lists_upset', 'core_upset', 'upset', 'missing_together', 'cross_study_overlap',
    'group_prevalence', 'cross_study_prevalence', 'meta_changes', 'changes', 'diagnosis'];
  return [...new Set(found.flatMap((n) => (n.includes('${') ? titles.map((t) => n.replace(/\$\{[^}]*\}/g, t)) : [n])))];
})();

const all = (v: unknown) => Object.fromEntries(NAMES.map((n) => [n, v]));
const every = (rest: number, v: unknown) => Object.fromEntries(NAMES.filter((_, i) => i % 3 === rest).map((n) => [n, v]));
/** the fields of every kept object, each with something wrong */
const PARTS = { kind: 'gone', name: 'gone', key: 'gone', f: 'gone', k: 'gone', dir: 5, show: 'gone', membership: 'gone', detection: -1, prevalence: 9, atLeast: -3, off: ['gone'], counting: 'gone', sort: 'gone', order: 'gone', own: ['gone'],
  minSize: -1, minDegree: 0.5, maxDegree: -1, limit: 1e9, method: 'gone', loadField: 'gone', subject: 'gone', time: 'gone', group: 'gone', baseline: 'gone', constructor: 1 };
const WRONG: Record<string, object> = {
  'long unknown words': all('ab '.repeat(6000)),
  'numbers below any limit': all(-1e300),
  'numbers that are too large': all(1e300),
  'lists and nothing': { ...all(['gone', 7, null]), ...every(0, null), ...every(1, ['gone', 'gone']) },
  'objects with wrong parts': all(PARTS),
};

/** what the page shows, and what its fields say, once nothing is running any more */
async function shown(page: Page): Promise<string[]> {
  const read = () => page.evaluate(() => {
    const main = document.querySelector('main')!, open = (x: Element) => !x.closest('[hidden]');
    const text = [...main.querySelectorAll('h1, h2, h3, p, td, text, .figure-sub, .stat')].filter(open).map((x) => x.textContent!.trim()).filter((t) => !/\d:\d\d/.test(t)); // not the time of the last change
    const fields = [...main.querySelectorAll<HTMLInputElement>('select, input')].filter(open).map((x) => `${x.getAttribute('aria-label') ?? x.closest('label, .field')?.textContent?.slice(0, 30) ?? ''} = ${x.type === 'checkbox' ? x.checked : x.value}`);
    return { busy: !!main.querySelector('progress, [role=progressbar], .spinner') || /Opening the page…|Computing layout…/.test(main.textContent!), lines: [...text, ...fields, ...[...main.querySelectorAll('[aria-pressed=true]')].filter(open).map((x) => `on: ${x.textContent}`)] };
  });
  let last = await read();
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(150);
    const now = await read();
    if (!now.busy && now.lines.join('\n') === last.lines.join('\n')) return now.lines;
    last = now;
  }
  return last.lines;
}
/** the page, or each of the tabs inside it, and of the tabs inside those */
async function visit(page: Page, tab: string): Promise<Record<string, string[]>> {
  await page.goto(`/#${tab}`);
  const first = await shown(page), seen: Record<string, string[]> = {};
  const inside = async (where: string, tabs: Locator, deeper: boolean) => {
    for (const t of await tabs.all()) {
      await t.click();
      const name = `${where}, ${await t.innerText()}`, lines = await shown(page);
      if (!deeper || !await inside(name, page.locator('main .subtab:not([hidden]) .subtab-list [role=tab]'), false)) seen[name] = lines;
    }
    return tabs.count(); // the tab that was open last is open again, so the page without a name of a tab says nothing
  };
  if (!await inside(tab, page.locator('main .subtab-list:not(.subtab .subtab-list) [role=tab]'), true)) seen[tab] = first;
  await expect.soft(page.getByText(/could not be shown|Something went wrong/i), tab).toHaveCount(0);
  return seen;
}
const reopen = (page: Page, saved: object, kept: object) => openSession(page, { ...saved, version: 2, kept, created: '2026-01-02T00:00:00.000Z', tab: 'home', made: { version: 'x', revision: 'x' } });
async function tutorial(page: Page, title: string) {
  await page.goto('/#data/tutorial');
  await page.locator('.result').filter({ has: page.getByRole('heading', { name: title }) }).getByRole('button', { name: /^Load and open/ }).click();
  await expect(openData(page).or(question(page)).first()).toBeVisible();
  await expect(page).not.toHaveURL(/#data/);
}
async function compare(page: Page, tabs: readonly string[], kinds: string[]) {
  await page.setViewportSize({ width: 1280, height: 900 });
  const saved = await analysis(page), plain: Record<string, string[]> = {};
  await reopen(page, saved, {});
  for (const tab of tabs) Object.assign(plain, await visit(page, tab));
  for (const kind of kinds) {
    await reopen(page, saved, WRONG[kind]);
    for (const tab of tabs) for (const [where, lines] of Object.entries(await visit(page, tab))) expect.soft(lines, `${where} with ${kind}`).toEqual(plain[where]);
  }
}

const PAGES = TABS.map((t) => t.id);
const noServices = (page: Page) => page.route('**/relay/**', (route) => route.fulfill({ json: { data: [] } }));
for (const part of [0, 1, 2, 3, 4, 5]) test(`wrong kept choices change no page of the example, part ${part + 1} of 6`, async ({ page }) => {
  test.setTimeout(240_000);
  await noServices(page);
  await page.goto('/#home');
  await compare(page, PAGES.filter((_, i) => i % 6 === part), Object.keys(WRONG));
});

const SPECIAL = [
  ['Antibiotic time course', ['longitudinal', 'groups', 'power']], ['Low-biomass study with blanks', ['qc', 'batch', 'sources', 'types']], ['Pathway profiles (HUMAnN-like)', ['functions', 'differential']],
  ['Taxa + stool metabolome', ['integration']], ['IBD virome (vOTUs)', ['virome']], ['Mother–infant strain sharing', ['strains', 'batch']], ['IBD with microbial loads', ['absolute', 'composition']],
  ['IBD with a resistome', ['resistome']], ['Genome-resolved (MAGs)', ['mags', 'mapping']],
] as const;
for (const [title, tabs] of SPECIAL) test(`wrong kept choices change no page of the tutorial “${title}”`, async ({ page }) => {
  test.setTimeout(240_000);
  await tutorial(page, title);
  await compare(page, tabs, Object.keys(WRONG));
});

test('wrong kept choices change no page with taxon lists and studies', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/#lists');
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Add the list: Most abundant' }).click();
  await page.goto('/#meta');
  await page.getByRole('button', { name: 'Try an example' }).click();
  await expect(page.getByRole('heading', { name: 'Effects per study' })).toBeVisible();
  await compare(page, ['lists', 'meta', 'robustness'], Object.keys(WRONG));
});

test('looking at every page is no unsaved work', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await noServices(page);
  await page.goto('/#home');
  for (const data of ['the example', 'an opened file']) {
    if (data !== 'the example') await openSession(page, session('home', study()));
    for (const tab of PAGES) {
      await visit(page, tab);
      await expect.soft(sessionMenu(page), `after ${tab} of ${data}`).toHaveAccessibleName(/No changes/);
    }
    // the figure of the results is a choice, as the kind of plot always was: it is kept, and is no unsaved work
    const { 'differential view': plot, 'view differential figure': figure, ...kept } = ((await analysis(page)).kept ?? {}) as Record<string, unknown>;
    expect([plot, figure]).toEqual(['bump', 'prevalence']);
    expect(kept, `kept after all pages of ${data}`).toEqual({});
  }
});
