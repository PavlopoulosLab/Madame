// The API page, the reporting checklist, and calculations whose program cannot be loaded.
import { expect, openSession, session, study, test } from './helpers';
import { readFileSync } from 'node:fs';
import { test as plain, type Page } from '@playwright/test';

const relative = () => {
  const s = session('storms', study()), d = s.dataset;
  return { ...s, dataset: { ...d, isRelative: true, counts: d.counts.map((r) => r.map((v) => v / 20000)) } };
};

// not with the quiet page of the helpers: a missing file is an error in the console
plain('a calculation that cannot be loaded says so and is not asked for again and again', async ({ page }) => {
  let asked = 0;
  await page.route(/compute\.worker/, (r) => { asked++; return r.fulfill({ status: 404, contentType: 'text/plain', body: 'File not found.' }); });
  await page.goto('/#differential');
  await expect(page.getByText('The calculation could not start. Reload the page and try again.').first()).toBeVisible();
  await page.waitForTimeout(1500);
  expect(asked).toBeLessThan(15);
  // when the file is back, the same page can calculate
  await page.unroute(/compute\.worker/);
  await page.getByRole('button', { name: 'Try again' }).first().click();
  await expect(page.getByText('The calculation could not start. Reload the page and try again.')).toHaveCount(0);
  await expect(page.locator('#main table').first()).toBeVisible();
});

test('the reporting checklist describes the values, the filters and the diversity test that were used', async ({ page }) => {
  const row = (id: string) => page.locator('table.storms tbody tr').filter({ has: page.locator('td', { hasText: new RegExp(`^${id.replace('.', '\\.')} `) }) }).locator('td').nth(1);
  /** the diversity pages show their tests, then the checklist is opened */
  const tested = async () => {
    await page.goto('/#diversity');
    await expect(page.getByText(/^Shannon of each sample/)).toBeVisible();
    await page.goto('/#beta');
    await expect(page.locator('#main').getByText(/R² = [\d.]+/).first()).toBeVisible();
    await page.goto('/#storms');
  };
  await page.goto('/#data');
  await openSession(page, { ...session('storms', study()), settings: { ...session('storms', study()).settings, distance: 'Aitchison', permutations: 199, marker: { minConfidence: 0.7 } } });
  await expect(row('6.1')).toHaveText('Not known'); // nothing has been tested yet
  await tested();
  await expect(row('6.1')).toContainText('Chao1');
  await expect(row('6.1')).toContainText('beta diversity (Aitchison) with PERMANOVA (199 permutations, seed 1)');
  await expect(row('5.3')).toHaveText(/^Samples without reads removed; confidence ≥ 0\.7; features detected/);
  await expect(row('3.1')).not.toContainText('Repeated');
  const once = session('storms', study()), fields = (more: object) => ({ ...once, dataset: { ...once.dataset, metaFields: ['group', 'treatment_time', ...Object.keys(more)], metadata: Object.fromEntries(once.dataset.samples.map((n, j) => [n, { ...once.dataset.metadata[n], treatment_time: String(j % 3), ...Object.fromEntries(Object.keys(more).map((k) => [k, `p${j >> 1}`])) }])) } });
  await openSession(page, fields({}));
  await expect(row('3.1').first()).toHaveText('Not known'); // a time alone does not say that subjects were sampled again
  await openSession(page, fields({ subject: 1 }));
  await expect(row('3.1')).toHaveText('Repeated samples per subject present (subject: subject, time: treatment_time)');
  await openSession(page, relative());
  await tested();
  await expect(row('6.1')).toContainText('(Bray–Curtis) with PERMANOVA (999 permutations, seed 1)');
  await expect(row('6.1')).not.toContainText('Chao1');
  await expect(row('5.3')).toHaveText(/^Features detected in fewer than 0% of samples removed/);
  const measured = relative();
  await openSession(page, { ...measured, dataset: { ...measured.dataset, measure: 'intensities' }, settings: { ...measured.settings, normalisation: 'none' } });
  await expect(row('5.4')).toContainText('signal intensities as measured for composition');
});

test('the API page sends an R job as one JSON document', async ({ page }) => {
  let sent: any;
  await page.route('**/api/v1/r/jobs', (r) => { sent = r.request().postDataJSON(); return r.fulfill({ status: 202, contentType: 'application/json', body: '{"id":"abcdefghijklmnop","status":"queued","position":0}' }); });
  await page.goto('/#api');
  const card = page.locator('.api-ep').filter({ has: page.locator('.api-path', { hasText: /^\/r\/jobs$/ }) });
  if (await card.locator('.api-ep-head').getAttribute('aria-expanded') !== 'true') await card.locator('.api-ep-head').click();
  await expect(card.getByText(/stores them on this server/)).toHaveCount(0);
  await expect(card.locator('pre.api-pre').first()).toContainText('--data-binary @job.json');
  await card.getByRole('button', { name: 'Send request' }).click();
  await expect(card.getByText(/202/).first()).toBeVisible();
  expect(sent.counts).toHaveLength(sent.taxa.length);
  expect(sent.counts[0]).toHaveLength(sent.samples.length);
  expect(sent.methods).toEqual(['linda']);
});

