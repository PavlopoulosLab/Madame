// The API page, the reporting checklist, and calculations whose program cannot be loaded.
import { expect, openSession, session, study, test } from './helpers';
import { test as plain } from '@playwright/test';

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
  await page.goto('/#data');
  await openSession(page, { ...session('storms', study()), settings: { ...session('storms', study()).settings, distance: 'Aitchison', permutations: 199, marker: { minConfidence: 0.7 } } });
  await expect(row('6.1')).toContainText('Chao1');
  await expect(row('6.1')).toContainText('beta diversity (Aitchison) with PERMANOVA (199 permutations, seed 1)');
  await expect(row('5.3')).toHaveText(/^Samples without reads removed; confidence ≥ 0\.7; taxa detected/);
  await expect(row('3.1')).not.toContainText('Repeated');
  const once = session('storms', study()), fields = (more: object) => ({ ...once, dataset: { ...once.dataset, metaFields: ['group', 'treatment_time', ...Object.keys(more)], metadata: Object.fromEntries(once.dataset.samples.map((n, j) => [n, { ...once.dataset.metadata[n], treatment_time: String(j % 3), ...Object.fromEntries(Object.keys(more).map((k) => [k, `p${j >> 1}`])) }])) } });
  await openSession(page, fields({}));
  await expect(row('3.1').first()).toHaveText('Not known'); // a time alone does not say that subjects were sampled again
  await openSession(page, fields({ subject: 1 }));
  await expect(row('3.1')).toHaveText('Repeated samples per subject present (subject: subject, time: treatment_time)');
  await openSession(page, relative());
  await expect(row('6.1')).toContainText('(Bray–Curtis) with PERMANOVA (999 permutations, seed 1)');
  await expect(row('6.1')).not.toContainText('Chao1');
  await expect(row('5.3')).toHaveText(/^Taxa detected in fewer than 0% of samples removed/);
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
  await expect(card.getByText(/stores the dataset/)).toHaveCount(0);
  await expect(card.locator('pre.api-pre')).toContainText('-d @job.json');
  await card.getByRole('button', { name: 'Send request' }).click();
  await expect(card.getByText(/202/).first()).toBeVisible();
  expect(sent.counts).toHaveLength(sent.taxa.length);
  expect(sent.counts[0]).toHaveLength(sent.samples.length);
  expect(sent.methods).toEqual(['linda']);
});

test('the API page takes over the current settings, as the API names them', async ({ page }) => {
  await page.goto('/#data');
  const s = session('api', study());
  await openSession(page, { ...s, settings: { ...s.settings, minRelAbundance: 0.001, distance: 'Aitchison', permutations: 199, normalisation: 'absolute', absolute: { method: 'load', loadField: 'load' } }, dataset: { ...s.dataset, metaFields: ['group', 'load'], metadata: Object.fromEntries(s.dataset.samples.map((n, j) => [n, { ...s.dataset.metadata[n], load: String(100 + j) }])) } });
  const card = page.locator('.api-ep').filter({ has: page.locator('.api-path', { hasText: /^\/beta$/ }) });
  await card.locator('.api-ep-head').click();
  await card.getByRole('button', { name: 'Use the current settings' }).click();
  await expect(card.locator('pre.api-pre')).toContainText('"minRelAbundance":0.001');
  await expect(card.locator('pre.api-pre')).toContainText('"distance":"aitchison","permutations":199');
  await expect(card.locator('pre.api-pre')).not.toContainText('normalisation');
});
