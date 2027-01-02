// Finding the way: the state of each step, the two verdicts of the data check, the menu of advanced analyses, Find, the
// summary of the open data and the report so far.
import { checkValue, expect, expectNoSidewaysScroll, openData, openLiterature, openSession, session, steps, study, test } from './helpers';

const step = (page: Parameters<typeof steps>[0], n: number) => steps(page).getByRole('button', { name: new RegExp(`^Step ${n}:`) });

test('a step says whether it was visited, and only a passed check gets a tick', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/#check');
  await expect(step(page, 3)).toHaveAccessibleName('Step 3: Explore');
  // the example has a subtype that describes the patients only: a point about the design, not about the files
  await expect(step(page, 2)).toHaveAccessibleName('Step 2: Check data, needs attention');
  await expect(checkValue(page, 'Input quality')).toHaveText(/Passed$/);
  await expect(checkValue(page, 'Study design')).toHaveText(/2 concerns$/);
  await expect(page.locator('.findings b', { hasText: 'The groups share no value of subtype' })).toBeVisible();
  await page.goto('/#code');
  await expect(step(page, 2)).toHaveAccessibleName('Step 2: Check data, visited, needs attention');
  await page.goto('/#composition');
  // opening the report page is not an export: no tick
  await expect(step(page, 5)).toHaveAccessibleName('Step 5: Report & export, visited');
  await expect(steps(page).locator('.path-n')).toHaveText(['1', '2', '3', '4', '5']);
  await expect(steps(page).locator('.path-n i.warn')).toHaveCount(1);
  // the full text of the point opens here: no button sends the reader to another page that says the same
  await page.goto('/#check');
  const point = page.locator('.findings li', { hasText: 'The groups share no value of subtype' });
  await expect(point.getByRole('button')).toHaveText(['More']);
  await point.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('dialog')).toContainText('its effect cannot be separated from that of the groups');
});

