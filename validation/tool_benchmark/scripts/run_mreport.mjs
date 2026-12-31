// Microbiome Report through its interface. Usage: BENCH_TMP=... node run_mreport.mjs <smokers|twins> <run1|run2>
// The page rounds F and R2, so the messages of its own Web Worker are also kept, unchanged, to compare at full precision.
import { open, input } from './common.mjs';
const [set = 'smokers', run = 'run1'] = process.argv.slice(2);
const t = await open('mreport', set, run, { init: () => {
  window.__results = [];
  const Native = window.Worker;
  window.Worker = class extends Native { constructor(...a) { super(...a); this.addEventListener('message', (e) => window.__results.push(e.data)); } };
} }), p = t.page;
const tab = async (name) => { await p.getByRole('button', { name, exact: true }).or(p.getByRole('tab', { name, exact: true })).first().click(); await p.waitForTimeout(4000); };
const field = (label) => p.locator('label.field', { hasText: label });
const results = async () => p.evaluate(() => window.__results.filter((m) => JSON.stringify(m).includes('permutations')));

for (const scale of ['counts', 'proportions']) {
  t.phase(`load ${scale}`);
  await p.evaluate(() => { window.__results.length = 0; });
  const files = p.locator('input[type=file]');
  await files.nth(0).setInputFiles(input(`${set}_${scale}.tsv`));
  await files.nth(2).setInputFiles(input(`${set}_metadata.tsv`));
  await p.getByRole('button', { name: 'Analyse', exact: true }).click();
  await p.waitForTimeout(5000);
  t.save(`overview_${scale}.txt`, await p.locator('body').innerText());
  t.phase('beta');
  await tab('Beta diversity');
  const start = p.getByRole('button', { name: 'Run the analysis' }); // larger tables wait for a click
  if (await start.count()) await start.click();
  await p.getByRole('button', { name: 'Download data' }).waitFor({ timeout: 300_000 }); // the button appears when the calculation is done
  t.save(`beta_${scale}.txt`, await p.locator('body').innerText());
  t.save(`beta_${scale}.json`, await results());
  await t.download(() => p.getByRole('button', { name: 'Download data' }).click(), `pcoa_${scale}.tsv`);
  if (scale === 'proportions') break;
  t.phase('alpha');
  await tab('Alpha diversity');
  t.save('alpha.txt', await p.locator('body').innerText());
  await t.download(() => p.getByRole('button', { name: 'Download data' }).click(), 'alpha.tsv');
  await t.download(() => p.getByRole('button', { name: 'Download SVG' }).click(), 'figure.svg');
  t.save('figure_formats.json', await p.locator('.plot-actions button').allInnerTexts());
  t.phase('differential');
  await tab('Differential');
  await field('Min prevalence').locator('input').fill('0');
  await p.waitForTimeout(3000);
  t.save('differential.txt', await p.locator('body').innerText());
  await t.download(() => p.getByRole('button', { name: 'Download data' }).click(), 'clr_wilcoxon.tsv');
}
await t.close();
