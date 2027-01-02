// Choices on the special pages (blanks, batch, load, strains, viruses, genomes, lists, code) belong to the analysis: they are in its
// session file and come back with it. What a page finds in the metadata by itself is a guess, and looking at a page is no work.
import type { Page } from '@playwright/test';
import { analysis } from './sessionSteps';
import { expect, openData, openSession, question, sessionMenu, test, unfold } from './helpers';

const go = (page: Page, tab: string) => page.goto(`/#${tab}`);
const field = (page: Page, name: string | RegExp) => page.locator('main').getByLabel(name, { exact: true });
const number = (page: Page, name: string) => page.locator('main').getByRole('spinbutton', { name });
const figure = (page: Page, title: string) => page.locator('.figure').filter({ has: page.getByRole('heading', { name: title }) }).last();
/** `data`: a word of the name that the open data then have */
async function tutorial(page: Page, title: string, data: RegExp) {
  await go(page, 'data/tutorial');
  await page.locator('.result').filter({ has: page.getByRole('heading', { name: title }) }).getByRole('button', { name: /^Load and open/ }).click();
  await expect(openData(page).or(question(page)).first()).toBeVisible();
  await expect(async () => {
    if (await question(page).isVisible()) await question(page).getByRole('button', { name: 'Continue without saving' }).click();
    await expect(openData(page)).toContainText(data, { timeout: 500 });
  }).toPass();
}
/** A file is read as if it came from elsewhere. */
const reopen = (page: Page, saved: object) => openSession(page, { ...saved, created: '2026-01-02T00:00:00.000Z', tab: 'home', made: { version: 'x', revision: 'x' } });
const unchanged = (page: Page, where: string) => expect(sessionMenu(page), where).toHaveAccessibleName(/No changes/);

