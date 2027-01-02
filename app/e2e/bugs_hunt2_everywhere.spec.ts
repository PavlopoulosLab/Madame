// What holds for every page: paper, keyboard, phones, long names, very small and very large tables, and plain sentences.
// Small made-up data; every test failed before its fix.
import type { Page } from '@playwright/test';
import { expect, expectNoSidewaysScroll, openSession, test, resultFigure } from './helpers';

test.beforeEach(async ({ page }) => { await page.goto('/'); });

type Meta = Record<string, string>;
interface Made { taxa: string[]; samples: string[]; counts: number[][]; meta: Meta[]; lineage?: (t: string, i: number) => string[] }
/** opens a made-up table on a page; the first field of `meta` has the two groups of the comparison */
async function open(page: Page, tab: string, { taxa, samples, counts, meta, lineage = (t) => ['Bacteria', 'P', 'C', 'O', 'F', t] }: Made, settings: Record<string, unknown> = {}) {
  const fields = Object.keys(meta[0]), levels = [...new Set(meta.map((m) => m[fields[0]]))];
  await openSession(page, { madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab,
    dataset: { name: 'Made up', samples, features: taxa, counts, isRelative: false, metaFields: fields, taxonomy: Object.fromEntries(taxa.map((t, i) => [t, lineage(t, i)])), metadata: Object.fromEntries(samples.map((s, j) => [s, meta[j]])) },
    settings: { groupField: fields[0], groupA: levels[0], groupB: levels[1] ?? '', rank: 'Genus', minDepth: 0, minPrevalence: 0, ...settings } });
  await expect(page.locator('.page')).toBeVisible();
  await expect(page.getByText(/Opening the page…|Calculating…/)).toHaveCount(0);
}
const many = (n: number, name: (i: number) => string) => Array.from({ length: n }, (_, i) => name(i));
/** a table whose values repeat a fixed pattern */
const noisy = (taxa: number, samples: number) => many(taxa, () => '').map((_, i) => many(samples, () => '').map((_, j) => 200 + ((i * 37 + j * 53 + i * j * 17) % 211)));
function groups(taxa: number, n: number, field = 'group', names = ['Control', 'Case']): Made {
  return { taxa: many(taxa, (i) => `Genus${i + 1}`), samples: many(n, (j) => `S${j + 1}`), counts: taxa === 1 ? [many(n, () => '').map((_, j) => 5000 + 37 * j)] : noisy(taxa, n), meta: many(n, () => '').map((_, j) => ({ [field]: names[j % names.length] })) };
}
/** opens every folded section; a section can hold others, and some come a moment later */
async function unfold(page: Page) { for (let quiet = 0; quiet < 3;) { quiet = (await openFolds(page)) ? 0 : quiet + 1; await page.waitForTimeout(150); } }
const openFolds = (page: Page) => page.evaluate(() => { let n = 0; for (const b of document.querySelectorAll<HTMLElement>('main [data-fold=closed] > .fold button')) if (b.checkVisibility()) { b.click(); n++; } for (const d of document.querySelectorAll<HTMLDetailsElement>('main details:not([open])')) if (d.checkVisibility()) { d.open = true; n++; } return n; });
const figure = (page: Page, title: string | RegExp) => page.locator('.figure').filter({ has: page.getByRole('heading', { name: title }) }).last();
/** the drawn texts that leave their drawing, by more than 1 px */
const cutTexts = (page: Page, svg: string) => page.locator(svg).first().evaluate((s) => { const b = s.getBoundingClientRect(); return [...s.querySelectorAll('text')].filter((t) => { const r = t.getBoundingClientRect(); return r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1; }).map((t) => t.textContent); });

