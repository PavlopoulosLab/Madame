// The second hunt, on Home, Load data, Check data, the settings, the Session menu and shared links: each test is the way a wrong
// result, lost work or an untrue sentence was reached.
import type { Page } from '@playwright/test';
import { choose, expect, openData, question, sessionEntry, study, test, textFile, type File } from './helpers';

let studies = 0;
/** 15 taxa with about 7,500 reads in every sample; `meta` gives the metadata of sample j, [] no file. */
function made(groups: string[], more: Record<string, string[]> = {}, field = 'group') {
  const samples = groups.map((_, j) => `s${j + 1}`), fields = Object.keys(more);
  const counts = Array.from({ length: 15 }, (_, i) => samples.map((_, j) => 400 + ((i * 37 + j * 53 + i * j * 7) % 160) + (groups[j] === groups[0] ? [300, -300][i] ?? 0 : 0)));
  return {
    samples, counts,
    table: textFile(`study${++studies}.tsv`, [['#OTU ID', ...samples, 'taxonomy'], ...counts.map((r, i) => [`otu${i + 1}`, ...r, `k__Bacteria; p__Phylum${i % 3}; c__C${i % 3}; o__O${i % 3}; f__Fam${i % 5}; g__Genus${i + 1}`])].map((r) => r.join('\t')).join('\n')),
    metadata: textFile('metadata.tsv', [['sample', field, ...fields], ...samples.map((s, j) => [s, groups[j], ...fields.map((f) => more[f][j])])].map((r) => r.join('\t')).join('\n')),
  };
}
const repeat = (...parts: [string, number][]) => parts.flatMap(([g, n]) => Array.from({ length: n }, () => g));
async function load(page: Page, { table, metadata }: { table: File; metadata?: File }) {
  if (!page.url().includes('#data')) await page.goto('/#data');
  await choose(page, 'Abundance table', table);
  if (metadata) await choose(page, 'Sample metadata', metadata);
  await page.getByRole('button', { name: 'Load data', exact: true }).click();
  const loaded = page.getByRole('heading', { name: 'Data loaded' });
  const open = page.locator('.loaded-data .lede', { hasText: table.name });
  await expect(open.or(question(page)).first()).toBeVisible();
  if (await question(page).isVisible()) await question(page).getByRole('button', { name: 'Continue without saving' }).click();
  await expect(loaded).toBeVisible();
  await expect(open).toBeVisible();
}
const goto = async (page: Page, hash: string) => { await page.evaluate((h) => { location.hash = h; }, hash); };
const line = (page: Page) => page.locator('.settings-line');
const drawer = (page: Page) => page.getByRole('dialog', { name: 'Settings' });
async function samplePanel(page: Page) {
  await page.getByRole('button', { name: 'All settings' }).click();
  await expect(drawer(page)).toBeVisible();
  const filter = drawer(page).getByRole('button', { name: 'Filter samples' });
  if (await filter.isVisible()) await filter.click();
}
const addRule = (page: Page, field: string) => drawer(page).getByLabel('Add a filter rule').selectOption(field);

