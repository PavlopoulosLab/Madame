// The page of public repositories: which studies can be analysed, a look at their metadata, and the import, with stand-ins for MGnify,
// the file server of EMBL-EBI and the European Nucleotide Archive (ENA). An old link to a table is opened too.
import { test as plain, type Page, type Route } from '@playwright/test';
import { expect, expectBeside, expectNoSidewaysScroll, openData, test } from './helpers';

const FILE = 'https://ftp.ebi.ac.uk/pub/databases/metagenomics/mgnify_results/';
const table = (n: string) => ({ alias: `ERP1_taxonomy_abundances_SSU_v${n}.tsv`, download_type: 'Taxonomic analysis SSU rRNA', file_type: 'tsv', short_description: 'SSU taxonomies', url: `${FILE}ERP1/version_${n}/ERP1_taxonomy_abundances_SSU_v${n}.tsv` });
const sample = (i: number, metadata: Record<string, string>) => ({ accession: `SAMEA${i}`, ena_accessions: [`ERS${i}`], sample_title: `sample ${i}`, metadata });
const STUDIES: Record<string, { title: string; downloads: unknown[]; samples: ReturnType<typeof sample>[] }> = {
  MGYS00000001: { title: 'Gut of patients and controls', downloads: [table('4.1'), table('5.0')], samples: Array.from({ length: 12 }, (_, i) => sample(i, { disease: i < 6 ? 'colitis' : 'healthy', country: 'Greece' })) },
  MGYS00000002: { title: 'Gut without a diagnosis', downloads: [table('5.0')], samples: Array.from({ length: 40 }, (_, i) => sample(100 + i, { country: 'Greece' })) },
  MGYS00000003: { title: 'Assemblies only', downloads: [], samples: [sample(900, { disease: 'colitis' })] },
};
const TABLE = ['#SampleID\t' + Array.from({ length: 12 }, (_, i) => `ERR${i}`).join('\t'), ...['Bacteroides', 'Prevotella', 'Blautia', 'Roseburia', 'Dialister'].map((g, k) => `sk__Bacteria;k__;p__P;c__C;o__O;f__F;g__${g}\t` + Array.from({ length: 12 }, (_, i) => 200 + 31 * k + ((i * 17 + k * 5) % 40) + (k === 0 && i < 6 ? 600 : 0)).join('\t'))].join('\n');

const open = { 'access-control-allow-origin': '*' }; // as both services of EMBL-EBI send it
/** Answers as MGnify, its file server and ENA do; `refuse` is how many requests for a table fail before one is answered; `ena` false: ENA has an error. */
async function standIn(page: Page, { refuse = 0, ena = true } = {}) {
  let refused = 0;
  const asked: string[] = [];
  const log = (route: Route) => { const url = new URL(route.request().url()); asked.push(url.href); return url; };
  await page.route('**/relay/mgnify/**', (route) => {
    const url = log(route), [, acc, part] = url.pathname.match(/studies\/(MGYS\d+)?\/?(\w+)?/) ?? [];
    if (!acc) return route.fulfill({ json: { count: 3, items: Object.entries(STUDIES).map(([accession, s]) => ({ accession, title: s.title, ena_accessions: ['PRJ1'], biome: { lineage: 'root:Host-associated:Human' } })) } });
    const s = STUDIES[acc];
    if (part === 'publications') return route.fulfill({ json: { count: 0, items: [] } });
    if (part === 'samples') return route.fulfill({ json: { count: s.samples.length, items: s.samples } });
    if (part === 'analyses') return route.fulfill({ json: { count: s.samples.length, items: s.samples.map((x, i) => ({ sample: { accession: x.accession }, run: { accession: `ERR${i}`, instrument_model: 'MiSeq' }, experiment_type: 'Amplicon' })) } });
    return route.fulfill({ json: { accession: acc, title: s.title, ena_accessions: [`PRJEB${acc.slice(-3)}`, 'ERP1'], downloads: s.downloads } });
  });
  await page.route('https://www.ebi.ac.uk/ena/portal/api/**', (route) => {
    const url = log(route), s = STUDIES[`MGYS00000${/PRJEB(\d{3})/.exec(url.search)![1]}`], limit = Number(url.searchParams.get('limit'));
    if (!ena) return route.fulfill({ status: 503, headers: open, json: { message: 'busy' } });
    if (url.pathname.endsWith('/count')) return route.fulfill({ headers: open, json: { count: String(s.samples.length) } });
    if (url.pathname.endsWith('/filereport')) return route.fulfill({ headers: open, json: s.samples.map((x, i) => ({ run_accession: `ERR${i}`, sample_accession: x.accession, library_strategy: 'AMPLICON', library_source: 'METAGENOMIC', instrument_model: 'MiSeq' })) });
    return route.fulfill({ headers: open, json: s.samples.slice(0, limit || undefined).map((x) => ({ sample_accession: x.accession, secondary_sample_accession: x.ena_accessions[0], sample_title: x.sample_title, ...x.metadata })) });
  });
  await page.route(`${FILE}**`, (route) => { log(route); return refused++ < refuse ? route.abort('connectionrefused') : route.fulfill({ headers: open, contentType: 'text/tab-separated-values', body: TABLE }); });
  return asked;
}
const study = (page: Page, title: string) => page.locator('main .result').filter({ hasText: title });
const search = async (page: Page) => { await page.goto('/#public'); await page.getByLabel('Keywords or accession').fill('gut'); await page.getByRole('button', { name: 'Search MGnify' }).click(); };

