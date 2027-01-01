// Overlap charts: methods, core microbiomes and lists. What a click shows, where it leads, and that the files say the same.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, expectNoSidewaysScroll, openSession, session, study, test } from './helpers';

const figure = (page: Page, title: string) => page.locator('.figure').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const open = async (page: Page, data: ReturnType<typeof session>, tab: string) => { await page.goto('/#home'); await openSession(page, data); await page.goto(`/#${tab}`); };
/** the downloaded file: its notes and its rows */
const file = async (page: Page, click: () => Promise<void>) => {
  const wait = page.waitForEvent('download'); await click();
  const lines = readFileSync(await (await wait).path(), 'utf8').split('\n');
  return { notes: lines.filter((l) => l.startsWith('# ')).join('\n'), rows: lines.filter((l) => !l.startsWith('# ')).map((l) => l.split('\t')) };
};
/** One taxon falls and 18 rise to four times as much, so their shares rise. Half rises only to twice as much: its share is higher in Case
 * (Wilcoxon), but it is lower relative to the other taxa (the log-ratio methods). Same does not change in amount. */
function conflict() {
  const { samples, group } = study(), taxa = ['Falls', 'Half', ...Array.from({ length: 18 }, (_, i) => `Genus${i + 1}`)];
  const counts = taxa.map((t, i) => samples.map((_, j) => {
    const noise = 0.9 + ((i * 37 + (j % 8) * 53 + i * (j % 8) * 17) % 41) / 200, later = group[j] === 'Case';
    return Math.round(noise * (t === 'Falls' ? (later ? 20000 : 80000) : t === 'Half' ? (later ? 2000 : 1000) : later ? 4000 : 1000));
  }));
  return session('differential', { samples, group, taxa, counts });
}
const sure = (page: Page) => page.getByRole('heading', { name: 'How sure is this? Methods and checks' }).click();