// ---------- time in words ----------
/** eight subjects, each before and after; Genus1 rises tenfold */
function visits(): Made {
  const m = groups(6, 16);
  m.meta = m.samples.map((_, j) => ({ arm: j < 8 ? 'Drug' : 'Placebo', subject: `P${Math.floor(j / 2)}`, visit: j % 2 ? 'after treatment' : 'before treatment' }));
  m.counts[0] = m.samples.map((_, j) => (j % 2 ? 2000 : 200));
  return m;
}
test('times in words run from before to after, and the page says so', async ({ page }) => {
  await open(page, 'longitudinal', visits());
  await expect(page.getByText(/The times are not numbers. Their order is before treatment, after treatment\./)).toBeVisible();
  const row = page.getByRole('row', { name: /^Genus1 / });
  await expect(row).toContainText('+2.');
});
for (const width of [1280, 390]) test(`the labels of the time axis are whole at ${width} px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await open(page, 'longitudinal', visits());
  for (const title of ['Taxa over time', 'Alpha diversity over time', 'Composition over time']) {
    await expect(figure(page, title).locator('svg[role=img]').first()).toBeVisible();
    for (const svg of await figure(page, title).locator('svg[role=img]').all()) expect(await svg.evaluate((s) => { const b = s.getBoundingClientRect(); return [...s.querySelectorAll('text')].filter((t) => t.getBoundingClientRect().right > b.right + 1 || t.getBoundingClientRect().left < b.left - 1).map((t) => t.textContent); }), title).toEqual([]);
    await expect(figure(page, title).locator('svg text', { hasText: 'before treatment' }).first()).toBeVisible();
  }
});
test('a diagnosis at the time of sampling is not taken for the time', async ({ page }) => {
  const m = visits();
  m.meta = m.meta.map((x) => ({ diagnosis_at_time_of_sampling: x.arm, subject: x.subject }));
  await open(page, 'longitudinal', m);
  await expect(page.getByLabel('Subject or individual')).toHaveValue('subject');
  await expect(page.getByLabel('Time', { exact: true })).toHaveValue('');
});

// ---------- paper ----------
test('a printed page has light colours, whole charts and the colours of its legends', async ({ page }) => {
  await open(page, 'composition', groups(12, 60));
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.setViewportSize({ width: 720, height: 1000 });
  await page.emulateMedia({ media: 'print' });
  const seen = await page.evaluate(() => {
    const i = document.querySelector('.legend i')!, body = document.querySelector('.figure-body')!, svg = body.querySelector('svg')!;
    return { ink: getComputedStyle(document.querySelector('main h2')!).color, adjust: getComputedStyle(i).printColorAdjust, beyond: Math.round(svg.getBoundingClientRect().right - body.getBoundingClientRect().right), overflow: getComputedStyle(body).overflowX, scroll: [...document.querySelectorAll('.scroll')].map((e) => getComputedStyle(e).maxHeight) };
  });
  expect(seen).toEqual({ ink: 'rgb(21, 39, 38)', adjust: 'exact', beyond: expect.any(Number), overflow: 'visible', scroll: seen.scroll.map(() => 'none') });
  expect(seen.beyond).toBeLessThanOrEqual(1);
});

test('with the colours of the system a legend keeps the colours of its chart', async ({ page }) => {
  await open(page, 'composition', groups(12, 20));
  const colours = () => page.locator('.legend i').evaluateAll((all) => all.map((i) => getComputedStyle(i).backgroundColor));
  const own = await colours();
  expect(new Set(own).size).toBeGreaterThan(5);
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await colours()).toEqual(own);
});

// ---------- keyboard and screen readers ----------
test('going backwards with the keyboard never puts the focus behind the header', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await open(page, 'check', groups(30, 40));
  await unfold(page);
  await page.locator('footer a').last().focus();
  const hidden: string[] = [];
  for (let k = 0; k < 90; k++) {
    await page.keyboard.press('Shift+Tab');
    const at = await page.evaluate(() => { const e = document.activeElement!, bar = document.querySelector('.topbar')!; return bar.contains(e) ? 'bar' : e.getBoundingClientRect().bottom < bar.getBoundingClientRect().bottom ? e.textContent!.slice(0, 40) || e.tagName : ''; });
    if (at === 'bar') break;
    if (at) hidden.push(at);
  }
  expect(hidden).toEqual([]);
});
test('the explanation of a file format covers neither its button nor goes behind the header', async ({ page }) => {
  for (const size of [{ width: 1280, height: 700 }, { width: 390, height: 800 }, { width: 640, height: 360 }]) {
    await page.setViewportSize(size);
    await page.goto('/#data');
    const button = page.getByRole('button', { name: /^Show the expected file format/ }).first();
    await button.focus(); await button.press('Enter');
    const pop = page.locator('.hint-pop:not([hidden])');
    await expect(pop).toBeVisible();
    await expect.poll(async () => { const a = (await button.boundingBox())!, b = (await pop.boundingBox())!; return b.y >= (await page.locator('.topbar').evaluate((e) => e.getBoundingClientRect().bottom)) && (b.y >= a.y + a.height || b.y + b.height <= a.y); }, { message: `${size.width} x ${size.height}` }).toBe(true);
    await page.keyboard.press('Escape');
  }
});
test('the headings of a page leave out no level', async ({ page }) => {
  for (const tab of ['licences', 'data/real', 'data/tutorial']) {
    await page.goto(`/#${tab}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('.source, .result').first()).toBeVisible();
    const levels = await page.evaluate(() => [...document.querySelectorAll('h1, h2, h3, h4, h5')].filter((h) => h.getClientRects().length).map((h) => +h.tagName[1]));
    expect(levels.filter((l, i) => i && l > levels[i - 1] + 1), tab).toEqual([]);
  }
});
test('the number field of the set plot has its name', async ({ page }) => {
  await open(page, 'core', groups(20, 24));
  for (const name of ['By group', 'UpSet']) await page.getByRole('button', { name, exact: true }).or(page.getByRole('radio', { name, exact: true })).click();
  await unfold(page);
  await expect(page.getByRole('spinbutton', { name: /^At least this many/ })).toBeAttached();
});

