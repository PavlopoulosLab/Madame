// MetaTree through its interface. Usage: BENCH_TMP=... node run_metatree.mjs <smokers|twins> <run1|run2>
// The counts are loaded to test the import; the tests use the table of proportions, because the page tests the numbers as they are.
import { open, input } from './common.mjs';
const [set = 'smokers', run = 'run1'] = process.argv.slice(2);
const [A, B] = set === 'smokers' ? ['nonsmoker', 'smoker'] : ['Lean', 'Obese'];
const t = await open('metatree', set, run), p = t.page;
const dialogs = [];
p.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
await p.waitForTimeout(3000);

for (const scale of ['counts', 'proportions']) {
  t.phase(`load ${scale}`);
  await p.locator('#file-upload').setInputFiles(input(`${set}_${scale}.tsv`));
  await p.waitForTimeout(4000);
  await p.locator('#meta-upload').setInputFiles(input(`${set}_metadata.tsv`));
  await p.waitForTimeout(3000);
  const text = await p.locator('body').innerText();
  t.save(`import_${scale}.txt`, text.slice(text.lastIndexOf('Total nodes')));
}

t.phase('differential');
await p.locator('.mode-btn[data-value=comparison]').evaluate((b) => b.click()); // the button of the "Analysis Mode" tab
await p.waitForTimeout(1500);
await p.selectOption('#meta-group-column', 'group', { force: true });
await p.waitForTimeout(1500);
t.save('controls.txt', await p.evaluate(() => ['meta-group-column', 'select-group1', 'select-group2', 'comparison-test', 'comparison-metric', 'abundance-transform'].map((i) => { const e = document.getElementById(i); return `${i}: ${e.value} of ${[...e.options].map((o) => o.value).join('/')}`; }).join('\n')));
await p.selectOption('#select-group1', A, { force: true });
await p.selectOption('#select-group2', B, { force: true });
for (const test of ['wilcoxon', 't']) {
  await p.selectOption('#comparison-test', test, { force: true });
  await p.locator('#run-comparison').evaluate((b) => b.click());
  await p.waitForTimeout(4000);
  await p.locator('#export-comparison').evaluate((b) => b.click()); // "View results"
  await p.waitForTimeout(1500);
  await t.download(() => p.locator('#comparison-export-csv').click(), `${test}.csv`);
  await p.keyboard.press('Escape');
  await p.evaluate(() => [...document.querySelectorAll('[id*=comparison][id*=close]')].forEach((b) => b.click()));
}
t.phase('figure');
await p.waitForTimeout(1500);
await p.screenshot({ path: `${t.dir}/screen.png` });
// the download and the camera icon in the head of the panel
for (const [f, x] of [['svg', 1251], ['png', 1285]]) await t.download(() => p.mouse.click(x, 139), `figure.${f}`);
t.save('dialogs.json', dialogs);
await t.close();
