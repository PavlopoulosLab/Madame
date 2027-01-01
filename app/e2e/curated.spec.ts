// curatedMetagenomicData: choosing studies, what the page says before they are compared, opening several as one table, and the way
// round a source that does not answer. Made-up files stand in for GitHub, Europe PMC and the relay (src/test/curatedFixture.ts).
import { test as plain, type Page } from '@playwright/test';
import { CATALOGUE, DESCRIPTION, fixture, PAPERS } from '../src/test/curatedFixture';
import { expect, expectBeside, expectNoSidewaysScroll, openData, question, test } from './helpers';

const ALPHA = '2021-10-14.AlphaA_2020.relative_abundance.rda', BETA = '2021-03-31.Beta-BetaB_2021.relative_abundance.rda';
const bytes = (name: string) => Buffer.from(fixture(name));
const rda = (name: string, as = name) => ({ name: as, mimeType: 'application/octet-stream', buffer: bytes(name) });
/** Answers as the sources do, and notes what was asked. `down`: names of places that do not work. */
async function standIn(page: Page, down: string[] = []) {
  const asked: string[] = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (/^http/.test(u.protocol) && (u.hostname !== '127.0.0.1' || u.pathname.startsWith('/relay/'))) asked.push(u.href); });
  await page.route('https://raw.githubusercontent.com/**', (r) => {
    const name = r.request().url().split('/').pop()!;
    return down.includes('github') ? r.fulfill({ status: 404, body: '404: Not Found' }) : r.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: name === 'metadata.csv' ? CATALOGUE : name === 'DESCRIPTION' ? DESCRIPTION : bytes(name) });
  });
  await page.route('https://www.ebi.ac.uk/**', (r) => (down.includes('titles') ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: PAPERS })));
  await page.route('**/relay/curated/**', (r) => (down.includes('relay') ? r.fulfill({ status: 403, json: { error: 'This server does not pass on files of curatedMetagenomicData.' } }) : r.fulfill({ contentType: 'application/octet-stream', body: bytes(r.request().url().replace(/.*\/(20[\d-]+)\/(.*)$/, '$1.$2')) })));
  return asked;
}
const bar = (page: Page) => page.getByRole('group', { name: 'Chosen studies' });
const study = (page: Page, name: string) => page.getByRole('checkbox', { name: new RegExp(`^${name}`) });
const choose = async (page: Page, ...names: string[]) => { for (const n of names) { await page.getByLabel('Words').fill(n); await study(page, n).check(); } };
const condition = (page: Page) => page.getByLabel('Condition', { exact: true });

