import { test as base, expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { example, sourceFile } from '../src/test/examples';

/** Answers the files of the published studies from app/.cache/examples, as GitHub sends them. Routes that a test adds later come first. */
export const publishedStudies = (context: BrowserContext) => context.route('https://raw.githubusercontent.com/**', (r) => {
  const body = sourceFile(r.request().url());
  return body ? r.fulfill({ body: Buffer.from(body), contentType: 'application/octet-stream', headers: { 'access-control-allow-origin': '*' } }) : r.fallback();
});

/** A test cannot answer the window for files of Chrome and Edge, so sessions are saved there as in every other browser, as a download. */
export const asDownload = (context: BrowserContext) => context.addInitScript(() => { Reflect.deleteProperty(window, 'showSaveFilePicker'); });

/** A test whose page must stay free of console errors, uncaught exceptions and failed requests of its own. */
export const test = base.extend<{ quiet: void; studies: void }>({
  studies: [async ({ context }, use) => { await publishedStudies(context); await asDownload(context); await use(); }, { auto: true }],
  quiet: [async ({ page }, use) => {
    // MADAME_SLOW=6 makes the computer six times slower (Chrome only), to find what depends on its speed
    if (process.env.MADAME_SLOW) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.MADAME_SLOW) });
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text()} (${page.url()})`); });
    page.on('pageerror', (e) => errors.push(`${e.message} (${page.url()})`));
    // Safari loads the page again when the address that is already open is entered, and the open data are gone
    const go = page.goto.bind(page);
    page.goto = async (url, options) => (url.startsWith('/#') && page.url().endsWith(url) ? null : go(url, options));
    await use();
    expect(errors, 'errors in the browser console').toEqual([]);
  }, { auto: true }],
});
export { expect };

export type File = { name: string; mimeType: string; buffer: Buffer };
export const textFile = (name: string, text: string): File => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });

/**
 * 20 genera in 8 Control and 8 Case samples of about 11,000 reads, plus the shallow sample S17 (Case, 300 reads).
 * Up1 is five times higher and Down1 five times lower in Case; sample S(j+8) repeats the
 * noise of S(j), so the other genera do not differ.
 */
export function study() {
  const samples = Array.from({ length: 17 }, (_, j) => `S${j + 1}`);
  const group = samples.map((_, j) => (j < 8 ? 'Control' : 'Case'));
  const taxa = ['Up1', 'Down1', ...Array.from({ length: 18 }, (_, i) => `Genus${i + 1}`)];
  const counts = taxa.map((t, i) => samples.map((_, j) => {
    if (j === 16) return 15;
    const level = t === 'Up1' ? (j < 8 ? 200 : 1000) : t === 'Down1' ? (j < 8 ? 1000 : 200) : 500;
    return Math.round(level * (0.8 + ((i * 37 + (j % 8) * 53 + i * (j % 8) * 17) % 41) / 100));
  }));
  const lineage = (t: string) => `k__Bacteria; p__Phylum; c__Class; o__Order; f__Family; g__${t}`;
  return {
    samples, group, taxa, counts,
    table: textFile('table.tsv', [['#OTU ID', ...samples, 'taxonomy'], ...taxa.map((t, i) => [`otu${i + 1}`, ...counts[i], lineage(t)])].map((r) => r.join('\t')).join('\n')),
    metadata: textFile('metadata.tsv', ['sample\tgroup\tbatch', ...samples.map((s, j) => `${s}\t${group[j]}\tb${(j % 2) + 1}`)].join('\n')),
  };
}

/** The card of a file on the Load data page, and its input. */
export const slot = (page: Page, title: 'Abundance table' | 'Sample metadata') => page.locator('.main-files .file-slot').filter({ has: page.locator('.drop b', { hasText: title }) });
export const choose = (page: Page, title: 'Abundance table' | 'Sample metadata', file: File) => slot(page, title).locator('.drop input[type=file]').setInputFiles(file);

/** One of the four values at the top of Check data, such as "Input quality Passed". */
export const checkValue = (page: Page, name: 'Input quality' | 'Study design' | 'Samples retained' | 'Metadata coverage') => page.getByRole('group', { name: 'Overview of the checks' }).getByRole('button', { name: new RegExp(`^${name}`) });
/** Opens a section of the page that starts folded. */
export async function openSection(page: Page, name: string) {
  const title = page.locator('main').getByRole('heading', { name }).first(), folded = title.getByRole('button', { expanded: false });
  await expect(title).toBeVisible();
  if (await folded.count()) await folded.click();
}

export const next = (page: Page, name: string) => page.getByRole('navigation', { name: 'Previous and next step' }).getByRole('button', { name: `Next: ${name}` });

/** The path of numbered steps in the header, the step that is open, and the rail with its pages. */
export const steps = (page: Page) => page.getByRole('navigation', { name: 'Steps' });
export const openStep = (page: Page) => steps(page).locator('[aria-current=step]');
export const pagesOf = (page: Page, step: string | RegExp) => page.getByRole('navigation', { name: step });
/** The open data in the header: name and origin. */
export const openData = (page: Page) => page.locator('.data-badge');

export async function openSession(page: Page, data: unknown) {
  // the message of the session before must not be taken for the one of this session
  const before = page.getByText(/Opened the session saved/), dismiss = page.getByRole('button', { name: 'Dismiss' });
  while (await before.count()) { await dismiss.first().click(); }
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({ name: 'study.madame.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
  const opened = page.getByText(/Opened the session saved/);
  await expect(opened.or(question(page))).toBeVisible();
  if (await question(page).isVisible()) await question(page).getByRole('button', { name: 'Continue without saving' }).click();
  await expect(opened).toBeVisible();
}

/** The question before unsaved work is replaced. */
/** opens a section that starts folded */
export const unfold = (page: Page, name: string | RegExp) => page.locator('.fold h2').getByRole('button', { name, expanded: false }).click();
/** Differential abundance: one figure at a time, and the methods folded at the end. */
export const resultFigure = (page: Page, name: 'Volcano' | 'Bars' | 'Bubble' | 'Forest' | 'Bump' | 'Overlap' | 'Heatmap' | 'Prevalence') => page.getByRole('tablist', { name: 'Figures of the results' }).getByRole('tab', { name, exact: true }).click();
export const detailedMethods = (page: Page) => page.getByRole('heading', { name: 'Detailed methods' });
/** Robustness: the calculation, and what is varied. */
export const runRobustness = (page: Page) => page.getByRole('button', { name: 'Run robustness analysis' }).click();
export const robustnessSettings = async (page: Page) => { await expect(page.getByRole('heading', { level: 1 })).toHaveText('Robustness'); const box = page.locator('main .card').filter({ has: page.getByRole('heading', { name: 'How robust are your findings?', exact: true }) }).locator('details').filter({ has: page.locator('summary', { hasText: 'Advanced settings' }) }); if (!(await box.evaluate((d) => (d as HTMLDetailsElement).open))) await box.locator('summary').click(); };
export const question = (page: Page) => page.getByRole('dialog', { name: 'You have an analysis in progress' });
/** An entry of the Session menu. */
export const sessionMenu = (page: Page) => page.getByRole('banner').getByRole('button', { name: /^Session/ });
export async function sessionEntry(page: Page, name: RegExp | string) { await sessionMenu(page).click(); await page.getByRole('menuitem', { name }).click(); }

/** A session of the study above, or of any other table, that opens on `tab`. */
export function session(tab: string, { samples, group, taxa, counts }: Pick<ReturnType<typeof study>, 'samples' | 'group' | 'taxa' | 'counts'>) {
  return {
    madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab,
    dataset: { name: 'Test cohort', samples, features: taxa, counts, isRelative: false, taxonomy: {}, metaFields: ['group'],
      metadata: Object.fromEntries(samples.map((s, j) => [s, { group: group[j] }])) },
    settings: { groupField: 'group', groupA: 'Control', groupB: 'Case', rank: 'Genus', minDepth: 0, minPrevalence: 0 },
  };
}

/** The page itself never scrolls sideways; wide tables and figures scroll inside their own box. Soft, so that one
 * page that is too wide does not hide the next. */
export async function expectNoSidewaysScroll(page: Page, where: string) {
  const { wide, width } = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth, width: document.documentElement.clientWidth }));
  expect.soft(wide, `page width of ${where}`).toBeLessThanOrEqual(width);
}

/**
 * Answers BugSigDB with made-up signatures: every condition has two with genera reported as increased and four with genera reported as
 * decreased, taken in turn from the genera of the colorectal cancer study. Then the page is opened at its published studies.
 */
export async function openLiterature(page: Page) {
  const genera = [...new Set(Object.values(example('crc_zeller').taxonomy).map((t) => t[5]).filter(Boolean))];
  const conditions = ['colorectal cancer', "Crohn's disease", 'Obesity', 'Type II diabetes mellitus', "Parkinson's disease", 'COVID-19'];
  const rows = conditions.flatMap((c) => Array.from({ length: 6 }, (_, k) => {
    const up = k < 2, members = genera.filter((_, i) => (i % 2 === 0) === up && (i + k) % 3 > 0);
    return [`bsdb:${k}/1/1`, up ? 'increased' : 'decreased', `"${members.map((g) => `k__Bacteria|g__${g.replace(/ /g, '_')}`).join(',')}"`, c, 'Feces', 'Homo sapiens', '', 'Healthy', 'Patients', '2020', 'Reviewed', 'Complete'].join(',');
  }));
  const csv = ['# BugSigDB test, made-up signatures', 'BSDB ID,Abundance in Group 1,MetaPhlAn taxon names,Condition,Body site,Host species,PMID,Group 0 name,Group 1 name,Year,Review state,State', ...rows].join('\n');
  await page.route('https://raw.githubusercontent.com/waldronlab/**', (r) => r.fulfill({ body: csv, contentType: 'text/csv', headers: { 'access-control-allow-origin': '*' } }));
  await page.getByRole('tab', { name: 'Published studies' }).click();
  await page.getByRole('button', { name: /^Read BugSigDB/ }).click();
}

/** The button that opens the same study in another tab stands beside the one that loads it here, on one line, on a laptop and on a phone. */
export async function expectBeside(page: Page, load: Locator, tab: Locator) {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await tab.scrollIntoViewIfNeeded();
    const a = (await load.boundingBox())!, b = (await tab.boundingBox())!;
    expect(Math.abs(a.y + a.height / 2 - b.y - b.height / 2), `same line at ${width} px`).toBeLessThanOrEqual(1);
    expect(b.x - a.x - a.width, `gap at ${width} px`).toBeGreaterThanOrEqual(4);
    expect(b.x - a.x - a.width, `gap at ${width} px`).toBeLessThanOrEqual(24);
    await expectNoSidewaysScroll(page, `the buttons at ${width} px`);
  }
}

/** A field that is named like a study counts as one only after this click. The choice holds on every page. */
export const confirmStudy = async (page: Page, field: string) => { await page.getByRole('button', { name: `Yes, use ${field}`, exact: true }).click(); await expect(page.getByLabel('What identifies the study?').filter({ visible: true })).toHaveValue(field); };