test('a group that is switched off and on again leaves the direction of the comparison as it was', async ({ page }) => {
  await load(page, made(repeat(['Control', 8], ['Case', 8])));
  await goto(page, 'check');
  await expect(line(page)).toContainText('comparing Case with Control (8 and 8 samples)');
  await samplePanel(page);
  await addRule(page, 'group');
  const control = drawer(page).getByRole('button', { name: 'Control 8' });
  await control.click();
  await control.click();
  await expect(line(page)).toContainText('comparing Case with Control (8 and 8 samples)');
  // also after the drawer was closed in between
  await control.click();
  await page.keyboard.press('Escape');
  await samplePanel(page);
  await drawer(page).getByRole('button', { name: 'Use all samples again' }).click();
  await expect(line(page)).toContainText('comparing Case with Control (8 and 8 samples)');

  // three groups: the user's own choice comes back
  await page.keyboard.press('Escape');
  await goto(page, 'data');
  await load(page, made(repeat(['Healthy', 6], ['CD', 6], ['UC', 6])));
  await goto(page, 'check');
  await expect(line(page)).toContainText('comparing CD with Healthy');
  await samplePanel(page);
  await addRule(page, 'group');
  await drawer(page).getByRole('button', { name: 'Healthy 6' }).click();
  await expect(line(page)).toContainText('comparing CD with UC (6 and 6 samples)');
  await drawer(page).getByRole('button', { name: 'Healthy 6' }).click();
  await expect(line(page)).toContainText('comparing CD with Healthy');
  await drawer(page).getByRole('button', { name: 'none', exact: true }).click();
  await drawer(page).getByRole('button', { name: 'invert' }).click();
  await expect(line(page)).toContainText('comparing CD with Healthy');
});

test('a settings link of uploaded data is applied after the same files were loaded', async ({ page, context }) => {
  const s = study();
  await load(page, s);
  await goto(page, 'composition');
  await page.getByRole('button', { name: 'All settings' }).click();
  await drawer(page).getByRole('button', { name: 'Taxa', exact: true }).click();
  await drawer(page).getByLabel('Taxonomic level').selectOption('Family');
  await page.keyboard.press('Escape');
  await page.getByRole('banner').getByRole('button', { name: 'Share this analysis' }).click();
  const link = page.getByRole('dialog').locator('input[readonly], textarea[readonly]').first();
  await expect(link).toHaveValue(/#/);
  const address = await link.inputValue();

  const other = await context.newPage();
  await other.goto(address.replace(/^https?:\/\/[^/]+/, ''));
  const notice = other.locator('.share-banner'), apply = notice.getByRole('button', { name: 'Apply shared settings to the current data' });
  await expect(notice).toContainText('Load the same files');
  // too early: it says what to do, and nothing is lost
  await apply.click();
  await expect(notice).toContainText('Load the original files');
  await load(other, s);
  await apply.click();
  await expect(other.locator('.settings-line')).toContainText('at family level');
  await expect(notice).toContainText('Shared settings applied');
});

test('values edited in the preview are not thrown away without a word', async ({ page }) => {
  await page.goto('/#data');
  await choose(page, 'Abundance table', study().table);
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const box = page.getByRole('dialog', { name: /^Preview of/ }), cell = box.locator('[data-cell="0 0"]');
  await box.getByRole('button', { name: 'Edit the values' }).click();
  const old = await cell.inputValue();
  // Escape gives up what was typed into a cell, not the window
  await cell.fill('7'); await cell.press('Escape');
  await expect(cell).toHaveValue(old);
  await cell.fill('5'); await cell.press('Enter');
  await expect(box).toContainText('Changed: 1 abundance value.');
  await page.keyboard.press('Escape');
  await expect(box).toContainText('Close without your changes?');
  await box.getByRole('button', { name: 'Go on editing' }).click();
  await expect(cell).toHaveValue('5');
  await box.getByRole('button', { name: 'Close', exact: true }).click();
  await box.getByRole('button', { name: 'Close without them' }).click();
  await expect(box).toHaveCount(0);
  // nothing edited: no question
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);
});

