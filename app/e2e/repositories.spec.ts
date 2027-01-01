// The page of public repositories: which studies can be analysed, a look at their metadata, and the import, with a stand-in for MGnify.
import { test as plain, type Page } from '@playwright/test';
import { expect, expectNoSidewaysScroll, test } from './helpers';

const FILE = 'https://ftp.ebi.ac.uk/pub/databases/metagenomics/mgnify_results/';
const table = (n: string) => ({ alias: `ERP1_taxonomy_abundances_SSU_v${n}.tsv`, download_type: 'Taxonomic analysis SSU rRNA', file_type: 'tsv', short_description: 'SSU taxonomies', url: `${FILE}ERP1/version_${n}/ERP1_taxonomy_abundances_SSU_v${n}.tsv` });
const sample = (i: number, metadata: Record<string, string>) => ({ accession: `SAMEA${i}`, ena_accessions: [`ERS${i}`], sample_title: `sample ${i}`, metadata });
const STUDIES: Record<string, { title: string; downloads: unknown[]; samples: ReturnType<typeof sample>[] }> = {
  MGYS00000001: { title: 'Gut of patients and controls', downloads: [table('4.1'), table('5.0')], samples: Array.from({ length: 12 }, (_, i) => sample(i, { disease: i < 6 ? 'colitis' : 'healthy', country: 'Greece' })) },
  MGYS00000002: { title: 'Gut without a diagnosis', downloads: [table('5.0')], samples: Array.from({ length: 40 }, (_, i) => sample(100 + i, { country: 'Greece' })) },
  MGYS00000003: { title: 'Assemblies only', downloads: [], samples: [sample(900, { disease: 'colitis' })] },
};
const TABLE = ['#SampleID\t' + Array.from({ length: 12 }, (_, i) => `ERR${i}`).join('\t'), ...['Bacteroides', 'Prevotella', 'Blautia', 'Roseburia', 'Dialister'].map((g, k) => `sk__Bacteria;k__;p__P;c__C;o__O;f__F;g__${g}\t` + Array.from({ length: 12 }, (_, i) => 200 + 31 * k + ((i * 17 + k * 5) % 40) + (k === 0 && i < 6 ? 600 : 0)).join('\t'))].join('\n');

/** Answers as MGnify does; `refuse` is how many requests for a table fail before one is answered. */
async function standIn(page: Page, refuse = 0) {
  let refused = 0;
  const asked: string[] = [];
  await page.route('**/proxy/mgnify2/**', (route) => {
    const url = new URL(route.request().url()), [, acc, part] = url.pathname.match(/studies\/(MGYS\d+)?\/?(\w+)?/) ?? [];
    asked.push(url.pathname + url.search);
    if (!acc) return route.fulfill({ json: { count: 3, items: Object.entries(STUDIES).map(([accession, s]) => ({ accession, title: s.title, ena_accessions: ['PRJ1'], biome: { lineage: 'root:Host-associated:Human' } })) } });
    const s = STUDIES[acc];
    if (part === 'samples') return route.fulfill({ json: { count: s.samples.length, items: s.samples } });
    if (part === 'analyses') return route.fulfill({ json: { count: s.samples.length, items: s.samples.map((x, i) => ({ sample: { accession: x.accession }, run: { accession: `ERR${i}`, instrument_model: 'MiSeq' }, experiment_type: 'Amplicon' })) } });
    return route.fulfill({ json: { accession: acc, title: s.title, downloads: s.downloads } });
  });
  await page.route('**/proxy/mgnify-files/**', (route) => (refused++ < refuse ? route.fulfill({ status: 502, json: { error: 'The public database could not be reached.' } }) : route.fulfill({ contentType: 'text/plain', body: TABLE })));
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

  const open = study(page, 'Gut of patients');
  await open.getByText('Sample metadata and 2 tables').click();
  await expect(open.getByRole('row', { name: /^disease/ })).toContainText('colitis (6), healthy (6)');
  await expect(open.getByText('recommended')).toHaveCount(1);
  for (const width of [1280, 390, 320]) { await page.setViewportSize({ width, height: 844 }); await expectNoSidewaysScroll(page, `a study at ${width} px`); }

  await page.getByLabel('Only studies ready to analyse').check();
  await expect(study(page, 'Gut without')).toHaveCount(0);
  await expect(open).toBeVisible();
});

test('a topic searches at once, and a study opens with its groups', async ({ page }) => {
  await standIn(page);
  await page.goto('/#public');
  await page.getByRole('group', { name: 'Topics' }).getByRole('button', { name: 'Human gut' }).click();
  await study(page, 'Gut of patients').getByRole('button', { name: /^Load MGYS00000001/ }).click();
  await expect(page).toHaveURL(/#check$/);
  await expect(page.locator('main')).toContainText('All 12 samples');
  await expect(page.locator('main')).toContainText(/comparing (colitis with healthy|healthy with colitis)/);
});

// not the quiet test: a refused request is an error in the console of every browser
plain('a download that is refused is tried again, and the progress bar says so', async ({ page }) => {
  await standIn(page, 2);
  await search(page);
  await study(page, 'Gut of patients').getByRole('button', { name: /^Load MGYS00000001/ }).click();
  await expect(page.getByText(/refused the connection; trying again \(1 of \d\)/)).toBeVisible();
  await expect(page.locator('.loading-over').getByRole('progressbar')).toHaveAttribute('aria-valuenow', /^\d+$/);
  await expect(page).toHaveURL(/#check$/, { timeout: 15000 });
});
