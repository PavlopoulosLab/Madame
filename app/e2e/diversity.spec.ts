import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { expect, expectNoSidewaysScroll, openSession, session, study, test } from './helpers';

const small = () => { const s = study(); return session('beta', { ...s, samples: s.samples.slice(0, 16), group: s.group.slice(0, 16), counts: s.counts.map((r) => r.slice(0, 16)) }); };
/** 300 samples, so that 9,999 permutations take long enough to be cancelled */
const large = () => {
  const samples = Array.from({ length: 300 }, (_, j) => `S${j + 1}`), taxa = Array.from({ length: 20 }, (_, i) => `Genus${i + 1}`);
  return session('beta', { samples, taxa, group: samples.map((_, j) => (j % 2 ? 'Case' : 'Control')), counts: taxa.map((_, i) => samples.map((_, j) => 100 + ((i * 37 + j * 53 + i * j * 17) % 97))) });
};
async function saved(page: Page, button: Locator) {
  const pending = page.waitForEvent('download');
  await button.click();
  return readFileSync(await (await pending).path());
}
const rows = (file: Buffer) => file.toString('utf8').trimEnd().split('\n').map((l) => l.split('\t'));
const permutations = (page: Page) => page.getByRole('group', { name: /^Beta diversity .* options$/ }).getByRole('combobox', { name: 'Permutations' });

test('the distance matrix and the PERMANOVA table can be saved, and the choices stay with the session and the archive', async ({ page }) => {
  await page.goto('/#data');
  await openSession(page, small());
  // a session without the setting shows what the app chose before
  await expect(permutations(page)).toHaveValue('');
  await expect(permutations(page).locator('option:checked')).toHaveText('Automatic: 999 permutations');
  await expect(page.getByText(/^Bray–Curtis distance\..*PERMANOVA \(999 permutations\).*p = 0\.\d{4} = \(\d+ \+ 1\)\/\(999 \+ 1\)/)).toBeVisible();

  await page.getByRole('combobox', { name: 'Distance', exact: true }).first().selectOption({ value: 'Jaccard' });
  await expect(page.getByText(/^Jaccard distance\./)).toBeVisible();
  await page.getByRole('combobox', { name: 'Distance', exact: true }).first().selectOption({ value: 'Aitchison' });
  await permutations(page).selectOption('4999');
  const caption = page.getByText(/^Aitchison distance\..*PERMANOVA \(4999 permutations\).*pseudo-F/);
  await expect(caption).toBeVisible();

  const matrix = rows(await saved(page, page.getByRole('button', { name: 'Distance matrix (TSV)' }))), names = small().dataset.samples;
  expect(matrix[0]).toEqual(['Aitchison', ...names]);
  expect(matrix.slice(1).map((r) => r[0])).toEqual(names);
  const D = matrix.slice(1).map((r) => r.slice(1).map(Number));
  for (const [i, r] of D.entries()) for (const [j, v] of r.entries()) expect(v).toBe(D[j][i]);

  const [head, ...terms] = rows(await saved(page, page.getByRole('button', { name: 'PERMANOVA table (TSV)' })));
  const first = Object.fromEntries(head.map((h, k) => [h, terms[0][k]]));
  expect(first).toMatchObject({ term: 'group', Df: '1', permutations: '4999', seed: '1', distance: 'Aitchison', samples: '16', strata: 'none' });
  expect(terms.map((t) => t[0])).toEqual(['group', 'Residual', 'Total']);
  // four digits on the page, all of them in the file; both follow from the saved matrix
  await expect(caption).toContainText(`pseudo-F = ${Number(first.F).toPrecision(4)}, R² = ${(Number(first.R2) * 100).toPrecision(4)}%, p = ${Number(first.p).toFixed(4)}`);
  const squares = (idx: number[]) => idx.reduce((s, i) => s + idx.reduce((t, j) => t + (j > i ? D[i][j] ** 2 : 0), 0), 0) / idx.length;
  const all = squares(names.map((_, i) => i)), within = squares([0, 1, 2, 3, 4, 5, 6, 7]) + squares([8, 9, 10, 11, 12, 13, 14, 15]);
  expect(Math.abs((all - within) / (within / 14) - Number(first.F))).toBeLessThan(1e-9 * Number(first.F));

  await page.goto('/#code');
  const files = unzipSync(await saved(page, page.getByRole('button', { name: 'Download analysis ZIP' })));
  const manifest = JSON.parse(strFromU8(files['manifest.json']));
  expect(manifest.diversity).toMatchObject({ distance: 'Aitchison', distanceMatrix: 'madame_distance_matrix.tsv', permanova: { permutations: 4999, seed: 1, permutationsChosenBy: 'user', samples: 16, strata: null }, permanovaDesign: null, nmds: { seed: 7, randomStarts: 30 } });
  expect(rows(Buffer.from(files['madame_distance_matrix.tsv']))).toEqual(matrix);
  expect(createHash('sha256').update(files['madame_distance_matrix.tsv']).digest('hex')).toBe(manifest.sha256['madame_distance_matrix.tsv']);
  expect(strFromU8(files['madame_analysis.R'])).toContain('adonis2(ait ~ group, data = data.frame(sample_data(ps)), permutations = 4999');

  const kept = JSON.parse(strFromU8(files['analysis.madame.json']));
  expect(kept.settings).toMatchObject({ distance: 'Aitchison', permutations: 4999 });
  await openSession(page, small());
  await expect(permutations(page)).toHaveValue('');
  await openSession(page, { ...kept, tab: 'beta' });
  await expect(permutations(page)).toHaveValue('4999');
  await expect(caption).toBeVisible();
});

