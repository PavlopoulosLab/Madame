// The report with its three ways to take an analysis along, and the one form that pages show when their input is missing.
import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { expect, expectNoSidewaysScroll, openData, openSession, question, session, study, test, unfold } from './helpers';

test('the report has three sections and three different ways to take the analysis along', async ({ page }) => {
  await page.goto('/#code');
  await expect(page.locator('main .card > h2')).toHaveText(['Report overview', 'Figures and tables', 'Methods and code']);
  const ways = page.locator('.report-ways > li');
  await expect(ways).toHaveCount(3);
  for (const [k, name, line] of [[0, 'Download analysis ZIP', 'Obtain results, figures, settings and reproducibility information.'], [1, 'Save session', 'Continue working on this analysis later.'], [2, 'Share analysis', 'Allow another researcher to access the analysis.']] as const) {
    await expect(ways.nth(k).getByRole('button', { name })).toBeVisible();
    await expect(ways.nth(k)).toContainText(line);
  }
  await expect(page.locator('main .btn.primary')).toHaveText(['Download analysis ZIP']);
  // open points are named before the export and do not block it
  await expect(page.locator('.report-warnings li').first()).toBeVisible();
  await expect(ways.nth(0).getByRole('button')).toBeEnabled({ timeout: 20_000 });
  const [session_] = await Promise.all([page.waitForEvent('download'), ways.nth(1).getByRole('button').click()]);
  expect(session_.suggestedFilename()).toMatch(/\.json$/);
  await ways.nth(2).getByRole('button').click();
  await expect(page.getByRole('dialog', { name: /Share/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.report-links').getByRole('button', { name: 'Compare settings' }).click();
  await expect(page).toHaveURL(/#workflow$/);
});

test('the methods text and the scripts open on demand and are the ones of the ZIP', async ({ page }) => {
  await page.goto('/#code');
  const script = page.getByLabel('R script', { exact: true }), zip = page.getByRole('button', { name: 'Download analysis ZIP' });
  await expect(script).toBeHidden();
  await page.getByText('Show the R script').click();
  await expect(script).toBeVisible();
  const text = (await script.textContent())!;
  await page.getByText('Show the methods text').click();
  await expect(page.getByText('https://doi.org').first()).toBeVisible();
  await expect(zip).toBeEnabled({ timeout: 20_000 });
  const [file] = await Promise.all([page.waitForEvent('download'), zip.click()]);
  const files = unzipSync(readFileSync(await file.path())), scripts = Object.keys(files).filter((n) => n.endsWith('.R')).map((n) => strFromU8(files[n]));
  expect(scripts).toContain(text);
});

// page, what is missing, where its first button leads, what the example opens
const FORMS = [
  ['resistome', 'Resistance genes are missing', null, /resistome/i], ['strains', 'Strain comparisons are missing', null, /strain/i], ['mags', 'Genome annotations are missing', null, /MAG|genome/i],
  ['integration', 'A second table is missing', null, /metabolome|taxa/i], ['virome', 'A table of viruses is missing', 'Load a vOTU table', /virome/i], ['longitudinal', 'Repeated measurements are missing', 'Load metadata', /time course/i],
] as const;
for (const [tab, title, load, example] of FORMS) {
  test(`${tab}: the form says what is missing and its buttons lead on`, async ({ page }) => {
    await page.goto(`/#${tab}`);
    const form = page.locator('main .card').filter({ has: page.getByRole('heading', { name: title }) });
    await expect(form).toBeVisible();
    await expect(page.locator('main .card')).toHaveCount(1);
    await expect(form.locator('.btn.primary')).toHaveCount(1);
    await form.getByRole('button', { name: 'View required format' }).click();
    const popup = page.getByRole('dialog', { name: 'Required format' });
    await expect(popup.getByRole('button', { name: 'Download this example' }).first()).toBeVisible();
    await page.keyboard.press('Escape');
    if (load) {
      await form.getByRole('button', { name: load }).click();
      await expect(page).toHaveURL(/#data$/);
      await page.goBack();
    } else await expect(form.locator('.btn.primary input[type=file]')).toHaveCount(1);
    await form.getByRole('button', { name: 'Try an example' }).click();
    await expect(openData(page)).toContainText(example);
    await expect(page).toHaveURL(new RegExp(`#${tab}$`));
    await expect(page.getByRole('heading', { name: title })).toHaveCount(0);
  });
}

test('an example never replaces unsaved work without a question', async ({ page }) => {
  await page.goto('/#data');
  await openSession(page, session('resistome', study()));
  await page.goto('/#workflow');
  await page.getByLabel('Name for these settings').fill('Mine');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('button', { name: 'Restore Mine' })).toBeVisible();
  await page.goto('/#resistome');
  await page.getByRole('button', { name: 'Try an example' }).click();
  await expect(question(page)).toBeVisible();
});

test('files can be dropped on the form, and a wrong file is explained', async ({ page }) => {
  await page.goto('/#resistome');
  await expect(page.locator('.add-files')).toBeVisible();
  const drop = (name: string, text: string) => page.evaluate(([n, t]) => {
    const data = new DataTransfer(); data.items.add(new File([t], n, { type: 'text/plain' }));
    document.querySelector('.add-files')!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
  }, [name, text]);
  await drop('picture.png', 'no table');
  await expect(page.locator('.issue.warning')).toContainText('picture.png');
});

test('analyses that need read counts say so and lead to them', async ({ page }) => {
  const s = session('types', study());
  await page.goto('/#data');
  const totals = s.dataset.samples.map((_, j) => s.dataset.counts.reduce((t, r) => t + r[j], 0));
  await openSession(page, { ...s, dataset: { ...s.dataset, isRelative: true, counts: s.dataset.counts.map((r) => r.map((v, j) => (100 * v) / totals[j])) } });
  for (const tab of ['types', 'sources']) {
    await page.goto(`/#${tab}`);
    await expect(page.getByRole('heading', { name: 'Read counts are missing' })).toBeVisible();
    for (const name of ['Try an example', 'View required format']) await expect(page.locator('main').getByRole('button', { name })).toBeVisible();
    await page.getByRole('button', { name: 'Load counts' }).click();
    await expect(page).toHaveURL(/#data$/);
  }
});

test('with results the file box is folded below them and still takes files', async ({ page }) => {
  await page.goto('/#strains');
  await page.getByRole('button', { name: 'Try an example' }).click();
  await expect(page.getByRole('heading', { name: 'Strain-sharing rate by relationship' })).toBeVisible();
  await expect(page.locator('.add-files')).toBeHidden();
  await unfold(page, 'Add more strain files');
  await expect(page.locator('.add-files')).toBeVisible();
});

for (const width of [320, 390, 768]) test(`the report and the forms fit ${width} px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  for (const tab of ['code', 'api', 'storms', 'resistome', 'strains', 'mags', 'integration', 'virome', 'longitudinal', 'meta']) {
    await page.goto(`/#${tab}`);
    await expect(page.locator('main .card h2').first()).toBeVisible();
    await expectNoSidewaysScroll(page, tab);
  }
});
