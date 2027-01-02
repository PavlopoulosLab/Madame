import { expect, expectNoSidewaysScroll, openSection, openSession, session, test } from './helpers';

const small = (tab: string, samples: string[], group: string[], counts: number[][]) => session(tab, { samples, group, counts, taxa: counts.map((_, i) => `Genus${i + 1}`) });
const eight = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'];
const table = [[90, 80, 85, 95, 20, 30, 25, 22], [10, 20, 15, 5, 80, 70, 75, 78], [50, 51, 49, 60, 52, 50, 55, 45], [5, 9, 8, 7, 6, 8, 9, 10]].map((r) => r.map((v) => v * 10));

test('samples with the same counts in another order do not stop the diversity page', async ({ page }) => {
  const base = [1, 2, 3, 5, 7, 11, 13], samples = eight.slice(0, 6);
  await page.goto('/#data');
  await openSession(page, small('diversity', samples, samples.map((_, j) => (j < 3 ? 'Control' : 'Case')), base.map((_, i) => samples.map((_, j) => base[(i + j) % 7] * 100))));
  await expect(page.locator('.page svg text').first()).toBeVisible({ timeout: 15000 });
});

test('groups and fields whose names hold two spaces can be chosen', async ({ page }) => {
  const s = small('differential', eight, eight.map((_, j) => (j < 4 ? 'Stage  1' : 'Stage  2')), table);
  s.dataset.metaFields.push('my  field');
  Object.entries(s.dataset.metadata).forEach(([, m], j) => { (m as Record<string, string>)['my  field'] = j % 2 ? 'p' : 'q'; });
  Object.assign(s.settings, { groupA: 'Stage  1', groupB: 'Stage  2' });
  await page.goto('/#data');
  await openSession(page, s);
  await page.locator('.settings-line .tape', { hasText: 'Stage' }).click();
  const a = page.getByLabel('Reference group', { exact: true }), b = page.getByLabel('Comparison group', { exact: true });
  expect(await a.inputValue()).toBe('Stage  1');
  expect(await b.inputValue()).toBe('Stage  2');
  await a.selectOption({ index: 1 });
  await expect(page.locator('.settings-line')).toContainText('(4 and 4 samples)');
  await page.getByLabel('Group samples by', { exact: true }).selectOption({ index: 1 });
  await expect(page.locator('.settings-line')).toContainText('comparing q with p');
});

test('a column of dates, words or numbers with a decimal comma sorts in its own order, without a value last', async ({ page }) => {
  const six = eight.slice(0, 6), s = small('check', six, six.map((_, j) => (j < 3 ? 'Control' : 'Case')), table.map((r) => r.slice(0, 6).map((v) => v * 10)));
  const columns: Record<string, string[]> = { date: ['2021-03-04', '2021-01-15', '2020-12-01', '2021-11-30', 'NA', '2021-02-01'], word: ['pear', '—', 'apple', '', 'NA', 'fig'], amount: ['0,5', '1,25', '0,125', '2,5', '10', '3'], weight: ['1,234', '12,5', '0,567', '2,125', '11', ''], reads: ['1,234', '950', '12,500', '3', '20', '1,000'] };
  s.dataset.metaFields.push(...Object.keys(columns));
  Object.entries(s.dataset.metadata).forEach(([, m], j) => Object.entries(columns).forEach(([k, v]) => { (m as Record<string, string>)[k] = v[j]; }));
  await page.goto('/#data');
  await openSession(page, s);
  await openSection(page, 'Samples and metadata');
  const cells = (name: string) => page.locator('.page table.data thead th').filter({ hasText: new RegExp(`^${name}`) }).last();
  const sorted = async (name: string) => {
    await cells(name).click();
    return cells(name).evaluate((th) => [...th.closest('table')!.tBodies[0].rows].map((r) => r.cells[(th as HTMLTableCellElement).cellIndex].textContent));
  };
  expect(await sorted('date')).toEqual(['2021-11-30', '2021-03-04', '2021-02-01', '2021-01-15', '2020-12-01', 'NA']);
  expect((await sorted('word')).slice(0, 3)).toEqual(['apple', 'fig', 'pear']);
  expect(await sorted('amount')).toEqual(['10', '3', '2,5', '1,25', '0,5', '0,125']);
  expect((await sorted('weight')).slice(0, 5)).toEqual(['12,5', '11', '2,125', '1,234', '0,567']);
  expect(await sorted('reads')).toEqual(['12,500', '1,234', '1,000', '950', '20', '3']);
});

