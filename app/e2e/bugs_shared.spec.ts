// Bugs in parts that several pages share: the export of figures, the settings, the lists and the API. Every test failed before its fix.
import { readFileSync } from 'node:fs';
import { test as plain, type Page } from '@playwright/test';
import { strFromU8, unzipSync, unzlibSync } from 'fflate';
import { defaultSettings } from '../src/lib/core/defaults';
import type { Dataset, Settings } from '../src/lib/core/types';
import { buildState, encodeState } from '../src/lib/io/share';
import { expect, expectNoSidewaysScroll, openSession, test } from './helpers';

const samples = Array.from({ length: 12 }, (_, k) => `S${k + 1}`);
function dataset(taxa: string[]): Dataset {
  return {
    name: 'Small study', source: 'upload', samples, features: taxa, counts: taxa.map((_, i) => samples.map((_, j) => ((i * 37 + j * 53 + i * j * 17) % 41) + 5)), isRelative: false,
    taxonomy: Object.fromEntries(taxa.map((t, i) => [t, ['Bacteria', `Phylum${i % 2}`, 'Class', 'Order', 'Family', t, '']])),
    metaFields: ['group', 'site'], metadata: Object.fromEntries(samples.map((s, j) => [s, { group: j < 6 ? 'Control' : 'Case', site: j % 2 ? 'north' : 'south' }])), notes: [],
  } as Dataset;
}
const TAXA = Array.from({ length: 6 }, (_, k) => `Genus${k + 1}`);
async function open(page: Page, tab: string, ds = dataset(TAXA), settings: Partial<Settings> = {}) {
  await page.goto('/');
  await openSession(page, { madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab, dataset: ds, settings: { ...defaultSettings(ds), groupField: 'group', groupA: 'Control', groupB: 'Case', rank: 'Genus', minPrevalence: 0, minDepth: 0, ...settings } });
}
async function exported(page: Page, format: 'SVG' | 'PDF' | 'PNG') {
  const figure = page.locator('.figure').first();
  await figure.getByRole('button', { name: /^Export/ }).click();
  const panel = page.getByRole('dialog', { name: 'Export figure' });
  await panel.getByRole('button', { name: 'Yes, transparent' }).click();
  await panel.getByRole('button', { name: format, exact: true }).click();
  const [file] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download' }).click()]);
  return readFileSync(await file.path());
}

test('a figure with two panels is exported with both, each under its name', async ({ page }) => {
  await open(page, 'krona');
  const charts = page.locator('.figure svg[aria-label=Sunburst]');
  await expect(charts).toHaveCount(2);
  const text = (await exported(page, 'SVG')).toString('utf8');
  const read = await page.evaluate((t) => {
    const svg = new DOMParser().parseFromString(t, 'image/svg+xml').documentElement, box = svg.getAttribute('viewBox')!.split(' ').map(Number);
    const panels = [...svg.children].filter((c) => c.tagName === 'svg').map((c) => ['x', 'y', 'width', 'height'].map((a) => Number(c.getAttribute(a))));
    return { box, panels, names: [...svg.children].filter((c) => c.tagName === 'text').map((c) => c.textContent) };
  }, text);
  expect(read.panels).toHaveLength(2);
  expect(read.names).toHaveLength(2);
  expect(read.names[0]).toContain('Control');
  expect(read.names[1]).toContain('Case');
  const [[x0, , w0], [x1]] = read.panels;
  expect(x1).toBeGreaterThanOrEqual(x0 + w0); // side by side, as on the page
  for (const [x, y, w, h] of read.panels) { expect(x + w).toBeLessThanOrEqual(read.box[2] + 0.01); expect(y + h).toBeLessThanOrEqual(read.box[3] + 0.01); }
  const png = await exported(page, 'PNG');
  expect(png.readUInt32BE(16) / png.readUInt32BE(20)).toBeCloseTo(read.box[2] / read.box[3], 1);
});