// ---------- few samples, one taxon ----------
test('the scale of the heatmap is whole below three samples', async ({ page }) => {
  const m = groups(8, 3);
  await open(page, 'composition', m);
  await expect(page.locator('svg[aria-label=Heatmap]')).toBeVisible();
  expect(await cutTexts(page, 'svg[aria-label=Heatmap]')).toEqual([]);
});
test('one taxon is counted and explained in the singular', async ({ page }) => {
  await open(page, 'check', groups(1, 20));
  const go = async (tab: string) => { await page.goto(`/#${tab}`); await expect(page.locator('.page')).toBeVisible(); };
  await expect(page.getByText(/1 taxon at genus level in 20 samples/)).toBeVisible();
  await go('taxon');
  await expect(page.getByText(/Fewer than two taxa are left to test/)).toBeVisible();
  await expect(page.getByText('Choose two groups with at least two samples each.')).toHaveCount(0);
  await go('groups');
  await expect(page.getByRole('heading', { name: /The only taxon does not differ between/ })).toBeVisible();
  await go('code');
  await go('network');
  await expect(page.getByText(/A network needs at least two taxa/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Hubs' })).toHaveCount(0);
  await go('storms');
  await expect(page.getByText(/1 genus-level taxon in 20 samples analysed/)).toBeVisible();
});
test('a network of two samples says what is missing', async ({ page }) => {
  await open(page, 'network', groups(10, 2));
  await expect(page.getByText('A network needs at least four samples, and there are 2 here.')).toBeVisible();
});
test('two samples that share one kingdom are described in the singular', async ({ page }) => {
  await open(page, 'samples', groups(10, 6));
  await page.getByLabel('Taxonomic level', { exact: true }).selectOption({ label: 'Kingdom' });
  await expect(page.getByText(/The samples share 1 taxon; none occur only in S1 and none only in S2\./)).toBeVisible();
});

// ---------- large tables ----------
test('the power of 2,000 taxa is estimated in the background, with a message', async ({ page, browserName }) => {
  await open(page, 'power', { ...groups(2000, 40), lineage: (t, i) => ['Bacteria', 'P', 'C', 'O', `F${i % 50}`, t] });
  await expect(page.getByRole('heading', { name: /samples per group/ }).first()).toBeVisible({ timeout: 30_000 });
  const button = page.getByRole('button', { name: '3×' });
  await button.click();
  await expect(page.getByText(/Estimating the power for 2,000 taxa/)).toBeVisible();
  if (browserName !== 'webkit') await expect(button).toBeFocused(); // Safari gives no focus to a button that is clicked
  await expect(page.getByRole('heading', { name: /detect a 3-fold change|samples per group are needed/ })).toBeVisible({ timeout: 30_000 });
});

test('several groups and patterns of 2,000 taxa are tested in the background, with a message', async ({ page }) => {
  await open(page, 'check', { ...groups(2000, 60, 'site', ['Gut', 'Skin', 'Oral']), lineage: (t, i) => ['Bacteria', 'P', 'C', 'O', `F${i % 50}`, t] });
  // the messages are short, so they are noted as they come
  await page.evaluate(() => { const seen = ((window as unknown as { seen: Set<string> }).seen = new Set<string>()); new MutationObserver(() => { const m = document.querySelector('main')?.textContent?.match(/Testing 2,000 taxa|Comparing every taxon with the pattern/); if (m) seen.add(m[0]); }).observe(document.body, { childList: true, subtree: true }); });
  await page.evaluate(() => { location.hash = 'groups'; });
  await expect(page.getByRole('heading', { name: /of 2000 taxa differs? between Gut, Skin and Oral/ })).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => { location.hash = 'patterns'; });
  await expect(page.getByText(/of 1999 taxa tested have q/)).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen])).toEqual(['Testing 2,000 taxa', 'Comparing every taxon with the pattern']);
});

