// The result before and after a batch correction on the robustness page, what the metadata of chosen studies hold before they are
// opened, and the columns of the models in the file of the evidence table.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { CATALOGUE, DESCRIPTION, fixture, PAPERS } from '../src/test/curatedFixture';
import { expect, expectNoSidewaysScroll, openSession, session, study, test, runRobustness } from './helpers';

/** Case is mostly in the second run, in which Genus1 is four times higher. */
function runs() {
  const s = study(), run = s.samples.map((_, j) => (j < 6 || j === 8 || j === 9 ? 'r1' : 'r2')), d = session('batch', { ...s, counts: s.counts.map((r, i) => (i === 2 ? r.map((v, j) => (run[j] === 'r2' ? 4 * v : v)) : r)) });
  d.dataset.metaFields = ['group', 'run'];
  d.dataset.samples.forEach((id, j) => Object.assign(d.dataset.metadata[id], { run: run[j] }));
  return d;
}
const robustness = async (page: Page) => { await page.goto('/#robustness'); await runRobustness(page); };
const changes = (page: Page) => page.locator('main .card').filter({ has: page.getByRole('heading', { name: 'How does the result change?' }) });
const tsv = async (page: Page, press: () => Promise<void>) => { const saved = page.waitForEvent('download'); await press(); const lines = readFileSync(await (await saved).path(), 'utf8').replace(/\n$/, '').split('\n'); return { notes: lines.filter((l) => l.startsWith('#')), table: lines.filter((l) => !l.startsWith('#')).map((l) => l.split('\t')) }; };

test('the result before and after a batch correction can be chosen once a correction is in use', async ({ page }) => {
  await page.goto('/#home');
  await openSession(page, runs());
  await robustness(page);
  const box = changes(page), what = box.getByLabel('What is changed');
  await expect(what.locator('optgroup[label="Batch correction"]')).toHaveCount(0);
  await box.getByRole('button', { name: 'Before and after a batch correction' }).click();
  await expect(page.getByRole('dialog')).toContainText('A table that was corrected on the Batch correction page can be compared here with the one before');
  await page.getByRole('dialog').getByRole('button', { name: 'Batch correction page' }).click();
  await expect(page.getByLabel('Batch', { exact: true })).toHaveValue('run');
  await page.getByRole('button', { name: 'Estimate the correction' }).click();
  await page.getByRole('button', { name: 'Use the corrected table for the whole analysis' }).click();
  await expect(page.getByText('The analysis uses the table corrected for run')).toBeVisible();

  await robustness(page);
  await what.selectOption({ label: 'Before and after the correction for run' });
  await expect(box.locator('svg[aria-label^="How does"]')).toHaveAttribute('aria-label', /Before the correction and Corrected for run/);
  for (const text of ['which protected group', 'The comparison, the filters and the method are the same', 'one of LinDA-like alone', 'Corrected values are estimates, not read counts', 'does not know that the table was corrected', 'Both sides use 17 samples']) await expect(box).toContainText(text);
  await expect(box.locator('.changes-counts')).toContainText('found on both sides');
  await box.getByLabel('Quantity').selectOption('effect');
  const file = await tsv(page, () => box.getByRole('button', { name: 'TSV' }).click());
  expect(file.notes.join('\n')).toMatch(/# comparison: Before and after the correction for run\n# first side: Before the correction/);
  expect(file.table).toHaveLength(21);
  for (const width of [1280, 390, 320]) { await page.setViewportSize({ width, height: 844 }); await expectNoSidewaysScroll(page, `the comparison at ${width} px`); }
  // the choice of what is shown stays, and goes with the correction
  await page.goto('/#composition');
  await page.goto('/#robustness');
  await expect(what).toHaveValue('batch_correction');
  await box.getByRole('button', { name: 'Before and after a batch correction' }).click();
  await expect(page.getByRole('dialog')).toContainText('Your table was corrected for run');
  await page.getByRole('dialog').getByRole('button', { name: 'Batch correction page' }).click();
  await page.getByRole('button', { name: 'Undo the correction' }).click();
  // the data are those from before again, so their result is there again, and nothing has to run
  await page.goto('/#robustness');
  await expect(box).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run robustness analysis' })).toHaveCount(0);
  await expect(what).not.toHaveValue('batch_correction');
  await expect(what.locator('optgroup[label="Batch correction"]')).toHaveCount(0);
});

test('the chosen studies say how many samples have an age, a sex, a BMI, a country and a disease', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => { if (/^https:|\/relay\//.test(r.url())) asked.push(r.url()); });
  await page.route('https://raw.githubusercontent.com/**', (r) => { const name = r.request().url().split('/').pop()!; return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: name === 'metadata.csv' ? CATALOGUE : name === 'DESCRIPTION' ? DESCRIPTION : Buffer.from(fixture(name)) }); });
  await page.route('https://www.ebi.ac.uk/**', (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: PAPERS }));
  await page.goto('/#public/curated');
  await page.getByLabel('Words').fill('Alpha');
  await page.getByRole('checkbox', { name: /^AlphaA_2020/ }).check();
  await page.getByLabel('Words').fill('Gamma');
  await page.getByRole('checkbox', { name: /^GammaC_2019_a/ }).check();
  const bar = page.getByRole('group', { name: 'Chosen studies' }), before = asked.length;
  await expect(bar.getByText('Samples with a value:')).toContainText('age 100%, sex 100%, BMI 71%, country 100%, disease 100%'); // 12 of 17
  await bar.getByText('Samples with a value:').click();
  const row = (name: RegExp) => bar.getByRole('row', { name });
  await expect(row(/^Gamma/).getByRole('cell')).toHaveText([/^5\s*100%$/, /^5\s*100%$/, 'none', /^5\s*100%$/, /^5\s*100%$/]);
  await expect(row(/^All chosen/).getByRole('cell').nth(2)).toHaveText(/^12\s*71%$/);
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoSidewaysScroll(page, `the chosen studies at ${width} px`);
    if (width > 320) /* narrower than that, the table scrolls in its own box */ expect(await bar.locator('.recorded-table').evaluate((e) => e.scrollWidth - e.clientWidth), `the table fits at ${width} px`).toBeLessThanOrEqual(0);
  }
  expect(asked.slice(before).filter((u) => !u.includes('/europepmc/')), 'nothing is asked for this, except that the titles of the papers may still be on their way').toEqual([]);
});