test('a PDF of Krona has the curved names', async ({ page }) => {
  await open(page, 'krona');
  await expect(page.locator('.figure svg[aria-label=Sunburst] textPath').first()).toBeAttached();
  await page.getByRole('button', { name: 'Single panel' }).click();
  const letters = (await page.locator('.figure svg[aria-label=Sunburst] textPath').allTextContents()).join('').replace(/\s/g, '').length;
  // the only kingdom fills its ring, and its name is on it
  await expect(page.locator('.figure svg[aria-label=Sunburst] textPath').first()).toHaveText('Bacteria');
  expect((await page.locator('.figure svg[aria-label=Sunburst] text', { has: page.locator('textPath') }).first().boundingBox())!.width).toBeGreaterThan(20);
  const pdf = (await exported(page, 'PDF')).toString('latin1');
  let drawn = 0;
  for (const m of pdf.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    try { drawn += (Buffer.from(unzlibSync(Buffer.from(m[1], 'latin1'))).toString('latin1').match(/\bTj\b/g) ?? []).length; } catch { /* a font, not the page */ }
  }
  expect(letters).toBeGreaterThan(10);
  expect(drawn).toBeGreaterThanOrEqual(letters);
});

test('the design formula follows another grouping field', async ({ page }) => {
  await open(page, 'differential', dataset(TAXA), { design: { enabled: true, main: 'group', covariates: ['site'], block: '', standardise: true } });
  await page.getByRole('button', { name: 'All settings' }).click();
  await page.locator('.drawer-tabs button').nth(1).click();
  await page.getByLabel('Group samples by').selectOption('site');
  await page.keyboard.press('Escape');
  await expect(page.getByText(/~ site/).first()).toBeVisible();
  await expect(page.getByText(/~ group|has no samples/)).toHaveCount(0);
});