const operation = (page: Page, id: string) => page.locator(`#api-${id}`);

test('a link opens one operation of the API page, and the old link still works', async ({ page }) => {
  await page.goto('/#api/groups');
  await expect(operation(page, 'groups').locator('.api-ep-head')).toBeFocused();
  await expect(page.locator('.api-ep-head[aria-expanded=true]')).toHaveCount(1);
  await expect(operation(page, 'groups')).toBeInViewport();
  await expect(operation(page, 'groups').getByRole('link', { name: 'Link to this operation' })).toHaveAttribute('href', '#api/groups');
  await page.evaluate(() => { location.hash = 'api/nothing'; });
  await expect(page.getByText('There is no operation called “nothing”')).toBeVisible();
  await page.evaluate(() => { location.hash = 'api/beta'; });
  await expect(operation(page, 'beta').locator('.api-ep-head')).toBeFocused();
  await page.goto('/#home');
  await page.goto('/#api');
  await expect(page.locator('.api-ep-head[aria-expanded=true]')).toHaveCount(0); // a list to choose from
  await expect(operation(page, 'differential').locator('.api-ep-head')).toBeVisible();
  // every operation of the document has a card, and the document can be saved
  const doc = await (await page.request.get('/api/v1/openapi.json')).json();
  await expect(page.locator('.api-ep')).toHaveCount(Object.values(doc.paths).reduce((n: number, p) => n + Object.keys(p as object).length, 0));
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download openapi.json' }).click()]);
  const saved = JSON.parse(readFileSync(await file.path(), 'utf8'));
  expect(saved.servers[0].url).toMatch(/^http:\/\/.+\/api\/v1$/);
  expect(saved.paths).toEqual(doc.paths);
});

test('the API page shows what the server answers, adds more settings and explains the fields', async ({ page }) => {
  await page.goto('/#api/groups');
  const card = operation(page, 'groups'), more = card.getByLabel('More settings (JSON)');
  await card.getByLabel('groupField').fill('subtype');
  await card.getByLabel('permutations').fill('99');
  await more.fill('{"excluded": ["HC01"');
  await expect(card.getByText('This is not a JSON object.')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Send request' })).toBeDisabled();
  await more.fill('{"excluded": ["HC01"], "rank": "Phylum"}');
  await expect(card.locator('pre.api-pre').first()).toContainText('"settings":{"groupField":"subtype","permutations":99,"excluded":["HC01"],"rank":"Phylum"}');
  await card.getByRole('button', { name: 'Send request' }).click();
  await expect(card.getByText('200 OK')).toBeVisible();
  await expect(card.locator('.api-json')).toContainText('rank: "Phylum"');
  await expect(card.locator('.api-json')).toContainText('samples: 23');
  for (const [name, text] of [['Python', 'urllib.request'], ['R', 'library(httr2)'], ['JavaScript', 'await fetch(']]) {
    await card.getByRole('button', { name, exact: true }).click();
    await expect(card.locator('pre.api-pre').first()).toContainText(text);
  }
  await card.getByText('Fields of the answer', { exact: true }).click();
  await expect(card.getByRole('row', { name: /results\[\]\.pairs\[\]\.log2FC/ })).toContainText('log2 of the mean in b');
  await card.getByText('Status codes', { exact: true }).click();
  await expect(card.getByText('Too many requests from this address, or the server is busy.')).toBeVisible();
});

// not with the quiet page of the helpers: a refused request is an error in the console
plain('the reason for a refused request stands above the answer', async ({ page }) => {
  await page.goto('/#api/groups');
  const card = operation(page, 'groups');
  await card.getByLabel('groupField').fill('none');
  await card.getByRole('button', { name: 'Send request' }).click();
  await expect(card.getByRole('alert')).toContainText('The metadata have no field "none". Fields: diagnosis');
});

test('the API page sends own files with their measure and refuses what the API cannot read', async ({ page }) => {
  await page.goto('/#api/alpha');
  const card = operation(page, 'alpha'), choose = (kind: string, name: string, body: string) => card.locator('label', { hasText: `Choose ${kind}` }).locator('input').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(body) });
  await card.getByLabel('Use the example dataset').uncheck();
  await expect(card.getByRole('button', { name: 'Send request' })).toBeDisabled();
  await choose('table', 'table.png', 'not a table');
  await expect(card.getByRole('alert')).toBeVisible();
  await choose('table', 'mine.tsv', 'taxon\ts1\ts2\ts3\ts4\nBlautia\t4000\t3000\t2500\t2000\nDorea\t1000\t1500\t3000\t4000\n');
  await choose('metadata', 'meta.tsv', 'sample\tgroup\ns1\ta\ns2\ta\ns3\tb\ns4\tb\n');
  await expect(card.getByRole('alert')).toHaveCount(0);
  await card.getByLabel('measure').selectOption('intensities');
  await expect(card.locator('pre.api-pre').first()).toContainText("-F 'table=@\"mine.tsv\"'");
  await card.getByRole('button', { name: 'Send request' }).click();
  await expect(card.getByText('200 OK')).toBeVisible();
  await expect(card.locator('.api-json')).not.toContainText('Chao1'); // not for intensities
});

