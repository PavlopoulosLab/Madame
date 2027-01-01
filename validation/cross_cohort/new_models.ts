// Support vector machines and gradient boosting on the five cohorts (REPORT.md, section 9), with the code of the page "Cross-study
// validation". The panel is chosen on the training cohorts, from the table of 484 species.
// node new_models.mjs OUTDIR loso MODEL SEED | matrix MODEL | null MODEL FIRST LAST | tables     (MODEL: an id of lib/ml/learners)
import { readFileSync, writeFileSync } from 'node:fs';
import type { Dataset } from '../../app/src/lib/core/types';
import { crossData, crossSelection, crossStudyML, type CrossData, type CrossOutput } from '../../app/src/lib/ml/crossStudy';
import { LEARNERS } from '../../app/src/lib/ml/learners';
import { METRICS, differences, estimate, estimateCalibration, resamples, type Scored } from '../../app/src/lib/ml/metrics';
import { agreement } from '../../app/src/lib/ml/stability';
import type { MetricId, ModelId } from '../../app/src/lib/ml/types';
import { mulberry32, quantile } from '../../app/src/lib/stats/stats';
import { all, settings, studies } from './data';

const [out, what, model, ...args] = process.argv.slice(2);
type Rows = (string | number)[][];
const save = (name: string, rows: Rows) => writeFileSync(`${out}/${name}.tsv`, rows.map((r) => r.join('\t')).join('\n') + '\n');
const read = (name: string) => readFileSync(`${out}/${name}`, 'utf8').trimEnd().split('\n').map((l) => l.split('\t'));
const [head, ...lines] = read('unfiltered.tsv');
const table: Dataset = { ...all, samples: head.slice(1), features: lines.map((l) => l[0]), taxonomy: {}, counts: lines.map((l) => l.slice(1).map(Number)), isRelative: true };
const data = crossData(studies(table), settings('Species'));
const short = (c: string) => c.split('_')[0];

const predictions = (r: CrossOutput, seed: number): Rows => r.cells.flatMap((c) => c.runs.flatMap((run) => {
  if (c.error || run.error) throw Error(c.error || run.error);
  const t = r.studies[c.test];
  return run.prob.flatMap((p, k) => p.map((v, i) => [run.id, seed, c.scheme, c.scheme === 'loso' ? 'others' : r.studies[c.train[0]].name, t.name, c.panel.taxa.length, k + 1, t.samples[i], t.y[i], run.score[k][i], v]));
}));

if (what === 'loso') {
  const seed = Number(args[0]), r = await crossStudyML(data, [LEARNERS[model as ModelId]], { schemes: ['loso'], seed });
  save(`npred_${model}_${seed}`, predictions(r, seed));
  save(`nfit_${model}_${seed}`, r.cells.map((c) => [model, seed, r.studies[c.test].name, c.panel.taxa.length, JSON.stringify(c.runs[0].folds[0].tuned), (c.runs[0].fitMs / 1000).toFixed(2), (c.runs[0].predictMs / 1000).toFixed(3)]));
  save(`nsel_${model}_${seed}`, crossSelection(r, model as ModelId).flatMap((t) => t.studies.map((s) => [model, seed, t.taxon, s.leftOut, s.status, s.rank, s.value])));
}
if (what === 'matrix') save(`nmatrix_${model}`, predictions(await crossStudyML(data, [LEARNERS[model as ModelId]], { schemes: ['within', 'transfer'], draws: 1 }), 1));

if (what === 'null') {
  const shuffle = (y: number[], rng: () => number) => { const v = [...y]; for (let i = v.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [v[i], v[j]] = [v[j], v[i]]; } return v; };
  for (let p = Number(args[0]); p <= Number(args[1]); p++) {
    const rng = mulberry32(1000 + p), d: CrossData = { ...data, studies: data.studies.map((s) => ({ ...s, y: shuffle(s.y, rng) })) };
    const r = await crossStudyML(d, [LEARNERS[model as ModelId]], { schemes: ['loso'], draws: 1 });
    save(`nnull_${model}_${p}`, r.cells.map((c) => [model, r.studies[c.test].name, p, c.metrics[model as ModelId]!.auroc.value.toFixed(6), (c.runs[0].fitMs / 1000).toFixed(2)]));
  }
}

