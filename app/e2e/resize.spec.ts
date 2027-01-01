// A page that changes its layout inside a resize observer can go round in circles; the browser then stops it and reports
// "ResizeObserver loop completed with undelivered notifications". That report is an error event of the window.
import type { Page } from '@playwright/test';
import { expect, test } from './helpers';

const PAGES = ['home', 'composition', 'beta', 'diversity', 'differential', 'heattree', 'network'], WIDTHS = [320, 360, 390, 768, 1024, 1440];

/** Keeps every error event of the window, also those that the console does not show. */
const listen = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { errorEvents: string[] };
  w.errorEvents = [];
  window.addEventListener('error', (e) => w.errorEvents.push(e.message));
});
const noErrors = async (page: Page, where: string) =>
  expect.soft(await page.evaluate(() => { const w = window as unknown as { errorEvents: string[] }; return w.errorEvents.splice(0); }), `error events, ${where}`).toEqual([]);
/** Two frames: observers have run, and what they put off is drawn. */
const drawn = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

async function open(page: Page, id: string) {
  await page.goto(`/?open=${id}#${id}`); // the query makes it a new load, not a move inside the app
  await expect(page.locator(id === 'home' ? '.crowd canvas' : '.figure-body svg').first()).toBeVisible({ timeout: 20000 });
  await expect(page.getByText('Opening the page…')).toHaveCount(0);
  await drawn(page);
}

for (const width of WIDTHS) for (const id of PAGES) {
  test(`#${id} at ${width} px keeps a steady layout`, async ({ page }) => {
    await listen(page);
    await page.setViewportSize({ width, height: 800 });
    await open(page, id);
    await noErrors(page, 'while the page loads');

    for (const by of [60, 24, 8, 1, -1, -8, -20, 0]) { await page.setViewportSize({ width: width + by, height: 800 }); await drawn(page); }
    await noErrors(page, 'while the window changes');

    const settings = page.getByRole('button', { name: /^Settings \d+ samples/ });
    if (await settings.count()) {
      for (let i = 0; i < 2; i++) { await settings.click(); await drawn(page); }
      await noErrors(page, 'while the settings open and close');
    }
    const figure = page.locator('.figure').filter({ has: page.locator('.figure-body svg') }).first();
    if (!(await figure.count())) return;
    await figure.getByRole('button', { name: /Style/ }).click();
    const legend = figure.locator('.export-panel select').filter({ has: page.locator('option[value=hidden]') });
    for (const place of ['hidden', 'top', 'bottom']) { await legend.selectOption(place); await drawn(page); }
    await page.keyboard.press('Escape');
    await noErrors(page, 'while the legend changes');

    await figure.getByRole('button', { name: 'Full screen' }).click();
    await expect(figure).toHaveClass(/fig-max/);
    await drawn(page);
    await page.setViewportSize({ width: 800, height: Math.max(360, Math.min(width, 800)) }); // as when a phone is turned
    await drawn(page);
    await page.keyboard.press('Escape');
    await expect(figure).not.toHaveClass(/fig-max/);
    await drawn(page);
    await noErrors(page, 'while the figure fills the screen');
  });
}

test('what sticks stays right below the header at every width', async ({ page }) => {
  const gap = (what: string) => page.evaluate((what) => Math.round(document.querySelector(what)!.getBoundingClientRect().top - document.querySelector('.topbar')!.getBoundingClientRect().bottom), what);
  const header = () => page.evaluate(() => [document.documentElement.style.getPropertyValue('--hdr'), `${document.querySelector<HTMLElement>('.topbar')!.offsetHeight}px`]);
  await page.goto('/#home');
  await expect(page.locator('.crowd canvas')).toBeVisible();
  for (const [id, what, space, widths] of [['composition', '.rail', 0, [1440, 1024, 1200]], ['help', '.help-toc', 0, [390, 768, 320]], ['help', '.help-toc', 16, [1440, 1100]]] as const) {
    await page.goto(`/#${id}`);
    await expect(page.locator(what)).toBeVisible();
    await expect(page.getByText('Opening the page…')).toHaveCount(0); // a page this short does not scroll far enough
    for (const width of widths) {
      await page.setViewportSize({ width, height: 700 });
      await drawn(page);
      await page.evaluate(() => window.scrollTo(0, 600));
      await drawn(page);
      const [published, real] = await header();
      expect(published, `height of the header at ${width} px`).toBe(real);
      expect(Math.abs(await gap(what) - space), `space between the header and ${what} at ${width} px, beside the ${space} px of the design`).toBeLessThanOrEqual(1); // the height is published in whole pixels
    }
  }
});

test('a wide chart says that it scrolls, not in full screen, and appears at its final size', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto('/#home');
  await expect(page.locator('.crowd canvas')).toBeVisible();
  await page.evaluate(() => { // the size of the first chart in every frame that is painted
    const w = window as unknown as { sizes: string[] }, after = new MessageChannel();
    w.sizes = [];
    after.port1.onmessage = () => {
      const r = document.querySelector('.figure-body svg')?.getBoundingClientRect(), size = r && `${Math.round(r.width)} x ${Math.round(r.height)}`;
      if (size && size !== w.sizes.at(-1)) w.sizes.push(size);
    };
    const frame = () => { after.port2.postMessage(0); requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
    location.hash = 'composition';
  });
  const figure = page.locator('.figure').filter({ has: page.locator('.figure-body svg') }).first(), hint = figure.locator('.fig-hint'), body = figure.locator('.figure-body');
  await expect(hint).toBeVisible();
  for (let i = 0; i < 5; i++) await drawn(page);
  expect(await page.evaluate(() => (window as unknown as { sizes: string[] }).sizes), 'sizes of the chart on screen').toHaveLength(1);

  const cut = () => body.evaluate((el) => el.scrollWidth > el.clientWidth + 8);
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(hint).toHaveCount(width < 1440 ? 1 : 0);
    expect(await cut(), `the chart is wider than its frame at ${width} px`).toBe(width < 1440);
  }
  await page.setViewportSize({ width: 390, height: 800 });
  await figure.getByRole('button', { name: 'Full screen' }).click();
  await expect(figure).toHaveClass(/fig-max/);
  await expect(hint).toHaveCount(0);
  expect(await cut()).toBe(false);
  await page.keyboard.press('Escape');
  await expect(hint).toBeVisible();
});