test('each study says whether it can be analysed, and shows its metadata and tables before it is loaded', async ({ page }) => {
  const asked = await standIn(page);
  await search(page);
  await expect(study(page, 'Gut of patients')).toContainText('Ready to analyse');
  await expect(study(page, 'Gut of patients')).toContainText('12 samples, groups by disease');
  await expect(study(page, 'Gut without')).toContainText('Table only');
  await expect(study(page, 'Assemblies only')).toContainText('No table of taxa');
  await expect(study(page, 'Assemblies only').getByRole('button', { name: /^Load/ })).toHaveCount(0);
  expect(asked[0]).toContain('gut');
  await expect(page.locator('main')).toContainText('straight from EMBL-EBI');
  await expect(page.locator('main')).toContainText('sees your internet address');

  const open = study(page, 'Gut of patients');
  const before = asked.length;
  await open.getByText('Sample metadata and 2 tables').click();
  await expect(open.getByText('Samples with a value: country 12 of 12, disease 12 of 12. No field is named like age, sex or BMI.')).toBeVisible();
  expect(asked, 'what is known already is shown, and nothing is asked').toHaveLength(before);
  await expect(open.getByRole('row', { name: /^disease/ })).toContainText('colitis (6), healthy (6)');
  await expect(open.getByText('recommended')).toHaveCount(1);
  for (const width of [1280, 390, 320]) { await page.setViewportSize({ width, height: 844 }); await expectNoSidewaysScroll(page, `a study at ${width} px`); }

  await page.getByLabel('Only studies ready to analyse').check();
  await expect(study(page, 'Gut without')).toHaveCount(0);
  await expect(open).toBeVisible();
});

