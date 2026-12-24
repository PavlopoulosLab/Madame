// Every page of the menu opens on the example, on a desktop and on a phone, without console errors and without the
// page scrolling sideways. The specialist pages are also opened with the data they are made for.
import { WORKSPACE, parentOf, viewOf, type TabId } from '../src/app/navigation';
import { expect, expectNoSidewaysScroll, test, openStep, steps } from './helpers';

const PHONE = { width: 375, height: 812 }, DESKTOP = { width: 1440, height: 900 };

for (const group of WORKSPACE) {
  test(`${group.label}: every page opens on a desktop and a phone`, async ({ page }) => {
    // nothing here may depend on the services behind these relays
    await page.route('**/proxy/**', (route) => route.fulfill({ json: { data: [] } }));
    await page.goto('/#home');
    for (const { id } of group.tabs) {
      await page.goto(`/#${id}`);
      for (const size of [DESKTOP, PHONE]) {
        await page.setViewportSize(size);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(viewOf(parentOf(id as TabId)).label);
        await expect(page.locator('.page > *').first()).toBeVisible();
        await expect(page.getByText('Loading analysis…')).toHaveCount(0);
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
  await page.getByRole('button', { name: 'More analyses' }).click();
  await expect(page.getByRole('region', { name: 'Networks & sources' })).toBeVisible();
  await expectNoSidewaysScroll(page, 'More analyses');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Change the groups$/ }).click();
  await expect(page.getByLabel('Reference group', { exact: true })).toBeVisible();
  await expectNoSidewaysScroll(page, 'the settings');
});

for (const part of [0, 1, 2]) {
  test(`tutorials open their page on a phone, part ${part + 1} of 3`, async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/#data/tutorial');
    const open = page.locator('.result').getByRole('button');
    await expect(open.first()).toBeVisible();
    const n = await open.count();
    expect(n).toBeGreaterThan(5);
    for (let i = part; i < n; i += 3) {
      await page.goto('/#data/tutorial');
      const label = (await open.nth(i).innerText()).replace('Load and open ', '');
      await open.nth(i).click();
      await expect(page.locator('.page-head, .help').first()).toBeVisible();
      await expect(page.locator('.page > *').first()).toBeVisible();
      await expect(page.getByText('Loading analysis…')).toHaveCount(0);
      await expect(page.locator('.page-head, .view-tabs').first()).toContainText(label);
      await expectNoSidewaysScroll(page, `${label} with its tutorial`);
    }
  });
}

test('help has one title and opens at the topic in the address', async ({ page }) => {
  await page.goto('/#help/check');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(['Help']);
  await expect(page.locator('#help-check')).toBeInViewport();
});
