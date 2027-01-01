// What keeps the pages short: explanations in popups, sections that fold, and tabs inside a page.
// And what guards them: every file is checked before it is read.
import { readFileSync } from 'node:fs';
import { viewOf } from '../src/app/navigation';
import { choose, expect, expectNoSidewaysScroll, slot, study, test, textFile } from './helpers';

test('an explanation opens on hover, on focus and on a tap, and stays in the window', async ({ browser, page }) => {
  await page.goto('/#drivers');
  const i = page.getByRole('button', { name: 'More about this' }).first(), text = page.getByRole('note').filter({ hasText: 'Falony' });
  await expect(i).toBeVisible();
  await expect(text).toBeHidden();
  await i.hover();
  await expect(text).toBeVisible();
  await text.hover(); // the pointer may move into the popup
  await page.waitForTimeout(300);
  await expect(text).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(text).toBeHidden();
  await page.keyboard.press('Tab');
  await i.focus();
  await expect(text).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(text).toBeHidden();
  await expect(i).toBeFocused();

  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const touch = await phone.newPage();
  await touch.goto(new URL('/#drivers', page.url()).href);
  await touch.getByRole('button', { name: 'More about this' }).first().tap();
  const popup = touch.getByRole('note').filter({ hasText: 'Falony' });
  await expect(popup).toBeInViewport({ ratio: 1 });
  await expectNoSidewaysScroll(touch, 'an open explanation');
  await touch.getByRole('heading', { level: 1 }).tap();
  await expect(popup).toBeHidden();
  await phone.close();
});

test('extra sections start folded, open from the list of sections, and stay as the user left them', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#drivers');
  const list = page.getByRole('list', { name: 'On this page' });
  const title = page.locator('.fold h2').getByRole('button', { name: 'Community association tests' });
  await expect(title).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByText('Is the overall composition associated')).toBeHidden();
  await list.getByRole('button', { name: 'Community association tests' }).click();
  await expect(page.getByText('Is the overall composition associated')).toBeInViewport();
  await page.goto('/#composition');
  await page.goto('/#drivers');
  await expect(page.getByText('Is the overall composition associated')).toBeVisible();
  await list.getByRole('button', { name: 'Collapse all' }).click();
  await expect(page.locator('.page .figure:visible')).toHaveCount(0);
  await list.getByRole('button', { name: 'Expand all' }).click();
  await expect(page.locator('.fold h2')).toHaveCount(0);
});

test('no section is hidden without a title to open it', async ({ page }) => {
  for (const tab of ['core', 'beta', 'drivers', 'heattree', 'power', 'code']) {
    await page.goto(`/#${tab}`);
    const closed = page.locator('[data-closed]:not([hidden] *)');
    await expect(closed.first()).toBeAttached();
    await expect(page.locator('[data-closed]:not([data-fold]):not([hidden] *)'), tab).toHaveCount(0);
    // counted together and again until they agree: sections of a page can arrive between two counts
    await expect.poll(async () => (await closed.count()) - (await closed.locator('.fold h2 button').count()), { message: tab }).toBe(0);
  }
});

test('the tabs inside a page work with the arrow keys and keep a finished result', async ({ page }) => {
  await page.goto('/#ml');
  const tab = (name: string) => page.getByRole('tab', { name });
  await tab('Two-group classifier').focus();
  await page.keyboard.press('ArrowRight');
  await expect(tab('Random forest')).toBeFocused();
  const forest = page.getByRole('heading', { name: /A random forest places/ });
  await expect(forest).toBeVisible({ timeout: 20000 });
  await tab('Log-ratio signature').click();
  await expect(forest).toBeHidden();
  await tab('Random forest').click();
  await expect(forest).toBeVisible();
});

test('a section that was chosen stays in view while the page above it grows, until the user scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#beta');
  const heading = page.getByRole('heading', { name: 'Sample clustering' }), grow = (px: number) => page.evaluate((h) => { const c = document.querySelector<HTMLElement>('.card')!; c.style.minHeight = `${c.offsetHeight + h}px`; }, px);
  await page.addStyleTag({ content: 'html { overflow-anchor: none }' }); // as in browsers that do not hold the place themselves
  await page.getByRole('button', { name: /^Pages and sections, now Diversity/ }).click();
  await page.getByRole('list', { name: 'On this page' }).getByRole('button', { name: 'Sample clustering' }).click();
  await expect(heading).toBeInViewport();
  await grow(1500);
  await expect(heading).toBeInViewport();
  await page.mouse.wheel(0, 10);
  await grow(1500);
  await expect(heading).not.toBeInViewport();
});

