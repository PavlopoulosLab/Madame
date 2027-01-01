import { test as base, expect, type Page } from '@playwright/test';

/** A test whose page must stay free of console errors, uncaught exceptions and failed requests of its own. */
export const test = base.extend<{ quiet: void }>({
  quiet: [async ({ page }, use) => {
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
  await expect(page.getByText(/Opened the session saved/)).toBeVisible();
}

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