test('methods that point in opposite directions are not an agreement, and a bar leads on', async ({ page }) => {
  await open(page, conflict(), 'differential'); await sure(page);
  const chart = figure(page, 'Agreement between methods'), panel = page.locator('.overlap-picked').first();
  await expect(page.locator('.stat').filter({ hasText: 'found in opposite directions' }).locator('b')).not.toHaveText('0');
  await chart.getByRole('button', { name: 'Conflicting' }).click();
  await expect(chart).toContainText('↑ higher in Case, ↓ lower in Case');
  const bar = chart.locator('.upset-col').filter({ has: page.locator('circle') }).first();
  await expect(bar).toHaveAttribute('aria-label', /Wilcoxon ↑ higher.*: \d+ feature/);
  await bar.click();
  await expect(panel.getByRole('button', { name: 'Half', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // the same taxon is not in a bar of both methods when only one direction counts
  await chart.getByRole('button', { name: 'Higher in Case' }).click();
  const up = await file(page, () => panel.getByRole('button', { name: 'Download the whole table' }).click());
  expect(up.notes).toContain('# member: significant and higher in Case');
  expect(up.rows[0]).toEqual(['entity', 'CLR-t', 'Wilcoxon', 'ALDEx', 'LinDA']);
  expect(up.rows.find((r) => r[0] === 'Half')).toEqual(['Half', 'no', 'yes', 'no', 'no']);

  await chart.getByRole('button', { name: 'Conflicting' }).click();
  await panel.getByRole('button', { name: /^Show only th/ }).click();
  const results = page.locator('main .card').filter({ has: page.getByRole('heading', { name: 'All results' }) });
  await expect(results.getByRole('checkbox', { name: /Selected only \(\d+\)/ })).toBeChecked();
  const names = await results.locator('tbody .row-btn').allTextContents();
  expect(names).toContain('Half'); expect(names.length).toBeLessThan(20);
  await results.getByRole('button', { name: 'Show all rows' }).click();
  await expect(results.locator('tbody tr')).toHaveCount(20);

  await panel.getByRole('button', { name: 'Compare prevalence and abundance' }).click();
  await expect(figure(page, 'Compare prevalence and abundance').getByLabel('Taxa shown')).toHaveValue('selected');
  await expect(figure(page, 'Compare prevalence and abundance').locator('.bell-row')).toHaveCount(names.length);
  await panel.getByRole('button', { name: /^Check how robust/ }).click();
  await expect(page).toHaveURL(/#robustness/);
  await page.goBack();
  await expect(page).toHaveURL(/#differential/);
});

test('the dumbbell counts the samples of the model, and its file has the same numbers', async ({ page }) => {
  const s = session('differential', study()) as ReturnType<typeof session> & { settings: Record<string, unknown> };
  // a genus in 3 of 8 controls and in 7 of 9 cases; one case and one control have no age
  s.dataset.counts[4] = s.dataset.samples.map((_, j) => (j < 3 || (j > 7 && j < 15) ? 400 : 0));
  s.dataset.metaFields = ['group', 'age'];
  s.dataset.samples.forEach((id, j) => Object.assign(s.dataset.metadata[id], { age: j === 0 || j === 8 ? '' : String(30 + ((j * 7) % 23)) }));
  await open(page, s, 'differential'); await sure(page);
  const chart = figure(page, 'Compare prevalence and abundance');
  await chart.getByLabel('Taxa shown').selectOption('all');
  const row = chart.getByRole('button', { name: /^Genus3: Control/ });
  await expect(row).toHaveAttribute('aria-label', 'Genus3: Control 37.5%, Case 77.8%, 3 of 8 and 7 of 9 samples');
  const plain = await file(page, () => chart.getByRole('button', { name: 'TSV' }).click());
  expect(plain.rows.find((r) => r[0] === 'Genus3')!.slice(1, 3)).toEqual(['3', '8']);
  await page.getByRole('button', { name: /Change the (groups|design formula)$/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Settings' });
  await drawer.getByRole('checkbox', { name: /design formula/i }).or(drawer.getByRole('button', { name: /design formula/i })).first().click();
  await drawer.getByRole('checkbox', { name: /^age/ }).check();
  await page.keyboard.press('Escape');
  await sure(page); // other methods run, so the section is drawn afresh
  await expect(chart).toContainText('7 samples of Control, 8 of Case, those in the model');
  await expect(row).toHaveAttribute('aria-label', /2 of 7 and 6 of 8 samples$/);
});

/** Every is in all samples; GutOnly in the gut and in half of the skin samples; Pair in gut and skin. */
function sites() {
  const samples = Array.from({ length: 18 }, (_, j) => `S${j}`), group = samples.map((_, j) => (j < 4 ? 'Gut' : j < 10 ? 'Skin' : 'Soil'));
  const level: Record<string, (j: number) => number> = { Every: () => 3000, GutOnly: (j) => (j < 7 ? 2000 : 0), Pair: (j) => (j < 10 ? 1500 : 0), SoilOnly: (j) => (j > 9 ? 1800 : 0), Rest: (j) => (j % 3 ? 900 : 0) };
  const s = session('core', { samples, group, taxa: Object.keys(level), counts: Object.values(level).map((f) => samples.map((_, j) => f(j))) });
  Object.assign(s.settings, { groupA: 'Gut', groupB: 'Skin' });
  return s;
}
test('every group has its own core, and a taxon outside it is not called absent', async ({ page }) => {
  await open(page, sites(), 'core');
  await page.getByRole('button', { name: 'By group', exact: true }).click();
  await page.getByRole('button', { name: 'UpSet', exact: true }).click();
  const chart = figure(page, 'Which core taxa do the groups share?'), panel = page.locator('.overlap-picked');
  await expect(chart.locator('.upset-col')).toHaveCount(4);
  await chart.getByRole('button', { name: 'Gut only: 1 feature' }).click();
  await expect(panel.locator('.taglist')).toHaveText('GutOnly');
  await expect(panel.locator('tbody tr')).toHaveText(/GutOnly.*100\.0%.*50\.0%.*0\.0%/);
  await expect(page.getByText(/not in the core of a group can still be present there/)).toBeVisible();
  await panel.getByLabel(/In the core of at least/).selectOption('2');
  await expect(panel).toContainText('of 3 groups: 2 features');
  // without the soil, what soil shares no longer counts
  await page.getByRole('button', { name: 'Soil', exact: true }).click();
  await expect(chart.getByRole('button', { name: 'both Gut and Skin: 2 features' })).toBeVisible();
  const saved = await file(page, () => chart.getByRole('button', { name: 'TSV' }).click());
  expect(saved.notes).toContain('# samples: Gut 4; Skin 6');
  expect(saved.rows.slice(1).map((r) => [r[0], r[2], r[3]])).toEqual([['Gut & Skin', '2', '2'], ['Gut', '1', '3']]);
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(figure(page, 'Core microbiome of each group').locator('tbody tr')).toHaveCount(2);
});

test('lists: exact and inclusive counts, several bars, the keyboard and a saved list', async ({ page }) => {
  const lists = [['One', 'a b c d e'], ['Two', 'b c d f'], ['Three', 'd e']].map(([name, t]) => ({ id: name, name, source: 'test', taxa: t.split(' ') }));
  await open(page, { ...session('lists', study()), lists } as ReturnType<typeof session>, 'lists');
  const chart = figure(page, 'Overlap'), panel = page.locator('.overlap-picked'), bar = (name: string) => chart.getByRole('button', { name, exact: true });
  await bar('One and Two only: 2 taxa').click();
  await expect(panel.getByRole('heading', { level: 3 }).first()).toHaveText('2 taxa');
  await bar('all 3: One, Two and Three: 1 taxon').click({ modifiers: ['Shift'] });
  await expect(panel.getByRole('heading', { level: 3 }).first()).toHaveText('3 taxa');
  await panel.getByRole('button', { name: 'Save as a list' }).click();
  await expect(page.getByRole('heading', { name: 'Your lists (4 of 10)' })).toBeVisible();
  await chart.getByRole('button', { name: 'Inclusive' }).click();
  await expect(bar('One and Two, with or without the others: 3 taxa')).toBeVisible();
  const first = chart.locator('.upset-col').first(); await first.focus();
  await page.keyboard.press('ArrowRight'); await expect(chart.locator('.upset-col').nth(1)).toBeFocused();
  await page.keyboard.press('Enter'); await expect(chart.locator('.upset-col').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await chart.getByRole('button', { name: 'Similarity' }).click();
  await expect(page.getByRole('img', { name: 'Jaccard similarity heatmap' })).toBeVisible();
});

test('the overlap charts fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page, conflict(), 'differential'); await sure(page);
  await expect(figure(page, 'Agreement between methods').locator('.upset')).toBeVisible();
  await expectNoSidewaysScroll(page, 'differential');
  await open(page, sites(), 'core');
  await page.getByRole('button', { name: 'By group', exact: true }).click(); await page.getByRole('button', { name: 'UpSet', exact: true }).click();
  await page.locator('.upset-col').first().click();
  await expectNoSidewaysScroll(page, 'core');
});
