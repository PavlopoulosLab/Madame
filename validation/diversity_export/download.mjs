// Opens public example datasets in the running app and saves what a user would: the distance matrix, the PERMANOVA tables
// and the analysis ZIP. node download.mjs http://127.0.0.1:PORT OUTDIR   (from app/, after npm run build and npm start)
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const { chromium } = createRequire(resolve('package.json'))('@playwright/test');
const [origin, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
execFileSync(process.execPath, ['scripts/fetch_examples.mjs'], { stdio: 'inherit' });

const design = (main, covariates, block = '') => ({ enabled: true, main, covariates, block, standardise: true });
const CASES = {
  smokers: ['smokers', { groupField: 'smoker', groupA: 'nonsmoker', groupB: 'smoker', distance: 'Aitchison', permutations: 4999, design: design('smoker', ['sex', 'age']) }],
  dietswap: ['dietswap', { groupField: 'group', groupA: 'ED', groupB: 'HE', distance: 'Jaccard', permutations: 999, design: design('group', ['timepoint.within.group'], 'subject') }],
  crc_studies: ['crc_multistudy', { groupField: 'study_condition', groupA: 'control', groupB: 'CRC', distance: 'Bray–Curtis', design: design('study_condition', ['gender', 'age'], 'study') }],
  globalpatterns_unweighted: ['globalpatterns', { groupField: 'SampleType', groupA: 'Soil', groupB: 'Feces', distance: 'Unweighted UniFrac', permutations: 999 }],
  globalpatterns_weighted: ['globalpatterns', { groupField: 'SampleType', groupA: 'Soil', groupB: 'Feces', distance: 'Weighted UniFrac', permutations: 999 }],
  globalpatterns_generalised: ['globalpatterns', { groupField: 'SampleType', groupA: 'Soil', groupB: 'Feces', distance: 'Generalised UniFrac (α=0.5)', permutations: 999 }],
};
const browser = await chromium.launch({ channel: process.env.MADAME_CHROME ? 'chrome' : undefined });
const results = await Promise.allSettled(Object.entries(CASES).map(async ([name, [file, settings]]) => {
  const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
  page.setDefaultTimeout(40_000);
  const save = async (button, to) => { const wait = page.waitForEvent('download'); await button.click(); await (await wait).saveAs(`${out}/${to}`); };
  const dataset = JSON.parse(readFileSync(`.cache/examples/${file}.json`, 'utf8'));
  // the ZIP holds the distances of up to 500 samples: four of the five cohorts
  if (file === 'crc_multistudy') settings.excluded = dataset.samples.filter((x) => dataset.metadata[x].study === 'HanniganGD_2017');
  const session = { madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab: 'beta', dataset, settings: { rank: 'Genus', minPrevalence: 0.1, ...settings } };
  await page.goto(`${origin}/#data`);
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({ name: 'study.madame.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(session)) });
  await page.getByText(/Opened the session saved/).waitFor();
  const all = page.getByRole('button', { name: 'Compare all samples' }); // the page asks first when there are many samples
  const table = page.getByRole('button', { name: 'PERMANOVA table (TSV)' });
  await all.or(table).first().waitFor();
  if (await all.count()) await all.click();
  await table.waitFor();
  await save(page.getByRole('button', { name: 'Distance matrix (TSV)' }), `${name}_distances.tsv`);
  await save(table, `${name}_groups.tsv`);
  await page.getByText(/F = [\d.]+ \(\d+, \d+\)/).first().waitFor(); // the dispersion test
  if (settings.design) {
    await page.goto(`${origin}/#drivers`);
    const card = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'PERMANOVA for the design' }) });
    await save(card.getByRole('button', { name: 'TSV' }), `${name}_design.tsv`);
  }
  await page.goto(`${origin}/#code`);
  await save(page.getByRole('button', { name: 'Download analysis ZIP' }), `${name}.zip`);
  if (file === 'globalpatterns') {
    writeFileSync(`${out}/globalpatterns.nwk`, dataset.newick);
    writeFileSync(`${out}/globalpatterns_counts.tsv`, [['feature', ...dataset.samples], ...dataset.features.map((f, i) => [f, ...dataset.counts[i]])].map((r) => r.join('\t') + '\n').join(''));
  }
  console.log(name, 'saved');
}));
await browser.close();
results.forEach((r, i) => { if (r.status === 'rejected') { console.error(Object.keys(CASES)[i], r.reason.message); process.exitCode = 1; } });
