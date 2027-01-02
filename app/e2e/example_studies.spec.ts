// The two featured studies of the mia package: rats with 16S reads and metabolites, and people with cells per gram. Their files come from
// app/.cache/examples, as GitHub sends them.
import { readFileSync } from 'node:fs';
import { test as plain, type Page } from '@playwright/test';
import { expect, expectNoSidewaysScroll, openData, openSession, publishedStudies, sessionEntry, test } from './helpers';

const card = (page: Page, name: string) => page.locator('.result').filter({ has: page.getByRole('heading', { name, exact: true }) });
const RATS = 'Dietary fat and a prebiotic in rats', CELLS = 'Colorectal cancer in cells per gram';
const open = async (page: Page, name: string, view: string) => { await page.goto('/#data/real'); await card(page, name).getByRole('button', { name: `Load and open ${view}` }).click(); await expect(openData(page)).toContainText('published study'); };
const main = (page: Page) => page.locator('main');

test('the cards say what the two studies hold, on a laptop and on a phone', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('githubusercontent')) asked.push(r.url()); });
  await page.goto('/#data/real');
  await expect(page.getByRole('tab', { name: /^Featured studies/ })).toContainText('Selected published datasets, ready to open.');
  await expect(page.locator('.study-cards .result')).toHaveCount(9);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [name, size] of [[RATS, '40 rats, 2,594 OTUs, 38 metabolites'], [CELLS, '589 people, 595 species and unclassified groups']]) {
      await expect(card(page, name)).toContainText(size);
      if (width === 1440) await card(page, name).getByText('Details', { exact: true }).click(); // stays open at the next width
      await expect(card(page, name).getByRole('link', { name: /^mia package/ })).toHaveAttribute('href', 'https://github.com/microbiome/mia/tree/b266f884dcbe47ca6c00fff8577ea78257fc6173');
    }
    await expectNoSidewaysScroll(page, `the cards at ${width} px`);
  }
  expect(asked, 'nothing is read before it is asked for').toEqual([]);
});

test('rats: bacteria and metabolites of the same samples, compared by dietary fat', async ({ page }) => {
  await open(page, RATS, 'Multi-omics');
  await expect(page).toHaveURL(/#integration$/);
  await expect(main(page)).toContainText('comparing 60% fat (high) with 10% fat (low)');
  const number = (label: RegExp) => page.locator('.stat').filter({ hasText: label }).locator('b').first();
  await expect(number(/taxa × features/)).toHaveText('30 × 38');
  await expect(number(/shared samples/)).toHaveText('40');
  await expect(number(/associations/)).toHaveText('97');
  await expect(main(page)).toContainText('Metabolites of the caecum (NMR)');
  await page.goto('/#marker');
  await expect(page.getByRole('heading', { name: '16S rRNA gene of bacteria and archaea' }), 'the kingdom is known').toBeVisible();
  await page.goto('/#differential');
  await expect(page.getByRole('heading', { name: '59 of 139 taxa meet the agreement rule, 60% fat (high) vs 10% fat (low)' })).toBeVisible({ timeout: 30_000 });
});

test('cells per gram: the measured load is in use at once, and nothing is treated as reads', async ({ page }) => {
  await open(page, CELLS, 'Absolute abundance');
  await expect(page).toHaveURL(/#absolute$/);
  await expect(page.getByRole('heading', { name: 'The load is applied' })).toBeVisible();
  await expect(main(page)).toContainText('589 of 589 samples have a positive load, with a median of 8.97 × 10¹⁰ cells/g');
  await expect(page.getByRole('img', { name: 'Microbial load by group' })).toBeVisible();
  await expect(main(page)).toContainText('CRC against Control: p = 0.721');
  await expect(page.getByLabel(/Rarefy to even sampling depth/)).toBeDisabled();
  await page.goto('/#check');
  await expect(main(page)).toContainText('Absolute abundances, not read counts');
  await page.goto('/#composition');
  await expect(main(page)).toContainText('Absolute abundance (cells/g) per sample');
  // the words say what the values are
  for (const tab of ['core', 'types', 'sources']) { await page.goto(`/#${tab}`); await expect(main(page), tab).toContainText('These data hold absolute abundances, which do not say how many reads a sample had.'); }
  await page.goto('/#network');
  await expect(main(page)).toContainText('These are absolute abundances, not read counts');
  await page.goto('/#marker');
  await expect(page.getByRole('heading', { name: /of the abundance is off target or has no kingdom/ })).toBeVisible();
  await expect(main(page)).toContainText('196 features of these have a name at a lower rank');
  await page.goto('/#composition');
  await expect(page.getByRole('option', { name: 'Raw counts' })).toHaveCount(0);
});

// every page that does not need other data shows the studies without an error (the fixture looks at the console) and fits a phone
for (const [name, view] of [[RATS, 'Multi-omics'], [CELLS, 'Absolute abundance']]) test(`${name}: every page opens`, async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, name, view);
  for (const tab of ['check', 'metadata', 'marker', 'mapping', 'qc', 'batch', 'absolute', 'composition', 'krona', 'core', 'diversity', 'beta', 'drivers', 'types', 'samples', 'taxon', 'differential', 'heattree', 'groups', 'robustness', 'workflow', 'ml', 'enrichment', 'lists', 'code', 'storms', 'api', 'network', 'patterns', 'sources', 'longitudinal', 'power', 'meta', 'integration']) {
    await page.goto(`/#${tab}`);
    await expect(main(page).getByRole('heading').first(), tab).toBeVisible();
    await expect(main(page).getByText(/went wrong|could not be shown/i), tab).toHaveCount(0);
    await expectNoSidewaysScroll(page, `${name}, ${tab}`);
    expect(await page.locator('.hint-btn svg').evaluateAll((icons) => Math.max(0, ...icons.map((i) => i.getBoundingClientRect().width))), `${tab}: an icon is not stretched like a chart`).toBeLessThan(30);
  }
});