test('a taxon may be called constructor', async ({ page }) => {
  await open(page, 'enrichment', dataset(['constructor', 'toString', ...TAXA]));
  await expect(page.getByRole('heading', { name: 'Taxon-set enrichment', exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Something went wrong|This page stopped/)).toHaveCount(0);
});

test('lists saved in one tab reach the other', async ({ page, context }) => {
  await open(page, 'lists');
  const other = await context.newPage();
  await other.goto('/');
  await other.evaluate(() => localStorage.setItem('madame-lists', JSON.stringify([{ id: 'a', name: 'From the other tab', taxa: ['Genus1', 'Genus2'], source: 'test' }])));
  await expect(page.getByRole('checkbox', { name: 'Compare From the other tab' })).toBeVisible();
});

test('the API gives the direction of a single model', async ({ request }) => {
  const names = Array.from({ length: 16 }, (_, j) => `s${j}`), shares = names.map((_, j) => (j < 8 ? 0.1 : 0.6) + 0.01 * ((j * 7) % 5));
  const rows = [['id', ...names], ['up', ...shares], ...[0.5, 0.3, 0.2].map((part, i) => [`rest${i}`, ...shares.map((v, j) => (1 - v) * (part + (i ? -0.01 : 0.02) * ((j * 3) % 4) / 3))])];
  const answer = await request.post('/api/v1/differential', { data: { table: rows.map((r) => r.join('\t')).join('\n'), metadata: ['id\tgroup\tage', ...names.map((n, j) => `${n}\t${j < 8 ? 'A' : 'B'}\t${20 + ((j * 5) % 13)}`)].join('\n'),
    settings: { groupField: 'group', groupA: 'A', groupB: 'B', rank: 'Species', minPrevalence: 0, minDepth: 0, design: { enabled: true, main: 'group', block: '', covariates: ['age'], standardise: true } } } });
  const body = await answer.json();
  expect(answer.status(), JSON.stringify(body).slice(0, 300)).toBe(200);
  expect(body.methods).toHaveLength(1);
  const up = body.results.find((r: { taxon: string }) => r.taxon === 'up');
  expect(up.call).toBe('up');
  expect(body.consensus.up).toContain('up');
});

// ---------- data of repositories: where they came from, links and snapshots ----------
const DIET: Dataset = { ...JSON.parse(readFileSync('public/examples/dietswap.json', 'utf8')), ref: { kind: 'public', id: 'dietswap' } };
const linkTo = async (ds: Dataset, change: object = {}) => { const s = buildState({ ds, st: defaultSettings(ds), tab: 'data', selected: new Set(), lists: [], palette: 'madame' }); return '/#s=' + await encodeState({ ...s, dataset: { ...s.dataset, ...change } }); };
const banner = (page: Page) => page.locator('.share-banner');
const share = async (page: Page) => { await page.getByRole('banner').getByRole('button', { name: 'Share' }).click(); return page.getByRole('dialog'); };
const copied = (page: Page) => page.getByRole('dialog').locator('input[readonly], textarea[readonly]').first().inputValue();
/** in a page of its own, as the recipient opens it */
const visit = async (page: Page, link: string) => { await page.goto('about:blank'); await page.goto(link.replace(/^https?:\/\/[^/]+/, '')); };

test('a link to a built-in study opens at once and says that the data are identical', async ({ page }) => {
  await page.goto('/#data/studies');
  await page.goto(await linkTo(DIET));
  await expect(banner(page)).toContainText('made before checksums were recorded');
  const source = page.locator('.data-source');
  await expect(source).toContainText(/Source: .*Dryad.*10\.5061\/dryad\.1mn1n, a copy that comes with MADAME/);
  await source.getByText('Details of the source').click();
  await expect(source).toContainText(/table [0-9a-f]{64}/);
  for (const width of [1280, 320]) { await page.setViewportSize({ width, height: 800 }); await expectNoSidewaysScroll(page, `the source at ${width} px`); }
  await share(page);
  await expect(page.getByRole('dialog')).toContainText(DIET.name);
  await visit(page, await copied(page));
  await expect(banner(page)).toContainText('The data are identical to those of the sender');
});

test('a link whose data have changed keeps a warning, and another size opens with default settings only', async ({ page }) => {
  const none = '0'.repeat(64), check = { retrieved: '2026-12-01T00:00:00.000Z', sha256: { table: none, metadata: none } };
  await visit(page, await linkTo(DIET, { check }));
  await expect(banner(page)).toContainText('The table has changed since the sender retrieved it on 1 December 2026');
  await page.locator('.data-badge').click();
  await banner(page).getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.locator('main')).toContainText(/Opened from a shared link on .* The table has changed/); // it stays with the data

  await visit(page, await linkTo(DIET, { check, features: 7 }));
  await expect(banner(page)).toContainText(`${DIET.samples.length} samples and 7 taxa on 1 December 2026. Now there are ${DIET.samples.length} samples and ${DIET.features.length} taxa`);
  await expect(page.locator('.data-badge')).toHaveCount(0); // nothing was opened yet
  await banner(page).getByRole('button', { name: 'Open the data with default settings' }).click();
  await expect(page.locator('.data-badge')).toContainText(DIET.name.slice(0, 12));
});