// ---------- long names ----------
const LONG = 'clinical_diagnosis_at_the_time_of_sampling_according_to_the_consensus_criteria';
for (const width of [1280, 320]) test(`a long field name never widens the page at ${width} px`, async ({ page }) => {
  const m = groups(8, 16, LONG);
  m.meta = m.meta.map((x, j) => ({ ...x, [`${LONG}_2`]: j % 4 < 2 ? 'a' : 'b', subject: `P${Math.floor(j / 2)}`, day: String(j % 2) }));
  await open(page, 'metadata', m);
  await page.setViewportSize({ width, height: 900 });
  for (const tab of ['metadata', 'batch', 'longitudinal']) {
    await page.goto(`/#${tab}`);
    await expect(page.locator('.page')).toBeVisible();
    await unfold(page);
    await expectNoSidewaysScroll(page, tab);
  }
  await page.goto('/#metadata');
  await expect(page.getByRole('button', { name: /^Add clinical_diagnosis/ })).toBeEnabled();
  await expect(page.getByText('Enter a name of up to 63 characters.')).toHaveCount(0);
});
test('long group names do not run into each other above the bars', async ({ page }) => {
  await open(page, 'differential', groups(20, 24, 'group', ['Healthy volunteers without any gastrointestinal complaint or antibiotic use', 'Patients_with_newly_diagnosed_treatment_naive_inflammatory_bowel_disease']));
  await resultFigure(page, 'Bars');
  const bars = page.locator('svg[aria-label="Diverging bar chart"]');
  await expect(bars).toBeVisible();
  const [left, right] = await bars.evaluate((s) => [...s.querySelectorAll('text')].filter((t) => /←|→/.test(t.textContent!)).map((t) => t.getBoundingClientRect()).map((r) => [r.left, r.right]));
  expect(left[1]).toBeLessThan(right[0]);
});
test('sample names that begin alike stay different, and the first ones are not cut', async ({ page }) => {
  const m = groups(8, 12);
  m.samples = m.samples.map((_, j) => `VogtmannE_2016.metaphlan_bugs_list.stool.MMRS${1000 + j}`);
  await open(page, 'composition', m);
  const bars = 'svg[aria-label="Stacked bar chart"]';
  await expect(page.locator(bars)).toBeVisible();
  const names = (await page.locator(`${bars} text`).allTextContents()).filter((t) => t.startsWith('Vogt'));
  expect(new Set(names).size).toBe(12);
  expect(await cutTexts(page, bars)).toEqual([]);
});
test('slanted group names stand inside the heatmap of several groups', async ({ page }) => {
  await open(page, 'groups', groups(10, 30, 'site', ['Freshwater', 'Freshwater (creek)', 'Sediment (estuary)', 'Ocean']));
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('svg[aria-label="Group means heatmap"]')).toBeVisible();
    expect(await cutTexts(page, 'svg[aria-label="Group means heatmap"]'), `${width} px`).toEqual([]);
  }
});
test('the heads of a treemap stay in their boxes', async ({ page }) => {
  const m = groups(4, 10);
  m.counts = [45, 23, 22, 9].map((v) => m.samples.map(() => v * 100));
  await open(page, 'composition', { ...m, lineage: (t, i) => ['Bacteria', ['Bacteroidota', 'Bacillota', 'Pseudomonadota', 'Actinomycetota'][i], 'C' + i, 'O' + i, 'F' + i, t] });
  const tree = page.locator('svg[aria-label=Treemap]');
  await unfold(page);
  if (!(await tree.count())) await page.getByRole('button', { name: 'Treemap' }).click();
  await expect(tree).toBeVisible();
  expect(await cutTexts(page, 'svg[aria-label=Treemap]')).toEqual([]);
});

