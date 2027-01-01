// Public data and the pages around them: what a failed or cancelled study leaves behind, and what the checks of a large or
// relative table look like.
import { choose, expect, study, test, textFile } from './helpers';

const upload = async (page: import('@playwright/test').Page, table: ReturnType<typeof textFile>) => {
  await page.goto('/#data');
  await choose(page, 'Abundance table', table);
  await choose(page, 'Sample metadata', study().metadata);
  await page.getByRole('button', { name: 'Load data', exact: true }).click();
  await expect(page.locator('.data-badge')).toContainText('17 samples');
  await page.goto('/#check');
};
const tableOf = (value: (v: number, sample: number) => number) => {
  const { samples, taxa, counts } = study();
  return textFile('table.tsv', [['#OTU ID', ...samples], ...taxa.map((t, i) => [t, ...counts[i].map(value)])].map((r) => r.join('\t')).join('\n'));
};

test('samples with millions of reads have their numbers inside the figure', async ({ page }) => {
  await upload(page, tableOf((v) => v * 1000));
  const plot = page.getByRole('img', { name: /^Reads per sample/ });
  await expect(plot).toContainText('10,000,000');
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const outside = () => plot.evaluate((svg) => [...svg.querySelectorAll('text')].filter((t) => t.getBoundingClientRect().left < svg.getBoundingClientRect().left - 0.5).map((t) => t.textContent));
    await expect.poll(outside, `at ${width} px`).toEqual([]);
  }
});

test('every section of the data check is listed once, also for proportions', async ({ page }) => {
  const { counts, samples } = study(), total = samples.map((_, j) => counts.reduce((s, row) => s + row[j], 0));
  await upload(page, tableOf((v, j) => v / total[j]));
  const names = page.locator('.rail-sections button');
  await expect(names.filter({ hasText: 'Samples per group' })).toHaveCount(1);
  const all = await names.allInnerTexts();
  expect(all).toEqual([...new Set(all)]);
});

test('a study whose file is not the expected one is refused and asked again with one button, and Cancel gives the focus back', async ({ page, context }) => {
  let refuse = true, held = () => {};
  await context.route('https://raw.githubusercontent.com/joey711/**', (r) => (refuse ? r.fulfill({ body: 'another file', headers: { 'access-control-allow-origin': '*' } }) : r.fallback()));
  await page.goto('/#data/real');
  const load = page.getByRole('button', { name: 'Load this study: GlobalPatterns' });
  await load.click();
  const note = page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Try again' }) });
  await expect(note).toBeVisible();
  refuse = false;
  await note.getByRole('button', { name: 'Try again' }).click();
  await expect(page).toHaveURL(/#check/);

  await context.route('https://raw.githubusercontent.com/biobakery/maaslin3/**', async (r) => { await new Promise<void>((go) => { held = go; }); await r.fallback().catch(() => {}); });
  await page.goto('/#data/real');
  const second = page.getByRole('button', { name: 'Load this study: Inflammatory bowel disease' });
  await second.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', { name: 'Loading' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(second).toBeFocused();
  await expect(page.locator('.data-badge')).toContainText('GlobalPatterns');
  held();
});

test('the two files of Qiita stay inside their card on the smallest phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.route('**/relay/qiita**', (r) => r.fulfill({ json: [] }));
  await page.goto('/#public/qiita');
  await page.getByLabel(/Words in the sample metadata/).fill('1939');
  await page.getByRole('button', { name: 'Search Qiita' }).click();
  await page.getByText('Download and open this study').click();
  const boxes = page.locator('.result .drop');
  await expect(boxes).toHaveCount(2);
  for (const box of await boxes.all()) expect(await box.evaluate((e) => { const card = e.closest('.result')!; return card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight) - e.getBoundingClientRect().right; })).toBeGreaterThanOrEqual(-1);
});
