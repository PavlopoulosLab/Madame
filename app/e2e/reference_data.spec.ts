// Reference data that MADAME does not hold: the libraries of the enrichment analysis, read from GitHub when asked for, and
// the table of rrnDB that the user opens. Every outside request is answered here with small made-up files.
import { strToU8, zipSync } from 'fflate';
import type { Page, Route } from '@playwright/test';
import { expect, expectNoSidewaysScroll, openSession, session, study, test } from './helpers';

const TAXA = Array.from({ length: 14 }, (_, i) => `Genus${i + 1}`);
const signature = (id: string, direction: string, condition: string, taxa: string[]) => `bsdb:${id},123,2020,Reviewed,Homo sapiens,Feces,${condition},healthy,ill,${direction},"${taxa.map((t) => `k__Bacteria|p__Bacillota|g__${t}`).join(',')}",Complete`;
const BUGS = ['# BugSigDB 2026-11-19_20:59_UTC, License: CC BY 4.0', 'BSDB ID,PMID,Year,Review state,Host species,Body site,Condition,Group 0 name,Group 1 name,Abundance in Group 1,MetaPhlAn taxon names,State',
  ...['1/1/1', '2/1/1', '3/1/1'].map((id) => signature(id, 'increased', 'Case', ['Up1', ...TAXA.slice(0, 7)])), ...['1/1/2', '2/1/2', '3/1/2'].map((id) => signature(id, 'decreased', 'Case', ['Down1', ...TAXA.slice(7)]))].join('\n');
const TRAITS = ['"genus","metabolism","gram_stain","sporulation","motility"', ...TAXA.map((t, i) => `${t},${i % 2 ? 'aerobic' : 'anaerobic'},positive,no,no`)].join('\n');
const text = (body: string) => (r: Route) => r.fulfill({ contentType: 'text/plain; charset=utf-8', headers: { 'Access-Control-Allow-Origin': '*' }, body });
const BUGS_URL = 'https://raw.githubusercontent.com/waldronlab/BugSigDBExports/v1.4.0/full_dump.csv', TRAITS_URL = 'https://raw.githubusercontent.com/jmadin/bacteria_archaea_traits/*/output/condensed_species.csv';
const read = (page: Page) => page.getByRole('button', { name: 'Read BugSigDB and the Madin trait table (3.7 MB)' });
async function enrichment(page: Page) { await page.goto('/#home'); await openSession(page, session('enrichment', study())); if (!page.url().endsWith('/#enrichment')) await page.goto('/#enrichment'); } // Safari loads the page again when its own address is entered

test('the libraries are read when the user asks, and stay for the open page', async ({ page }) => {
  let asked = 0;
  await page.route('https://raw.githubusercontent.com/**', (r) => { asked++; return r.abort(); });
  await page.route(BUGS_URL, (r) => { asked++; return text(BUGS)(r); });
  await page.route(TRAITS_URL, (r) => { asked++; return text(TRAITS)(r); });
  await enrichment(page);
  await expect(page.getByText('Nothing of your data is sent.')).toBeVisible();
  expect(asked).toBe(0);
  await read(page).click();
  await expect(page.getByRole('heading', { name: /of \d+ taxon sets? shifts?/i })).toBeVisible();
  await expect(page.getByText(/16 of your 20 taxa occur in BugSigDB/)).toBeVisible();
  await expect(page.getByText('The file of BugSigDB is not the one that MADAME was checked with')).toBeVisible(); // it is made up
  await page.getByRole('tab', { name: 'Published studies' }).click();
  await expect(page.getByRole('heading', { name: '2 of 2 hits agree with published studies' })).toBeVisible();
  await page.getByRole('tab', { name: 'Community traits' }).click();
  await expect(page.getByRole('img', { name: 'Trait profile' })).toBeVisible();
  await page.goto('/#composition'); await page.goto('/#enrichment');
  await expect(page.getByRole('img', { name: 'Trait profile' })).toBeVisible();
  expect(asked).toBe(2);
});