test('without a comparison the study design is not assessed, and the verdict follows the groups', async ({ page }) => {
  const data = session('check', study());
  await page.goto('/#data');
  await openSession(page, { ...data, settings: { ...data.settings, groupField: '', groupA: '', groupB: '' } });
  await expect(checkValue(page, 'Study design')).toHaveText(/Not assessed$/);
  await openSession(page, data);
  await expect(checkValue(page, 'Study design')).toHaveText(/(Passed|concerns?)$/);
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
  const topic = (name: string) => page.locator('.more-panel').getByRole('region', { name });
  for (const [name, pages] of [['Community ecology', ['Networks', 'Pattern search', 'Source tracking']], ['Study design', ['Longitudinal analysis', 'Power and sample size']], ['Data integration', ['Meta-analysis', 'Multi-omics']],
    ['Specialised profiles', ['Functional profiles', 'Resistome', 'MAGs', 'Strain sharing', 'Virome']]] as const) await expect(topic(name).locator('button b')).toHaveText([...pages]);
  const mags = page.getByRole('region', { name: 'Specialised profiles' }).getByRole('button', { name: /^MAGs/ });
  await expect(mags).toContainText('Requires genome quality or taxonomy files');
  await expect(topic('Study design').getByRole('button', { name: /^Power/ })).not.toContainText('Requires');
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
  for (const [old, now, url] of [['sample report', /^Sample explorer/, /#samples$/], ['Machine learning', /^Prediction/, /#ml$/], ['Robustness analysis', /^Robustness/, /#robustness$/], ['API', /^REST API/, /#api$/],
    ['Compare settings', /^Compare settings/, /#workflow$/], ['Published studies', /^Featured studies/, /#data\/real$/], ['Qiita', /^Qiita/, /#public\/qiita$/]] as const) {
    await find(old, now);
    await expect(page, old).toHaveURL(url);
  }
  // Enter opens the page that had the name, not an analysis that only mentions it
  await page.goto('/#composition');
  await page.keyboard.press('Control+k');
  await page.getByRole('textbox', { name: 'Find' }).fill('Machine learning');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#ml$/);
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
    await expect(page, t.label).toHaveURL(new RegExp(`#${t.tab}${t.topic ? `/${t.topic}` : ''}$`));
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
  await expect(page.getByText('No figures selected yet. Use Add to ZIP above any figure to include it in your report.')).toBeVisible();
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
  await expect(checkValue(page, 'Study design')).toBeVisible();
  const checked = await page.locator('.findings .check-list > li:is(.warn, .stop) b').allTextContents();
  return { said: said === 'None' ? 0 : Number(said), listed, checked: checked.map((t) => t.replace(/^[^:]+: /, '')).sort((a, b) => listed.indexOf(a) - listed.indexOf(b)) }; // Check data lists them by severity
}

for (const width of [320, 390]) {
  test(`a tick needs input and design checked: no comparison, a comparison, and back, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/#data');
    for (const compared of [false, true, false]) {
      await openSession(page, compared ? clean('check') : without(clean('check')));
      await expect(checkValue(page, 'Input quality')).toHaveText(/Passed$/);
      await expect(checkValue(page, 'Study design')).toHaveText(compared ? /Passed$/ : /Not assessed$/);
      await expect(step(page, 2)).toHaveAccessibleName(compared ? 'Step 2: Check data, checks passed' : 'Step 2: Check data, input checks passed, study design not assessed');
      if (compared) await expect(badge(page)).toHaveText('✓'); else await expect(badge(page)).toHaveCount(0);
      await expect(page.locator('.findings .check-list > .warn')).toHaveCount(0);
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
  await expect(step(page, 2)).toHaveAttribute('title', /Input: 2 issues, 1 design concern/);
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
    for (const name of ['Analyse your data', 'Explore published studies', 'Try an example', 'Search repositories']) {
      const label = page.locator('.home-start').getByRole('button', { name });
      expect(await label.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; }), `${name} at ${width}`).toBeLessThanOrEqual(2);
    }
    await page.goto('/#composition');
    await page.getByRole('button', { name: 'Advanced analyses' }).click();
    const part = (name: string) => page.locator('.more-panel').getByRole('region', { name }), entry = page.getByRole('button', { name: /^Meta-analysis/ });
    await expect(part('Community ecology').getByRole('button', { name: /^Networks/ })).toBeVisible(); // the first topic is open, one at a time
    await expect(entry).toBeHidden();
    await part('Data integration').getByRole('button', { name: 'Data integration' }).click();
    await expect(entry).toContainText('Requires multiple studies');
    await expect(part('Community ecology').getByRole('button', { name: /^Networks/ })).toBeHidden();
    await page.getByRole('button', { name: 'Find a page or an analysis' }).click();
    await expect(page.getByRole('dialog', { name: 'Find' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Find' })).toBeFocused();
    await page.keyboard.press('Escape');
  }
});

test('every page has one place: pages of a step under small headings, and related pages that say where they live', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/#check');
  const rail = page.getByRole('navigation', { name: 'Pages of Check data' });
  await expect(rail.getByRole('list', { name: 'Data preparation' }).getByRole('button')).toHaveText(['Marker genes', 'Read mapping', 'Contamination', 'Batch correction', 'Absolute abundance']);
  await page.goto('/#code');
  await expect(page.getByRole('list', { name: 'Developer resources' }).getByRole('button')).toHaveText(['REST API']);
  await page.goto('/#ml');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Prediction');
  await expect(steps(page).locator('[aria-current=step]')).toContainText('Compare groups');
  const related = page.getByRole('navigation', { name: 'Pages of Compare groups' }).getByRole('list', { name: 'Related' }).getByRole('button');
  await expect(related).toHaveText([/^Meta-analysis\s*in Data integration$/]);
  await related.click();
  await expect(page).toHaveURL(/#meta$/);
  // on a phone the topic of the open page is the one that is open
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Advanced analyses' }).click();
  await expect(page.locator('.more-panel [aria-current=page]')).toContainText('Meta-analysis');
  await expect(page.locator('.more-panel [aria-current=page]')).toBeVisible();
});

test('the chosen repository shows its own mark and how access works', async ({ page }) => {
  await page.route('**/relay/**', (route) => route.fulfill({ json: { data: [] } }));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/#public');
  const head = page.locator('.repo-head');
  await expect(head.getByRole('link', { name: 'MGnify' })).toBeVisible();
  await expect(head).toContainText('Search and analyse directly');
  for (const [name, part, how] of [['Qiita', 'qiita', 'Search, download and import'], ['curatedMetagenomicData', 'curated', 'Search and combine compatible studies'], ['GMrepo', 'gmrepo', 'External access and guided import']]) {
    await page.getByRole('tab', { name: new RegExp(`^${name}`) }).click();
    await expect(page).toHaveURL(new RegExp(`#public/${part}$`));
    await expect(head).toHaveText(new RegExp(`^${name}\\s*${how}$`));
    await expect(head.getByRole('link')).toHaveCount(0);
  }
  // GMrepo cannot be searched here: the page says so and leads on
  const panel = page.getByRole('tabpanel', { name: /^GMrepo/ });
  await expect(panel).toContainText('MADAME cannot search GMrepo');
  await expect(panel.getByRole('link', { name: 'GMrepo' })).toHaveAttribute('target', '_blank');
  await page.setViewportSize({ width: 320, height: 700 });
  await expectNoSidewaysScroll(page, 'GMrepo on a narrow phone');
  await panel.getByRole('button', { name: 'Go to Your files' }).click();
  await expect(page).toHaveURL(/#data$/);
});