test('blanks, batch, lists and the script: the choices come back with the session file', async ({ page }) => {
  await tutorial(page, 'Low-biomass study with blanks', /low-biomass/i);
  await expect(field(page, 'Sample type')).toHaveValue('sample_type');
  await number(page, 'Score threshold').fill('0.2');
  await number(page, 'Score threshold').press('Enter');
  await field(page, 'Extraction or plate batch').selectOption('');
  await field(page, /^mock \(/).selectOption('sample');
  const call = page.getByRole('checkbox', { name: /^Flag / }).first(), name = (await call.getAttribute('aria-label'))!;
  await page.getByRole('checkbox', { name, exact: true }).uncheck();
  const heading = await page.locator('main h2').first().innerText();

  await go(page, 'batch');
  const batch = field(page, 'Batch'), guess = await batch.inputValue();
  const protect = page.getByRole('group', { name: 'Protect these variables' }).getByRole('checkbox', { name: 'sample_type' });
  await protect.check();
  expect(await batch.inputValue()).toBe(guess);

  await go(page, 'lists');
  for (const list of ['Most abundant', 'Most abundant', 'Most abundant']) await page.getByRole('button', { name: `Add the list: ${list}` }).click();
  const compared = page.getByRole('checkbox', { name: /^Compare / });
  await compared.first().uncheck();
  await page.getByRole('button', { name: 'Network', exact: true }).click();
  await field(page, 'Layout').selectOption('grid');

  await go(page, 'code');
  await page.getByRole('button', { name: 'Python', exact: true }).click();

  const saved = await analysis(page);
  expect(saved.kept).toEqual({
    'contamination threshold': 0.2, 'contamination batch': '', 'contamination field': 'sample_type', 'contamination blanks': ['blank'], 'contamination mocks': [], 'contamination decisions': { [name.slice(5)]: false },
    'batch protected': [...new Set([...(saved.settings.groupField ? [saved.settings.groupField] : []), 'sample_type'])],
    'lists compared': saved.lists.slice(1).map((l: { id: string }) => l.id), 'view lists figure': 'network', 'lists layout': 'grid', 'view code language': 'Python',
  });

  await tutorial(page, 'Antibiotic time course', /time course/);
  await go(page, 'qc');
  await expect(number(page, 'Score threshold')).toHaveValue('0.1');
  await go(page, 'code');
  await expect(page.getByRole('heading', { name: 'R script' })).toBeVisible();

  await reopen(page, saved);
  await go(page, 'qc');
  await expect(number(page, 'Score threshold')).toHaveValue('0.2');
  await expect(field(page, 'Extraction or plate batch')).toHaveValue('');
  await expect(field(page, /^blank \(/)).toHaveValue('neg');
  await expect(field(page, /^mock \(/)).toHaveValue('sample');
  await expect(page.getByRole('checkbox', { name, exact: true })).not.toBeChecked();
  await expect(page.locator('main h2').first()).toHaveText(heading);
  await go(page, 'batch');
  await expect(batch).toHaveValue(guess);
  await expect(protect).toBeChecked();
  await go(page, 'lists');
  await expect(compared.nth(0)).not.toBeChecked();
  await expect(compared.nth(1)).toBeChecked();
  await expect(field(page, 'Layout')).toHaveValue('grid');
  await go(page, 'code');
  await expect(page.getByRole('heading', { name: 'Python script' })).toBeVisible();
  expect((await analysis(page)).kept).toEqual(saved.kept);
});

test('strains, viruses, genomes and resistance genes: the choices come back with the session file', async ({ page }) => {
  const strains = async () => ({ subject: await field(page, 'Same person (subject)').inputValue(), threshold: await field(page, 'Same-strain threshold').inputValue(), distance: await number(page, 'Same-strain distance').inputValue(), species: await field(page, 'Species').inputValue() });
  await tutorial(page, 'Mother–infant strain sharing', /strain/i);
  await field(page, 'Same person (subject)').selectOption('');
  await field(page, 'Same-strain threshold').selectOption('fixed');
  await number(page, 'Same-strain distance').fill('0.02');
  await number(page, 'Same-strain distance').press('Enter');
  const second = (await field(page, 'Species').locator('option').nth(1).getAttribute('value'))!;
  await field(page, 'Species').selectOption(second);
  const chosen = await strains(), first = await analysis(page);
  expect(chosen).toEqual({ subject: '', threshold: 'fixed', distance: '0.02', species: second });
  expect(first.kept).toEqual({ 'strains subject': '', 'strains threshold': 'fixed', 'strains distance': 0.02, 'view strains species': second });

  await tutorial(page, 'IBD virome (vOTUs)', /virome/i);
  await figure(page, 'Viral abundance by predicted host').getByRole('button', { name: 'Host phylum' }).click();
  await unfold(page, 'Phage–host network structure');
  await figure(page, 'Phage–host network structure').getByRole('button', { name: 'Host family' }).click();
  await figure(page, 'Virus–host network').getByLabel('Layout').selectOption('circle');
  const viruses = await analysis(page);
  expect(viruses.kept).toEqual({ 'virome host rank': '1', 'host range level': '4', 'virome layout': 'circle' });

  await tutorial(page, 'IBD with a resistome', /resist/i);
  const share = figure(page, 'Resistance genes by drug class').getByRole('button', { name: 'Share', exact: true });
  await share.click();
  const genes = await analysis(page);
  expect(genes.kept).toEqual({ 'resistome share': true });

  await tutorial(page, 'Genome-resolved (MAGs)', /MAG|genome/i);
  const genomes = figure(page, 'What the community can do').getByRole('button', { name: 'Genomes', exact: true });
  await genomes.click();
  await go(page, 'mapping');
  const statistic = field(page, 'Assembly statistic'), other = (await statistic.locator('option').nth(1).getAttribute('value'))!;
  await statistic.selectOption(other);
  const mags = await analysis(page);
  expect(mags.kept).toEqual({ 'view mags functions': 'genomes', 'view assembly statistic': other });

  await reopen(page, first);
  await go(page, 'strains');
  expect(await strains()).toEqual(chosen);
  await reopen(page, viruses);
  await go(page, 'virome');
  await expect(figure(page, 'Viral abundance by predicted host').getByRole('button', { name: 'Host phylum' })).toHaveAttribute('aria-pressed', 'true');
  await expect(figure(page, 'Phage–host network structure').getByRole('button', { name: 'Host family' })).toHaveAttribute('aria-pressed', 'true');
  await expect(figure(page, 'Virus–host network').getByLabel('Layout')).toHaveValue('circle');
  await reopen(page, genes);
  await go(page, 'resistome');
  await expect(share).toHaveAttribute('aria-pressed', 'true');
  await reopen(page, mags);
  await go(page, 'mags');
  await expect(genomes).toHaveAttribute('aria-pressed', 'true');
  await go(page, 'mapping');
  await expect(statistic).toHaveValue(other);
});

test('the form for the load is kept, and shows the settings once it is applied', async ({ page }) => {
  await tutorial(page, 'IBD with microbial loads', /load/i);
  const unit = field(page, 'Unit shown');
  await expect(unit).toHaveValue('cells/g');
  await unit.fill('copies/mL');
  const saved = await analysis(page);
  expect(saved.kept['absolute draft']).toMatchObject({ method: 'load', loadField: 'cells_per_g', unit: 'copies/mL' });
  expect(saved.settings.absolute.unit).toBe('cells/g');
  await tutorial(page, 'Antibiotic time course', /time course/);
  await reopen(page, saved);
  await go(page, 'absolute');
  await expect(unit).toHaveValue('copies/mL');
  await page.getByRole('button', { name: 'Use absolute abundances' }).click();
  await expect(page.locator('main .note.info')).toContainText('cells_per_g (copies/mL)');
  await expect(unit).toHaveValue('copies/mL');
  const applied = await analysis(page);
  expect(applied.settings.absolute.unit).toBe('copies/mL');
  expect(applied.kept['absolute draft']).toEqual({});
  await page.getByRole('button', { name: 'Back to relative' }).click();
  await expect(unit).toHaveValue('copies/mL');
});

test('only opening the pages is no change, and no guess of a page is stored', async ({ page }) => {
  for (const [title, data, tabs] of [
    ['Low-biomass study with blanks', /low-biomass/i, ['qc', 'batch', 'absolute', 'lists', 'code']], ['Mother–infant strain sharing', /strain/i, ['strains', 'batch']], ['IBD with microbial loads', /load/i, ['absolute']],
    ['IBD with a resistome', /resist/i, ['resistome']], ['Genome-resolved (MAGs)', /MAG|genome/i, ['mags', 'mapping']], ['IBD virome (vOTUs)', /virome/i, ['virome']],
  ] as const) {
    await tutorial(page, title, data);
    for (const tab of tabs) { await go(page, tab); await expect(page.locator('main h2').first()).toBeVisible(); await page.waitForTimeout(150); await unchanged(page, `${tab} of ${title}`); }
    expect((await analysis(page)).kept ?? {}, title).toEqual({});
  }
});

test('choices of a file that the data or the pages do not know give way to the defaults', async ({ page }) => {
  await tutorial(page, 'Low-biomass study with blanks', /low-biomass/i);
  const plain = await analysis(page), heading = await page.locator('main h2').first().innerText();
  await reopen(page, { ...plain, kept: { 'contamination field': 'gone', 'contamination blanks': [], 'contamination mocks': 5, 'contamination method': 'magic', 'contamination threshold': 7, 'contamination decisions': { x: 'y' }, 'contamination batch': 3,
    'batch field': 'gone', 'batch protected': ['gone'], 'absolute draft': { method: 'load', loadField: 'gone', spike: 'x' }, 'lists compared': ['gone'], 'lists layout': 'star', 'view code language': 'Perl' } });
  await go(page, 'qc');
  await expect(field(page, 'Sample type')).toHaveValue('sample_type');
  await expect(number(page, 'Score threshold')).toHaveValue('0.1');
  await expect(field(page, /^blank \(/)).toHaveValue('neg');
  await expect(page.locator('main h2').first()).toHaveText(heading);
  await go(page, 'batch');
  await expect(field(page, 'Batch')).not.toHaveValue('');
  await go(page, 'absolute');
  await expect(field(page, 'Load column (per sample)')).toHaveValue('');
  await go(page, 'lists');
  await page.getByRole('button', { name: 'Add the list: Most abundant' }).click();
  await expect(page.getByRole('checkbox', { name: /^Compare / })).toBeChecked();
  await go(page, 'code');
  await expect(page.getByRole('heading', { name: 'R script' })).toBeVisible();
});