test('a request of the API page can be cancelled', async ({ page }) => {
  await page.route('**/api/v1/beta', () => new Promise(() => {}));
  await page.goto('/#api/beta');
  const card = operation(page, 'beta');
  await card.getByRole('button', { name: 'Send request' }).click();
  await expect(card.getByText('Waiting for the answer')).toBeVisible();
  await card.getByRole('button', { name: 'Cancel' }).click();
  await expect(card.getByRole('alert')).toHaveText('You cancelled the request.');
  await expect(card.getByRole('button', { name: 'Send request' })).toBeEnabled();
});

test('the API page stores nothing without consent, and never data of a repository', async ({ page }) => {
  let sent = 0;
  await page.route('**/api/v1/share', (r) => { sent++; return r.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: 'a'.repeat(24), path: '/s/x', url: '/#share=x', expiresAt: '2030-01-01T00:00:00Z', deleteToken: 'secret', bytes: 1, days: 30 }) }); });
  await page.goto('/#data');
  await openSession(page, session('api/createSnapshot', study()));
  await page.goto('/#api/createSnapshot');
  const card = operation(page, 'createSnapshot'), button = card.getByRole('button', { name: 'Send request' });
  await expect(card.getByText(/stores them on this server for 30 days/)).toBeVisible();
  await card.getByRole('button', { name: 'Fill in the current data and settings' }).click();
  await expect(button).toBeDisabled();
  await card.getByLabel('I am allowed to share these data and want to upload them.').check();
  await card.getByLabel('JSON body').fill('{"dataset": {"provenance": {"repository": "MGnify"}}, "state": {}}');
  await button.click();
  await expect(card.getByRole('alert')).toContainText('These data come from MGnify');
  expect(sent).toBe(0);
  await card.getByRole('button', { name: 'Fill in the current data and settings' }).click();
  await button.click();
  await expect(card.getByText('201 Created')).toBeVisible();
  expect(sent).toBe(1);
  // the operations that need the id know it now
  await operation(page, 'deleteSnapshot').locator('.api-ep-head').click();
  await expect(operation(page, 'deleteSnapshot').getByLabel('id', { exact: true })).toHaveValue('a'.repeat(24));
  await expect(operation(page, 'deleteSnapshot').getByLabel('token')).toHaveValue('secret');
});

test('the API page fits a phone and works with the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/#api/beta');
  const card = operation(page, 'beta');
  await expect(card.locator('.api-ep-head')).toBeFocused();
  await card.getByText('Fields of the answer', { exact: true }).click();
  await card.getByText('Status codes', { exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await card.getByRole('button', { name: 'Send request' }).focus();
  await page.keyboard.press('Enter');
  await expect(card.getByText('200 OK')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await card.locator('.api-ep-head').focus();
  await page.keyboard.press('Space');
  await expect(card.locator('.api-ep-body')).toHaveCount(0);
});

test('the API page takes over the current settings, as the API names them', async ({ page }) => {
  await page.goto('/#data');
  const s = session('api', study());
  await openSession(page, { ...s, settings: { ...s.settings, minRelAbundance: 0.001, distance: 'Aitchison', permutations: 199, normalisation: 'absolute', absolute: { method: 'load', loadField: 'load' } }, dataset: { ...s.dataset, metaFields: ['group', 'load'], metadata: Object.fromEntries(s.dataset.samples.map((n, j) => [n, { ...s.dataset.metadata[n], load: String(100 + j) }])) } });
  const card = page.locator('.api-ep').filter({ has: page.locator('.api-path', { hasText: /^\/beta$/ }) });
  await card.locator('.api-ep-head').click();
  await card.getByRole('button', { name: 'Use the current settings' }).click();
  await expect(card.locator('pre.api-pre').first()).toContainText('"minRelAbundance":0.001');
  await expect(card.locator('pre.api-pre').first()).toContainText('"distance":"aitchison","permutations":199');
  await expect(card.locator('pre.api-pre').first()).not.toContainText('normalisation');
});
