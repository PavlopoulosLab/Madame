// What the review of the changes of January 2027 found on the pages: jobs in R, the style of one figure, and orders by number.
import type { Page } from '@playwright/test';
import { expect, openSession, session, study, test } from './helpers';

const DAYS = ['day 0', 'day -7', 'day 7', 'day -14'], NUMBERS = ['10', '-1', '1.5', '-10', '1.25', '0'];
/** The test cohort with four samples of each subject, a batch named by numbers that is uneven in no way, and days. */
function cohort(tab: string) {
  const s = session(tab, study());
  s.dataset.metaFields = ['group', 'subject', 'visit', 'day', 'batch'];
  s.dataset.samples.forEach((id: string, j: number) => Object.assign(s.dataset.metadata[id], { subject: `P${Math.floor(j / 4) + 1}`, visit: DAYS[j % 4], day: NUMBERS[j % 6], batch: String((j % 3) + 1) }));
  return s;
}
const open = async (page: Page, tab: string) => { await page.goto('/#home'); await openSession(page, cohort(tab)); await page.goto(`/#${tab}`); };

const method = (id: string, name: string, available: boolean) => ({ id, name, pkg: name, note: '', version: available ? '1.2' : null, available });
/** A server with LinDA only; `finish` lets the job end. */
async function server(page: Page) {
  const seen = { polls: 0, sent: null as null | { methods: string[]; taxa: string[] }, finish: false };
  await page.route('**/api/v1/r/status', (r) => r.fulfill({ json: { available: true, methods: [method('ancombc2', 'ANCOM-BC2', false), method('maaslin3', 'MaAsLin 3', false), method('linda', 'LinDA', true)] } }));
  await page.route('**/api/v1/r/jobs', (r) => { seen.sent = r.request().postDataJSON(); return r.fulfill({ status: 202, json: { id: 'job1', status: 'queued', position: 1 } }); });
  await page.route('**/api/v1/r/jobs/job1', (r) => { seen.polls++; return r.fulfill({ json: seen.finish ? { id: 'job1', status: 'done', results: { linda: seen.sent!.taxa.map(() => ({ effect: 1, p: 0.5, q: 0.5, extra: '' })) } } : { id: 'job1', status: 'running' } }); });
  return seen;
}
const checks = (page: Page) => page.getByRole('heading', { name: 'How sure is this? Methods and checks' });
const runButton = (page: Page) => page.getByRole('button', { name: /^(Run \d+ packages? in R|Running in R)/ });

test('only packages that the server has are ticked and sent, and a job is followed again after another page', async ({ page }) => {
  const seen = await server(page);
  await open(page, 'differential');
  await checks(page).click();
  await expect(page.getByRole('checkbox', { name: /^ANCOM-BC2/ })).not.toBeChecked();
  await page.getByRole('checkbox', { name: /^Send the processed count table/ }).check();
  await expect(runButton(page)).toBeDisabled(); // nothing that could run is chosen
  await page.getByRole('checkbox', { name: /^LinDA/ }).check();
  await expect(runButton(page)).toHaveText('Run 1 package in R');
  await runButton(page).click();
  await expect.poll(() => seen.polls, { timeout: 8000 }).toBeGreaterThan(0);
  expect(seen.sent!.methods).toEqual(['linda']);
  await page.goto('/#composition');
  await expect(checks(page)).toHaveCount(0);
  seen.finish = true;
  await page.goto('/#differential');
  if (!(await runButton(page).isVisible())) await checks(page).click();
  await expect(page.getByText(/^R results from .*LinDA-R count as extra methods/)).toBeVisible({ timeout: 10000 });
  const polls = seen.polls;
  await page.waitForTimeout(2500);
  expect(seen.polls).toBe(polls); // and then no longer
});

test('one figure can go back to a standard value when all figures have another one', async ({ page }) => {
  await open(page, 'composition');
  const figure = page.locator('.figure').filter({ has: page.getByRole('button', { name: /Style/ }) }).first();
  await figure.getByRole('button', { name: /Style/ }).click();
  const style = page.getByRole('dialog', { name: 'Figure style' }), bold = style.getByLabel('Bold text'), grid = style.getByLabel('Gridlines');
  await bold.check(); await grid.uncheck();
  await style.getByRole('button', { name: 'Use for all figures' }).click();
  await expect(style.getByRole('button', { name: 'Reset this figure' })).toBeDisabled();
  await bold.uncheck(); await grid.check();
  await expect(bold).not.toBeChecked(); await expect(grid).toBeChecked();
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('madame-figure-style')!));
  expect((await saved())['*']).toEqual({ bold: true, grid: false }); // the other figures keep the default
  await style.getByRole('button', { name: 'Reset this figure' }).click();
  await expect(bold).toBeChecked(); await expect(grid).not.toBeChecked();
});

test('samples and times are in the order of their numbers, also below zero', async ({ page }) => {
  await open(page, 'longitudinal');
  await page.getByLabel(/^Time/).first().selectOption('visit');
  await expect(page.getByText('Their order is day -14, day -7, day 0, day 7.')).toBeVisible();
  await page.goto('/#taxon');
  await page.getByLabel('Order samples by').selectOption('day');
  const titles = await page.locator('.figure').filter({ hasText: 'in every sample' }).locator('svg rect title').allTextContents();
  const days = titles.map((t) => Number(t.split(', ')[2]));
  expect(days.length).toBeGreaterThan(10);
  expect(days).toEqual([...days].sort((a, b) => a - b));
});

test('a batch named by numbers is a group in db-RDA', async ({ page }) => {
  await open(page, 'drivers');
  const card = page.locator('main .card').filter({ has: page.getByRole('heading', { name: /Distance-based RDA/ }) }).last();
  await card.getByRole('heading', { name: /Distance-based RDA/ }).click();
  const variables = card.getByRole('group', { name: 'Variables' });
  await expect(variables.getByRole('checkbox').first()).toBeVisible(); // all() does not wait
  for (const box of await variables.getByRole('checkbox').all()) await box.setChecked(await box.evaluate((b) => b.parentElement!.textContent!.trim() === 'batch'));
  await expect(card.locator('svg').getByText('batch: 2')).toBeVisible({ timeout: 15000 });
  await expect(card.locator('svg').getByText('batch: 3')).toBeVisible();
});
