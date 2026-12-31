// Does a saved session give the same analysis back in a fresh browser? Only MADAME and BioInCode offer a session file.
// Usage: BENCH_TMP=... node run_session.mjs   (after run_all.sh)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { open, RAW, URLS } from './common.mjs';
const line = (text, re) => text.split('\n').find((l) => re.test(l)) ?? 'not found';
for (const set of ['smokers', 'twins']) {
  const before = (tool, file) => readFileSync(join(RAW, `${tool}_${set}_run1`, file), 'utf8');
  {
    const t = await open('madame', set, 'session'), p = t.page;
    await p.getByRole('banner').locator('input[type=file]').setInputFiles(join(RAW, `madame_${set}_run1`, 'session.json'));
    await p.waitForTimeout(3000);
    await p.goto(`${URLS.madame}#beta`); await p.waitForTimeout(7000);
    const now = line(await p.locator('main').innerText(), /PERMANOVA \(/), old = line(before('madame', 'beta.txt'), /PERMANOVA \(/);
    await p.goto(`${URLS.madame}#differential`); await p.waitForTimeout(9000);
    await t.download(() => p.getByRole('button', { name: 'Download TSV' }).click(), 'differential.tsv');
    const same = readFileSync(join(t.dir, 'differential.tsv'), 'utf8') === before('madame', 'differential.tsv');
    t.save('session_check.json', { samePermanovaLine: now === old, line: now, sameDifferentialTable: same });
    console.log('madame', set, now === old, same);
    await t.close();
  }
  {
    const t = await open('bioincode', set, 'session'), p = t.page;
    await p.selectOption('#ql-lang-select', 'en'); await p.waitForTimeout(1500);
    await p.goto(`${URLS.bioincode}#/cargar`); await p.waitForTimeout(2500);
    await p.locator('#app-view input[accept*=json]').setInputFiles(join(RAW, `bioincode_${set}_run1`, 'session.json'));
    await p.getByRole('button', { name: 'Replace session' }).click();
    await p.waitForTimeout(3500);
    const files = (await p.locator('#app-view').innerText()).includes('Taxon × sample counts (');
    await p.goto(`${URLS.bioincode}#/beta`); await p.waitForTimeout(5000);
    const norm = await p.locator('#app-view select').filter({ has: p.locator('option[value=prop]') }).inputValue();
    const now = line(await p.locator('#app-view').innerText(), /^group\t1\t[\d.]+\t[\d.]+\t[\d.]+\t/), old = line(before('bioincode', 'beta.txt'), /^group\t1\t[\d.]+\t[\d.]+\t[\d.]+\t/);
    await p.goto(`${URLS.bioincode}#/diferencial`); await p.waitForTimeout(4000);
    const text = await p.locator('#app-view').innerText();
    t.save('session_check.json', { tablesRestored: files, normalisationAfterwards: norm, permanovaBefore: old, permanovaAfter: now, differential: text.slice(0, 1500) });
    console.log('bioincode', set, files, norm, '|', old, '|', now);
    await t.close();
  }
}