test('PERMANOVA with many permutations can be cancelled and started again', async ({ page }) => {
  await page.goto('/#data');
  await openSession(page, large());
  await expect(page.getByText(/PERMANOVA \(999 permutations\) on group/)).toBeVisible();
  await permutations(page).selectOption('9999');
  // pressed as soon as it is there: a fast computer is done before a click from outside arrives
  await page.waitForFunction(() => { const b = [...document.querySelectorAll('main button')].find((x) => x.textContent === 'Cancel') as HTMLButtonElement | undefined; b?.click(); return !!b; });
  await expect(page.getByText(/PERMANOVA has no result yet/)).toBeVisible();
  await permutations(page).selectOption('199');
  await expect(page.getByText(/PERMANOVA \(199 permutations\) on group.*\/\(199 \+ 1\)/)).toBeVisible();
});

test('the test of the design uses the same setting, and its table names the blocks', async ({ page }) => {
  const s = small(), names = s.dataset.samples;
  s.dataset.metaFields = ['group', 'batch', 'subject'];
  s.dataset.metadata = Object.fromEntries(names.map((n, j) => [n, { group: j < 8 ? 'Control' : 'Case', batch: `b${j % 2}`, subject: `P${j % 8}` }]));
  await page.goto('/#data');
  await openSession(page, { ...s, tab: 'drivers', settings: { ...s.settings, permutations: 199, design: { enabled: true, main: 'group', covariates: [], block: 'subject', standardise: true } } });
  await expect(page.getByText(/Permutations within subject .* 199 permutations, so the smallest possible p is 0\.005\./)).toBeVisible();
  const card = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'PERMANOVA for the design' }) });
  const [head, first] = rows(await saved(page, card.getByRole('button', { name: 'TSV' })));
  expect(Object.fromEntries(head.map((h, k) => [h, first[k]]))).toMatchObject({ term: 'group', permutations: '199', seed: '1', distance: 'Bray–Curtis', samples: '16', strata: 'subject' });
});

test('the options of the Beta diversity page fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/#data');
  await openSession(page, small());
  await expect(page.getByRole('button', { name: 'PERMANOVA table (TSV)' })).toBeVisible();
  await expectNoSidewaysScroll(page, 'Beta diversity');
});

