// Every page of the menu opens on the example, on a desktop, on tablets and on phones, without console errors and without the
// page scrolling sideways. The specialist pages are also opened with the data they are made for.
import { WORKSPACE, parentOf, titleOf, type TabId } from '../src/app/navigation';
import { sessionEntry, sessionMenu, expect, expectNoSidewaysScroll, openSession, session, test, openStep, steps } from './helpers';

const SMALL = { width: 320, height: 640 }, PHONE = { width: 375, height: 812 }, TABLET = { width: 768, height: 1024 }, WIDE_TABLET = { width: 1024, height: 768 }, DESKTOP = { width: 1440, height: 900 };

for (const group of WORKSPACE) {
  test(`${group.label}: every page opens on a desktop, a tablet and a phone`, async ({ page }) => {
    // nothing here may depend on the services behind these relays
    await page.route('**/relay/**', (route) => route.fulfill({ json: { data: [] } }));
    await page.goto('/#home');
    for (const { id } of group.tabs) {
      await page.goto(`/#${id}`);
      for (const size of [DESKTOP, WIDE_TABLET, TABLET, PHONE, SMALL]) {
        await page.setViewportSize(size);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(titleOf(parentOf(id as TabId)));
        await expect(page.locator('.page > *').first()).toBeVisible();
        await expect(page.getByText('Opening the page…')).toHaveCount(0);
        await expect(page.getByText(/could not be shown|Something went wrong/i)).toHaveCount(0);
        await expectNoSidewaysScroll(page, `#${id} at ${size.width} px`);
      }
    }
  });
}

test('home, the topics and the settings fit a phone, and the path shows the five steps', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/#home');
  await expect(page.locator('ol.home-steps b')).toHaveText(['Load data', 'Check data', 'Explore', 'Compare groups', 'Report & export']);
  await expectNoSidewaysScroll(page, 'home');
  await page.locator('.home-steps button').nth(3).click();
  await expect(page).toHaveURL(/#differential$/);
  await expect(steps(page).locator('ol button')).toHaveCount(5);
  await expect(openStep(page)).toContainText('Compare groups');
  await page.getByRole('button', { name: 'Advanced analyses' }).click();
  await expect(page.getByRole('region', { name: 'Community ecology' })).toBeVisible();
  await expectNoSidewaysScroll(page, 'Advanced analyses');
  await page.keyboard.press('Escape');
  const settings = page.getByRole('button', { name: /^Settings 50 samples, IBD with Control/ });
  await settings.click();
  await expect(settings).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: /Change the groups$/ }).click();
  await expect(page.getByLabel('Reference group', { exact: true })).toBeVisible();
  await expectNoSidewaysScroll(page, 'the settings');
});

for (const part of [0, 1, 2]) {
  test(`tutorials open their page on a phone, part ${part + 1} of 3`, async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/#data/tutorial');
    const open = page.locator('.result').getByRole('button', { name: /^Load and open / });
    await expect(open.first()).toBeVisible();
    const n = await open.count();
    expect(n).toBeGreaterThan(5);
    for (let i = part; i < n; i += 3) {
      await page.goto('/#data/tutorial');
      const label = (await open.nth(i).innerText()).replace(/^Load and open /, '');
      await open.nth(i).click();
      await expect(page.locator('.page-head, .help').first()).toBeVisible();
      await expect(page.locator('.page > *').first()).toBeVisible();
      await expect(page.getByText('Opening the page…')).toHaveCount(0);
      await expect(page.locator('.page-head, .view-tabs').first()).toContainText(label);
      await expectNoSidewaysScroll(page, `${label} with its tutorial`);
    }
  });
}

test('help has one title and opens at the topic in the address', async ({ page }) => {
  await page.goto('/#help/check');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(['Check data']);
  await expect(page.locator('#help-check')).toBeInViewport();
  await expect(page.locator('.help-topic')).toHaveCount(1); // one topic at a time
  await page.goto('/#help');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(['Help']);
});

