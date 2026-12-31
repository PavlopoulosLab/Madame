// AmpliLearn through its interface. Usage: BENCH_TMP=... node run_amplilearn.mjs <smokers|twins> <run1|run2>
// The page shows figures and P values only. After each step the numbers are read by calling the page's own Python functions
// (_alpha_metric, _distance) on the table that the page holds; these values are marked as "internal" in the report.
import { open, input } from './common.mjs';
const [set = 'smokers', run = 'run1'] = process.argv.slice(2);
const t = await open('amplilearn', set, run), p = t.page;
await p.waitForSelector('#loader.done', { state: 'attached', timeout: 180_000 });
const python = (code) => p.evaluate((c) => pyodide.runPython(c), code);
const image = async (box, name) => t.save(name, await p.locator(`${box} img`).last().getAttribute('src'));

t.phase('load');
await p.evaluate(() => { unlock(1); goTo(1); });
await p.locator('#otuFile').setInputFiles(input(`${set}_counts.tsv`));
await p.locator('#metaFile').setInputFiles(input(`${set}_metadata.tsv`));
await p.locator('#loadBtn').click();
await p.waitForTimeout(2500);
t.save('import.txt', await p.locator('.step-pane.active').innerText());

t.phase('alpha');
await p.evaluate(() => { unlock(5); goTo(3); });
t.save('alpha_before.txt', await p.locator('.step-pane.active').innerText());
await p.locator('#alphaBtn').click();
await p.waitForTimeout(4000);
t.save('alpha.txt', await p.locator('.step-pane.active').innerText());
await image('.step-pane.active', 'alpha_figure.txt');
t.save('alpha_stats.json', await python('alpha_diversity("Shannon", "group")').then((x) => JSON.parse(x).stats));
t.save('alpha_internal.tsv', await python(`
import pandas as pd
_t = _active()
"\\n".join(f"{s}\\t{float(v)!r}" for s, v in zip(_t.index, _alpha_metric(_t, "Shannon")))`));

t.phase('beta');
await p.evaluate(() => goTo(4));
for (const method of ['PCoA', 'NMDS']) {
  await p.selectOption('#betaMethod', method);
  await p.locator('#betaBtn').click();
  await p.waitForTimeout(4000);
  await image('.step-pane.active', `beta_${method}.txt`);
}
t.save('beta.txt', await p.locator('.step-pane.active').innerText());
t.save('bray_internal.tsv', await python(`
_d = _distance(_t, "Bray-Curtis")
"\\n".join(["\\t".join(["", *map(str, _t.index)])] + ["\\t".join([str(s), *[repr(float(x)) for x in r]]) for s, r in zip(_t.index, _d)])`));
t.save('downloads.json', await p.evaluate(() => [...document.querySelectorAll('a[download],button')].map((e) => e.innerText).filter((x) => /download|save|export|svg|png|pdf/i.test(x))));
await t.close();