test('on a phone one menu holds the pages of the step and the sections of the page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#beta');
  const menu = page.getByRole('button', { name: /^Pages and sections, now Diversity/ });
  await menu.click();
  await page.getByRole('list', { name: 'On this page' }).getByRole('button', { name: 'Sample clustering' }).click();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('heading', { name: 'Sample clustering' })).toBeInViewport();
  await menu.click();
  await page.getByRole('navigation', { name: 'Pages of Explore' }).getByRole('button', { name: 'Composition' }).click();
  await expect(page).toHaveURL(/#composition$/);
  await expect(menu).toHaveCount(0);
});

test('a file of the wrong kind is refused with a message, wherever it is given', async ({ page }) => {
  const table = study().table, bytes = (name: string, b: number[]) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(b) });
  await page.goto('/#data');
  await choose(page, 'Abundance table', { ...table, name: 'table.docx' });
  await expect(slot(page, 'Abundance table')).toContainText(/end in \.docx are not accepted here/);
  await choose(page, 'Abundance table', bytes('table.tsv', [0x50, 0x4b, 3, 4, 20, 0]));
  await expect(slot(page, 'Abundance table')).toContainText(/ZIP archive/);
  await choose(page, 'Sample metadata', bytes('study.xlsx', [0x50, 0x4b, 3, 4, 20, 0]));
  await expect(slot(page, 'Sample metadata')).toContainText(/Spreadsheets/);
  await expect(page.getByRole('button', { name: 'Load data', exact: true })).toBeDisabled();
  await choose(page, 'Abundance table', table);
  await expect(slot(page, 'Abundance table')).not.toContainText(/not accepted|ZIP/);

  await page.getByRole('banner').locator('input[type=file]').setInputFiles(textFile('table.tsv', 'a\tb'));
  await expect(page.getByText(/Could not open the session table\.tsv: .*\.tsv are not accepted here/)).toBeVisible();

  // while a page loads, the one before it stays in the document, hidden: take the input of the page in view
  const input = page.locator('.page > :not([style*="none"]) input[type=file]').first();
  for (const tab of ['resistome', 'strains', 'integration'] as const) {
    await page.goto(`/#${tab}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(viewOf(tab).label);
    await input.setInputFiles(bytes('photo.png', [0x89, 0x50, 0x4e, 0x47]));
    await expect(page.locator('main').getByText(/photo\.png: .*\.png are not accepted here/), tab).toBeVisible();
  }
  await page.goto('/#mapping');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(viewOf('mapping').label);
  await input.setInputFiles(textFile('coverage.tsv', '<!doctype html><html>'));
  await expect(page.locator('main').getByText(/coverage\.tsv: .*web page/)).toBeVisible();
});

test('an ordination turns in 3D, shows hulls or fog, and exports as drawn', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/#beta');
  const fig = page.locator('.figure').first(), areas = fig.getByLabel('Group areas');
  await expect(fig.getByRole('img', { name: 'PCoA ordination' })).toBeVisible();
  await expect(fig.locator('.covers.hulls path')).toHaveCount(2);
  await areas.selectOption('fog');
  await expect(fig.locator('.covers.fog g')).toHaveCount(2);
  await areas.selectOption('none');
  await expect(fig.locator('.covers')).toHaveCount(0);
  await areas.selectOption('fog');
  await fig.getByRole('button', { name: '3D', exact: true }).click();
  const plot = fig.getByRole('group', { name: 'PCoA ordination in 3D' });
  await expect(plot).toContainText('PCo3');
  const axis = () => plot.locator('text').first().getAttribute('x'), start = await axis();
  const box = (await plot.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 20, { steps: 4 });
  await page.mouse.up();
  expect(await axis()).not.toBe(start);
  await fig.getByRole('button', { name: 'Reset view' }).click();
  await expect.poll(axis).toBe(start);
  await fig.getByRole('button', { name: 'Turn right' }).press('Enter');
  expect(await axis()).not.toBe(start);
  for (const format of ['SVG', 'PDF']) {
    await fig.getByRole('button', { name: /^Export/ }).click();
    const panel = page.locator('.export-panel');
    await panel.getByRole('button', { name: format, exact: true }).click();
    await panel.getByRole('button', { name: 'No, solid' }).click();
    const file = page.waitForEvent('download');
    await panel.getByRole('button', { name: 'Download', exact: true }).click();
    const text = readFileSync(await (await file).path(), 'latin1');
    expect(text.startsWith(format === 'PDF' ? '%PDF' : '<')).toBe(true);
    if (format === 'SVG') expect(text).toContain('PCo3');
    if (await panel.count()) await page.keyboard.press('Escape');
  }
});

test('a drag that turns a 3D map does not choose a sample, and a click does', async ({ page }) => {
  await page.goto('/#samples');
  const fig = page.locator('.figure', { hasText: 'Where the two samples lie' });
  await fig.getByRole('button', { name: '3D', exact: true }).click();
  const a = page.getByLabel(/Sample A/).first(), before = await a.inputValue();
  const dot = fig.getByRole('button', { name: /^Choose / }).nth(40), box = (await dot.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y, { steps: 5 });
  await page.mouse.up();
  await expect(a).toHaveValue(before);
  await dot.press('Enter');
  await expect(a).not.toHaveValue(before);
});

test('a network turns in 3D and goes back to its layout', async ({ page }) => {
  await page.goto('/#network');
  const net = page.locator('.netview').first(), node = net.locator('circle').first();
  await expect(node).toBeVisible();
  await net.getByRole('button', { name: '3D', exact: true }).click();
  await expect(net.getByRole('status')).toHaveCount(0);
  const at = await node.getAttribute('cx');
  await net.getByRole('button', { name: 'Turn left' }).click();
  await expect.poll(() => node.getAttribute('cx')).not.toBe(at);
  await net.getByRole('button', { name: '2D', exact: true }).click();
  await expect(net.getByRole('button', { name: 'Turn left' })).toHaveCount(0);
});

test('the logo moves over the page while a study loads, and the page before the app is not empty', async ({ page }) => {
  let go = () => {};
  const wait = new Promise<void>((r) => { go = r; });
  await page.route('https://raw.githubusercontent.com/**', async (r) => { await wait; await r.fallback(); });
  await page.goto('/#data/real');
  await page.getByRole('button', { name: /^Load/ }).first().click();
  const cover = page.locator('.loading-over');
  await expect(cover.getByRole('status')).toContainText(/Loading|Opening|Reading/);
  const place = () => cover.locator('.mark').evaluate((e) => e.getBoundingClientRect().x);
  const x = await place();
  await expect.poll(place).not.toBe(x);
  go();
  await expect(cover).toHaveCount(0);
  const html = await (await page.request.get('/')).text();
  expect(html).toContain('Opening MADAME');
});

test('values that are not read counts can be declared, and switch off the tests for counts', async ({ page }) => {
  await page.goto('/#data');
  const { table, metadata } = study();
  await choose(page, 'Abundance table', table);
  await choose(page, 'Sample metadata', metadata);
  const kind = page.getByLabel('What the values are');
  await expect(kind).toHaveValue('counts');
  await kind.selectOption('intensities');
  await page.getByRole('button', { name: 'Load data', exact: true }).click();
  await expect(page.locator('.loading-over')).toHaveCount(0);
  await page.goto('/#differential');
  await expect(page.getByText('2 of 2').filter({ visible: true }).first()).toBeVisible({ timeout: 20000 }); // counts would have four methods
});

test('little has to arrive before the app opens', async ({ request }) => {
  const page = await (await request.get('/')).text(), files = [...page.matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)].map((m) => m[1]);
  let bytes = 0;
  for (const f of files) {
    const r = await request.get('/' + f, { headers: { 'Accept-Encoding': 'br' } });
    expect(r.headers()['content-encoding']).toBe('br');
    bytes += Number(r.headers()['content-length']);
  }
  expect(bytes / 1024).toBeLessThan(170); // 130 to 150 kB today; what only one page needs belongs in that page's own file
});

test('controls side by side have one height and one line, and a folding arrow takes no column', async ({ browser }) => {
  for (const touch of [false, true]) {
    const context = await browser.newContext({ viewport: { width: touch ? 820 : 1366, height: 900 }, hasTouch: touch, isMobile: touch }), page = await context.newPage();
    for (const tab of ['beta', 'network', 'code', 'samples', 'types', 'taxon', 'sources', 'robustness', 'workflow', 'ml', 'power']) {
      await page.goto(`/#${tab}`);
      await expect(page.locator('main .card').first()).toBeVisible();
      await expect(page.locator('main .card[data-fold]').or(page.locator('main .card h2')).first()).toBeVisible();
      const off = await page.evaluate(() => {
        const box = (e: Element) => e.getBoundingClientRect(), seen = (e: Element) => box(e).height > 0 && !e.closest('.plot-actions');
        const rows = [...document.querySelectorAll('main :is(.fields, .row, .netview-tools, .figure-tools)')], bad: string[] = [];
        for (const row of rows) {
          const all = [...row.querySelectorAll(':scope > :is(.btn, .seg, select, .input), :scope > .field > :is(.seg, select, .input, input:not([type=checkbox]))')].filter(seen);
          for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) {
            const p = box(a), q = box(b), overlap = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
            if (overlap > 4 && !a.matches('.next') && (Math.abs(p.top - q.top) > 1 || Math.abs(p.bottom - q.bottom) > 1)) bad.push(`${a.outerHTML.slice(0, 70)} ${p.top},${p.bottom} | ${b.outerHTML.slice(0, 70)} ${q.top},${q.bottom}`);
          }
        }
        return bad;
      });
      expect.soft(off, `${tab}${touch ? ', touch' : ''}`).toEqual([]);
    }
    if (!touch) for (const tab of ['samples', 'metadata', 'check']) {
      await page.goto(`/#${tab}`);
      const two = page.locator('.card.grid2[data-fold=open], .card.split[data-fold=open]').first();
      await expect(two).toBeVisible();
      const shift = await two.evaluate((card) => card.querySelector(':scope > :not(.fold)')!.getBoundingClientRect().left - card.getBoundingClientRect().left);
      expect.soft(Math.abs(shift), `first column of ${tab}`).toBeLessThan(2);
    }
    await context.close();
  }
});

