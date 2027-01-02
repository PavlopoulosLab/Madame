// WCAG 2.2, level AA: text outside the figures has a contrast of 4.5:1 with what lies behind it (3:1 for large text), on every page in both themes.
import { test, expect } from './helpers';
import { TABS } from '../src/app/navigation';

/** Text of the page below the limit, as "ratio | text | classes". Runs in the browser. */
function weak(): string[] {
  type C = [number, number, number, number];
  const rgba = (s: string): C => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!; c.fillStyle = s; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const seen = new Map<string, C>(), colour = (s: string) => seen.get(s) ?? (seen.set(s, rgba(s)), seen.get(s)!);
  const over = (a: C, b: C): C => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1) as C;
  const light = (c: C) => { const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const out = new Set<string>(), walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement!, text = n.textContent!.trim();
    if (!/[\p{L}\p{N}]/u.test(text) || el.closest('svg, canvas, script, style, [aria-hidden="true"], :disabled, [aria-disabled="true"]') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const css = getComputedStyle(el), size = parseFloat(css.fontSize), box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) continue;
    const layers: C[] = []; let alpha = 1, picture = false;
    for (let e: Element | null = el; e; e = e.parentElement) {
      const s = getComputedStyle(e); alpha *= Number(s.opacity);
      if (!layers.length || layers[layers.length - 1][3] < 1) { if (s.backgroundImage !== 'none' && !s.backgroundAttachment.includes('local')) picture = true; /* the shadows of a scrolling table lie at its edges */ layers.push(colour(s.backgroundColor)); }
    }
    if (picture) { out.add(`no single background | ${text.slice(0, 50)}`); continue; }
    const back = layers.reverse().reduce((b, l) => over(l, b), [255, 255, 255, 1] as C), ink = colour(css.color), front = over([ink[0], ink[1], ink[2], ink[3] * alpha], back);
    const [a, b] = [light(front), light(back)].sort((x, y) => y - x), ratio = (a + 0.05) / (b + 0.05);
    if (ratio < (size >= 24 || (size >= 18.66 && Number(css.fontWeight) >= 700) ? 3 : 4.5)) out.add(`${ratio.toFixed(2)} | ${text.slice(0, 50)} | ${el.tagName.toLowerCase()}.${String(el.className)}`);
  }
  return [...out];
}

for (const theme of ['light', 'dark']) for (const part of [0, 1, 2]) test(`text can be read on every page, ${theme} theme, part ${part + 1}`, async ({ page }) => {
  test.setTimeout(90000);
  await page.addInitScript((t) => localStorage.setItem('madame-theme-choice', t), theme);
  await page.goto('/#composition');
  const found: string[] = [];
  for (const { id } of TABS.filter((_, i) => i % 3 === part)) {
    await page.evaluate((h) => { location.hash = h; }, `#${id}`);
    await expect(page.locator('#main h1').first()).toBeVisible();
    await expect(page.getByText('Opening the page…')).toHaveCount(0, { timeout: 20000 });
    await expect(page.locator('#main [aria-busy="true"]')).toHaveCount(0, { timeout: 20000 });
    await page.waitForTimeout(250); // the change of colours when a page opens is over
    for (const f of await page.evaluate(weak)) found.push(`${id}: ${f}`);
  }
  expect(found).toEqual([]);
});

for (const theme of ['light', 'dark']) test(`text can be read in a help topic, its details and the search, ${theme} theme`, async ({ page }) => {
  await page.addInitScript((t) => localStorage.setItem('madame-theme-choice', t), theme);
  const found: string[] = [];
  for (const id of ['differential', 'format-table', 'references', 'search']) {
    await page.goto(`/#help/${id === 'search' ? 'start' : id}`);
    await expect(page.locator('.help-topic')).toBeVisible();
    if (id === 'search') { await page.getByRole('searchbox', { name: 'Search help' }).fill('group'); await expect(page.locator('.help-results mark').first()).toBeVisible(); }
    await page.evaluate(() => document.querySelectorAll('#main details').forEach((d) => { (d as HTMLDetailsElement).open = true; }));
    await page.waitForTimeout(250);
    for (const f of await page.evaluate(weak)) found.push(`${id}: ${f}`);
  }
  expect(found).toEqual([]);
});