test('a saved session keeps the second table with its missing values, the amounts and the record of the source', async ({ page }) => {
  for (const [name, view] of [[RATS, 'Multi-omics'], [CELLS, 'Absolute abundance']] as const) {
    await open(page, name, view);
    const [file] = await Promise.all([page.waitForEvent('download'), sessionEntry(page, /^Save session/)]), saved = JSON.parse(readFileSync(await file.path(), 'utf8'));
    const p = saved.dataset.provenance, made = saved.dataset;
    expect(p).toMatchObject({ source: made.ref.id, accessions: ['microbiome/mia'], release: 'commit b266f88', terms: { url: 'https://creativecommons.org/licenses/by/4.0/' } });
    expect(Object.values(p.files)).toEqual([name === RATS ? '4235bfc0ba53a42fad51dde82ade31e2d5e5f0b56991dd18294f5b0b8d0f3957' : '06f8974e8cbc22589a369a59d149d00e6b4be174e4da59e74a1ef7886e8cb40c']);
    if (name === RATS) expect([made.omics[0].features.length, made.omics[0].values.flat().filter((v: unknown) => v === null).length]).toEqual([38, 27]);
    else { expect([made.measure, made.isRelative, made.counts.length]).toEqual(['absolute', true, 595]); expect(JSON.stringify(made)).not.toMatch(/FIT_Positive|familial_risk|surveillance/); }
    await openSession(page, saved);
    await expect(page.getByRole('heading', { name: name === RATS ? 'Taxon–feature correlations' : 'The load is applied' })).toBeVisible();
    await expect(openData(page)).toContainText(made.name.slice(0, 20));
  }
});

test('a link to the study of cells per gram loads the same data again', async ({ page }) => {
  await open(page, CELLS, 'Absolute abundance');
  await page.getByRole('banner').getByRole('button', { name: 'Share' }).click();
  const link = await page.getByRole('dialog').locator('input[readonly], textarea[readonly]').first().inputValue();
  await page.goto('about:blank');
  await page.goto(link.replace(/^https?:\/\/[^/]+/, ''));
  const banner = page.locator('.share-banner');
  await expect(banner).toContainText(/This link loads .*cells per gram.*GitHub/);
  await banner.getByRole('button').first().click();
  await expect(banner).toContainText('The data are identical to those of the sender', { timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'The load is applied' })).toBeVisible();
});

test('a file that changed is refused', async ({ page }) => {
  await page.goto('/#data/real');
  const load = card(page, RATS).getByRole('button', { name: /^Load this study/ });
  await page.route('**/HintikkaXOData.rda', (r) => r.fulfill({ body: 'not the file', headers: { 'access-control-allow-origin': '*' } }), { times: 1 });
  await load.click();
  await expect(page.getByRole('alert')).toContainText('The file HintikkaXOData.rda from GitHub (microbiome/mia) is not the one that MADAME expects');
  await load.click();
  await expect(openData(page)).toContainText('Dietary fat');
});

// the browser reports every lost connection in the console, so this test does without the fixture that forbids it
plain('without a network the page gives the reason, and a second try works', async ({ page, context }) => {
  await publishedStudies(context);
  await page.goto('/#data/real');
  const offline = card(page, CELLS).getByRole('button', { name: /^Load this study/ });
  await page.route('**/Tito2024QMP.rda', (r) => r.abort('internetdisconnected'));
  await offline.click();
  await expect(page.getByRole('alert')).toContainText('GitHub could not be reached', { timeout: 20_000 });
  await page.unroute('**/Tito2024QMP.rda');
  await page.getByRole('alert').getByRole('button', { name: 'Try again' }).click();
  await expect(openData(page)).toContainText('Colorectal cancer, polyps');
});
