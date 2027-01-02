// Qiita under "Search repositories": the search through the relay and the guided import, with made-up answers and files.
import { zipSync, strToU8 } from 'fflate';
import { test as plain, type Page } from '@playwright/test';
import { newBiom, oldBiom, SAMPLES } from '../src/test/biomFiles';
import { sessionEntry, expect, expectNoSidewaysScroll, test } from './helpers';

const HITS = [{ study: '10317', title: 'A citizen science project', samples: 900 }, { study: '11', title: 'Gut of patients with Crohn’s disease', samples: 12 }, { study: '12', title: '', samples: 1 },
  ...Array.from({ length: 20 }, (_, i) => ({ study: String(100 + i), title: `Field ${i + 1}`, samples: 1 }))];
const INFO = 'sample_name\tcountry\tdiagnosis\tsex\n' + SAMPLES.map((s, j) => `${s}\tGreece\t${j < 6 ? 'CD' : 'healthy'}\t${j % 2 ? 'female' : 'male'}`).join('\n');
const pack = (files: Record<string, Uint8Array | string>) => Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v]))));
const TABLE = { name: 'artifact_2720_010127.zip', mimeType: 'application/zip', buffer: pack({ 'BIOM/2720/otu_table.biom': oldBiom(), 'mapping_files/2720_mapping_file.txt': '#SampleID\tx\na\tb' }) };
const SAMPLE_INFO = { name: 'sample_information_from_11.zip', mimeType: 'application/zip', buffer: pack({ 'templates/11_20230206.txt': INFO }) };

/** The relay answers with `hits`; the words it was asked, and every request to another site, are collected. */
async function standIn(page: Page, hits = HITS) {
  const asked: string[] = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (/^http/.test(u.protocol) && u.hostname !== '127.0.0.1') asked.push(r.url()); });
  await page.route('**/relay/qiita?*', (route) => { asked.push(new URL(route.request().url()).searchParams.get('words')!); return route.fulfill({ json: hits }); });
  return asked;
}
const study = (page: Page, title: string) => page.locator('main .mgnify-results .result').filter({ hasText: title });
const search = async (page: Page, words: string) => { await page.goto('/#public/qiita'); await page.getByLabel('Words in the sample metadata, or a study number').fill(words); await page.getByRole('button', { name: 'Search Qiita' }).click(); };
const place = (page: Page, title: string) => page.locator('main .file-slot').filter({ has: page.locator('.drop b', { hasText: title }) });

test('a search shows number, title and how many samples mention the word', async ({ page }) => {
  const asked = await standIn(page);
  await search(page, 'crohn');
  await expect(page.getByRole('heading', { name: '23 studies for “crohn”' })).toBeVisible();
  await expect(study(page, 'Crohn')).toContainText('Qiita 11, 12 samples mention this (the study can have more)');
  await expect(study(page, 'Qiita 12')).toContainText('1 sample mentions this');
  await expect(study(page, 'Crohn').getByRole('link', { name: 'Open in Qiita' })).toHaveAttribute('href', 'https://qiita.ucsd.edu/public/?study_id=11');
  await expect(study(page, 'citizen')).toContainText('too large to open here');
  await expect(study(page, 'citizen').getByText('Download and open this study')).toHaveCount(0);
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.locator('main .mgnify-results .result')).toHaveCount(8);
  await expect(page.getByRole('heading', { name: '23 studies' })).toBeFocused();

  // what leaves the browser and under which terms is said on the page
  await expect(page.locator('main')).toContainText('Search words go through this server to redbiom, the search service of Qiita, without encryption');
  const terms = page.locator('.qiita-terms');
  await expect(terms).toContainText('For research, not for clinical use');
  await expect(terms).toContainText('BSD 3-Clause');
  await terms.getByText('Citation and copies').click();
  await expect(terms.getByRole('link', { name: 'Gonzalez et al. 2018, Nat Methods' })).toHaveAttribute('href', 'https://doi.org/10.1038/s41592-018-0141-9');
  expect(asked).toEqual(['crohn']); // no other site, and nothing before the search

  // a number needs no search
  await search(page, '1700');
  await expect(page.getByRole('heading', { name: 'Study 1700' }).first()).toBeVisible();
  await page.getByText('Download and open this study').click();
  await expect(page.getByRole('link', { name: 'download the sample information' })).toHaveAttribute('href', 'https://qiita.ucsd.edu/public_download/?data=sample_information&study_id=1700');
  await search(page, '?');
  await expect(page.getByRole('alert')).toContainText('Type an English word');
  expect(asked).toEqual(['crohn']);
});

