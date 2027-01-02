import { readFileSync } from 'node:fs';
import { expect, test } from './helpers';

const sign = 'Show the expected file format';

test('the genome page shows an example of every file it reads, and the example can be loaded', async ({ page }) => {
  await page.goto('/#mags');
  const button = page.getByRole('button', { name: 'View required format' });
  await button.press('Enter'); // by key: Safari gives no focus to a button that is clicked, so none could come back
  const tip = page.getByRole('dialog', { name: 'Required format' });
  await expect(tip.getByRole('columnheader', { name: 'Completeness', exact: true })).toBeVisible();
  for (const tool of ['GTDB-Tk', 'dRep', 'DRAM', 'CoPTR']) { await tip.getByRole('button', { name: tool }).click(); await expect(tip.locator('table')).toBeVisible(); }
  await expect(tip.getByText('coptr_growth.csv')).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), tip.getByRole('button', { name: 'Download this example' }).click()]);
  expect(readFileSync(await file.path(), 'utf8')).toContain('log2(PTR)');
  const box = (await tip.boundingBox())!, view = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(view.width); expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(view.height);
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
  await expect(button).toBeFocused();
});

test('the sign does not open the file dialog, and every page with files has one', async ({ page }) => {
  let dialogs = 0;
  page.on('filechooser', () => { dialogs++; });
  for (const tab of ['data', 'mapping']) {
    await page.goto(`/#${tab}`);
    const first = page.getByRole('button', { name: sign }).first();
    await first.click();
    await expect(page.locator('.hint-pop:visible .fp-title')).toBeVisible();
    await page.locator('.hint-pop:visible .fp-title').click();
    await page.keyboard.press('Escape');
  }
  for (const tab of ['functions', 'resistome', 'strains', 'integration', 'mags', 'virome', 'longitudinal', 'meta']) {
    await page.goto(`/#${tab}`);
    await page.getByRole('button', { name: 'View required format' }).click();
    await expect(page.getByRole('dialog', { name: 'Required format' }).locator('.fp-title').first()).toBeVisible();
    await page.keyboard.press('Escape');
  }
  expect(dialogs).toBe(0);
});

test('the buttons of the data check stand in one column, in the middle of their rows', async ({ page }) => {
  await page.goto('/#qc');
  await page.getByRole('button', { name: 'Try an example' }).first().click();
  await expect(page.locator('.data-badge')).toContainText(/biomass/i);
  await page.goto('/#check');
  await page.getByRole('button', { name: 'Show all checks' }).click();
  const lists = page.locator('.findings .check-list:has(.btn)');
  await expect(lists.last()).toBeVisible();
  const rows = await lists.locator('li:has(.btn)').evaluateAll((all) => all.map((li) => { const b = li.querySelector('.btn')!.getBoundingClientRect(), r = li.getBoundingClientRect(); return { left: b.left, right: b.right, off: Math.abs((b.top + b.bottom) / 2 - (r.top + r.bottom) / 2) }; }));
  expect(rows.length).toBeGreaterThan(1);
  for (const r of rows) { expect(Math.abs(r.left - rows[0].left)).toBeLessThan(1); expect(Math.abs(r.right - rows[0].right)).toBeLessThan(1); expect(r.off).toBeLessThan(1.5); }
});