test('studies are filtered and chosen, and the bar says what they hold together', async ({ page }) => {
  const asked = await standIn(page);
  await page.goto('/#public/curated');
  await expect(page.getByText('reads the list of studies and the sample metadata from GitHub')).toBeVisible();
  await expect(page.getByText('AlphaA_2020 A made-up study of Genus & tumours')).toBeVisible(); // the title comes from Europe PMC
  await condition(page).selectOption('CRC');
  await expect(page.getByRole('heading', { name: '2 studies' })).toBeVisible();
  await page.getByRole('button', { name: 'Choose all 2' }).click();
  // 12 and 14 samples; one is known to be the same before the profiles are read
  await expect(bar(page)).toContainText('2 studies, 25 samples: 14 control, 10 CRC, 1 adenoma');
  await expect(bar(page)).toContainText('their profiles are compared as well');
  await bar(page).getByText('1 thing to know before you compare').click();
  await expect(bar(page)).toContainText('1 sample is in both AlphaA_2020 and Beta-BetaB_2021');

  const alpha = page.locator('main .result').filter({ has: study(page, 'AlphaA_2020') });
  await alpha.getByText('Publication, metadata and file').click();
  await expect(alpha.getByRole('link', { name: '10.1000/alpha' })).toHaveAttribute('href', 'https://doi.org/10.1000/alpha');
  await expect(alpha.getByRole('link', { name: 'Official file' })).toHaveAttribute('href', /^https:\/\/mghp\.osn\.xsede\.org\/.*\/2021-10-14\/AlphaA_2020\//);
  await expect(alpha).not.toContainText(/HLA|family|location/);

  await condition(page).selectOption('');
  await page.getByLabel('Body site').selectOption('');
  await choose(page, 'GammaC_2019_a');
  await expect(bar(page)).toContainText('GammaC_2019_a (only IBD)');
  await expect(bar(page)).toContainText('GammaC_2019_a (9 samples of 3 people)');
  for (const width of [1280, 390, 320]) { await page.setViewportSize({ width, height: 844 }); await expectNoSidewaysScroll(page, `the studies at ${width} px`); }

  // a study without samples of the body site does not count
  await page.getByLabel('Words').fill('');
  await page.getByLabel('Body site').selectOption('skin');
  await expect(bar(page)).toContainText('1 study, 4 samples');
  await page.getByLabel('Words').fill('nothing like this');
  await expect(page.getByText('No study fits.')).toBeVisible();
  // the titles were asked for by number, and no profile before a study is opened
  expect(asked.filter((u) => !/^https:\/\/(raw\.githubusercontent\.com\/waldronlab\/curatedMetagenomicData\/devel|www\.ebi\.ac\.uk\/europepmc\/webservices\/rest\/search\?query=SRC)/.test(u))).toEqual([]);
});

test('a set and the chosen studies open in another tab, and this tab stays as it is', async ({ page, context }) => {
  await standIn(context as unknown as Page); // the other tab asks as well
  await page.goto('/#public/curated');
  await expectBeside(page, page.getByRole('button', { name: 'Open Immunotherapy of melanoma' }), page.getByRole('button', { name: 'Open in another tab: Immunotherapy of melanoma' }));
  await choose(page, 'AlphaA_2020');
  const tab = bar(page).getByRole('button', { name: 'Open in another tab: AlphaA_2020' });
  await expectBeside(page, bar(page).getByRole('button', { name: 'Open this study' }), tab);
  const before = await openData(page).innerText();
  const [other] = await Promise.all([context.waitForEvent('page'), tab.click()]);
  await expect(other).toHaveURL(/#check$/);
  await expect(openData(other)).toContainText('AlphaA_2020');
  expect(await openData(page).innerText()).toBe(before);
});

test('a ready set opens with its comparison, and its studies stand on the Meta-analysis page', async ({ page }) => {
  const asked = await standIn(page);
  await page.goto('/#public/curated');
  await expect(page.getByRole('heading', { name: 'Colorectal cancer' })).toHaveCount(0); // its studies are not in this list
  await page.getByRole('button', { name: 'Open Immunotherapy of melanoma' }).click();
  await expect(page).toHaveURL(/#check$/);
  await expect(page.locator('main')).toContainText('All 24 samples, comparing yes with no');
  expect(asked.filter((u) => u.includes('/relay/')).map((u) => new URL(u).pathname).sort()).toEqual(['FrankelAE_2017', 'LeeKA_2022', 'WindTT_2020'].map((s) => `/relay/curated/2021-03-31/${s}.relative_abundance.rda`));
  await page.goto('/#meta');
  await expect(page.getByLabel('Study name')).toHaveCount(3);
});

test('studies that share samples are opened by keyboard, and a shared link opens them again', async ({ page }) => {
  await standIn(page);
  await page.goto('/#public/curated');
  await choose(page, 'AlphaA_2020');
  await page.getByLabel('Words').fill('Beta');
  await study(page, 'Beta-BetaB_2021').focus();
  await page.keyboard.press('Space');
  await bar(page).getByRole('button', { name: 'Open together' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toContainText('All 22 samples, comparing CRC with control'); // three more were the same by their profiles
  await expect(page.locator('.curated-files')).toHaveCount(0); // until the next page has loaded, the one before it stays in the document with its choice
  await page.goto('/#public/curated');
  await choose(page, 'GammaC_2019_a');
  await bar(page).getByRole('button', { name: 'Open this study' }).click();
  await question(page).getByRole('button', { name: 'Continue without saving' }).click(); // what came from a repository is not saved yet
  await expect(page.locator('main')).toContainText(/4 samples/);
  await page.getByRole('banner').getByRole('button', { name: 'Share' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('GammaC_2019_a from curatedMetagenomicData');
  await dialog.getByRole('button', { name: /link/i }).first().click();
  const link = await dialog.locator('input[readonly], textarea[readonly]').first().inputValue();
  await page.goto('about:blank');
  await page.goto(link.replace(/^https?:\/\/[^/]+/, ''));
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByText(/Opened from a shared link.*GammaC_2019_a from curatedMetagenomicData/)).toBeVisible();
});

test('opening can be cancelled, and the choice stays', async ({ page }) => {
  await standIn(page);
  await page.route('**/relay/curated/**', () => {}); // never answers
  await page.goto('/#public/curated');
  await choose(page, 'AlphaA_2020');
  await bar(page).getByRole('button', { name: 'Open this study' }).click();
  await page.locator('.loading-over').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.loading-over')).toHaveCount(0);
  await expect(page).toHaveURL(/#public\/curated$/);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(bar(page).getByRole('button', { name: 'Open this study' })).toBeEnabled();
});

test('more samples than the browser handles well cannot be opened', async ({ page }) => {
  await standIn(page);
  await page.goto('/#public/curated');
  await choose(page, 'LargeL_2022');
  await expect(bar(page)).toContainText('At most 3,000 samples can be opened at once');
  await expect(bar(page).getByRole('button', { name: 'Open this study' })).toBeDisabled();
});

// not the quiet tests: a refused request is an error in the console of every browser
plain('where the server passes nothing on, the official files are named and can be opened here', async ({ page }) => {
  await standIn(page, ['relay', 'titles']);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/#public/curated');
  await expect(page.getByText('Europe PMC did not answer, so some titles are missing.')).toBeVisible({ timeout: 10000 });
  await choose(page, 'AlphaA_2020', 'Beta-BetaB_2021');
  await bar(page).getByRole('button', { name: 'Open together' }).click();
  const say = bar(page).getByRole('alert');
  await expect(say).toContainText('could not be loaded. This server does not pass on files of curatedMetagenomicData.');
  await expect(say.getByRole('link')).toHaveCount(2);
  await expectNoSidewaysScroll(page, 'the message at 320 px');
  const input = say.locator('input[type=file]');
  await expect(input).toHaveAttribute('accept', '.rda');
  await input.setInputFiles([{ name: 'table.tsv', mimeType: 'text/plain', buffer: Buffer.from('a\tb') }]);
  await expect(say).toContainText('table.tsv was not opened');
  await input.setInputFiles([{ name: 'x.rda', mimeType: '', buffer: Buffer.from('<html>') }]);
  await expect(say).toContainText('inside it is not a file of curatedMetagenomicData');
  await input.setInputFiles([rda(ALPHA, 'download.rda'), rda(BETA)]);
  await expect(page.locator('main')).toContainText('All 22 samples, comparing CRC with control');
});

plain('a list that does not come can be asked for again, and files open without it', async ({ page }) => {
  const down = ['github'];
  await standIn(page, down);
  await page.goto('/#public/curated');
  await expect(page.getByRole('alert')).toContainText('The list of studies could not be loaded: GitHub does not have this file or record.');
  await page.locator('.curated-files input[type=file]').setInputFiles([rda(ALPHA)]);
  await expect(page).toHaveURL(/#check$/);
  await page.goto('/#public/curated');
  down.length = 0;
  const again = page.getByRole('button', { name: 'Try again' });
  if (await again.count()) await again.click();
  await expect(study(page, 'AlphaA_2020')).toBeVisible();
});

plain('a damaged file says so', async ({ page }) => {
  await standIn(page);
  await page.route('**/relay/curated/**', (r) => r.fulfill({ body: bytes(ALPHA).subarray(0, 2000) }));
  await page.goto('/#public/curated');
  await choose(page, 'AlphaA_2020');
  await bar(page).getByRole('button', { name: 'Open this study' }).click();
  await expect(bar(page).getByRole('alert')).toContainText('AlphaA_2020: The bzip2 file is damaged');
});

test('a study that gets the focus is not hidden behind the bar with the choice', async ({ page, browserName }) => {
  await standIn(page);
  await page.setViewportSize({ width: 1280, height: 560 });
  await page.goto('/#public/curated');
  await choose(page, 'AlphaA_2020');
  await page.getByLabel('Words').fill('');
  const last = page.getByRole('checkbox', { name: /_20\d\d/ }).last();
  await page.evaluate(() => scrollTo(0, 0));
  await page.getByLabel('Words').focus();
  for (let k = 0; k < 40 && !(await last.evaluate((e) => e === document.activeElement)); k++) {
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab'); // Safari: Tab stops at checkboxes only with Option
    const hidden = await bar(page).evaluate((b) => { const e = document.activeElement!, r = e.getBoundingClientRect(); return !b.contains(e) && !!b.parentElement!.contains(e) && r.top > b.getBoundingClientRect().top; });
    expect(hidden).toBe(false);
  }
  await expect(last).toBeFocused();
});
