// What the browser keeps for an analysis, with two tabs and without storage, and copy numbers after a new taxonomy.
import type { BrowserContext, Page } from '@playwright/test';
import { expect, openSection, openSession, session, slot, study, test, textFile } from './helpers';
import { analysis } from './sessionSteps';

const noStorage = (context: BrowserContext) => context.addInitScript(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
const cohort = (name: string, more: object = {}) => { const s = session('storms', study()); return { ...s, ...more, dataset: { ...s.dataset, name } }; };
const note = (page: Page, k: number) => page.locator('table.storms textarea').nth(k);
const setText = async (page: Page, value: string) => {
  await page.locator('main').getByRole('button', { name: /Style/ }).first().click();
  const slider = page.getByRole('slider', { name: 'All labels' });
  await slider.fill(value);
  await expect(slider).toHaveValue(value);
  await page.keyboard.press('Escape');
};

test('notes of the checklist and styles of two tabs stay apart, and none is lost', async ({ page, context }) => {
  await page.goto('/#home');
  await openSession(page, cohort('Study A', { figureStyles: { '*': { text: 1.5 } } }));
  await note(page, 0).fill('note of tab one');
  const other = await context.newPage();
  await other.goto('/#home');
  await openSession(other, cohort('Study A', { figureStyles: {} }));
  await note(other, 1).fill('note of tab two');
  await note(page, 2).fill('another of tab one');
  const one = await analysis(page), two = await analysis(other);
  expect(one.texts.checklist).toEqual({ '1.1': 'note of tab one', '3.1': 'another of tab one' });
  expect(one.figureStyles).toEqual({ '*': { text: 1.5 } });
  expect(two.figureStyles).toEqual({});
  expect(two.texts.checklist['2.1']).toBe('note of tab two');
  await page.reload();
  await openSession(page, cohort('Study A'));
  for (const [k, text] of ['note of tab one', 'note of tab two', 'another of tab one'].entries()) await expect(note(page, k)).toHaveValue(text);
});

test('notes and figure styles work when the browser stores nothing', async ({ page, context }) => {
  await noStorage(context);
  await page.goto('/#home');
  await openSession(page, cohort('Study A'));
  await note(page, 0).fill('my note');
  await expect(page.getByText('This browser does not store your notes')).toBeVisible();
  await page.goto('/#composition');
  await setText(page, '1.2');
  await page.goto('/#storms');
  await expect(note(page, 0)).toHaveValue('my note');
  const saved = await analysis(page);
  expect(saved.texts.checklist).toEqual({ '1.1': 'my note' });
  expect(Object.values(saved.figureStyles)).toEqual([{ text: 1.2 }]);
});

const TABLE = 'rrnDB-5.11_pantaxa_stats_NCBI.tsv';
const COPIES = ['taxid\trank\tname\tchildcount\tmin\tmax\tmode\tmedian\tmean\tstddev\tsum16slist', '2\tdomain\tBacteria\t56\t1\t9\t2\t2\t2.04\t0\t[]', '2157\tdomain\tArchaea\t8\t1\t2\t1\t1\t1.19\t0\t[]', '9\tgenus\tGenus1\t3\t8\t8\t8\t8\t8.00\t0\t[]'].join('\n');
const sixteen = () => { const s = cohort('16S'); Object.assign(s.dataset, { taxonomy: Object.fromEntries(s.dataset.features.map((f) => [f, ['Bacteria', '', '', '', '', '', '']])) }); return s; };
const taxonomy = (last = '\t0.9') => textFile('taxonomy.tsv', [`Feature ID\tTaxon${last && '\tConfidence'}`, ...study().taxa.map((t) => `${t}\td__Bacteria; g__${t}${last}`)].join('\n'));

test('copy numbers are looked up again after a new taxonomy', async ({ page }) => {
  await page.goto('/#home');
  await openSession(page, sixteen());
  await page.goto('/#marker');
  await page.getByLabel('Open the table and correct').setInputFiles({ name: TABLE, mimeType: 'text/plain', buffer: Buffer.from(COPIES) });
  await expect(page.getByText('Copy numbers of rrnDB 5.11.')).toBeVisible();
  await openSection(page, 'How sure is the classification?');
  await page.getByLabel('Add taxonomy.tsv').setInputFiles(taxonomy());
  await expect(page.getByText('Replace taxonomy.tsv')).toBeVisible();
  const { dataset } = await analysis(page);
  expect(dataset.copyNumbers.Genus1).toEqual({ cn: 8, rank: 'Genus', name: 'Genus1' });
  expect(dataset.copyNumbers.Genus2.rank).toBe('Domain');
});

test('copy numbers of an earlier taxonomy are removed when their table is not open', async ({ page }) => {
  const s = sixteen();
  Object.assign(s.dataset, { copyNumbers: Object.fromEntries(s.dataset.features.map((f) => [f, { cn: 2.04, rank: 'Domain', name: 'Bacteria' }])), copyNumberTable: { release: '5.10' } });
  Object.assign(s.settings, { marker: { copyNumber: true } });
  await page.goto('/#home');
  await openSession(page, s);
  await page.goto('/#data');
  await page.getByText('More files (optional)').click();
  await page.locator('.file-slot').filter({ has: page.locator('.drop b', { hasText: 'Taxonomy' }) }).locator('.drop input[type=file]').setInputFiles(taxonomy(''));
  await page.getByRole('button', { name: 'Add the taxonomy to the current data' }).click();
  await expect(page.getByText('so the 16S copy numbers that belonged to the earlier one were removed')).toBeVisible();
  const saved = await analysis(page);
  expect(saved.dataset.copyNumbers).toBeUndefined();
  expect(saved.settings.marker.copyNumber).toBe(false);
  await page.goto('/#marker');
  await expect(page.getByRole('heading', { name: 'Correct for 16S copy number' })).toBeVisible();
});

test('a table of MGnify keeps its bacteria', async ({ page }) => {
  await page.goto('/#data');
  await slot(page, 'Abundance table').locator('.drop input[type=file]').setInputFiles(textFile('SSU.tsv', '#SampleID\tR1\tR2\tR3\nsk__Bacteria;k__;p__Firmicutes;c__Clostridia\t60\t50\t40\nsk__Archaea;k__;p__Euryarchaeota\t30\t30\t30\nsk__Eukaryota;k__Viridiplantae;p__Streptophyta\t10\t20\t30\n'));
  await page.getByRole('button', { name: 'Load data', exact: true }).click();
  await expect(page.locator('.loaded-data')).toContainText('SSU.tsv');
  await page.goto('/#marker');
  await expect(page.getByRole('heading', { name: '16S rRNA gene of bacteria and archaea' })).toBeVisible();
  await expect(page.locator('main .legend').first()).toContainText('Viridiplantae');
  await expect(page.getByText(/Remove unassigned features/)).toHaveCount(0);
});
