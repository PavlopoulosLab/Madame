// Finding the way: the state of each step, the two verdicts of the data check, the menu of advanced analyses, Find, the
// summary of the open data and the report so far.
import { expect, expectNoSidewaysScroll, openData, openLiterature, openSession, session, steps, study, test } from './helpers';

const step = (page: Parameters<typeof steps>[0], n: number) => steps(page).getByRole('button', { name: new RegExp(`^Step ${n}:`) });

test('a step says whether it was visited, and only a passed check gets a tick', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/#check');
  await expect(step(page, 3)).toHaveAccessibleName('Step 3: Explore');
  // the example has a subtype that describes the patients only: a point about the design, not about the files
  await expect(step(page, 2)).toHaveAccessibleName('Step 2: Check data, needs attention');
  await expect(page.locator('.verdict h2')).toHaveText(['Input quality: no problems found', 'Study design: 2 points to read']);
  await expect(page.locator('.verdict b', { hasText: 'The groups share no value of subtype' })).toBeVisible();
  await page.goto('/#code');
  await expect(step(page, 2)).toHaveAccessibleName('Step 2: Check data, visited, needs attention');
  await page.goto('/#composition');
  // opening the report page is not an export: no tick
  await expect(step(page, 5)).toHaveAccessibleName('Step 5: Report & export, visited');
  await expect(steps(page).locator('.path-n')).toHaveText(['1', '2', '3', '4', '5']);
  await expect(steps(page).locator('.path-n i.warn')).toHaveCount(1);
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
  // the sections of the enrichment page appear once its library has been read
  await page.goto('/#enrichment');
  await openLiterature(page);
  await expect(page.getByRole('heading', { name: /agree with published studies/ })).toBeVisible();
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

// ---------- the state of the checks is told the same way by the step, the data check and the report ----------
type Step = Parameters<typeof steps>[0];
const badge = (page: Step) => step(page, 2).locator('.path-n i');
/** The study without its shallow sample and with a complete taxonomy: nothing to point out. */
function clean(tab: string) {
  const s = study(), base = session(tab, { ...s, counts: s.counts.map((row) => [...row.slice(0, -1), row[0]]) });
  return { ...base, dataset: { ...base.dataset, taxonomy: Object.fromEntries(s.taxa.map((t) => [t, ['Bacteria', 'Phylum', 'Class', 'Order', 'Family', t]])) } };
}
const without = (data: ReturnType<typeof clean>) => ({ ...data, settings: { ...data.settings, groupField: '', groupA: '', groupB: '' } });
/** The number in the report, the points in its list, and the points on the data check page. */
async function countsOf(page: Step) {
  await page.goto('/#code');
  const report = page.locator('.report-summary'), stat = report.getByRole('group', { name: 'Contents' }).locator('.stat').nth(2);
  await expect(stat).toContainText('outstanding');
  const said = (await stat.locator('b').textContent())!, listed = await report.locator('.report-warnings li').allTextContents();
  await page.goto('/#check');
  await expect(page.locator('.verdict h2')).toHaveCount(2);
  const checked = await page.locator('.verdict .check-list > li:is(.warn, .stop) b').allTextContents();
  return { said: said === 'None' ? 0 : Number(said), listed, checked: checked.map((t) => t.replace(/^[^:]+: /, '')) };
}

for (const width of [320, 390]) {
  test(`a tick needs input and design checked: no comparison, a comparison, and back, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/#data');
    for (const compared of [false, true, false]) {
      await openSession(page, compared ? clean('check') : without(clean('check')));
      await expect(page.locator('.verdict h2')).toHaveText(['Input quality: no problems found', compared ? 'Study design: no problems found' : 'Study design: not assessed']);
      await expect(step(page, 2)).toHaveAccessibleName(compared ? 'Step 2: Check data, checks passed' : 'Step 2: Check data, input checks passed, study design not assessed');
      if (compared) await expect(badge(page)).toHaveText('✓'); else await expect(badge(page)).toHaveCount(0);
      await expect(page.locator('.verdict .check-list > .warn')).toHaveCount(0);
      expect(await countsOf(page)).toEqual({ said: 0, listed: [], checked: [] });
      await page.goto('/#code');
      await expect(page.locator('.report-summary').getByText('not assessed, because no groups are compared')).toHaveCount(compared ? 0 : 1);
      await expectNoSidewaysScroll(page, 'the report');
    }
  });
}

test('the report counts the points that the data check lists, also after the filters change', async ({ page }) => {
  // three points: a shallow sample, no taxonomy, and a subtype that follows the groups
  const s = study(), base = session('check', s);
  const metadata = Object.fromEntries(s.samples.map((n, j) => [n, { group: s.group[j], subtype: s.group[j] }]));
  const three = { ...base, dataset: { ...base.dataset, metaFields: ['group', 'subtype'], metadata }, settings: { ...base.settings, minDepth: 1000 } };
  await page.goto('/#data');
  await openSession(page, three);
  let now = await countsOf(page);
  expect(now.listed).toEqual(['1 of 17 samples left out', 'No taxonomy', 'The groups share no value of subtype']);
  expect([now.said, now.checked]).toEqual([3, now.listed]);
  await expect(step(page, 2)).toHaveAttribute('title', /Input: 2 points, design: 1/);
  // the shallow sample is kept once the filter allows it: one point less in both
  await openSession(page, { ...three, settings: { ...three.settings, minDepth: 0 } });
  now = await countsOf(page);
  expect(now.listed).not.toContain('1 of 17 samples left out');
  expect([now.said, now.checked]).toEqual([now.listed.length, now.listed]);
  // one point only
  const one = clean('check');
  await openSession(page, { ...one, dataset: { ...one.dataset, taxonomy: {} } });
  expect(await countsOf(page)).toEqual({ said: 1, listed: ['No taxonomy'], checked: ['No taxonomy'] });
});

test('a comparison that was chosen but cannot be made is one point, not a missing comparison', async ({ page }) => {
  const data = clean('check');
  await page.goto('/#data');
  // the filter leaves the controls only
  const samples = data.dataset.samples.slice(0, 8);
  await openSession(page, { ...data, dataset: { ...data.dataset, samples, counts: data.dataset.counts.map((r) => r.slice(0, 8)), metadata: Object.fromEntries(samples.map((n, j) => [n, { group: j ? 'Control' : 'Case' }])) } });
  const now = await countsOf(page);
  expect([now.said, now.listed.length, now.checked]).toEqual([1, 1, now.listed]);
  await expect(step(page, 2)).toHaveAccessibleName(/needs attention/);
});

test('on a phone the menu of advanced analyses opens Find, and the start buttons stay short', async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/#home');
    for (const name of ['Analyse your data', 'Published studies', 'Try a tutorial']) {
      const label = page.locator('.home-start').getByRole('button', { name });
      expect(await label.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; }), `${name} at ${width}`).toBeLessThanOrEqual(2);
    }
    await page.goto('/#composition');
    await page.getByRole('button', { name: 'Advanced analyses' }).click();
    await expect(page.getByRole('region', { name: 'Data integration' })).toContainText('Add at least two studies');
    await page.getByRole('button', { name: 'Find a page or an analysis' }).click();
    await expect(page.getByRole('dialog', { name: 'Find' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Find' })).toBeFocused();
    await page.keyboard.press('Escape');
  }
});
