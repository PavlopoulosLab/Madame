// Help: a start page, one topic at a time, a menu of folding categories (a sheet on phones), the search, and the addresses of before.
import { expect, expectNoSidewaysScroll, test } from './helpers';
import { CATEGORIES, TASKS, TOPICS, topicsOf } from '../src/features/help/helpTree';
import { titleOf } from '../src/app/navigation';

const h1 = (page: import('@playwright/test').Page) => page.locator('#main h1');

test('the start page leads to the usual tasks, and Back returns to it', async ({ page }) => {
  await page.goto('/#help');
  await expect(h1(page)).toHaveText(['Help']);
  await expect(page.locator('.help-topic')).toHaveCount(0);
  await expect(page.locator('.help-cat')).toHaveCount(CATEGORIES.length);
  await expect(page.locator('.help-cat[aria-expanded=true]')).toHaveCount(0);
  for (const t of TASKS) {
    await page.getByRole('link', { name: t.want, exact: true }).click();
    await expect(h1(page)).toHaveText([TOPICS.find((x) => x.id === t.id)!.title]);
    await expect(h1(page)).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`#help/${t.id}$`));
    await page.goBack();
    await expect(h1(page)).toHaveText(['Help']);
  }
});

test('one category is open at a time, and the menu needs no scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const c of CATEGORIES) {
    const t = topicsOf(c)[0];
    await page.goto(`/#help/${t.id}`);
    const menu = page.locator('.help-toc'), open = menu.locator('.help-cat[aria-expanded=true]');
    await expect(open).toHaveText(c.label);
    await expect(menu.locator('[aria-current=page]')).toHaveText(t.menu);
    await expect(menu.locator('.help-topics a')).toHaveText(topicsOf(c).map((x) => x.menu));
    expect(await menu.evaluate((e) => [e.scrollHeight - e.clientHeight, e.getBoundingClientRect().bottom <= innerHeight]), c.label).toEqual([0, true]);
  }
  const menu = page.locator('.help-toc');
  await menu.getByRole('button', { name: 'Getting started' }).click(); // another category opens and closes the first; the topic stays
  await expect(menu.locator('.help-cat[aria-expanded=true]')).toHaveText('Getting started');
  await expect(h1(page)).toHaveText([topicsOf(CATEGORIES[CATEGORIES.length - 1])[0].title]);
  await menu.getByRole('button', { name: 'Getting started' }).click();
  await expect(menu.locator('.help-cat[aria-expanded=true]')).toHaveCount(0);
});