test('the file of the evidence table has the models in columns of their own, and says when there are none', async ({ page }) => {
  await page.goto('/#home');
  await openSession(page, { ...session('robustness', study()) });
  await robustness(page);
  const save = () => page.getByRole('button', { name: 'Download TSV' }).first().click();
  const none = await tsv(page, save), head = none.table[0], first = head.findIndex((h) => h.startsWith('machine learning, '));
  expect(first).toBeGreaterThan(head.indexOf('I2'));
  expect(head.slice(first).every((h) => h.startsWith('machine learning, '))).toBe(true);
  for (const r of none.table.slice(1)) { expect(r).toHaveLength(head.length); expect(r.slice(first).filter(Boolean)).toEqual(Array(2).fill('not calculated in this visit for these data, settings and models')); }
  await page.goto('/#ml');
  await page.getByRole('tab', { name: 'Compare models' }).click();
  await page.getByRole('button', { name: 'Compare selected models' }).click();
  await expect(page.getByRole('heading', { name: /models compared on the same 17 samples/ })).toBeVisible({ timeout: 90_000 });
  await page.goto('/#robustness');
  const some = await tsv(page, save), names = some.table[0], up = some.table.find((r) => r[0] === 'Up1')!;
  expect(up[names.indexOf('machine learning, compared models: status')]).toMatch(/^calculated on the same samples as the tests/);
  expect(up[names.indexOf('machine learning, compared models, LASSO: selected in training sets')]).toMatch(/^\d+ of \d+$/);
  expect(names.slice(0, first), 'the evidence is the same').toEqual(head.slice(0, first));
  expect(up.slice(0, first)).toEqual(none.table.find((r) => r[0] === 'Up1')!.slice(0, first));
});
