// Everything on the main path works without a mouse, and the focus is never lost.
import { expect, next, openSession, session, study, test } from './helpers';

test('skip link, next step and menu keep the focus in the page', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#check');
  const main = page.getByRole('main');
  await expect(main).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(main).toBeFocused();
  await next(page, 'Explore').press('Enter');
  await expect(page).toHaveURL(/#composition$/);
  await expect(main).toBeFocused();
  // More analyses opens under its button, takes the focus, and gives it back on Escape
  const more = page.getByRole('button', { name: 'More analyses' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.press('Enter');
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('region', { name: 'Networks & sources' }).getByRole('button', { name: /^Networks/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await expect(more).toBeFocused();
  // a yellow phrase opens Settings at its part, and Escape returns to it
  const groups = page.getByRole('button', { name: /Change the groups$/ });
  await groups.press('Enter');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings).toBeFocused();
  await expect(settings.getByRole('heading', { name: 'What to compare' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect(groups).toBeFocused();
  const menu = page.getByRole('navigation', { name: 'Steps' });
  await expect(menu.getByRole('button', { name: /^Step 3: Explore/ })).toHaveAttribute('aria-current', 'step');
  await menu.getByRole('button', { name: /^Step 4: Compare groups/ }).press('Enter');
  await expect(page).toHaveURL(/#differential$/);
  await expect(main).toBeFocused();
});

test('Ctrl+K opens the first match, and Enter on a file card opens the file dialog', async ({ page }) => {
  await page.goto('/#data');
  const chooser = page.waitForEvent('filechooser');
  await page.locator('.drop input[type=file]').first().press('Enter');
  await chooser;
  await page.keyboard.press('Control+k');
  await page.keyboard.type('network');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#network$/);
});

test('cancelling and running the comparison keeps the focus, which then moves to the answer', async ({ page }) => {
  await page.goto('/#data');
  // large enough that the tests are still running when they are cancelled
  const { samples: few } = study(), samples = Array.from({ length: 80 }, (_, j) => few[0] + j), taxa = Array.from({ length: 1500 }, (_, i) => `Taxon${i + 1}`);
  await openSession(page, session('differential', { samples, group: samples.map((_, j) => (j % 2 ? 'Case' : 'Control')), taxa,
    counts: taxa.map((_, i) => samples.map((_, j) => 5 + ((i * 7 + j * 11 + i * j * 13) % 97))) }));
  const button = page.getByRole('main').getByRole('button', { name: /^(Cancel calculation|Run differential analysis)$/ });
  await expect(button).toHaveText('Cancel calculation');
  await button.press('Enter');
  await expect(button).toHaveText('Run differential analysis');
  await expect(button).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#da-answer')).toBeFocused({ timeout: 20000 });
});

test('source tracking: one button starts and cancels with the focus on it', async ({ page }) => {
  await page.goto('/#sources');
  await page.getByRole('button', { name: /^Estimate source contributions/ }).press('Enter');
  await expect(page.locator('button:focus')).toHaveText('Cancel');
  await expect(page.locator('button:focus')).toHaveText(/^Estimate source contributions/, { timeout: 20000 });
});

test('network: sliders reuse the SparCC matrices, and a pair is selected by keyboard', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { tasks: string[] }, post = Worker.prototype.postMessage;
    w.tasks = [];
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) { w.tasks.push((args[0] as { task?: string })?.task ?? ''); return (post as (...a: unknown[]) => void).apply(this, args); };
  });
  const count = (task: string) => page.evaluate((t) => (window as unknown as { tasks: string[] }).tasks.filter((x) => x === t).length, task);
  await page.goto('/#network');
  await page.getByLabel('Association method').selectOption('sparcc');
  await expect.poll(() => count('sparccMatrices')).toBe(1);
  const cutoff = page.getByRole('slider', { name: /association/ });
  await expect(page.getByText(/^\|association\| ≥ 0\.50/)).toBeVisible();
  const before = await count('networks');
  await cutoff.press('ArrowRight');
  await expect.poll(() => count('networks')).toBeGreaterThan(before);
  expect(await count('sparccMatrices')).toBe(1);

  await page.getByLabel('Samples', { exact: true }).selectOption('compare');
  const pair = page.locator('.card').filter({ hasText: 'Differential associations' }).locator('.row-btn').first();
  await pair.press('Enter');
  await expect(pair).toHaveAttribute('aria-pressed', 'true');
  await expect(pair).toBeFocused();
});

test('matching CRISPR spacers starts and ends with the focus on its button', async ({ page }) => {
  await page.goto('/#crispr');
  await page.getByRole('button', { name: 'Load the simulated example' }).click();
  const match = page.getByRole('button', { name: /^Match .* spacers to/ });
  await match.press('Enter');
  await expect(page.getByRole('heading', { name: 'Immunity network' })).toBeVisible({ timeout: 20000 });
  await expect(match).toBeFocused();
});

test('a trained prediction and its seed are still there after another page', async ({ page }) => {
  await page.goto('/#ml');
  const seed = page.getByRole('spinbutton', { name: 'Random seed' });
  await seed.fill('7');
  await seed.press('Enter');
  const train = page.getByRole('button', { name: 'Train and evaluate', exact: true });
  await train.press('Enter');
  await expect(page.getByText(/approximate DeLong/).first()).toBeVisible({ timeout: 20000 });
  await page.goto('/#groups');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Several groups');
  await page.goto('/#ml');
  await expect(page.getByRole('button', { name: 'Run again' }).first()).toBeVisible();
  await expect(train).toHaveCount(0);
  await expect(seed).toHaveValue('7');
});