test('a long table that shows its first rows again gives up its sorting', async ({ page }) => {
  // 15 conditions, each reported by two signatures with six of the genera of the example
  const genera = ['Blautia', 'Streptococcus', 'Enterococcus', 'Veillonella', 'Bifidobacterium', 'Faecalibacterium', 'Roseburia', 'Bacteroides', 'Lactobacillus', 'Intestinibacter'];
  const signatures = Array.from({ length: 30 }, (_, i) => `bsdb:${i + 1}/1/1,1,2020,Reviewed,Homo sapiens,Feces,Condition ${(i % 15) + 1},a,b,increased,"${genera.filter((_, g) => (g * 3 + (i % 15)) % 10 < 6).map((g) => `g__${g}`).join(',')}",Complete`);
  await page.route('https://raw.githubusercontent.com/waldronlab/**', (r) => r.fulfill({ contentType: 'text/plain', headers: { 'Access-Control-Allow-Origin': '*' },
    body: ['# BugSigDB 2026-01-01, made up', 'BSDB ID,PMID,Year,Review state,Host species,Body site,Condition,Group 0 name,Group 1 name,Abundance in Group 1,MetaPhlAn taxon names,State', ...signatures].join('\n') }));
  await page.goto('/#enrichment');
  await page.getByRole('checkbox', { name: 'Traits (genus level)' }).uncheck();
  await page.getByRole('button', { name: /^Read BugSigDB/ }).click();
  const t = page.locator('table.data').filter({ hasText: 'Library' }).first();
  const rows = () => t.locator('tbody tr td:first-child').evaluateAll((e) => e.slice(0, 6).map((x) => x.textContent));
  await expect(t).toBeVisible({ timeout: 30000 });
  const before = await rows();
  await page.getByRole('button', { name: /^Show all/ }).first().click();
  const head = t.locator('thead th').first();
  await head.click();
  await expect(head).toHaveAttribute('aria-sort', 'ascending');
  await page.getByRole('button', { name: 'Show fewer' }).first().click();
  await expect(t.locator('thead th[aria-sort]')).toHaveCount(0);
  await expect(t.locator('thead th[tabindex], thead th.sort-asc')).toHaveCount(0);
  expect(await rows()).toEqual(before);
});

test('the tooltip of a mark goes with its page', async ({ page }) => {
  await page.goto('/#qc');
  await expect(page.locator('main h1')).toBeVisible();
  await page.goto('/#beta');
  await page.locator('.page svg circle[fill-opacity]').first().hover({ force: true });
  const tip = page.locator('#tip');
  await expect(tip).toHaveCSS('opacity', '1');
  await page.goBack();
  await expect(page).toHaveURL(/#qc$/);
  await expect(tip).toHaveCSS('opacity', '0');
});

test('the style of a figure enlarges all its text alike, and a reset gives back its own width', async ({ page }) => {
  await page.goto('/#composition');
  const bars = page.locator('.figure').first(), legend = bars.locator('svg text tspan').first();
  await expect(legend).toBeVisible();
  const sizes = () => legend.evaluate((e) => [e, e.parentElement!].map((x) => parseFloat(getComputedStyle(x).fontSize)));
  const slider = (name: string) => page.locator('.st-slider', { hasText: name }).locator('input');
  const [size] = await sizes();
  await bars.getByRole('button', { name: /Style/ }).click();
  await slider('All labels').fill('1.5');
  await expect.poll(sizes).toEqual([size * 1.5, size * 1.5]);
  await page.getByRole('button', { name: 'Reset this figure' }).click();
  await expect.poll(sizes).toEqual([size, size]);
  await page.goto('/#differential');
  const volcano = page.locator('svg[aria-label="Volcano plot"]').first(), width = () => volcano.evaluate((e) => (e as SVGElement).style.maxWidth);
  await expect(volcano).toBeVisible({ timeout: 30000 });
  const own = await width();
  expect(own).toMatch(/px$/);
  await page.locator('.figure', { has: volcano }).first().getByRole('button', { name: /Style/ }).click();
  await slider('All labels').fill('1.2');
  await expect.poll(width).toBe(own);
  const wide = (await volcano.boundingBox())!.width;
  await slider('Figure width').fill('60');
  await expect.poll(async () => (await volcano.boundingBox())!.width).toBeLessThan(wide * 0.9);
  await page.getByRole('button', { name: 'Reset this figure' }).click();
  await expect.poll(width).toBe(own);
});

test('Escape closes the panel in front and leaves the settings open', async ({ page }) => {
  await page.goto('/#composition');
  await page.getByRole('button', { name: 'All settings' }).click();
  await expect(page.locator('.drawer')).toBeVisible();
  await page.locator('.data-badge').click();
  await expect(page.locator('.session-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.session-panel')).toHaveCount(0);
  await expect(page.locator('.drawer')).toBeVisible();
});

test('Help marks the topic that was chosen, also the last ones', async ({ page }) => {
  await page.goto('/#help/faq-size');
  const list = page.locator('.help-toc');
  for (const name of ['Glossary', 'References', 'How to cite']) {
    await list.getByRole('link', { name, exact: true }).click();
    await expect(list.locator('[aria-current]')).toHaveText(name);
  }
});

test('Find gives no pages for a sign that is in none of their names', async ({ page }) => {
  await page.goto('/#composition');
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  const box = page.getByRole('dialog', { name: 'Find' });
  await page.getByRole('textbox', { name: 'Find' }).fill('+');
  await expect(box.getByRole('status')).toContainText('Nothing found');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#composition$/);
});

test('one sample is called one sample', async ({ page }) => {
  await page.goto('/#data');
  await openSession(page, small('composition', ['only'], ['Control'], [[400], [300], [200], [100]]));
  await expect(page.locator('.data-badge')).toContainText('1 sample,');
  await expect(page.locator('.settings-line')).toContainText('1 sample');
  await expect(page.locator('.settings-line')).not.toContainText('1 samples');
});

test('many groups do not widen the home page on a phone', async ({ page }) => {
  const samples = Array.from({ length: 40 }, (_, j) => `S${j}`);
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto('/#data');
  await openSession(page, small('home', samples, samples.map((_, j) => `group ${j}`), Array.from({ length: 12 }, (_, i) => samples.map((_, j) => 100 + ((i * 53 + j * 31) % 97)))));
  await page.goto('/#home');
  await page.waitForTimeout(500);
  await expectNoSidewaysScroll(page, 'Home');
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('the arrow that folds a card and the explanation beside it both take a tap', async ({ page }) => {
    await page.goto('/#composition');
    const card = page.locator('.card', { has: page.locator('h2', { hasText: 'Hierarchy' }) }).last(), fold = card.locator('.fold > button').first();
    await expect(fold).toBeVisible();
    const tap = async (el: typeof fold) => { await el.evaluate((e) => e.scrollIntoView({ block: 'center' })); const r = (await el.boundingBox())!; await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2); };
    const hint = card.locator('.hint-btn').first();
    await tap(hint);
    await expect(hint).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await tap(fold);
    await expect(page.getByRole('button', { name: /Hierarchy/, expanded: false }).first()).toBeVisible();
  });
});

