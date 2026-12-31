// MADAME through its interface, then the same table through its REST API.
// Usage: BENCH_TMP=... [MADAME_URL=http://127.0.0.1:47330/] node run_madame.mjs <smokers|twins> <run1|run2>
// The page rounds F and R2 and has no export of the distance matrix, so the messages of its own Web Workers are also kept.
import { open, input, readInput, URLS } from './common.mjs';
const [set = 'smokers', run = 'run1'] = process.argv.slice(2);
const [A, B] = set === 'smokers' ? ['nonsmoker', 'smoker'] : ['Lean', 'Obese'];
const t = await open('madame', set, run, { init: () => {
  window.__results = [];
  const Native = window.Worker;
  window.Worker = class extends Native { constructor(...a) { super(...a); this.addEventListener('message', (e) => window.__results.push(e.data)); } };
} }), p = t.page;
const go = async (id) => { await p.goto(`${URLS.madame}#${id}`); await p.waitForTimeout(4000); };
const main = () => p.locator('main').innerText();
const figure = (n = 0) => p.getByRole('button', { name: 'Export ▾' }).nth(n);

t.phase('load');
await go('data');
const slot = (title) => p.locator('.main-files .file-slot').filter({ has: p.locator('.drop b', { hasText: title }) }).locator('.drop input[type=file]');
await slot('Abundance table').setInputFiles(input(`${set}_counts.tsv`));
await slot('Sample metadata').setInputFiles(input(`${set}_metadata.tsv`));
await p.waitForTimeout(1500);
await p.locator('.load-row').getByRole('button', { name: 'Load data' }).click();
await p.waitForTimeout(3000);
const loaded = await main();
t.save('import_defaults.txt', loaded.slice(loaded.indexOf('Data loaded')));

t.phase('settings');
await go('diversity');
await p.getByRole('button', { name: 'All settings' }).click();
const drawer = p.locator('#settings');
await drawer.getByRole('button', { name: 'Compare', exact: true }).click();
await drawer.getByLabel('Reference group').selectOption(A);
await drawer.getByLabel('Comparison group').selectOption(B);
await drawer.getByRole('button', { name: 'Taxa', exact: true }).click();
await drawer.getByRole('spinbutton', { name: 'Minimum reads per sample' }).fill('0');
await drawer.getByRole('spinbutton', { name: 'Minimum reads per sample' }).press('Enter');
await drawer.getByRole('slider', { name: 'Preview minimum prevalence' }).fill('0');
await p.waitForTimeout(1500);
await drawer.getByRole('button', { name: 'Apply prevalence' }).click();
await p.waitForTimeout(1000);
await drawer.getByRole('button', { name: 'Close' }).click();

t.phase('alpha');
await go('diversity');
await p.getByRole('button', { name: 'Shannon', exact: true }).first().click();
await p.waitForTimeout(1500);
t.save('alpha.txt', await main());
await t.download(() => p.getByRole('button', { name: 'TSV', exact: true }).first().click(), 'alpha.tsv');
const formats = {};
for (const f of ['PNG', 'SVG', 'PDF', 'JPEG', 'WebP']) {
  await figure().click();
  const panel = p.getByRole('dialog', { name: 'Export figure' });
  await panel.getByRole('button', { name: 'No, solid' }).click();
  await panel.getByRole('button', { name: f, exact: true }).click();
  const dpi = panel.getByRole('combobox').first();
  if (await dpi.isEnabled()) await dpi.selectOption('300');
  formats[f] = (await t.download(() => panel.getByRole('button', { name: 'Download', exact: true }).click(), `figure.${f.toLowerCase()}`)).suggested;
  await p.waitForTimeout(500);
}
t.save('figure_formats.json', formats);

t.phase('beta');
await p.evaluate(() => { window.__results.length = 0; });
await go('beta');
await p.waitForTimeout(4000);
t.save('beta.txt', await main());
await t.download(() => p.getByRole('button', { name: 'TSV', exact: true }).first().click(), 'pcoa.tsv');
t.save('beta_workers.json', await p.evaluate(() => window.__results));

t.phase('differential');
await go('differential');
await p.waitForTimeout(6000);
t.save('differential.txt', await main());
await t.download(() => p.getByRole('button', { name: 'Download TSV' }).click(), 'differential.tsv');

t.phase('report');
await go('code');
t.save('methods.txt', await main());
await t.download(() => p.getByRole('button', { name: 'Download analysis ZIP' }).click(), 'analysis.zip').catch((e) => t.save('zip_error.txt', e.message));
await t.download(() => p.getByRole('banner').getByRole('button', { name: 'Save session' }).click(), 'session.json').catch((e) => t.save('session_error.txt', e.message));
await t.close();

// the same numbers from the REST API of this local copy (no browser)
if (run === 'run1') {
  const { writeFileSync } = await import('node:fs');
  const body = { table: readInput(`${set}_counts.tsv`), metadata: readInput(`${set}_metadata.tsv`), settings: { groupField: 'group', groupA: A, groupB: B, minPrevalence: 0, minDepth: 0, distance: 'braycurtis', permutations: 999 } };
  for (const e of ['alpha', 'beta', 'differential']) {
    const r = await fetch(`${URLS.madame}api/v1/${e}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    writeFileSync(`${t.dir}/api_${e}.json`, JSON.stringify(await r.json()));
  }
}
