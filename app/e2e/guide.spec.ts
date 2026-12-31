// Finding the way: the state of each step, the two verdicts of the data check, the menu of advanced analyses, Find, the
// summary of the open data and the report so far.
import { expect, expectNoSidewaysScroll, openData, openSession, session, steps, study, test } from './helpers';

const step = (page: Parameters<typeof steps>[0], n: number) => steps(page).getByRole('button', { name: new RegExp(`^Step ${n}:`) });

test('a step says whether it was visited, and only a passed check gets a tick', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/#check');
  await expect(step(page, 3)).toHaveAccessibleName('Step 3: Explore');
  // the example has a subtype that describes the patients only: a point about the design, not about the files
  await expect(step(page, 2)).toHaveAccessibleName('Step 2: Check data, needs attention');
  await expect(page.locator('.verdict h2')).toHaveText(['Input quality: no problems found', 'Study design: 1 point to read']);
  await expect(page.locator('.verdict b', { hasText: 'The groups share no value of subtype' })).toBeVisible();
  await page.goto('/#code');
  await expect(step(page, 2)).toHaveAccessibleName('Step 2: Check data, visited, needs attention');
  await page.goto('/#composition');
  // opening the report page is not an export: no tick
  await expect(step(page, 5)).toHaveAccessibleName('Step 5: Report & export, visited');
  await expect(steps(page).locator('.path-n')).toHaveText(['1', '2!', '3', '4', '5']);
  // the point leads to the full diagnostic
  await page.goto('/#check');
  await page.getByRole('button', { name: 'See the design checks' }).click();
  await expect(page).toHaveURL(/#differential$/);
  await expect(page.getByRole('heading', { name: 'Study design checks' })).toBeFocused();
});

test('without a comparison the study design is not assessed, and the verdict follows the groups', async ({ page }) => {
  const data = session('check', study());
  await page.goto('/#data');
  await openSession(page, { ...data, settings: { ...data.settings, groupField: '', groupA: '', groupB: '' } });
  await expect(page.locator('.verdict h2').nth(1)).toHaveText('Study design: not assessed');
  await openSession(page, data);
  await expect(page.locator('.verdict h2').nth(1)).not.toHaveText('Study design: not assessed');
});

for (const width of [320, 390, 768]) {
  test(`every destination of the path has a readable name at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/#composition');
    const names = steps(page).locator('.path-text b');
    await expect(names).toHaveCount(6);
    for (const b of await names.all()) {
      const box = (await b.boundingBox())!;
      expect(box.width).toBeGreaterThan(20);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(await b.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).display === 'inline')).toBe(true);
    }
    await expectNoSidewaysScroll(page, `the path at ${width}`);
  });
}

test('the menu of advanced analyses says what a page needs, and the page still opens', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/#composition');
  const menu = page.getByRole('button', { name: 'Advanced analyses' });
  await menu.click();
  for (const topic of ['Community ecology', 'Statistical modelling', 'Data integration', 'Specialised profiles']) await expect(page.getByRole('region', { name: topic })).toBeVisible();
  const mags = page.getByRole('region', { name: 'Specialised profiles' }).getByRole('button', { name: /^MAGs/ });
  await expect(mags).toContainText('Needs genome quality or taxonomy files');
  await expect(page.getByRole('region', { name: 'Statistical modelling' }).getByRole('button', { name: /^Machine learning/ })).not.toContainText('Needs');
  await mags.click();
  await expect(page).toHaveURL(/#mags$/);
  await expect(page.getByRole('main').getByRole('button', { name: /example/i }).first()).toBeVisible();
});

test('Find lists the forms of PERMANOVA and opens each at its section', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const find = async (q: string, hit: RegExp) => {
    await page.getByRole('button', { name: 'Find', exact: true }).click();
    await page.getByRole('textbox', { name: 'Find' }).fill(q);
    await page.getByRole('dialog', { name: 'Find' }).getByRole('button', { name: hit }).click();
  };
  await page.goto('/#composition');
  for (const [hit, url, title] of [
    [/^PERMANOVA, overall/, /#beta$/, /^Beta diversity/], [/^PERMANOVA, one variable/, /#drivers$/, /^Variance explained by metadata/],
    [/^PERMANOVA, pairwise/, /#groups$/, /^Do whole communities differ/], [/^Power of PERMANOVA/, /#power$/, /^Samples needed to see the community/],
  ] as const) {
    await find('permanova', hit);
    await expect(page).toHaveURL(url);
    await expect(page.getByRole('heading', { name: title })).toBeFocused();
    await expect(page.getByRole('heading', { name: title })).toBeInViewport();
  }
  // the adjusted form needs a design: Settings opens where it is set
  await find('permanova', /^PERMANOVA, adjusted/);
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  await page.keyboard.press('Escape');
  // names used before still find their page
  await find('sample report', /^Sample explorer/);
  await expect(page).toHaveURL(/#samples$/);
});

test('every analysis in Find has its section', async ({ page }) => {
  const { TOPICS } = await import('../src/app/findTopics');
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/#composition');
  for (const t of TOPICS.filter((x) => !x.design)) {
    await page.getByRole('button', { name: 'Find', exact: true }).click();
    await page.getByRole('textbox', { name: 'Find' }).fill(t.label);
    await page.getByRole('dialog', { name: 'Find' }).locator('.find-hit', { hasText: t.detail }).click();
    await expect(page, t.label).toHaveURL(new RegExp(`#${t.tab}$`));
    if (t.section) await expect.poll(() => page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''), { message: t.label, timeout: 9000 }).toMatch(new RegExp('^' + t.section.replace(/[()]/g, '\\$&')));
  }
});

test('the open data show their whole name on a phone, and the report says what it holds', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#composition');
  await openData(page).click();
  const panel = page.locator('.data-panel');
  await expect(panel).toContainText('Example: IBD vs control (simulated 16S)');
  await expect(panel).toContainText('read counts');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(openData(page)).toBeFocused();
  await page.goto('/#code');
  const report = page.locator('.report-summary');
  await expect(report).toContainText('No figure is saved yet');
  await expect(report).toContainText('The groups share no value of subtype');
  await page.goto('/#composition');
  await page.getByRole('button', { name: 'Add to ZIP' }).first().click();
  await page.goto('/#code');
  await expect(report.getByRole('group', { name: 'Contents' })).toContainText('1saved figure');
  await expect(report.getByRole('button', { name: 'Download analysis ZIP' })).toBeEnabled({ timeout: 20000 });
  await expectNoSidewaysScroll(page, 'the report');
});