test('reading can be cancelled, also at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.route('https://raw.githubusercontent.com/**', () => {}); // never answers
  await enrichment(page);
  await expectNoSidewaysScroll(page, 'the question');
  await read(page).click();
  await expect(page.getByRole('progressbar', { name: /Reading BugSigDB/ })).toBeVisible();
  await expectNoSidewaysScroll(page, 'the progress');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(read(page)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

// the console shows a request that fails, so this test does not use the page that must stay quiet
test('a source that is not there does not stop the other library', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL });
  let there = false;
  await page.route(TRAITS_URL, text(TRAITS));
  await page.route(BUGS_URL, (r) => (there ? text(BUGS)(r) : r.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' } })));
  await enrichment(page);
  await read(page).click();
  await expect(page.getByRole('alert')).toHaveText('BugSigDB could not be read. GitHub does not have this file or record. Your data and all other analyses are not affected.');
  await expect(page.getByRole('heading', { name: 'All tested sets' })).toBeVisible();
  there = true;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText(/of your 20 taxa occur in BugSigDB/)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.close();
});

/** 50 genera in 8 samples of each group, half of them higher in `b`, and studies of colorectal cancer that report them. */
function colorectal(a: string, b: string) {
  const taxa = Array.from({ length: 50 }, (_, i) => `Genus${i + 1}`), samples = Array.from({ length: 16 }, (_, j) => `S${j + 1}`);
  const s = session('enrichment', { samples, taxa, group: samples.map((_, j) => (j < 8 ? 'Control' : 'CRC')), counts: taxa.map((_, i) => samples.map((_, j) => (i < 25 === j >= 8 ? 900 : 300) + ((i * 37 + j * 53) % 41))) });
  return { ...s, settings: { ...s.settings, groupA: a, groupB: b } };
}
const CRC = [...BUGS.split('\n').slice(0, 2), ...[1, 2, 3, 4].flatMap((n) => [signature(`${n}/1/1`, 'increased', 'Colorectal cancer', Array.from({ length: 30 }, (_, i) => `Genus${i + 1}`)), signature(`${n}/1/2`, 'decreased', 'Colorectal cancer', Array.from({ length: n === 4 ? 1 : 20 }, (_, i) => `Genus${50 - i}`))])].join('\n');
const studies = async (page: Page, a: string, b: string) => { await page.goto('/#home'); await openSession(page, colorectal(a, b)); await page.goto('/#enrichment'); await page.getByRole('tab', { name: 'Published studies' }).click(); };

test('published studies: both directions are drawn, and a condition that is the reference is pointed out', async ({ page }) => {
  await page.route(BUGS_URL, text(CRC));
  await studies(page, 'Control', 'CRC');
  await page.getByRole('button', { name: /^Read BugSigDB \(2\.8 MB\)$/ }).click();
  await expect(page.getByRole('heading', { name: '45 of 50 hits agree with published studies' })).toBeVisible();
  const note = page.getByText('Your hits say what is higher in Control'), chart = page.getByRole('img', { name: 'Replication view' });
  await expect(note).toHaveCount(0);
  await expect(page.getByText('40 of 50 taxa are drawn')).toBeVisible();
  await expect(chart.getByText('Genus50', { exact: true })).toBeVisible(); // reported decreased most often
  await expect(chart.getByText('Genus1', { exact: true })).toBeVisible();
  await studies(page, 'CRC', 'Control');
  const box = page.getByLabel('Add a condition');
  await box.fill('colorectal cancer'); await box.press('Enter');
  await expect(page.getByRole('heading', { name: '5 of 50 hits agree with published studies' })).toBeVisible();
  await expect(note).toBeVisible();
});

const NAME = 'rrnDB-5.11_pantaxa_stats_NCBI.tsv';
const COPIES = ['taxid\trank\tname\tchildcount\tmin\tmax\tmode\tmedian\tmean\tstddev\tsum16slist', '2\tdomain\tBacteria\t56\t1\t9\t2\t2\t2.04\t0\t[]', '2157\tdomain\tArchaea\t8\t1\t2\t1\t1\t1.19\t0\t[]', '9\tgenus\tGenus1\t3\t8\t8\t8\t8\t8.00\t0\t[]'].join('\n');
const bacteria = () => { const s = session('marker', study()); s.dataset.taxonomy = Object.fromEntries(s.dataset.features.map((t) => [t, ['Bacteria', '', '', '', '', t, '']])); return s; };

test('copy numbers come from the table of rrnDB that the user opens', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/#home'); await openSession(page, bacteria()); await page.goto('/#marker');
  await expect(page.getByRole('link', { name: 'the downloads of rrnDB' })).toHaveAttribute('href', 'https://rrndb.umms.med.umich.edu/downloads/');
  const input = page.getByLabel('Open the table and correct');
  await expect(input).toHaveAttribute('accept', '.zip,.tsv');
  const choose = (name: string, buffer: Buffer) => input.setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
  await choose('notes.docx', Buffer.from('x'));
  await expect(page.getByRole('alert')).toContainText('Files that end in .docx are not accepted here');
  await choose(NAME, Buffer.from('id\ts1\nA\t1'));
  await expect(page.getByRole('alert')).toContainText('This is not the table of pan-taxa statistics');
  await expectNoSidewaysScroll(page, 'the message');
  await choose(NAME + '.zip', Buffer.from(zipSync({ [NAME]: strToU8(COPIES) })));
  await expect(page.getByRole('heading', { name: 'Abundances are corrected for 16S copy number' })).toBeVisible();
  await expect(page.getByText('Copy numbers of rrnDB 5.11.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Correct abundances for 16S copy number' })).toBeFocused();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expectNoSidewaysScroll(page, 'the correction');
  // other data on the same page: the table is still there
  await openSession(page, { ...bacteria(), created: '2026-01-02T00:00:00.000Z' }); await page.goto('/#marker');
  await page.getByRole('button', { name: 'Correct with rrnDB 5.11' }).click();
  await expect(page.getByText('Copy numbers of rrnDB 5.11.')).toBeVisible();
});

test('a session from before the release was recorded opens with its copy numbers', async ({ page }) => {
  const s = bacteria();
  Object.assign(s.dataset, { copyNumbers: Object.fromEntries(s.dataset.features.map((t) => [t, { cn: t === 'Up1' ? 7 : 2, rank: 'Genus', name: t }])) });
  Object.assign(s.settings, { marker: { copyNumber: true } });
  await page.goto('/#home'); await openSession(page, s); await page.goto('/#marker');
  await expect(page.getByRole('heading', { name: 'Abundances are corrected for 16S copy number' })).toBeVisible();
  await expect(page.getByText('Copy numbers of rrnDB 5.10.')).toBeVisible();
});