test('a link asks before it contacts a repository; Cancel contacts nobody', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (/^http/.test(u.protocol) && (u.hostname !== '127.0.0.1' || u.pathname.startsWith('/relay/'))) asked.push(r.url()); });
  await page.route(/raw\.githubusercontent\.com/, () => {}); // never answers
  const url = await linkTo({ ...dataset(TAXA), ref: { kind: 'public', id: 'globalpatterns' } });
  await visit(page, url);
  await expect(banner(page)).toContainText(/This link loads .*GlobalPatterns.*GitHub/);
  for (const width of [1280, 320]) { await page.setViewportSize({ width, height: 800 }); await expectNoSidewaysScroll(page, `the question at ${width} px`); }
  await banner(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(banner(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/#s=/);
  expect(asked).toEqual([]);

  // a download that does not end is stopped by keyboard, and the question is still there
  await visit(page, url);
  await banner(page).getByRole('button', { name: 'Open' }).click();
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await page.getByRole('group', { name: 'Loading' }).getByRole('button', { name: 'Cancel' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.loading-over')).toHaveCount(0);
  await expect(banner(page).getByRole('button', { name: 'Open' })).toBeVisible();
});

test('a link to an MGnify study loads it again, and tells when the table or the metadata are others', async ({ page }) => {
  const URL_ = 'https://ftp.ebi.ac.uk/pub/databases/metagenomics/mgnify_results/ERP1/version_5.0/project-summary/taxonomy_abundances_SSU_v5.0.tsv', ids = samples.map((_, i) => `ERR${i + 1}`);
  const now = { value: 200, disease: 'colitis' };
  const head = { 'access-control-allow-origin': '*' };
  await page.route('https://ftp.ebi.ac.uk/**', (r) => r.fulfill({ headers: head, contentType: 'text/plain', body: ['#SampleID\t' + ids.join('\t'), ...TAXA.map((g, i) => `sk__Bacteria;k__;p__P;c__C;o__O;f__F;g__${g}\t` + ids.map((_, j) => (i + j ? 300 + 13 * i + j : now.value)).join('\t'))].join('\n') }));
  await page.route('https://www.ebi.ac.uk/ena/**', (r) => r.fulfill({ headers: head, json: [] })); // no metadata there, so those of MGnify are used
  await page.route('**/relay/mgnify/**', (r) => {
    const path = new URL(r.request().url()).pathname;
    if (/publications/.test(path)) return r.fulfill({ json: { count: 0, items: [] } });
    if (/samples/.test(path)) return r.fulfill({ json: { count: ids.length, items: ids.map((_, i) => ({ accession: `SAMEA${i + 1}`, ena_accessions: [`ERS${i + 1}`], sample_title: `sample ${i + 1}`, metadata: { disease: i < 6 ? now.disease : 'healthy' } })) } });
    if (/analyses/.test(path)) return r.fulfill({ json: { count: ids.length, items: ids.map((id, i) => ({ sample: { accession: `SAMEA${i + 1}` }, run: { accession: id, instrument_model: 'MiSeq' }, experiment_type: 'Amplicon' })) } });
    return r.fulfill({ json: { accession: 'MGYS00000001', title: 'Gut', ena_accessions: ['PRJEB1'], downloads: [{ alias: 'taxonomy_abundances_SSU_v5.0.tsv', download_type: 'Taxonomic analysis SSU rRNA', file_type: 'tsv', url: URL_ }] } });
  });
  const press = async () => { await expect(banner(page)).toContainText('This link loads MGYS00000001 from MGnify (EMBL-EBI)'); await banner(page).getByRole('button', { name: 'Open' }).click(); };
  await visit(page, await linkTo({ ...dataset(TAXA), ref: { kind: 'mgnify', accession: 'PRJEB1', mgys: 'MGYS00000001', studyName: 'Gut', tableUrl: URL_, label: 'SSU' } }));
  await press();
  await expect(banner(page)).toContainText('made before checksums were recorded');
  const openIt = banner(page).getByRole('button', { name: 'Open the data with default settings' });
  if (await openIt.count()) await openIt.click();
  await share(page);
  const link = await copied(page);
  const again = async (text: string | RegExp) => { await visit(page, link); await press(); await expect(banner(page)).toContainText(text); };
  await again('The data are identical to those of the sender');
  now.disease = 'Crohn';
  await again('The table is identical to that of the sender, but the sample metadata have changed');
  now.disease = 'colitis'; now.value = 201;
  await again('The table has changed since the sender retrieved it');
});

test('data of a repository get no snapshot, in the dialog or from the server', async ({ page, request }) => {
  await visit(page, await linkTo(DIET));
  await expect(banner(page)).toContainText('Opened from a shared link');
  const dialog = await share(page);
  await dialog.getByRole('button', { name: 'Full snapshot' }).click();
  await expect(dialog).toContainText('There is no snapshot of these data');
  await expect(dialog.getByRole('button', { name: 'Create snapshot link' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Use a settings link' }).click();
  await expect(dialog).toContainText('Nothing is uploaded');

  const own = dataset(TAXA), state = (ds: Dataset) => buildState({ ds, st: defaultSettings(ds), tab: 'data', selected: new Set(), lists: [], palette: 'madame' });
  const refused = await request.post('/api/v1/share', { data: { dataset: DIET, state: state(DIET) } });
  expect(refused.status()).toBe(422);
  expect((await refused.json()).error).toContain('come from a public repository or a published study');
  const stored = await request.post('/api/v1/share', { data: { dataset: own, state: state(own) } });
  expect(stored.status()).toBe(201);
  const { id, deleteToken } = await stored.json();
  expect((await request.delete(`/api/v1/share/${id}`, { headers: { Authorization: `Bearer ${deleteToken}` } })).status()).toBe(200);
});

test('the ZIP, the methods text and the scripts name the source', async ({ page }) => {
  await visit(page, await linkTo(DIET, {}));
  await expect(banner(page)).toContainText('Opened from a shared link');
  await page.goto('/#code');
  await expect(page.locator('main')).toContainText('Data were those of Dryad');
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByRole('button', { name: 'Download analysis ZIP' }).click()]);
  const zip = unzipSync(readFileSync(await file.path())), name = (end: string) => Object.keys(zip).find((n) => n.endsWith(end))!, text = (end: string) => strFromU8(zip[name(end)]);
  const record = JSON.parse(text('provenance.json'));
  expect(record).toMatchObject({ source: 'dietswap', accessions: ['10.5061/dryad.1mn1n'], changedInMadame: false });
  expect(record.sha256.table).toMatch(/^[0-9a-f]{64}$/);
  for (const part of ['SOURCE OF THE DATA', 'CC0 1.0', 'apply if you pass these files on', 'Nat Commun']) expect(text('README.txt')).toContain(part);
  const manifest = JSON.parse(text('manifest.json'));
  expect(manifest.browser).toMatch(/^(Chrome|Firefox|Safari) \d+$/);
  expect(manifest.provenance.sha256).toEqual(record.sha256);
  for (const end of ['.R', '.py']) expect(text(end)).toMatch(/^# Data: Data were those of Dryad/);
});

test('lists of other data stay out of a link unless they are asked for', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('madame-lists', JSON.stringify([{ id: 'a', name: 'Of these data', taxa: ['Genus1'], source: '' }, { id: 'b', name: 'Secret project', taxa: ['Vibrio'], source: '' }])));
  await open(page, 'data');
  const dialog = await share(page), more = dialog.getByRole('checkbox', { name: /1 taxon list without a taxon of these data: Secret project/ });
  await expect(more).not.toBeChecked();
  await expect(dialog).toContainText('1 taxon list ');
  await expect(dialog).toContainText('the name of the dataset (Small study)');
  const short = await copied(page);
  await more.check();
  await expect.poll(async () => (await copied(page)).length).toBeGreaterThan(short.length);
});

// failed requests are written to the console by the browser, so the console is not watched here
plain('a repository that fails leaves the others and the own files', async ({ page }) => {
  await page.route(/githubusercontent\.com|\/relay\//, (r) => r.fulfill({ status: 503, body: '' }));
  await page.route(/assets\/QiitaData/, (r) => r.abort());
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/#public/qiita');
    for (const name of ['MGnify', 'curatedMetagenomicData', 'Qiita', 'GMrepo']) await expect(page.getByRole('tab', { name: new RegExp(`^${name}`) })).toBeVisible();
    await expect(page.locator('.repo-head')).toContainText('Search, download and import'); // how access works stays in sight, also when the page of the repository fails
    await expect(page.getByRole('link', { name: 'SRAscout, an external website' })).toHaveAttribute('href', /^https:/);
    await expect(page.locator('#repository-panel')).toContainText('This page needs a reload');
    await expectNoSidewaysScroll(page, `the repositories at ${width} px`);
  }
  await page.getByRole('tab', { name: /^Qiita/ }).focus();
  await page.keyboard.press('Home');
  await expect(page).toHaveURL(/#public$/);
  await expect(page.getByLabel('Keywords or accession')).toBeVisible();
  await page.getByRole('tab', { name: /^Your files/ }).click();
  await expect(page.locator('.main-files .file-slot').first()).toBeVisible();
});
