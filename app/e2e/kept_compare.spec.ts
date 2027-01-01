// Choices on the Compare, Explore and Network pages belong to the analysis: they are in its session file and come back with it.
// What a page chooses by itself is no choice of the user, so looking at pages is not work.
import type { Locator, Page } from '@playwright/test';
import { analysis } from './sessionSteps';
import { expect, openData, openLiterature, openSession, question, session, sessionMenu, study, test } from './helpers';

const sub = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();
const pressed = (b: Locator) => expect(b).toHaveAttribute('aria-pressed', 'true');
async function timeCourse(page: Page, unsaved: boolean) {
  await page.goto('/#data/tutorial');
  await page.locator('.result').filter({ hasText: 'Antibiotic time course' }).getByRole('button', { name: /^Load and open/ }).click();
  if (unsaved) await question(page).getByRole('button', { name: 'Continue without saving' }).click();
  await expect(openData(page)).toContainText('time course');
}
/** A file is read as if it came from elsewhere: without the parts that `analysis` leaves out. */
const reopen = (page: Page, saved: object) => openSession(page, { ...saved, created: '2026-01-02T00:00:00.000Z', tab: 'home', made: { version: 'x', revision: 'x' } });

test('choices made on the pages come back with the session file', async ({ page }) => {
  await page.goto('/#power');
  const fold = page.getByRole('button', { name: '3×', exact: true });
  await fold.click();
  await page.goto('/#groups');
  await sub(page, 'Whole communities');
  const distance = page.getByLabel('Distance', { exact: true });
  await distance.selectOption('Jaccard');
  await page.goto('/#patterns');
  const follow = page.getByLabel('Find taxa that follow');
  await follow.selectOption('trend');
  await page.goto('/#composition');
  await page.getByRole('button', { name: 'Icicle', exact: true }).click();
  await page.goto('/#krona');
  const right = page.getByLabel('Right panel'), sample = (await right.locator('option[value^="sample:"]').nth(3).getAttribute('value'))!;
  await right.selectOption(sample);
  await page.goto('/#drivers');
  await page.locator('.fold h2').getByRole('button', { name: 'Community association tests' }).click();
  const permutations = page.getByRole('group', { name: 'Community association tests options' }).getByLabel('Permutations');
  await permutations.selectOption('199');
  await page.goto('/#network');
  await page.getByRole('button', { name: '3D', exact: true }).first().click();

  const saved = await analysis(page);
  expect(saved.kept).toEqual({ 'power fold change': 3, 'groups distance': 'Jaccard', 'patterns target': { kind: 'trend' }, 'hierarchy figure': 'icicle',
    'krona right': { kind: 'sample', key: sample.slice(7) }, 'association permutations': 199, 'view Network dims': '3d' });
  await page.goto('/#power'); // one more, after the file
  await page.getByRole('button', { name: '90%', exact: true }).click();

  await timeCourse(page, true);
  await page.goto('/#power');
  await pressed(page.getByRole('button', { name: '2×', exact: true }));
  await page.goto('/#patterns');
  await expect(follow).not.toHaveValue('trend');

  await reopen(page, saved);
  await page.goto('/#power');
  await pressed(fold);
  await pressed(page.getByRole('button', { name: '80%', exact: true }));
  await page.goto('/#groups');
  await sub(page, 'Whole communities');
  await expect(distance).toHaveValue('Jaccard');
  await page.goto('/#patterns');
  await expect(follow).toHaveValue('trend');
  await page.goto('/#composition');
  await pressed(page.getByRole('button', { name: 'Icicle', exact: true }));
  await page.goto('/#krona');
  await expect(right).toHaveValue(sample);
  await page.goto('/#drivers');
  await expect(permutations).toHaveValue('199');
  await page.goto('/#network');
  await pressed(page.getByRole('button', { name: '3D', exact: true }).first());
  expect((await analysis(page)).kept).toEqual(saved.kept);
});

test('only opening the pages is no change, and nothing that a page guessed is stored', async ({ page }) => {
  await page.goto('/#groups');
  for (const name of ['Indicator taxa', 'Whole communities', 'Over time']) await sub(page, name);
  await page.goto('/#power');
  await sub(page, 'Whole community');
  for (const tab of ['composition', 'krona', 'core', 'beta', 'drivers', 'heattree', 'functions', 'patterns', 'network', 'ml']) {
    await page.goto(`/#${tab}`);
    await expect(page.locator('main h2').first()).toBeVisible();
  }
  await page.goto('/#enrichment');
  await openLiterature(page);
  await expect(page.getByRole('group', { name: 'Chosen conditions' })).toBeVisible(); // guessed from the name of the group
  await expect(sessionMenu(page)).toHaveAccessibleName(/No changes/);
  expect((await analysis(page)).kept ?? {}).toEqual({});
});

test('conditions of BugSigDB are kept by name, also when all were removed', async ({ page }) => {
  await page.goto('/#enrichment');
  await openLiterature(page);
  const box = page.getByRole('combobox', { name: 'Add a condition' }), chosen = page.getByRole('group', { name: 'Chosen conditions' });
  await expect(chosen).toBeVisible();
  const remove = chosen.getByRole('button', { name: /^Remove/ });
  while (await remove.count()) await remove.first().click();
  await page.goto('/#power'); await page.goto('/#enrichment');
  await expect(box).toBeVisible();
  await expect(chosen).toHaveCount(0);
  await box.fill('obesity'); await box.press('Enter');
  await expect(remove).toHaveAccessibleName('Remove Obesity');
  const saved = await analysis(page);
  expect(saved.kept).toEqual({ 'enrichment conditions': ['Obesity'] });
  await timeCourse(page, false);
  await reopen(page, saved);
  await page.goto('/#enrichment');
  await expect(remove).toHaveAccessibleName('Remove Obesity');
});

test('choices in a file that the data or the page do not know give way to the default', async ({ page }) => {
  const s = session('groups', study());
  await page.goto('/#groups');
  await openSession(page, { ...s, version: 2, kept: {
    'groups field': 'gone', 'groups distance': 'gone', 'groups subject': 'gone', 'patterns target': { kind: 'field', f: 'gone' }, 'patterns groups': ['gone'], 'constrained variables': ['gone'],
    'association distances': ['gone'], 'association covariates': ['gone'], 'krona left': { kind: 'sample', key: 'gone' }, 'hierarchy figure': 'gone', 'hierarchy group': 'gone', 'power fold change': 7,
  } });
  await expect(page.getByLabel('Groups from')).toHaveValue('group');
  await sub(page, 'Whole communities');
  await expect(page.getByLabel('Distance', { exact: true })).toHaveValue('Bray–Curtis');
  await sub(page, 'Over time');
  await expect(page.getByLabel('Subject field')).toHaveValue('');
  await page.goto('/#patterns');
  await expect(page.getByLabel('Find taxa that follow')).toHaveValue('t:0');
  await page.goto('/#krona');
  await expect(page.getByLabel('Left panel')).toHaveValue('group:Control');
  await page.goto('/#composition');
  await pressed(page.getByRole('button', { name: 'Treemap', exact: true }));
  await page.goto('/#power');
  await pressed(page.getByRole('button', { name: '2×', exact: true }));
});
