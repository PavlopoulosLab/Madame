// The read depth of the compared groups is always shown for read counts, and a difference that goes along with them is a point to read.
import { example } from '../src/test/examples';
import { checkValue, expect, expectNoSidewaysScroll, openSession, session, study, test } from './helpers';

const twins = example('twins');
const lean = { groupField: 'phenotype', groupA: 'Lean', groupB: 'Obese', rank: 'Genus', minDepth: 900, minPrevalence: 0.1 };
const open = (settings: object) => ({ madame: 'session', version: 1, created: '2026-01-01T00:00:00.000Z', tab: 'check', dataset: twins, settings: { ...lean, ...settings } });
const heading = { name: 'Read depth of the groups' };

for (const width of [390, 1280]) test(`lean and obese twins: depth goes along with the group, at ${width} px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await page.goto('/#data');
  await openSession(page, open({}));
  await page.goto('/#differential');
  await page.getByRole('button', { name: 'Review concerns' }).click();
  const line = page.getByRole('dialog', { name: 'Study design checks' }).locator('.depth-line');
  await expect(line).toHaveText(/^The mean depth is 1\.48 times as high in Lean as in Obese \(p = 0\.0048\)\. Possible effect: review recommended\./);
  await expectNoSidewaysScroll(page, 'Differential abundance');
  await line.getByRole('button', { name: 'See the depth of the groups' }).click();
  await expect(page.getByRole('heading', heading)).toBeFocused();
  await expect(page.locator('.findings .check-list > .warn b').filter({ hasText: 'Mean read depth differs 1.48-fold between the groups' })).toHaveCount(1);
  const box = page.locator('.depth-groups');
  await expect(box.locator('tbody tr')).toHaveText(['Lean561,7942,813', 'Obese1751,6041,895']);
  await expect(box).toContainText('p = 0.0048');
  await expectNoSidewaysScroll(page, 'Check data');
});

test('a long group name leaves the numbers in view on a phone', async ({ page }) => {
  const long = 'Patients with a long history of inflammatory bowel disease';
  const metadata = Object.fromEntries(Object.entries(twins.metadata).map(([s, m]) => [s, { phenotype: m.phenotype === 'Lean' ? long : m.phenotype }]));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#data');
  await openSession(page, { ...open({ groupA: long }), dataset: { ...twins, metadata } });
  await page.goto('/#check');
  const cell = page.locator('.depth-groups tbody tr').first().locator('td').last();
  await expect(cell).toHaveText('2,813');
  expect(await cell.evaluate((e) => e.getBoundingClientRect().right <= document.documentElement.clientWidth)).toBe(true);
  await expectNoSidewaysScroll(page, 'Check data');
});

test('a design formula shows the depth of its two groups', async ({ page }) => {
  await page.goto('/#data');
  await openSession(page, open({ design: { enabled: true, main: 'phenotype', covariates: [], block: '', standardise: true } }));
  await page.goto('/#check');
  await expect(page.locator('.depth-groups tbody tr')).toHaveCount(2);
  await expect(page.locator('.depth-groups')).toContainText('1.48 times as high in Lean as in Obese');
});

test('proportions have no read depth', async ({ page }) => {
  const s = study(), base = session('check', s), total = s.samples.map((_, j) => s.counts.reduce((sum, r) => sum + r[j], 0));
  await page.goto('/#data');
  await openSession(page, { ...base, dataset: { ...base.dataset, isRelative: true, counts: s.counts.map((r) => r.map((v, j) => v / total[j])) } });
  await page.goto('/#check');
  await expect(checkValue(page, 'Study design')).toBeVisible();
  await expect(page.getByRole('heading', heading)).toHaveCount(0);
  await page.goto('/#differential');
  await page.getByRole('region', { name: 'Study design checks' }).getByRole('button').click();
  await expect(page.getByRole('dialog', { name: 'Study design checks' })).toBeVisible();
  await expect(page.locator('.depth-line')).toHaveCount(0);
});
