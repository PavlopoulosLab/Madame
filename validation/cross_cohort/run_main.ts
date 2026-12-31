// LOSO, 5 x 5 transfer and within-cohort cross-validation with the app's own task and forest.
// node run_main.mjs OUTDIR RANK MODEL   (RANK Species|Genus, MODEL lasso|enet|ridge|forest)
import { writeFileSync, existsSync } from 'node:fs';
import { TASKS } from '../../app/src/workers/tasks';
import { aucDeLong, forestTrainTest, makeFolds, trainTest } from '../../app/src/lib/methods/ml';
import { mulberry32 } from '../../app/src/lib/stats/stats';
import { opts, others, panel, settings, studies } from './data';

const [out, rank, model] = process.argv.slice(2);
const { taxa, data } = panel(rank);
const table = `${out}/panel_${rank}.tsv`;
if (!existsSync(table)) writeFileSync(table, [['sample', 'cohort', 'y', ...taxa].join('\t'), ...data.flatMap((d) => d.rel.map((r, i) => [d.samples[i], d.name, d.y[i], ...r].join('\t')))].join('\n') + '\n');
const rows: (string | number)[][] = [], pred: (string | number)[][] = [];
const row = (scheme: string, train: string, test: string, a: { auc: number; se: number; ci: number[] }) => rows.push([rank, model, scheme, train, test, a.auc.toFixed(6), a.ci[0].toFixed(6), a.ci[1].toFixed(6), a.se.toFixed(6)]);
const t0 = Date.now();
const pool = (b: number) => { const tr = others(data, b); return [tr.flatMap((d) => d.rel), tr.flatMap((d) => d.y)] as const; };
if (model === 'forest') {
  data.forEach((d, a) => {
    // within: 5 folds x 2 repeats, votes averaged over repeats
    const rng = mulberry32(1), votes = d.y.map(() => 0);
    for (let r = 0; r < 2; r++) {
      const fold = makeFolds(d.y, 5, rng);
      for (let f = 0; f < 5; f++) {
        const at = (keep: boolean) => d.y.map((_, i) => i).filter((i) => (fold[i] !== f) === keep);
        const tr = at(true), te = at(false);
        forestTrainTest(tr.map((i) => d.rel[i]), tr.map((i) => d.y[i]), te.map((i) => d.rel[i]), te.map((i) => d.y[i])).pred.forEach((v, k) => { votes[te[k]] += v / 2; });
      }
    }
    row('within', d.name, d.name, aucDeLong(votes, d.y));
    data.forEach((e, b) => { if (a !== b) row('transfer', d.name, e.name, forestTrainTest(d.rel, d.y, e.rel, e.y).auc); });
  });
  data.forEach((d, b) => { const r = forestTrainTest(...pool(b), d.rel, d.y); row('loso', 'others', d.name, r.auc); r.pred.forEach((v, i) => pred.push([rank, model, d.name, d.samples[i], d.y[i], v.toFixed(6)])); });
} else {
  const o = opts({ lasso: 1, enet: 0.5, ridge: 0 }[model]!);
  const r = await TASKS.crossStudy({ studies: studies(), settings: settings(rank), rank, opts: o });
  const cell = (auc: number, ci: number[]) => ({ auc, ci, se: NaN });
  r.auc.forEach((l, a) => l.forEach((v, b) => row(a === b ? 'within' : 'transfer', r.names[a], r.names[b], cell(v, r.ci[a][b]))));
  data.forEach((d, b) => {
    // the same fit outside the task must give the same AUROC; its predictions go to the comparison with R
    const fit = trainTest(...pool(b), d.rel, d.y, o);
    if (fit.auc.auc !== r.loso[b] || fit.auc.ci[0] !== r.losoCi[b][0]) throw Error('the task and the direct fit differ');
    row('loso', 'others', d.name, fit.auc);
    fit.pred.forEach((v, i) => pred.push([rank, model, d.name, d.samples[i], d.y[i], v.toFixed(6)]));
  });
}
writeFileSync(`${out}/main_${rank}_${model}.tsv`, rows.map((r) => r.join('\t')).join('\n') + '\n');
writeFileSync(`${out}/pred_${rank}_${model}.tsv`, pred.map((r) => r.join('\t')).join('\n') + '\n');
console.log(rank, model, taxa.length, 'taxa', Math.round((Date.now() - t0) / 1000) + ' s', rows.filter((r) => r[2] === 'loso').map((r) => r[5]).join(' '));
