// node run.mjs OUTDIR sim FIRST LAST | crc     (built and run from validation/, see REPORT.md)
import { LEARNERS } from '../../app/src/lib/ml/learners';
import { evaluate } from '../../app/src/lib/ml/evaluate';
import { makePlan } from '../../app/src/lib/ml/plan';
import { basisOf, foldRanks, runAgreement, stability, topSet, TOP } from '../../app/src/lib/ml/stability';
import type { ModelRun } from '../../app/src/lib/ml/types';
import { cohorts, community, mulberry32, save, shuffle } from '../model_comparison/common';

const [out, what, a = '', b = ''] = process.argv.slice(2);
/** every fit of a run, for the same calculation elsewhere */
const fits = (key: (string | number)[], run: ModelRun) => { const r = foldRanks(run); return r.features.flatMap((f, i) => r.folds.map((_, k) => [...key, run.id, k, f, r.value[i][k], Number(r.used[i][k])])); };
const rows = (key: (string | number)[], run: ModelRun) => stability(run).map((s) => [...key, run.id, s.feature, s.selected, s.medianRank, s.rankQ1, s.rankQ3, s.median, Number.isNaN(s.direction) ? 'NA' : s.direction, s.sign, s.inTop]);
const HEAD = ['model', 'feature', 'selected', 'median_rank', 'q1', 'q3', 'median', 'direction', 'sign', 'in_top'];

if (what === 'sim') {
  // 150 taxa; 10 of them differ between the groups, 5 up and 5 down, by `effect` natural logs; 0: nothing to find
  const models = (['lasso', 'ridge', 'forest', 'boosting'] as const).map((m) => LEARNERS[m]), res: (string | number)[][] = [], long: (string | number)[][] = [], table: (string | number)[][] = [];
  for (let seed = Number(a); seed <= Number(b); seed++) for (const effect of [0, 1, 2]) {
    const rng = mulberry32(seed), y = shuffle(Array.from({ length: 120 }, (_, i) => i % 2), rng), true_ = new Set(shuffle(Array.from({ length: 150 }, (_, j) => j), rng).slice(0, 10)), order = [...true_];
    const d = community(120, 150, rng, (i, j) => (y[i] && true_.has(j) ? (order.indexOf(j) < 5 ? effect : -effect) : 0)), names = new Set(order.map((j) => `taxon ${j}`));
    const e = await evaluate(d, y, y.map((_, i) => `s${i}`), makePlan(y, { scheme: 'kfold', folds: 5, repeats: 2, innerFolds: 5, seed }), models, { draws: 2 });
    for (const run of e.runs) {
      if (run.error) throw Error(run.error);
      const g = runAgreement(run, 150), top = topSet(run, { kind: 'top', n: 10 }, 150)!, often = topSet(run, { kind: 'frequency', min: 0.8 }, 150)!, hit = (s: string[]) => s.filter((f) => names.has(f)).length;
      res.push([seed, effect, run.id, e.metrics[run.id].auroc.value, Number.isNaN(g.used) ? 'NA' : g.used, Number.isNaN(g.top) ? 'NA' : g.top, top.length, hit(top), often.length, hit(often)]);
      if (seed === 1) { long.push(...fits([effect], run)); table.push(...rows([effect], run)); }
    }
  }
  save(out, `stability_sim_${a}`, ['seed', 'effect', 'model', 'auroc', 'agreement_used', 'agreement_top', 'top10', 'top10_true', 'often', 'often_true'], res);
  if (a === '1') { save(out, 'stability_fits', ['effect', 'model', 'fold', 'feature', 'value', 'used'], long); save(out, 'stability_rows', ['effect', ...HEAD], table); }
}
if (what === 'crc') {
  // each cohort left out once: five fits per model
  const d = cohorts(), e = await evaluate(d.design, d.y, d.samples, makePlan(d.y, { scheme: 'study', folds: 0, repeats: 1, innerFolds: 5, seed: 1, studies: d.study }), [LEARNERS[a as 'lasso']], { draws: 2, shuffles: 3 }), run = e.runs[0];
  save(out, `stability_crc_${a}`, HEAD, rows([], run)); const g = runAgreement(run, d.design.taxa);
  console.log(a, basisOf(run), 'agreement: used', g.used.toFixed(2), `top ${TOP}`, g.top.toFixed(2), '|', topSet(run, { kind: 'top', n: 10 }, d.design.taxa)!.join(', '));
}
