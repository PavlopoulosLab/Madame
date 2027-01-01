// Session files: what was written comes back, older ones open, and one that is damaged changes nothing.
import { analysis } from './sessionSteps';
import { choose, expect, openData, openSession, question, session, sessionEntry, study, test, textFile } from './helpers';

test('6, 26, 27: a file of version 1 opens, and the edited draft, the notes and the choices of pages come back from a new one', async ({ page }) => {
  await page.goto('/#report');
  await openSession(page, session('composition', study()));
  await expect(openData(page)).toContainText('17');
  await page.goto('/#workflow');
  const draft = page.getByRole('textbox', { name: 'Manuscript draft' });
  await draft.fill('My own words about these data.');
  const saved = await analysis(page);
  expect(saved.texts.draft.text).toBe('My own words about these data.');
  await page.reload();
  await openSession(page, { ...saved, created: '2026-01-02T00:00:00.000Z', tab: 'workflow', made: { version: 'x', revision: 'x' } });
  await expect(draft).toHaveValue('My own words about these data.');
  await expect(page.getByText(/made before the last change|outdated/i)).toHaveCount(0);
  expect(await analysis(page)).toEqual(saved);
});

test('12, 13: a damaged session and a bad table are refused, and the open analysis is as it was', async ({ page }) => {
  await page.goto('/#composition');
  await openSession(page, session('composition', study()));
  const before = await analysis(page), input = page.getByRole('banner').locator('input[type=file]');
  for (const [text, says] of [['{"madame":"session"', 'not JSON'], [JSON.stringify({ ...session('data', study()), version: 9 }), 'version 9 is not supported'], [JSON.stringify({ ...session('data', study()), settings: { alpha: 5 } }), 'Could not open the session']]) {
    await input.setInputFiles({ name: 'bad.madame.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await expect(page.locator('.share-banner')).toContainText(says);
    await expect(question(page)).toHaveCount(0);
  }
  await page.goto('/#data');
  await choose(page, 'Abundance table', textFile('bad.tsv', 'taxon\tS1\tS2\nA\t1\tx7\nB\t2\t3'));
  await expect(page.locator('main')).toContainText(/x7/);
  const after = await analysis(page);
  expect(after).toEqual(before);
});

test('studies of the meta-analysis that were collected from several files stay', async ({ page }) => {
  await page.goto('/#meta');
  for (const name of ['One', 'Two']) {
    const s = session('meta', study());
    await openSession(page, { ...s, dataset: { ...s.dataset, name } });
    await page.getByRole('button', { name: 'Add the current dataset' }).click();
  }
  expect((await analysis(page)).studies.map((s: { name: string }) => s.name)).toEqual(['One', 'Two']);
});

test('a table and its changes: save with the window for files, then the state says saved', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { kept: string; showSaveFilePicker: unknown };
    w.showSaveFilePicker = async () => ({ createWritable: async () => ({ write: async (x: string) => { w.kept = x; }, close: async () => {} }) });
  });
  await page.goto('/#data');
  await openSession(page, session('composition', study()));
  await page.goto('/#workflow');
  await page.getByLabel('Name for these settings').fill('x');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('banner').getByRole('button', { name: /^Session/ })).toHaveAccessibleName(/unsaved/i);
  await sessionEntry(page, /^Save session/);
  await expect(page.getByRole('banner').getByRole('button', { name: /^Session/ })).toHaveAccessibleName(/saved/i);
  expect(JSON.parse(await page.evaluate(() => (window as unknown as { kept: string }).kept)).snapshots).toHaveLength(1);
});