test('a distance chosen while the test runs replaces it, and its result belongs to the new distance', async ({ page }) => {
  await page.goto('/#data');
  await openSession(page, large());
  await expect(page.getByText(/PERMANOVA \(999 permutations\) on group/)).toBeVisible();
  await permutations(page).selectOption('9999');
  await expect(page.getByRole('button', { name: 'Cancel' }).first()).toBeVisible();
  await page.getByRole('combobox', { name: 'Distance', exact: true }).first().selectOption({ value: 'Aitchison' });
  await permutations(page).selectOption('199');
  await expect(page.getByText(/^Aitchison distance\. PERMANOVA \(199 permutations\) on group.*\/\(199 \+ 1\)/)).toBeVisible();
  const D = rows(await saved(page, page.getByRole('button', { name: 'Distance matrix (TSV)' })));
  const [head, first] = rows(await saved(page, page.getByRole('button', { name: 'PERMANOVA table (TSV)' })));
  const r = Object.fromEntries(head.map((h, k) => [h, first[k]]));
  expect([D[0][0], r.distance, r.permutations]).toEqual(['Aitchison', 'Aitchison', '199']);
  const squares = (idx: number[]) => idx.reduce((s, i) => s + idx.reduce((t, j) => t + (j > i ? Number(D[i + 1][j + 1]) ** 2 : 0), 0), 0) / idx.length;
  const all = D.slice(1).map((_, i) => i), within = squares(all.filter((i) => i % 2)) + squares(all.filter((i) => !(i % 2)));
  expect((squares(all) - within) / (within / 298)).toBeCloseTo(Number(r.F), 8);
});

test('with few samples the page says how far p can fall', async ({ page }) => {
  const s = study(), of = [0, 1, 2, 8, 9, 10];
  await page.goto('/#data');
  await openSession(page, session('beta', { ...s, samples: of.map((j) => s.samples[j]), group: of.map((j) => s.group[j]), counts: s.counts.map((r) => of.map((j) => r[j])) }));
  await expect(page.getByText(/p = 0\.\d{4} = .* only 10 different arrangements exist, so p can hardly fall below 1\/10;/)).toBeVisible();
  await permutations(page).selectOption('9999');
  await expect(page.getByText(/p = 0\.(09|10)\d\d = \(\d+ \+ 1\)\/\(9999 \+ 1\)/)).toBeVisible();
});

test('dispersion, pairs, methods text and checklist use the chosen number of permutations', async ({ page }) => {
  const s = study(), group = s.samples.map((_, j) => (j % 3 ? (j % 2 ? 'Case' : 'Control') : 'Other'));
  await page.goto('/#data');
  await openSession(page, { ...session('beta', { ...s, group }), settings: { ...session('beta', s).settings, permutations: 199 } });
  await expect(page.getByText(/F = [\d.]+ \(2, 14\), p = 0\.\d{4} \(199 permutations\)/)).toBeVisible();
  await expect(page.getByText(/PERMANOVA \(199 permutations\).*p = /)).toBeVisible();
  await page.goto('/#groups');
  await page.getByRole('tab', { name: 'Whole communities' }).click();
  await expect(page.getByText(/PERMANOVA: R² = [\d.]+%, F = [\d.]+, p = 0\.\d{4}, 199 permutations/)).toBeVisible();
  // the text describes the tests that ran, and only those
  await page.goto('/#code');
  await page.getByText('Show the methods text').click();
  await expect(page.getByText(/compared by PERMANOVA \[.*199 random permutations\. P was.*PERMDISP/)).toBeVisible();
  await expect(page.getByText(/Alpha diversity was measured/)).toHaveCount(0);
  await page.goto('/#diversity');
  await expect(page.getByText(/^Shannon of each sample/)).toBeVisible();
  await page.goto('/#code');
  await page.getByText('Show the methods text').click();
  await expect(page.getByText(/Alpha diversity was measured/)).toBeVisible();
  await page.goto('/#storms');
  await expect(page.getByText(/beta diversity \(Bray–Curtis\) with PERMANOVA \(199 permutations, seed 1\)/)).toBeVisible();
});