test('a topic searches at once, and a study opens with its groups', async ({ page }) => {
  const asked = await standIn(page);
  await page.goto('/#public');
  await page.getByRole('group', { name: 'Topics' }).getByRole('button', { name: 'Human gut' }).click();
  await study(page, 'Gut of patients').getByRole('button', { name: /^Load MGYS00000001/ }).click();
  await expect(page).toHaveURL(/#check$/);
  await expect(page.locator('main')).toContainText('All 12 samples');
  await expect(page.locator('main')).toContainText(/comparing (colitis with healthy|healthy with colitis)/);
  expect(asked.filter((u) => /\/(samples|analyses)\//.test(u)), 'the metadata come from ENA').toEqual([]);
  expect(asked).toContain((STUDIES.MGYS00000001.downloads[1] as { url: string }).url);
  const kept = await page.evaluate(() => JSON.stringify(sessionStorage));
  expect(kept).toContain('MGYS00000001');
  expect(kept, 'metadata of samples are not stored').not.toMatch(/colitis|SAMEA/);
});

test('a study that was found opens in another tab, and this tab stays as it is', async ({ page, context }) => {
  await standIn(context as unknown as Page); // the other tab asks as well
  await search(page);
  const found = study(page, 'Gut of patients'), tab = found.getByRole('button', { name: 'Open in another tab: Gut of patients and controls' });
  await expect(page.getByRole('button', { name: /^Open in another tab/ })).toHaveCount(2); // not for the study without a table, nor for studies nobody has looked into
  await expectBeside(page, found.getByRole('button', { name: /^Load MGYS00000001/ }), tab);
  const before = await openData(page).innerText();
  const [other] = await Promise.all([context.waitForEvent('page'), tab.click()]);
  await expect(other).toHaveURL(/#check$/);
  await expect(openData(other)).toContainText('12 samples');
  await expect(other.locator('main')).toContainText(/comparing (colitis with healthy|healthy with colitis)/);
  expect(await openData(page).innerText()).toBe(before);
});

// not the quiet test: a refused request is an error in the console of every browser
plain('a download that is refused is tried again, and the progress bar says so', async ({ page }) => {
  await standIn(page, { refuse: 2 });
  await search(page);
  await study(page, 'Gut of patients').getByRole('button', { name: /^Load MGYS00000001/ }).click();
  await expect(page.getByText(/refused the connection; trying again \(1 of \d\)/)).toBeVisible();
  await expect(page.locator('.loading-over').getByRole('progressbar')).toHaveAttribute('aria-valuenow', /^\d+$/);
  await expect(page).toHaveURL(/#check$/, { timeout: 15000 });
});

plain('when ENA does not answer, the metadata come through MGnify', async ({ page }) => {
  const asked = await standIn(page, { ena: false });
  await search(page);
  await study(page, 'Gut of patients').getByRole('button', { name: /^Load MGYS00000001/ }).click();
  await expect(page).toHaveURL(/#check$/);
  await expect(page.locator('main')).toContainText(/comparing (colitis with healthy|healthy with colitis)/);
  expect(asked.some((u) => u.includes('/relay/mgnify/studies/MGYS00000001/analyses/'))).toBe(true);
});

plain('a search that fails says why and can be tried again', async ({ page }) => {
  await page.route('**/relay/mgnify/**', (route) => route.fulfill({ status: 400, json: { error: 'MGnify is being repaired.' } }));
  await search(page);
  const problem = page.getByRole('alert').filter({ hasText: 'MGnify is being repaired.' });
  await expect(problem).toBeVisible();
  await page.unroute('**/relay/mgnify/**');
  await standIn(page);
  await problem.getByRole('button', { name: 'Try again' }).click();
  await expect(study(page, 'Gut of patients')).toContainText('Ready to analyse');
  await expect(problem).toHaveCount(0);
});

test('an accession is found in every biome', async ({ page }) => {
  const asked = await standIn(page);
  await page.goto('/#public');
  await page.getByLabel('Keywords or accession').fill(' prjeb001 ');
  await page.getByRole('button', { name: 'Search MGnify' }).click();
  await expect(study(page, 'Gut of patients')).toBeVisible();
  await expect(page.getByLabel('Biome', { exact: true })).toHaveValue('');
  const query = new URL(asked[0]).searchParams;
  expect([query.get('search'), query.get('biome_lineage')]).toEqual(['PRJEB001', null]);
});

test('a load can be stopped', async ({ page }) => {
  await standIn(page);
  await page.route(`${FILE}**`, () => { /* no answer */ });
  await search(page);
  await study(page, 'Gut of patients').getByRole('button', { name: /^Load MGYS00000001/ }).click();
  await page.locator('.loading-over').getByRole('button', { name: /cancel|stop/i }).click();
  await expect(page.locator('.loading-over')).toHaveCount(0);
  await expect(page).toHaveURL(/#public$/);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
