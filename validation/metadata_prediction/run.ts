// Does the microbiome add to the metadata? Simulated data whose answer is known, and the five cohorts.
// node run.mjs OUTDIR sim MODEL FIRST LAST | crc MODEL SCHEME     (built and run from validation/, see REPORT.md)
import { LEARNERS } from '../../app/src/lib/ml/learners';
import { compareSources } from '../../app/src/lib/ml/evaluate';
import { METRICS } from '../../app/src/lib/ml/metrics';
import { makePlan } from '../../app/src/lib/ml/plan';
import type { ModelId } from '../../app/src/lib/ml/types';
import { cohorts, community, mulberry32, randNormal, save } from '../model_comparison/common';

const [out, what, model, a = '', b = ''] = process.argv.slice(2), learner = LEARNERS[model as ModelId];
/** metadata: weight of two metadata variables in the risk; microbes: weight of a hidden state that moves ten taxa; follow: the taxa follow the metadata instead */
const WORLDS = { 'metadata carry all': [1.5, 0, 0], 'taxa carry more': [1, 1.5, 0], 'taxa repeat the metadata': [1.5, 0, 1], nothing: [0, 0, 0] } as const;

if (what === 'sim') {
  const rows: (string | number)[][] = [];
  for (let seed = Number(a); seed <= Number(b); seed++) for (const [world, [wm, wt, follow]] of Object.entries(WORLDS)) {
    const rng = mulberry32(seed), n = 200, age = Array.from({ length: n }, () => randNormal(rng)), sex = age.map(() => Number(rng() < 0.5)), state = age.map(() => randNormal(rng));
    const y = age.map((v, i) => Number(rng() < 1 / (1 + Math.exp(-(wm * v + wm * (sex[i] - 0.5) + wt * state[i]))))), t = community(n, 80, rng, (i, j) => (j < 10 ? (j % 2 ? 1 : -1) * (follow ? age[i] : state[i]) : 0));
    const design = { rows: t.rows.map((r, i) => Float64Array.from([...r, 50 + 10 * age[i], sex[i]])), names: [...t.names, 'age', 'sex: m'], taxa: 80 };
    const m = await compareSources(design, y, y.map((_, i) => `s${i}`), makePlan(y, { scheme: 'kfold', folds: 5, repeats: 2, innerFolds: 5, seed }), learner, { draws: 500 });
    const d = m.differences.filter((x) => x.a === 'both' && x.b === 'metadata'), of = (id: string) => d.find((x) => x.metric === id)!;
    for (const s of m.sources) if (s.run.error) throw Error(s.run.error);
    rows.push([model, world, seed, ...m.sources.map((s) => s.metrics.auroc.value), ...['auroc', 'ap', 'brier'].flatMap((id) => [of(id).value, ...of(id).ci]), m.sources[0].calibration.slope.value, m.sources[2].calibration.slope.value]);
  }
  save(out, `meta_sim_${model}_${a}`, ['model', 'world', 'seed', 'metadata', 'microbiome', 'both', ...['auroc', 'ap', 'brier'].flatMap((m) => [m, `${m}_lo`, `${m}_hi`]), 'slope_metadata', 'slope_both'], rows);
}
if (what === 'crc') {
  // age, sex and BMI; complete cases chosen before the splits
  const q = cohorts(['age', 'gender', 'BMI']), plan = makePlan(q.y, { scheme: a as 'kfold', folds: 5, repeats: 5, innerFolds: 5, seed: 1, studies: q.study });
  const m = await compareSources(q.design, q.y, q.samples, plan, learner), key = [model, a];
  for (const s of m.sources) if (s.run.error) throw Error(s.run.error);
  save(out, `meta_crc_${model}_${a}`, ['model', 'scheme', 'what', 'metric', 'value', 'lo', 'hi'], [
    ...m.sources.flatMap((s) => [...METRICS.map((id) => [...key, s.name, id, s.metrics[id].value, ...s.metrics[id].ci]), ...(['intercept', 'slope'] as const).map((id) => [...key, s.name, `calibration ${id}`, s.calibration[id].value, ...s.calibration[id].ci])]),
    ...m.differences.map((d) => [...key, `${d.a} minus ${d.b}`, d.metric, d.value, ...d.ci]), ...m.calibrationDifferences.map((d) => [...key, `${d.a} minus ${d.b}`, `calibration ${d.metric}`, d.value, ...d.ci])]);
  if (model === 'lasso' && a === 'kfold') {
    save(out, 'meta_crc_samples', ['cohort', 'samples of the comparison', 'complete', 'controls', 'CRC'], q.byStudy.map((r) => [r.level, r.eligible, r.n.used, ...r.after])); console.log(q.all.n, q.loss, q.notes);
    save(out, 'meta_crc_in', ['i', 'y', ...q.design.names.slice(q.design.taxa), 'repeat', 'split', 'inner', 'p'], plan.repeats.flatMap((splits, r) => splits.flatMap((s, k) => s.test.map((i) => [i, q.y[i], ...q.design.rows[i].slice(q.design.taxa), r, k, -1, m.sources[0].run.prob[r][i]]))));
  }
}