// Result tables beside this file (new_*.tsv) and the tables of section 9 as Markdown. Every number comes from the saved predictions.
if (what === 'tables') {
  const MODELS: ModelId[] = ['lasso', 'enet', 'ridge', 'forest', 'svm_linear', 'svm_rbf', 'boosting'], NEW = MODELS.slice(4), SEEDS = [1, 2, 3, 4, 5], cohorts = data.studies.map((s) => s.name);
  const name = (m: ModelId) => LEARNERS[m].name, mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length, f2 = (v: number) => v.toFixed(2), f3 = (v: number) => v.toFixed(3), iv = (c: number[]) => `[${c.map(f2).join(', ')}]`, signed = (v: number) => (v > 0 ? '+' : '') + f3(v);
  const keep = (file: string, head: string[], rows: Rows) => writeFileSync(`cross_cohort/${file}.tsv`, [head, ...rows].map((r) => r.map((v) => (typeof v === 'number' ? Number(v.toPrecision(7)) : v)).join('\t')).join('\n') + '\n');
  const print = (title: string, head: string[], rows: Rows) => console.log([`\n**${title}**\n`, `| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n'));
  /** one list of probabilities per repeat of every test */
  const load = (file: string) => { const tests = new Map<string, { y: number[]; prob: number[][] }>(); for (const r of read(file)) { const k = `${r[2]} ${r[3]} ${r[4]}`, rep = Number(r[6]) - 1; if (!tests.has(k)) tests.set(k, { y: [], prob: [] }); const t = tests.get(k)!; (t.prob[rep] ??= []).push(Number(r[10])); if (!rep) t.y.push(Number(r[8])); } return tests; };
  const call = (p: number[][]) => p.map((v) => v.map((x) => Number(x >= 0.5))), draws = data.studies.map((s, k) => resamples(s.y, undefined, 2000, 1000 + k));
  const scored = MODELS.map((m) => { const t = load(`npred_${m}_1.tsv`); return cohorts.map((c, k) => { const { y, prob } = t.get(`loso others ${c}`)!; return { s: estimate(prob, call(prob), y, draws[k]), cal: estimateCalibration(prob, y, draws[k]).value }; }); });
  const means = (v: { s: Scored }[]): Scored => { const d = Object.fromEntries(METRICS.map((id) => [id, v[0].s.draws[id].map((_, b) => mean(v.map((x) => x.s.draws[id][b])))])) as Scored['draws']; return { draws: d, metrics: Object.fromEntries(METRICS.map((id) => [id, { value: mean(v.map((x) => x.s.metrics[id].value)), ci: [quantile(d[id], 0.025), quantile(d[id], 0.975)] as [number, number], repeats: [] as number[] }])) as Scored['metrics'] }; };
  const all5 = scored.map(means), versus = MODELS.slice(1).map((m, i) => differences([[m, all5[i + 1]], ['lasso', all5[0]]]));
  const seeds = MODELS.map((m) => SEEDS.map((s) => { const t = load(`npred_${m}_${s}.tsv`); return cohorts.map((c) => { const { y, prob } = t.get(`loso others ${c}`)!; return estimate(prob, call(prob), y, []).metrics.auroc.value; }); }));

  keep('new_metrics', ['model', 'cohort', 'n', 'cases', ...METRICS.flatMap((m) => [m, `${m}_lo`, `${m}_hi`]), 'citl', 'citl_lo', 'citl_hi', 'slope', 'slope_lo', 'slope_hi'],
    MODELS.flatMap((m, i) => [...cohorts.map((c, k): (string | number)[] => [m, c, data.studies[k].y.length, mean(data.studies[k].y) * data.studies[k].y.length, ...METRICS.flatMap((id) => [scored[i][k].s.metrics[id].value, ...scored[i][k].s.metrics[id].ci]), ...(['intercept', 'slope'] as const).flatMap((id) => [scored[i][k].cal[id].value, ...scored[i][k].cal[id].ci])]), [m, 'mean', 551, 291, ...METRICS.flatMap((id) => [all5[i].metrics[id].value, ...all5[i].metrics[id].ci]), '', '', '', '', '', '']]));
  keep('new_differences', ['model', 'reference', 'metric', 'difference', 'lo', 'hi'], versus.flatMap((v) => v.map((d) => [d.a, d.b, d.metric, d.value, ...d.ci])));
  keep('new_seeds', ['model', 'seed', ...cohorts, 'mean'], MODELS.flatMap((m, i) => SEEDS.map((s, k) => [m, s, ...seeds[i][k], mean(seeds[i][k])])));
  const table = (title: string, id: MetricId) => print(title, ['Model', ...cohorts.map(short), 'Mean'], MODELS.map((m, i) => [name(m), ...scored[i].map((c) => `${f3(c.s.metrics[id].value)} ${iv(c.s.metrics[id].ci)}`), `${f3(all5[i].metrics[id].value)} ${iv(all5[i].metrics[id].ci)}`]));
  table('AUROC', 'auroc'); table('Average precision', 'ap'); table('Brier score', 'brier');
  print('Sensitivity / specificity at a probability of 0.5', ['Model', ...cohorts.map(short), 'Mean', 'Balanced accuracy, mean'], MODELS.map((m, i) => [name(m), ...[...scored[i].map((c) => c.s), all5[i]].map((s) => `${f2(s.metrics.sensitivity.value)} / ${f2(s.metrics.specificity.value)}`), `${f3(all5[i].metrics.balanced.value)} ${iv(all5[i].metrics.balanced.ci)}`]));
  print('Calibration in the large; slope', ['Model', ...cohorts.map(short)], MODELS.map((m, i) => [name(m), ...scored[i].map((c) => `${c.cal.intercept.value > 0 ? '+' : ''}${f2(c.cal.intercept.value)}; ${f2(c.cal.slope.value)}`)]));
  print('Difference to the LASSO', ['Model', 'AUROC', 'Average precision', 'Balanced accuracy', 'Brier score'], versus.map((v, i) => [name(MODELS[i + 1]), ...(['auroc', 'ap', 'balanced', 'brier'] as MetricId[]).map((id) => { const d = v.find((x) => x.metric === id)!; return `${signed(d.value)} [${d.ci.map(signed).join(', ')}]`; })]));
  print('Five seeds, mean AUROC', ['Model', ...SEEDS.map((s) => `Seed ${s}`), 'Mean'], MODELS.map((m, i) => [name(m), ...seeds[i].map((v) => f3(mean(v))), f3(mean(seeds[i].map(mean)))]));

  // species: how many of the five models select it, and how alike the lists of the 20 most important are
  const sel = MODELS.map((m) => SEEDS.map((s) => read(`nsel_${m}_${s}.tsv`))), chosen = (rows: string[][]) => { const n = new Map<string, number>(); for (const r of rows) if (r[4] === 'selected') n.set(r[2], (n.get(r[2]) ?? 0) + 1); return n; };
  const counts = sel.map((v) => chosen(v[0])), species = [...new Set(counts.flatMap((c) => [...c.keys()]))], total = (t: string) => counts.reduce((a, c) => a + (c.get(t) ?? 0), 0);
  species.sort((a, b) => total(b) - total(a) || a.localeCompare(b));
  keep('new_selection', ['species', ...MODELS], species.map((t) => [t, ...counts.map((c) => c.get(t) ?? 0)]));
  const top = (rows: string[][], c: string) => rows.filter((r) => r[3] === c && Number(r[5]) <= 20 && Number(r[6]) !== 0).map((r) => r[2]), offered = (rows: string[][]) => new Set(rows.filter((r) => ['selected', 'not selected'].includes(r[4])).map((r) => r[2])).size;
  print('Stability (seed 1)', ['Model', 'Species selected in all 5', 'in at least 3', 'in any', 'Index of the 20 most important, cohorts left out', 'the same, five seeds'], MODELS.map((m, i) => { const n = [...counts[i].values()], k = offered(sel[i][0]); return [name(m), n.filter((v) => v === 5).length, n.filter((v) => v >= 3).length, n.length, f2(agreement(cohorts.map((c) => top(sel[i][0], c)), k)), f2(mean(cohorts.map((c) => agreement(sel[i].map((r) => top(r, c)), k))))]; }));
  print('Species selected by all models', ['Species', ...MODELS.map(name)], species.filter((t) => counts.every((c) => (c.get(t) ?? 0) >= 4)).map((t) => [`*${t}*`, ...counts.map((c) => `${c.get(t)}/5`)]));

  const nulls = NEW.map((m) => Array.from({ length: 20 }, (_, k) => read(`nnull_${m}_${k + 1}.tsv`).map((r) => Number(r[3]))));
  keep('new_null', ['model', 'permutation', ...cohorts, 'mean'], NEW.flatMap((m, i) => nulls[i].map((v, k) => [m, k + 1, ...v, mean(v)])));
  print('Shuffled labels, mean AUROC of the five cohorts', ['Model', 'Mean of 20', 'Lowest', 'Highest', 'Real labels'], NEW.map((m, i) => { const v = nulls[i].map(mean); return [name(m), f3(mean(v)), f3(Math.min(...v)), f3(Math.max(...v)), f3(all5[MODELS.indexOf(m)].metrics.auroc.value)]; }));

  const matrix = MODELS.map((m) => [...load(`nmatrix_${m}.tsv`)].map(([k, t]) => [...k.split(' '), estimate(t.prob, call(t.prob), t.y, []).metrics.auroc.value] as [string, string, string, number]));
  keep('new_matrix', ['model', 'scheme', 'train', 'test', 'auroc'], MODELS.flatMap((m, i) => matrix[i].map((r) => [m, ...r])));
  print('Mean AUROC by kind of test', ['Model', 'Within a cohort', 'One cohort to another', 'Leave one cohort out'], MODELS.map((m, i) => [name(m), ...['within', 'transfer'].map((s) => f3(mean(matrix[i].filter((r) => r[0] === s).map((r) => r[3])))), f3(all5[i].metrics.auroc.value)]));
}
