// BioInCode through its interface. Usage: BENCH_TMP=... node run_bioincode.mjs <smokers|twins> <run1|run2>
import { open, input } from './common.mjs';
const [set = 'smokers', run = 'run1'] = process.argv.slice(2);
const t = await open('bioincode', set, run), p = t.page;
const view = () => p.locator('#app-view').innerText();
const go = async (route) => { await p.goto(`https://bioincodeee.github.io/BioInCode/#/${route}`); await p.waitForTimeout(3000); };
const file = async (button, name) => t.download(() => p.getByRole('button', { name: button }).first().click(), name);

await p.selectOption('#ql-lang-select', 'en');
await p.waitForTimeout(1500);
await go('cargar');
const load = async (...files) => {
  await p.locator('#app-view input[type=file]').first().setInputFiles(files.map(input));
  await p.waitForTimeout(3000);
  const text = await view();
  return text.slice(text.indexOf('Files in this session'), text.indexOf('Data health')).slice(0, 600);
};
t.phase('load');
const imports = { plain: await load(`${set}_counts.tsv`, `${set}_metadata.tsv`) };
if (!/Taxon × sample counts \(/.test(imports.plain)) imports.prepared = await load(`${set}_counts_prefixed.tsv`);
t.save('import.json', imports);

t.phase('alpha');
await go('alfa');
await p.waitForTimeout(2000);
t.save('alpha.txt', await view());
await file('Download R script', 'alpha.R');
const formats = await p.getByLabel('Download format').first().locator('option').evaluateAll((o) => o.map((x) => x.value));
t.save('figure_formats.json', formats);
for (const f of formats) {
  await p.getByLabel('Download format').first().selectOption(f);
  await t.download(() => p.getByRole('button', { name: 'Download', exact: true }).first().click(), `figure.${f}`);
}

t.phase('beta');
await go('beta');
await p.locator('#app-view select').filter({ has: p.locator('option[value=prop]') }).selectOption('prop');
await p.waitForTimeout(4000);
await file('Download matrix (.tsv)', 'bray.tsv');
t.save('beta.txt', (await view()).replace(/^.{2000,}$/gm, ''));
const scripts = p.getByRole('button', { name: 'Download R script' });
await t.download(() => scripts.last().click(), 'permanova.R');

t.phase('differential');
await go('diferencial');
await p.getByRole('button', { name: 'Calculate from counts' }).first().click();
await p.waitForTimeout(2000);
await p.locator('#app-view input[type=number]').first().fill('0');
await p.locator('#app-view input[type=number]').first().blur();
await p.getByRole('button', { name: 'Calculate', exact: true }).click();
await p.waitForTimeout(25_000);
t.save('linda.txt', await view());
t.save('linda_buttons.json', await p.locator('#app-view button').allInnerTexts());
await file('Download table (CSV)', 'linda.csv');
await t.download(() => p.getByRole('button', { name: 'Download R script' }).last().click(), 'linda.R');

t.phase('session');
await go('cargar');
await file('Save session', 'session.json');
await t.close();