test('a printed page leaves out the bar of buttons', async ({ page }) => {
  await page.goto('/#composition');
  await expect(page.locator('.topbar')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.topbar')).toBeHidden();
  await expect(page.locator('main h1')).toBeVisible();
});

const fourGroups = (settings: object) => {
  const s = small('differential', eight, eight.map((_, j) => ['A', 'B', 'C', 'D'][j >> 1]), table);
  s.dataset.metaFields.push('site');
  Object.entries(s.dataset.metadata).forEach(([, m], j) => { (m as Record<string, string>).site = j % 2 ? 'gut' : 'skin'; });
  return { ...s, settings: { ...s.settings, ...settings } };
};
test('a menu keeps naming the group in use when none of its samples is left', async ({ page }) => {
  await page.goto('/#data');
  await openSession(page, fourGroups({ groupA: 'A', groupB: 'B', excluded: ['s1', 's2'] }));
  await page.locator('.settings-line .tape', { hasText: 'B with A' }).click();
  const a = page.getByLabel('Reference group', { exact: true });
  await expect(a).toHaveValue('A');
  await expect(a.locator('option:checked')).toHaveText('A (no samples)');
  await a.selectOption('C');
  await expect(page.locator('.settings-line')).toContainText('comparing B with C');
  await expect(a.locator('option')).toHaveText(['B', 'C', 'D']);
});
test('a menu keeps naming the field in use when one of its groups is left', async ({ page }) => {
  await page.goto('/#data');
  await openSession(page, fourGroups({ groupA: 'B', groupB: '', filters: [{ kind: 'in', field: 'group', values: ['B'] }] }));
  await page.locator('.settings-line .tape', { hasText: 'choose two groups' }).click();
  const field = page.getByLabel('Group samples by', { exact: true });
  await expect(field).toHaveValue('group');
  await expect(page.getByLabel('Comparison group', { exact: true }).locator('option:checked')).toHaveText('none');
  await field.selectOption('site');
  await expect(page.locator('.settings-line')).toContainText('comparing skin with gut');
});

test('a session without a date opens without naming one', async ({ page }) => {
  await page.goto('/#data');
  const s = { ...small('qc', eight, eight.map((_, j) => (j < 4 ? 'Control' : 'Case')), table), created: undefined };
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({ name: 'study.madame.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(s)) });
  await expect(page.getByText(/^Opened the session: /)).toBeVisible();
  await expect(page.getByText('Invalid Date')).toHaveCount(0);
});