test('the menu works with the keyboard', async ({ page, browserName }) => {
  await page.goto('/#help/start');
  const menu = page.locator('.help-toc'), files = menu.getByRole('button', { name: 'Your files' });
  await files.focus();
  await page.keyboard.press('Enter');
  await expect(files).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab'); // Safari: Tab stops at links only with Option
  await expect(menu.getByRole('link', { name: 'Which files do I need?' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(h1(page)).toHaveText(['Which files do I need?']);
  await expect(h1(page)).toBeFocused();
});

test('previous and next lead through a category, and the button opens the page', async ({ page }) => {
  const list = topicsOf(CATEGORIES.find((c) => c.id === 'explore')!);
  await page.goto(`/#help/${list[0].id}`);
  await expect(page.locator('.help-next a[rel=prev]')).toHaveCount(0);
  for (const t of list.slice(1)) { await page.locator('.help-next a[rel=next]').click(); await expect(h1(page)).toHaveText([t.title]); }
  await expect(page.locator('.help-next a[rel=next]')).toHaveCount(0);
  const last = list[list.length - 1];
  await page.getByRole('button', { name: `Open ${titleOf(last.page!)}` }).click();
  await expect(page).toHaveURL(new RegExp(`#${last.page}$`));
});

test('the Help button opens the topic of the page, and addresses of before still open', async ({ page }) => {
  await page.goto('/#beta');
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  await expect(h1(page)).toHaveText(['Beta diversity']);
  for (const [id, title] of [['filters', 'Settings and filters'], ['format-biom', 'QIIME 2 and BIOM'], ['patterns', 'Networks']]) {
    await page.goto(`/#help/${id}`);
    await expect(h1(page)).toHaveText([title]);
  }
  await page.goto('/#help/no-such-topic');
  await expect(h1(page)).toHaveText(['Help']);
  await expect(page.getByText('There is no help topic with this address')).toBeVisible();
});

test('the search shows the best topic first, opens it with Enter and clears with Escape', async ({ page }) => {
  await page.goto('/#help');
  const field = page.getByRole('searchbox', { name: 'Search help' }), results = page.getByRole('region', { name: 'Search results' });
  await field.fill('p value');
  await expect(results.locator('li').first()).toContainText('Glossary');
  await expect(results.locator('li').first().locator('mark').first()).toHaveText('p');
  await field.press('Escape');
  await expect(field).toHaveValue('');
  await expect(results).toHaveCount(0);
  await field.fill('xyzzy');
  await expect(results.getByRole('status')).toContainText('Nothing matches “xyzzy”');
  await field.press('Enter');
  await expect(page).toHaveURL(/#help$/);
  await field.fill('My upload says the sample names do not match, what now?'); // a whole question
  await expect(results.locator('li').first()).toContainText('Sample metadata');
  await field.fill('unifrac xyzzy');
  await expect(results.getByRole('status')).toHaveText('No topic has all of these words. These come closest.');
  await expect(results.getByRole('link', { name: /^Beta diversity/ })).toBeVisible();
  await field.fill('What does AUROC 0.7 mean?');
  await expect(results.locator('li').first()).toContainText('Prediction');
  await field.fill('silhouette'); // stands in the folded part, which opens
  await field.press('Enter');
  await expect(h1(page)).toHaveText(['Longitudinal analysis']);
  await expect(page.locator('.help-more')).toHaveAttribute('open', '');
  await page.getByRole('searchbox', { name: 'Search help' }).fill('csv'); // beside an open topic
  await results.getByRole('link').first().click();
  await expect(h1(page)).toHaveText(['Abundance table']);
  await expect(results).toHaveCount(0);
});

test('Find in the header lists help topics after the pages', async ({ page }) => {
  await page.goto('/#composition');
  await page.getByRole('button', { name: 'Find', exact: true }).click();
  await page.getByRole('textbox', { name: 'Find' }).fill('glossary');
  await page.getByRole('dialog', { name: 'Find' }).getByRole('button', { name: /^Glossary.*Help$/ }).click();
  await expect(page).toHaveURL(/#help\/glossary$/);
  await expect(h1(page)).toHaveText(['Glossary']);
});

test('on a phone the topics open as a sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#help/differential');
  await expect(page.locator('.help-toc')).toBeHidden();
  const button = page.getByRole('button', { name: 'Topics' }), sheet = page.getByRole('dialog', { name: 'Help topics' });
  await button.press('Enter'); // by key: Safari gives no focus to a button that is clicked, so none could come back
  await expect(sheet.locator('[aria-current=page]')).toHaveText('Differential abundance');
  for (const box of await sheet.locator('.help-cat, .help-topics a, input').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().height))) expect(box).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(button).toBeFocused();
  await button.click();
  await sheet.getByRole('button', { name: '3 Explore' }).click();
  await sheet.getByRole('link', { name: 'Composition', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(h1(page)).toHaveText(['Composition']);
  await button.click();
  await sheet.getByRole('searchbox').fill('unifrac');
  await sheet.getByRole('link').first().click();
  await expect(sheet).toHaveCount(0);
  await expect(h1(page)).toHaveText(['Phylogenetic tree']);
});

test('no topic scrolls sideways, from the smallest phone to a wide screen', async ({ page, browserName }) => {
  test.setTimeout(120000);
  await page.goto('/#help');
  for (const width of [320, 390, 720, 768, 1000, 1001, 1440]) { // 720 is 1440 at 200% zoom
    await page.setViewportSize({ width, height: 800 });
    for (const id of ['', ...TOPICS.map((t) => t.id)]) {
      if (browserName === 'webkit') await page.waitForTimeout(50); // Safari refuses more than 200 addresses in 10 seconds
      await page.evaluate((h) => { location.hash = h; }, id ? `help/${id}` : 'help');
      await expect(page.locator(id ? `#help-${id}` : '.help-start')).toBeVisible();
      await page.evaluate(() => document.querySelectorAll('#main details').forEach((d) => { (d as HTMLDetailsElement).open = true; }));
      await expectNoSidewaysScroll(page, `${id || 'start'} at ${width}`);
    }
  }
});
