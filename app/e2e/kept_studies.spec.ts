// The choices on the pages for time courses, source tracking, community types, a second table, single samples and single taxa are
// part of the analysis: they survive a switch of the data and are in the session file. What a page guesses is not a choice.
import type { Page } from '@playwright/test';
import { analysis } from './sessionSteps';
import { expect, openData, openSession, question, session, sessionMenu, study, test, unfold } from './helpers';

async function tutorial(page: Page, title: string) {
  await page.goto('/#data/tutorial');
  await page.locator('.result').filter({ hasText: title }).getByRole('button', { name: /^Load and open/ }).click();
  await expect(page).not.toHaveURL(/#data/);
}
const figure = (page: Page, title: string) => page.locator('.card').filter({ has: page.getByRole('heading', { name: title, exact: true }) }).last();
/** opens the file again in place of other data; the address names a page, so the file must win over it */
async function back(page: Page, file: object) {
  await tutorial(page, 'IBD with microbial loads');
  await expect(question(page)).toHaveCount(0); // all of it is in the file
  await openSession(page, { madame: 'session', created: '2026-01-01T00:00:00.000Z', ...file });
}

test('the design of a time course and the choices of its figures come back', async ({ page }) => {
  await tutorial(page, 'Antibiotic time course');
  const change = async () => {
    await page.getByLabel('Group (between subjects)').selectOption('sex');
    await page.getByLabel('Baseline time').selectOption('3');
    await page.getByLabel('Diversity index').selectOption('Simpson');
    await page.getByRole('button', { name: 'Volatility', exact: true }).click();
    await unfold(page, 'Stability after a disturbance');
    await page.getByLabel('Disturbance to').selectOption({ label: '28' });
  };
  const there = async () => {
    await expect(page.getByLabel('Subject or individual')).toHaveValue('subject'); // the guess stands beside the choices
    await expect(page.getByLabel('Group (between subjects)')).toHaveValue('sex');
    await expect(page.getByLabel('Baseline time')).toHaveValue('3');
    await expect(page.getByLabel('Diversity index')).toHaveValue('Simpson');
    await expect(page.getByRole('button', { name: 'Volatility', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Disturbance to').locator('option:checked')).toHaveText('28');
  };
  await change();
  await there();
  await page.goto('/#composition');
  await expect(page.getByLabel('Baseline time')).toHaveCount(0);
  await page.goto('/#longitudinal'); // opening the page does not put the guesses back
  await there();
  const saved = await analysis(page);
  expect(saved.kept).toEqual({ 'longitudinal design': { group: 'sex', time: 'day', baseline: '3' }, 'longitudinal index': 'Simpson', 'longitudinal change': 'first', 'recovery end': '28' });
  await back(page, { ...saved, tab: 'longitudinal' });
  await expect(openData(page)).toContainText('time course');
  await there();
  // another column for the time has other times: the baseline goes back to the first of each subject
  await page.getByLabel('Time', { exact: true }).selectOption('age');
  await page.getByLabel('Time', { exact: true }).selectOption('day');
  await expect(page.getByLabel('Baseline time')).toHaveValue('');
});

test('sources and sinks, the number of community types and the second sample come back', async ({ page }) => {
  await tutorial(page, 'Low-biomass study with blanks');
  await page.goto('/#sources');
  const source = (name: string) => page.getByRole('group', { name: /^Sources/ }).getByRole('button', { name, exact: true });
  const field = page.getByLabel('Metadata field'), sinks = page.getByLabel('Sinks');
  const guess = [await field.inputValue(), await sinks.inputValue()];
  const other = await field.locator('option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value)).then((all) => all.find((f) => f !== guess[0])!);
  await field.selectOption(other);
  await field.selectOption(guess[0]);
  await expect(sinks).toHaveValue(guess[1]);
  const free = (await sinks.locator('option').allInnerTexts()).slice(1).find((l) => l !== guess[1])!;
  await source(free).click(); // one source more, and the sinks stay
  await expect(sinks).toHaveValue(guess[1]);
  const button = await page.getByRole('button', { name: /^Estimate source contributions/ }).innerText();
  await page.goto('/#types');
  await page.getByLabel('Largest number of types to try').selectOption('3');
  await page.getByRole('button', { name: /^(Fit community types|Refit)$/ }).or(page.getByRole('button', { name: 'Show 3 types' })).first().click();
  await page.getByRole('button', { name: 'Show 3 types' }).click({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: '3 community types' })).toBeVisible();
  await page.goto('/#samples');
  await page.getByLabel('Sample B').selectOption({ index: 5 });
  const second = await page.getByLabel('Sample B').inputValue();
  const saved = await analysis(page);
  expect(saved.kept).toMatchObject({ 'source tracking field': guess[0], 'source tracking sources': expect.arrayContaining([free]), 'community types most': 3, 'community types number': [3, expect.any(Number)], 'view sample second': second });
  expect(saved.kept).not.toHaveProperty('source tracking sink'); // a guess
  await back(page, { ...saved, tab: 'sources' });
  await expect(source(free)).toHaveAttribute('aria-pressed', 'true');
  await expect(sinks).toHaveValue(guess[1]);
  await expect(page.getByRole('button', { name: button })).toBeEnabled();
  await page.goto('/#samples');
  await expect(page.getByLabel('Sample B')).toHaveValue(second);
  await page.goto('/#types');
  await expect(page.getByLabel('Largest number of types to try')).toHaveValue('3');
  await page.getByRole('button', { name: 'Fit community types' }).or(page.getByRole('button', { name: 'Show 3 types' })).first().click();
  await expect(page.getByRole('heading', { name: '3 community types' })).toBeVisible({ timeout: 60_000 });
  // the choice belongs to that fit: with another limit the best number is shown
  await page.getByLabel('Largest number of types to try').selectOption('4');
  expect((await analysis(page)).kept['community types number']).toBeNull();
});

test('only opening the pages is no work', async ({ page }) => {
  for (const [title, tabs] of [
    ['Antibiotic time course', ['longitudinal', 'types', 'samples', 'taxon', 'sources', 'meta', 'robustness']],
    ['Low-biomass study with blanks', ['sources', 'types', 'longitudinal']],
    ['Taxa + stool metabolome', ['integration', 'longitudinal', 'sources']],
  ] as const) {
    await tutorial(page, title);
    await expect(question(page)).toHaveCount(0);
    for (const tab of tabs) {
      await page.goto(`/#${tab}`);
      await expect(page.locator('main h2').first()).toBeVisible();
    }
    await expect(sessionMenu(page)).toHaveAccessibleName(/No changes/);
    await expect(page.getByRole('status').filter({ hasText: /^Computing/ })).toHaveCount(0);
  }
  await page.goto('/#integration');
  await expect(figure(page, 'Taxa and features that vary together')).toBeVisible();
  expect((await analysis(page)).kept ?? {}).toEqual({});
});

test('the choices for a second table come back', async ({ page }) => {
  await tutorial(page, 'Taxa + stool metabolome');
  await page.getByLabel('Taxa kept').selectOption('20');
  await page.getByLabel('Features kept').selectOption('5');
  await figure(page, 'Do the two tables tell the same story?').getByLabel('Distance', { exact: true }).selectOption('Jaccard');
  const saved = await analysis(page);
  expect(saved.kept).toEqual({ 'integration spls taxa': 20, 'integration spls features': 5, 'integration distance': 'Jaccard' });
  await back(page, { ...saved, tab: 'integration' });
  await expect(page.getByLabel('Taxa kept')).toHaveValue('20');
  await expect(page.getByLabel('Features kept')).toHaveValue('5');
  await expect(figure(page, 'Do the two tables tell the same story?').getByLabel('Distance', { exact: true })).toHaveValue('Jaccard');
});

test('choices in a file that these data or MADAME do not know become the defaults', async ({ page }) => {
  await page.goto('/#composition');
  const s = session('longitudinal', study());
  s.dataset.metaFields.push('subject', 'day');
  s.dataset.samples.forEach((id, j) => Object.assign(s.dataset.metadata[id], { subject: `P${(j % 4) + 1}`, day: String(Math.floor(j / 4) * 7) }));
  await openSession(page, { ...s, version: 2, kept: {
    'longitudinal design': { subject: 'gone', time: 'gone', baseline: '7' }, 'longitudinal taxa scale': 'x', 'longitudinal index': 'x', 'longitudinal distance': 'x', 'longitudinal change': 'x', 'trajectories distance': 'Weighted UniFrac',
    'view trajectories show': 'x', 'view trajectories dims': '4d', 'view trajectories cover': 'x', 'view longitudinal sort': 'x', 'recovery start': 'x', 'recovery end': 3, 'interactions taxa': 1e6, 'interactions lambda': -1,
    'source tracking field': 'gone', 'source tracking sources': [1, 'gone'], 'source tracking sink': 'gone', 'community types most': 99, 'community types number': ['x'], 'view sample second': 'gone', 'view sample rank': 1.5, 'view sample bars': 1e6, 'taxon time': 'gone',
  } });
  await expect(page.getByLabel('Subject or individual')).toHaveValue('subject');
  await expect(page.getByLabel('Time', { exact: true })).toHaveValue('day');
  await expect(page.getByLabel('Baseline time')).toHaveValue('');
  await expect(figure(page, 'Distance from baseline').getByLabel('Distance', { exact: true })).toHaveValue('Bray–Curtis');
  await expect(figure(page, 'Trajectories in ordination space').getByLabel('Distance', { exact: true })).toHaveValue('Aitchison');
  await page.goto('/#sources');
  await expect(page.getByLabel('Metadata field')).toHaveValue('group');
  await page.goto('/#types');
  await expect(page.getByLabel('Largest number of types to try')).toHaveValue('5');
  await page.goto('/#samples');
  await expect(page.getByLabel('Sample B')).toHaveValue('S2');
  await expect(page.getByLabel('Number of taxa shown')).toHaveValue('10');
  await page.goto('/#taxon');
  await expect(page.getByLabel('Order samples by')).toHaveValue('');
});