test('the buttons of a row of study cards stand on one line', async ({ page }) => {
  for (const [part, width] of [['real', 1366], ['real', 1180], ['real', 800], ['tutorial', 1366], ['tutorial', 800]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/#data/${part}`);
    const cards = page.locator('.study-cards > .result');
    await expect(cards.nth(3)).toBeVisible();
    const rows = await cards.evaluateAll((all) => {
      const by = new Map<number, number[][]>();
      for (const card of all) { const top = Math.round(card.getBoundingClientRect().top), at = [...card.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().top)); by.set(top, [...(by.get(top) ?? []), at]); }
      return [...by.values()];
    });
    expect(rows.some((r) => r.length > 1)).toBe(true);
    for (const row of rows) for (const at of row) expect.soft(at, `${part} at ${width}`).toEqual(row[0]);
  }
});

test('no page scrolls sideways on the smallest phone, also where the letters are wider', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/#home');
  await page.addStyleTag({ content: '* { letter-spacing: .035em !important }' }); // other systems replace Arial by a wider font
  for (const id of ['data', 'check', 'composition', 'differential', 'code', 'storms', 'api', 'network', 'help', 'about', 'licences']) {
    await page.goto(`/#${id}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('Opening the page…')).toHaveCount(0);
    if (id === 'code') await expect(page.getByText('https://doi.org').first()).toBeVisible();
    await expectNoSidewaysScroll(page, `#${id} with wider letters`);
  }
});

test('the names in the upper menu are never cut and never overlap', async ({ page }) => {
  await page.goto('/#differential');
  for (const width of [320, 360, 390, 600, 768, 861, 960, 1024, 1141, 1280, 1366, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    const names = await page.locator('.path-text b').evaluateAll((all) => all.map((b) => {
      const box = b.getBoundingClientRect(), button = b.closest('button')!.getBoundingClientRect();
      return { name: b.textContent!, cut: b.scrollWidth > b.clientWidth + 1 || box.left < button.left - 1 || box.right > button.right + 1 || button.right > innerWidth + 1, left: button.left, right: button.right };
    }));
    expect.soft(names.filter((n) => n.cut).map((n) => n.name), `cut at ${width}`).toEqual([]);
    for (const [i, n] of names.entries()) if (i) expect.soft(n.left, `${n.name} at ${width}`).toBeGreaterThanOrEqual(names[i - 1].right - 1);
  }
});