test('both files are dropped at once, and the study opens with its groups and its origin', async ({ page }) => {
  const asked = await standIn(page);
  await search(page, 'crohn');
  const open = study(page, 'Crohn');
  await open.getByText('Download and open this study').click();
  await expect(page.getByRole('button', { name: 'Open study 11' })).toBeDisabled();
  for (const width of [1280, 390, 320]) { await page.setViewportSize({ width, height: 844 }); await expectNoSidewaysScroll(page, `the import at ${width} px`); }
  await place(page, 'Sample information').locator('input[type=file]').setInputFiles([TABLE, SAMPLE_INFO]);
  await expect(place(page, 'Table')).toContainText('Read 6 features × 12 samples');
  await expect(place(page, 'Sample information')).toContainText('All 12 samples matched; 3 variables');
  for (const width of [320, 1280]) { await page.setViewportSize({ width, height: 844 }); await expectNoSidewaysScroll(page, `the chosen files at ${width} px`); }
  await page.getByRole('button', { name: 'Open study 11' }).click();
  await expect(page).toHaveURL(/#check$/);
  await expect(page.locator('main')).toContainText('All 12 samples');
  await expect(page.locator('main')).toContainText('comparing CD with healthy');
  await page.goto('/#data');
  await expect(page.locator('.loaded-data')).toContainText('Qiita 11 · Gut of patients with Crohn’s disease');
  await expect(page.locator('.loaded-data')).toContainText('Files of Qiita study 11, downloaded from Qiita and opened here');

  // the saved session keeps the study number, the terms and the checksums
  const [file] = await Promise.all([page.waitForEvent('download'), sessionEntry(page, /^Save session/)]);
  const chunks: Buffer[] = [];
  for await (const c of await file.createReadStream()) chunks.push(c as Buffer);
  const { dataset } = JSON.parse(Buffer.concat(chunks).toString());
  expect(dataset.provenance).toMatchObject({ source: 'qiita', accessions: ['study 11'], urls: ['https://qiita.ucsd.edu/public/?study_id=11'] });
  expect(Object.keys(dataset.provenance.files)).toEqual([TABLE.name, SAMPLE_INFO.name]);
  expect(asked).toEqual(['crohn']); // the files went nowhere
});

test('files of another study, of two tables and of another kind are refused with a reason', async ({ page }) => {
  await standIn(page);
  await search(page, 'crohn');
  const other = study(page, 'Qiita 12');
  await other.getByText('Download and open this study').click();
  const table = place(page, 'Table'), input = table.locator('input[type=file]');
  await input.setInputFiles(TABLE);
  await page.getByRole('button', { name: 'Open study 12' }).click();
  await expect(other.getByRole('alert')).toContainText('This table does not belong to study 12: its sample names do not start with “12.”');

  await input.setInputFiles({ ...TABLE, name: 'two.zip', buffer: pack({ 'a/all.biom': oldBiom(), 'b/reference-hit.biom': newBiom() }) });
  await expect(table).toContainText('This archive holds 2 files that fit here. Choose one.');
  await table.getByRole('button', { name: 'Use b/reference-hit.biom' }).click();
  await expect(table).toContainText('✓ reference-hit.biom');
  await input.setInputFiles({ ...TABLE, buffer: TABLE.buffer.subarray(0, 2000) });
  await expect(table).toContainText('This ZIP archive is damaged or incomplete');
  await table.getByRole('button', { name: `Remove ${TABLE.name}` }).click();
  await input.setInputFiles({ name: 'paper.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') });
  await expect(table).toContainText('This is a PDF document');
});

// not the quiet test: a failed request is an error in the console of every browser
plain('an error of the search says what to do, and can be tried again', async ({ page }) => {
  let fail = true;
  await page.route('**/relay/qiita?*', (route) => (fail ? route.fulfill({ status: 400, json: { error: 'Too many samples mention this. Add another word.' } }) : route.fulfill({ json: [] })));
  await search(page, 'human');
  await expect(page.getByRole('alert')).toContainText('Too many samples mention this. Add another word.');
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('No sample mentions this.')).toBeVisible();
});