test('the first page answers three questions with the open data, and names what the session buttons do', async ({ page }) => {
  await page.goto('/#home');
  await sessionMenu(page).click();
  await expect(page.getByRole('menuitem', { name: /^Open session/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^Save session/ })).toBeVisible();
  await page.keyboard.press('Escape');
  const picture = page.locator('.crowd'), said = picture.locator('.crowd-say p[aria-live]'), ask = (q: string) => picture.getByRole('button', { name: q });
  await expect(ask('Who is there?')).toHaveAttribute('aria-pressed', 'true');
  await expect(said).toContainText('Each column is one of 50 samples');
  await ask('Which samples are alike?').click();
  await expect(said).toContainText('Each colony is one of 50 samples, ringed');
  await ask('What differs?').click();
  await expect(picture.locator('.crowd-names li')).toHaveCount(10);
  await expect(picture.locator('.crowd-names li').first()).toContainText('Escherichia-Shigella');
  await picture.getByRole('button', { name: 'Test the differences' }).click();
  await expect(page).toHaveURL(/#differential$/);
  // a study with more samples than are drawn: the means are those of all samples, and the smallest group stays
  const n = 300, small = (j: number) => j >= n - 2, a = (j: number) => (small(j) ? 50 : j % 2 ? 10 : 30);
  const samples = Array.from({ length: n }, (_, j) => `S${j}`);
  await openSession(page, session('home', { samples, group: samples.map((_, j) => (small(j) ? 'Case' : 'Control')), taxa: ['A', 'B'], counts: [samples.map((_, j) => a(j)), samples.map((_, j) => 100 - a(j))] }));
  await expect(said).toContainText('one of 120 samples picked from all 300');
  await ask('What differs?').click();
  await expect(picture.locator('.crowd-names li').first()).toContainText(/20\.0%\s*A\s*50\.0%/);
  // one sample without metadata: the questions that cannot be answered say what they need
  await openSession(page, session('home', { samples: ['S1'], group: [], taxa: ['A', 'B'], counts: [[30], [70]] }));
  await expect(ask('Which samples are alike?')).toBeDisabled();
  await expect(ask('What differs?')).toBeDisabled();
});

test('the Session menu works at every width', async ({ page }) => {
  for (const [width, height] of [[1440, 900], [820, 1100], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/#differential');
    const menu = sessionMenu(page), save = page.getByRole('menuitem', { name: /^Save session/ });
    await expect(save).toBeHidden();
    await menu.click();
    await expect(save).toBeFocused();
    const panel = (await page.locator('.session-panel').boundingBox())!;
    expect(panel.x).toBeGreaterThanOrEqual(0);
    expect(panel.x + panel.width).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
    await expect(save).toBeHidden();
    await menu.click();
    const download = page.waitForEvent('download');
    await save.click();
    expect((await download).suggestedFilename()).toMatch(/\.madame\.json$/);
    await menu.click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('menuitem', { name: /^Open session/ }).click();
    await chooser;
  }
  // the open menu keeps its button in view while the page scrolls, and stays in the window when that gets another width
  const menu = sessionMenu(page), panel = page.locator('.session-panel');
  await page.setViewportSize({ width: 820, height: 1100 });
  await menu.click();
  await page.evaluate(() => window.scrollTo(0, 600));
  await expect(menu).toBeInViewport();
  await page.setViewportSize({ width: 1180, height: 820 });
  const wide = (await panel.boundingBox())!;
  expect(wide.x).toBeGreaterThanOrEqual(0);
  expect(wide.x + wide.width).toBeLessThanOrEqual(1180);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  // choosing the page that is already open closes the other menu too
  await page.goto('/#sources');
  const more = page.getByRole('button', { name: 'Advanced analyses' });
  await more.click();
  await page.locator('.more-panel [aria-current=page]').click();
  await expect(page.locator('.more-panel')).toHaveCount(0);
});

test('About, beside Help on every page, gives the time of the last update and how to cite', async ({ page, context, browserName }) => {
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']); // the others have no such permission to give
  await page.goto('/#network');
  const about = page.getByRole('banner').getByRole('button', { name: 'About', exact: true });
  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(about).toBeInViewport({ ratio: 1 });
    await expectNoSidewaysScroll(page, `the header at ${width} px`);
  }
  await page.goto('/');
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'About MADAME' })).toBeVisible();
  await about.click();
  await expect(page).toHaveURL(/#about$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('About MADAME');
  await expect(page.locator('main time')).toHaveText(/^\d{1,2} [A-Z][a-z]+ 20\d\d, \d\d:\d\d UTC$/);
  await expect(page.locator('main')).toContainText('Submitted for publication');
  // the page, the file beside it and the server name the same release
  const release = await (await page.request.get('/release.json')).json(), health = await (await page.request.get('/api/v1/health')).json();
  expect(release.revision).toMatch(/^[0-9a-f]{12}(-modified)?$/);
  expect(health).toMatchObject({ version: release.version, revision: release.revision });
  await expect(page.locator('main dd', { hasText: 'commit' })).toContainText(`${release.version}, commit ${release.revision.slice(0, 7)}`);
  await page.getByRole('button', { name: 'Copy the citation' }).click();
  await expect(page.getByText('Copied', { exact: true })).toBeVisible();
  if (browserName === 'chromium') expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Pavlopoulos lab\. MADAME: .*Submitted for publication\. Version \d+\.\d+\.\d+\. https/);
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  await expect(page).toHaveURL(/#help/);
});