const paste = (page: Page, cell: string, text: string) => page.locator(`[data-cell="${cell}"]`).evaluate((el, t) => { const d = new DataTransfer(); d.setData('text/plain', t); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, text);
test('a pasted block fills samples that are not on screen, and says what does not fit', async ({ page, browserName }) => {
  test.skip(browserName === 'firefox', 'Firefox gives no data to a paste that a script makes; a real one works');
  await load(page, made(repeat(['A', 6], ['B', 6])));
  await goto(page, 'check');
  await page.getByText('What is in the files').click();
  await page.getByRole('button', { name: 'Edit the values' }).click();
  await paste(page, '0 8', '1\t2\t3\n4\t5\t6');
  await expect(page.locator('.edit-bar')).toContainText('Not applied yet: 6 abundance values');
  await page.getByRole('button', { name: 'Next samples' }).click();
  await expect(page.locator('[data-cell="0 0"]')).toHaveValue('3');
  await expect(page.locator('[data-cell="1 0"]')).toHaveValue('6');
  await paste(page, '14 1', '7\t8\n9\t9');
  await expect(page.locator('.edit-bar')).toContainText('7 abundance values');
  await expect(page.locator('.data-files')).toContainText('3 of the 4 pasted cells lie outside the table and were left out.');
});

test('a rule on a number keeps the samples without a value until the user lets them go', async ({ page }) => {
  const groups = repeat(['CD', 12], ['Healthy', 12], ['UC', 12]);
  await load(page, made(groups, { age: groups.map((_, j) => (j % 9 === 0 ? '' : String(20 + j))) }));
  await goto(page, 'check');
  await samplePanel(page);
  await addRule(page, 'age');
  await expect(drawer(page)).toContainText('36 of 36 match');
  const keep = drawer(page).getByLabel('Keep the 4 samples without a value');
  await expect(keep).toBeChecked();
  await drawer(page).getByLabel('age minimum').fill('30'); await drawer(page).getByLabel('age minimum').press('Enter');
  await expect(drawer(page)).toContainText('age28 of 36 match'); // of the samples 11 to 36 two have no age, and so have 1 and 10
  await keep.uncheck();
  await expect(drawer(page)).toContainText('age24 of 36 match');
});

test('data that were put back to the original values count as unchanged', async ({ page }) => {
  await page.goto('/#check');
  await page.getByText('What is in the files').click();
  await page.getByRole('button', { name: 'Edit the values' }).click();
  await page.locator('[data-cell="0 0"]').fill('12345'); await page.locator('[data-cell="0 0"]').press('Enter');
  await page.getByRole('button', { name: 'Apply the changes' }).click();
  await page.getByRole('button', { name: 'Put the original values back' }).click();
  await expect(page.locator('.edit-bar')).toHaveCount(0);
  await page.getByRole('banner').getByRole('button', { name: 'Share this analysis' }).click();
  await expect(page.getByRole('dialog')).not.toContainText('omit your local edits');
  await page.keyboard.press('Escape');
  await goto(page, 'data/tutorial');
  await page.getByRole('button', { name: /^Load and open/ }).first().click();
  await expect(question(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/tutorial/);
});

test('Home does not offer to resume the analysis that is open', async ({ page }) => {
  await load(page, made(repeat(['A', 6], ['B', 6])));
  await sessionEntry(page, /^Local recovery/);
  await page.getByRole('dialog').getByRole('checkbox').check();
  await expect(page.locator('.save-status')).toHaveAttribute('data-state', 'local', { timeout: 20000 });
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await goto(page, 'home');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('Continue where you left off')).toHaveCount(0);
  // after a reload it is offered, and once it is open again it is not
  await page.reload();
  await page.getByRole('button', { name: 'Resume analysis' }).click();
  await expect(page.getByText('Continue where you left off')).toHaveCount(0);
  // another analysis takes its place: then it is offered again
  await sessionEntry(page, 'New analysis');
  if (await question(page).isVisible()) await question(page).getByRole('button', { name: 'Continue without saving' }).click();
  await expect(openData(page)).toContainText('example');
  await goto(page, 'home');
  await expect(page.getByRole('button', { name: 'Resume analysis' })).toBeVisible();
});

test('the number of samples card and the study design have one rule, and samples without a group are counted once', async ({ page }) => {
  await load(page, made(repeat(['A', 2], ['B', 2])));
  await goto(page, 'check');
  await expect(page.locator('main')).toContainText('The smaller group has only 2 samples');
  await expect(page.locator('main')).not.toContainText('are needed in each group');

  await goto(page, 'data');
  await load(page, made([...repeat(['A', 8], ['B', 8]), '', '', '', '', '']));
  await goto(page, 'check');
  await expect(page.locator('main')).toContainText('5 samples have no group');
  await expect(page.locator('main')).not.toContainText('loses every sample');
  await expect(page.locator('main')).not.toContainText('lack a value for group');
  await expect(page.locator('.loss-notes')).toContainText('5 samples have no group and are left out.');
});

test('Check data and Differential abundance count the same points of the design', async ({ page }) => {
  await page.goto('/#check');
  const heading = page.getByRole('heading', { name: /^Study design: \d+ points? to read/ });
  const n = Number((await heading.textContent())!.match(/\d+/)![0]);
  await goto(page, 'differential');
  const checks = page.locator('.da-checks');
  await expect(checks.getByRole('status')).toContainText(`${n} point`);
  await checks.locator('summary').click();
  await expect(checks.locator('li.point')).toHaveCount(n);
});

test('the settings drawer does not cover the buttons of a notice', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/#check');
  await page.getByRole('button', { name: 'All settings' }).click();
  await page.getByRole('banner').locator('input[type=file]').setInputFiles({ name: 'x.madame.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
  const close = page.locator('.share-banner').getByRole('button', { name: 'Dismiss' });
  await expect(close).toBeVisible();
  const box = (await close.boundingBox())!, edge = (await drawer(page).boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(edge.x);
  await close.click({ timeout: 2000 });
});

test('a taxon that was searched for can be opened', async ({ page }) => {
  await load(page, made(repeat(['A', 6], ['B', 6])));
  await goto(page, 'check');
  await page.getByText('Taxonomy browser').click();
  await page.getByLabel('Search taxa').fill('Phylum1');
  const rows = page.locator('.tax-tree tbody tr'), phylum = page.locator('.tax-tree').getByRole('button', { name: 'Phylum1' });
  await expect(rows).toHaveCount(2); // the kingdom, and the phylum
  await expect(phylum).toHaveAttribute('aria-expanded', 'false');
  await phylum.click();
  await expect(phylum).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.tax-tree')).toContainText('C1');
  await phylum.click();
  await expect(rows).toHaveCount(2);
  // the level above, which is open because of the match, can be closed as well
  await page.locator('.tax-tree').getByRole('button', { name: 'Bacteria' }).click();
  await expect(rows).toHaveCount(1);
});

test('groups named by numbers stand in the order of the numbers', async ({ page }) => {
  await load(page, made(repeat(['10', 6], ['1', 6], ['2', 6], ['20', 6], ['5', 6]), {}, 'dose_group'));
  await goto(page, 'check');
  await expect(line(page)).toContainText('comparing 2 with 1');
  await line(page).locator('.tape', { hasText: '2 with 1' }).click();
  await expect(drawer(page).getByLabel('Reference group').locator('option')).toHaveText(['1', '2', '5', '10', '20']);
});

test('renamed groups replace the old names in the comparison', async ({ page }) => {
  const s = study();
  await load(page, s);
  await choose(page, 'Sample metadata', textFile('new.tsv', s.metadata.buffer.toString().replace(/Control/g, 'Ctrl').replace(/Case/g, 'Disease')));
  await page.getByRole('button', { name: 'Add the metadata to the current data' }).click();
  await expect(page.locator('.share-banner')).toContainText('The groups of the comparison have other names now. MADAME compares Disease with Ctrl.');
  await goto(page, 'check');
  await expect(line(page)).toContainText('comparing Disease with Ctrl (8 and 8 samples)');
});

test('Back leads to the list a study was opened from, and its search is still there', async ({ page }) => {
  const asked: string[] = [];
  await page.route('**/relay/qiita?*', (route) => { asked.push(route.request().url()); return route.fulfill({ json: [{ study: '11', title: 'Gut of patients', samples: 12 }] }); });
  await page.goto('/#home');
  await goto(page, 'public/qiita');
  const words = page.getByLabel('Words in the sample metadata, or a study number');
  await words.fill('crohn'); await page.getByRole('button', { name: 'Search Qiita' }).click();
  await expect(page.getByRole('heading', { name: '1 study for “crohn”' })).toBeVisible();
  await goto(page, 'composition');
  await expect(page.getByRole('heading', { level: 1, name: 'Composition' })).toBeVisible();
  await page.goBack();
  await expect(words).toHaveValue('crohn');
  await expect(page.getByRole('heading', { name: '1 study for “crohn”' })).toBeVisible();
  expect(asked, 'nothing is asked again').toHaveLength(1);
  for (const no of ['0', '000']) {
    await words.fill(no); await page.getByRole('button', { name: 'Search Qiita' }).click();
    await expect(page.getByRole('alert')).toContainText('or the number of a study');
  }

  await goto(page, 'data/real');
  await page.getByRole('button', { name: 'Load this study: ' }).first().click();
  await expect(page).toHaveURL(/#check$/);
  await page.goBack();
  await expect(page).toHaveURL(/#data\/real$/);
  await expect(page.getByRole('button', { name: 'Load this study: ' }).first()).toBeVisible();
});

test('one sample is one sample in every sentence', async ({ page }) => {
  await load(page, study()); // one of the 17 samples is too shallow
  await goto(page, 'check');
  await page.getByRole('button', { name: 'All settings' }).click();
  await expect(drawer(page)).toContainText('1 was left out because of');
  await page.keyboard.press('Escape');
  await goto(page, 'data');
  const one = made(['A']);
  await load(page, { table: one.table });
  await expect(page.locator('.loaded-data')).not.toContainText('1samples');
  await expect(page.locator('.loaded-data .data-stats')).toContainText(/^1sample/);
  await expect(page.locator('.loaded-data .data-stats')).not.toContainText(' to ');
  await goto(page, 'check');
  await expect(page.locator('main')).toContainText('The sample can be analysed');
  await expect(page.locator('main')).not.toContainText(/\b1 samples|of 1 samples/);
});

test('small layouts: the tick of step 2, the questions of Home and the buttons of the studies', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await load(page, made(repeat(['A', 12], ['B', 12], ['C', 12])));
  await goto(page, 'check');
  const tick = page.locator('.path-n i.passed');
  await expect(tick).toBeVisible();
  for (const [hash, width] of [['check', 1280], ['composition', 1280], ['composition', 1000], ['check', 820]] as const) {
    await page.setViewportSize({ width, height: 900 }); await goto(page, hash);
    const a = (await tick.boundingBox())!, word = (await page.locator('.path-step', { has: tick }).locator('.path-text').boundingBox())!;
    expect(a.x + a.width, `tick on ${hash} at ${width} px`).toBeLessThanOrEqual(word.x);
  }

  await page.setViewportSize({ width: 320, height: 800 });
  await goto(page, 'home');
  const lines = await page.locator('.crowd-ask button', { hasText: 'What differs' }).evaluate((b) => { const r = document.createRange(), t = b.firstChild as Text, end = t.data.length; r.setStart(t, end - 1); r.setEnd(t, end); const mark = r.getBoundingClientRect(); r.setStart(t, end - 2); r.setEnd(t, end - 1); return [mark.top, r.getBoundingClientRect().top]; });
  expect(lines[0]).toBe(lines[1]);

  await goto(page, 'data/real');
  const row = page.locator('.study-cards .result').first().locator('.row');
  const sizes = await row.locator('.btn').evaluateAll((all) => all.map((b) => Math.round(b.getBoundingClientRect().height)));
  expect(sizes).toHaveLength(3);
  expect(new Set(sizes).size, `heights ${sizes}`).toBe(1);
});

/** Drops made-up files on the first match of `on`; says whether the page kept the browser from opening them in its place. */
const drop = (page: Page, on: string, names: string[]) => page.evaluate(([to, files]) => {
  const data = new DataTransfer();
  for (const f of files) data.items.add(new File(['id\ts1\ts2\nt1\t1000\t2000\nt2\t3000\t1000'], f, { type: 'text/plain' }));
  const e = new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true });
  document.querySelector(to)!.dispatchEvent(e);
  return e.defaultPrevented;
}, [on, names] as const);

test('a file dropped beside its box does not replace the page, and of two files in one box none is lost without a word', async ({ page }) => {
  await page.goto('/#data');
  await expect(page.locator('.main-files')).toBeVisible();
  expect(await drop(page, 'main h1', ['table.tsv'])).toBe(true);
  expect(await drop(page, '.main-files .drop', ['table.tsv', 'metadata.tsv'])).toBe(true);
  const box = page.locator('.main-files .file-slot').first();
  await expect(box).toContainText('table.tsv');
  await expect(box).toContainText('only table.tsv was taken. Put metadata.tsv in its own place.');
  await box.getByRole('button', { name: 'Remove table.tsv' }).click();
  await expect(box).not.toContainText('was taken');
});

test('the table does not ask for a taxonomy file that has been added', async ({ page }) => {
  await page.goto('/#data');
  await choose(page, 'Abundance table', textFile('table.tsv', 'id\ts1\ts2\nf1\t1000\t2000\nf2\t3000\t1000'));
  const box = page.locator('.main-files .file-slot').first();
  await expect(box).toContainText('No taxonomy was found in the table');
  await page.locator('.more-files > summary').click();
  await page.locator('.more-files .file-slot').filter({ has: page.locator('.drop b', { hasText: 'Taxonomy' }) }).locator('input[type=file]')
    .setInputFiles(textFile('names.tsv', 'Feature ID\tTaxon\nf1\tk__Bacteria; p__Bacillota; c__C; o__O; f__F; g__G1\nf2\tk__Bacteria; p__Bacillota; c__C; o__O; f__F; g__G2'));
  await expect(box).toContainText('The taxonomy comes from names.tsv');
  await expect(box).not.toContainText('No taxonomy was found');
});

test('MADAME opens where the browser blocks all site data', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { for (const store of ['localStorage', 'sessionStorage', 'indexedDB']) Object.defineProperty(window, store, { get() { throw new DOMException('blocked', 'SecurityError'); } }); });
  await load(page, made(repeat(['A', 6], ['B', 6])));
  await goto(page, 'differential');
  await expect(page.getByRole('heading', { level: 1, name: 'Differential abundance' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Find says when it lists only some of the taxa with a name', async ({ page }) => {
  await load(page, made(repeat(['A', 6], ['B', 6])));
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  const find = page.getByRole('dialog', { name: 'Find' });
  await find.getByRole('textbox').fill('genus1');
  await expect(find).toContainText('6 of 7 taxa with this name are shown'); // Genus1 and Genus10 to Genus15
  await find.getByRole('textbox').fill('genus15');
  await expect(find).not.toContainText('are shown');
  await expect(find.locator('.find-hit').first()).toContainText('Genus15');
});

test('the meta-analysis compares with the control group when another field is chosen for a study', async ({ page }) => {
  await load(page, made(repeat(['A', 6], ['B', 6]), { disease: repeat(['CRC', 3], ['control', 3], ['CRC', 3], ['control', 3]) }));
  await goto(page, 'meta');
  await page.getByRole('button', { name: /^Add the/ }).first().click();
  const field = page.getByLabel(/^Compare by,/).first();
  await field.selectOption('group');
  await field.selectOption('disease');
  await expect(page.getByLabel(/^Reference \(A\),/).first()).toHaveValue('control');
  await expect(page.getByLabel(/^Compared \(B\),/).first()).toHaveValue('CRC');
});