// ---------- phones ----------
test('the title of a section leaves room for the arrow that folds it', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  for (const tab of ['check', 'composition', 'core', 'beta', 'network']) {
    await page.goto(`/#${tab}`);
    await expect(page.locator('main .card > .fold > button').first()).toBeVisible();
    await unfold(page);
    const over = await page.evaluate(() => [...document.querySelectorAll('main .card > .fold > button')].filter((b) => b.checkVisibility()).flatMap((b) => {
      const s = b.querySelector('svg')!.getBoundingClientRect();
      return [...b.closest('.card')!.querySelectorAll('h2')].filter((h) => { const r = document.createRange(); r.selectNodeContents(h); return [...r.getClientRects()].some((q) => q.right > s.left + 1 && q.left < s.right && q.bottom > s.top + 2 && q.top < s.bottom - 2); }).map((h) => h.textContent);
    }));
    expect(over, tab).toEqual([]);
  }
});
test('on a phone fields stand on one line, lists keep their distance and words fit', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'data', groups(8, 16));
  await expect(page.getByText('See and edit what is in the files')).toBeVisible();
  const [end, start] = await page.evaluate(() => { const d = document.querySelector('.data-inside')!; return [d.previousElementSibling!.getBoundingClientRect().bottom, d.getBoundingClientRect().top]; });
  expect(start - end).toBeGreaterThan(10);
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  const box = page.getByRole('textbox', { name: 'Find' });
  expect(await box.evaluate((e: HTMLInputElement) => { const c = document.createElement('canvas').getContext('2d')!, s = getComputedStyle(e); c.font = s.font; return c.measureText(e.placeholder).width - (e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)); })).toBeLessThanOrEqual(0);
  await page.keyboard.press('Escape');
  await page.goto('/#composition');
  await page.getByRole('button', { name: /^Settings/ }).click();
  await page.getByRole('button', { name: 'All settings' }).click();
  await page.locator('.drawer-tabs').getByText('Taxa', { exact: true }).click();
  const a = (await page.locator('.drawer').getByLabel('Counts as present').boundingBox())!, b = (await page.getByRole('spinbutton', { name: 'Minimum reads per sample' }).boundingBox())!;
  expect(Math.abs(a.y + a.height - b.y - b.height)).toBeLessThanOrEqual(1);
});
test('a genus is not broken for one letter on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#differential');
  const name = page.locator('.ev-table .row-btn', { hasText: /^Lachnoclostridium$/ }).first();
  await expect(name).toBeAttached({ timeout: 30_000 });
  await unfold(page);
  await expect(name).toBeVisible();
  expect(await name.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size; })).toBe(1);
});

// ---------- sentences ----------
test('a wide table below a chart is not called a wide chart', async ({ page }) => {
  await page.goto('/#beta');
  await expect(page.getByRole('heading', { name: /Robust Aitchison PCA/ })).toBeAttached();
  await unfold(page);
  const f = figure(page, /Robust Aitchison PCA/);
  await expect(f.locator('.figure-body svg').first()).toBeVisible({ timeout: 30_000 });
  await expect(f.getByText('The chart is wider than this space')).toHaveCount(0);
});
test('a design that cannot be fitted is said in clean sentences and is not offered', async ({ page }) => {
  const m = groups(8, 16);
  m.meta = m.meta.map((x) => ({ ...x, subtype: x.group === 'Case' ? 'late' : 'none at all' }));
  await open(page, 'check', m);
  await unfold(page);
  await page.getByRole('group', { name: 'Adjust for' }).getByRole('button', { name: /^subtype/ }).click();
  await expect(page.getByText(/This model cannot be fitted/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use in the comparison' })).toBeDisabled();
  await open(page, 'check', m, { design: { enabled: true, main: 'group', covariates: ['subtype'], block: '', standardise: true } });
  const line = page.getByRole('region', { name: 'Settings of this page' });
  await expect(line).toContainText('design formula: The design is singular');
  expect(await line.innerText()).not.toMatch(/\.[,.]/);
});
test('the methods text of the contamination page has no empty brackets', async ({ page }) => {
  await open(page, 'qc', { ...groups(12, 20), meta: groups(12, 20).samples.map((_, j) => ({ group: j % 2 ? 'Case' : 'Control', dna: String(5 + ((j * 7) % 11)) })) });
  await page.getByRole('combobox', { name: /DNA/ }).selectOption('dna');
  await unfold(page);
  const text = page.locator('p', { hasText: 'method of decontam (Davis et al. 2018) as implemented' });
  await expect(text).toBeAttached();
  expect(await text.textContent()).not.toMatch(/\(\)| {2}|0 negative controls|0 genus/);
});
test('the colours of the groups are listed by name', async ({ page }) => {
  await page.goto('/#composition');
  const f = page.locator('.figure').first();
  await f.getByRole('button', { name: /Colours/ }).click();
  await expect(f.locator('.cp-one', { hasText: 'Control' })).toBeVisible();
  await expect(f.locator('.cp-one', { hasText: 'IBD' })).toBeVisible();
});
