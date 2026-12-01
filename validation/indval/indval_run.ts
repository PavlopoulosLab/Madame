// MADAME side of the indicator species validation: runs lib/methods/indval on the inputs written by indval_ref.R.
// Build + run from validation/: see run.sh.
import { readFileSync, writeFileSync } from 'node:fs';
import { indval } from '../../app/src/lib/methods/indval';

const perms = +(process.env.NPERM ?? 9999);
const read = (f: string) => readFileSync(f, 'utf8').trim().split('\n').map((l) => l.split('\t'));
const cfgs: [string, string][] = [['dietswap_nat', 'single'], ['dietswap_bmi', 'single'], ['dietswap_bmi', 'comb'], ['dietswap_bmi', 'combk1'],
  ['ibd_diag', 'single'], ['ibd_subtype', 'single'], ['ibd_subtype', 'comb'], ['ibd_subtype', 'combk1']];
for (const [set, mode] of cfgs) {
  const tag = `${set}_${mode}`;
  const rows = read(`indval/${set}_input.tsv`);
  const samples = rows[0].slice(1), taxa = rows.slice(1).map((r) => r[0]);
  const X = rows.slice(1).map((r) => r.slice(1).map(Number));
  const gmap = new Map(read(`indval/${set}_groups.tsv`).slice(1).map((r) => [r[0], r[1]] as [string, string]));
  const cluster = samples.map((s) => gmap.get(s)!);
  const levels = readFileSync(`indval/${set}_levels.txt`, 'utf8').trim().split('\n');
  const t0 = Date.now();
  const r = indval(X, cluster, { levels, combinations: mode !== 'single', maxOrder: mode === 'combk1' ? levels.length - 1 : undefined, perms, seed: 7 });
  const el = (Date.now() - t0) / 1000;
  const out = ['taxon\tcombo\tA\tB\tstat\tbest\tp\tq'];
  taxa.forEach((t, i) => r.combos.forEach((c, k) => out.push([t, c, r.A[i][k], r.B[i][k], r.stat[i][k], r.combos[r.best[i]] ?? 'NA', Number.isFinite(r.p[i]) ? r.p[i] : 'NA', Number.isFinite(r.q[i]) ? r.q[i] : 'NA'].join('\t'))));
  writeFileSync(`indval/${tag}_madame.tsv`, out.join('\n'));
  console.log(`${tag}: ${taxa.length} taxa x ${samples.length} samples, ${r.combos.length} combinations, ${perms} permutations in ${el.toFixed(1)} s`);
}
