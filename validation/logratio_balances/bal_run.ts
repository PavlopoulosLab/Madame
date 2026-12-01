// MADAME side of the coda4microbiome validation.
//   node build/bal_run.mjs inputs   → writes the analysed matrices (60 most prevalent taxa) and outcomes
//   node build/bal_run.mjs run      → runs codaGlmnet with R's fold assignment and writes the results
//   THRESH=1e-14 node build/bal_run.mjs run   → the same with a tighter coordinate-descent threshold (default 1e-10)
import { readFileSync, writeFileSync } from 'node:fs';
import { codaGlmnet, topPrevalent } from '../../app/src/lib/methods/balances';

const dir = 'logratio_balances';
const readTsv = (f: string) => readFileSync(f, 'utf8').trim().split('\n').map((l) => l.split('\t'));
const cases = [
  { id: 'dietswap', counts: 'data/dietswap_counts.tsv', groups: 'data/dietswap_groups.tsv', b: 'AFR', nfolds: 10 },
  { id: 'smokers', counts: 'data/smokers_counts.tsv', groups: 'data/smokers_groups.tsv', b: 'smoker', nfolds: 10 },
  { id: 'ibd_auc', counts: 'data/ibd_sim_counts.tsv', groups: 'data/ibd_sim_groups.tsv', b: 'IBD', nfolds: 5 },
  { id: 'ibd_gauss', counts: 'data/ibd_sim_counts.tsv', groups: 'data/ibd_sim_meta.tsv', numeric: 'calprotectin', nfolds: 10 },
];
const mode = process.argv[2];
for (const c of cases) {
  const T = readTsv(c.counts);
  const samples = T[0].slice(1), feats = T.slice(1).map((r) => r[0]), counts = T.slice(1).map((r) => r.slice(1).map(Number));
  const G = readTsv(c.groups), col = c.numeric ? G[0].indexOf(c.numeric) : 1;
  const lab = new Map(G.slice(1).map((r) => [r[0], r[col]]));
  const idx = samples.map((_, j) => j).filter((j) => lab.has(samples[j]) && lab.get(samples[j]) !== '');
  const y = idx.map((j) => (c.numeric ? Math.log(Number(lab.get(samples[j]))) : lab.get(samples[j]) === c.b ? 1 : 0));
  const top = topPrevalent(counts, idx, 60);
  const x = idx.map((j) => top.map((i) => counts[i][j]));
  if (mode === 'inputs') {
    writeFileSync(`${dir}/${c.id}_x.tsv`, ['sample\t' + top.map((i) => feats[i]).join('\t'), ...x.map((r, s) => samples[idx[s]] + '\t' + r.join('\t'))].join('\n') + '\n');
    writeFileSync(`${dir}/${c.id}_y.tsv`, ['sample\ty', ...y.map((v, s) => `${samples[idx[s]]}\t${v}`)].join('\n') + '\n');
    continue;
  }
  const foldid = readTsv(`${dir}/${c.id}_foldid.tsv`).slice(1).map((r) => Number(r[1]) - 1);
  const t0 = performance.now();
  const r = codaGlmnet(x, y, { family: c.numeric ? 'gaussian' : 'binomial', foldid, thresh: Number(process.env.THRESH ?? 1e-10) });
  const ms = performance.now() - t0;
  const rMin = codaGlmnet(x, y, { family: c.numeric ? 'gaussian' : 'binomial', foldid, rule: 'lambda.min' });
  const own = codaGlmnet(x, y, { family: c.numeric ? 'gaussian' : 'binomial', seed: 1, nfolds: c.nfolds });
  writeFileSync(`${dir}/${c.id}_madame_cv.tsv`, ['lambda\tcvm\tcvsd\tnzero', ...r.lambda.map((l, t) => `${l}\t${r.cvm[t]}\t${r.cvsd[t]}\t${r.nzero[t]}`)].join('\n') + '\n');
  writeFileSync(`${dir}/${c.id}_madame_coef.tsv`, ['taxon\tcoef\tcoef_norm\tcoef_min', ...top.map((i, t) => `${feats[i]}\t${r.coef[t]}\t${r.coefNorm[t]}\t${rMin.coef[t]}`)].join('\n') + '\n');
  writeFileSync(`${dir}/${c.id}_madame_pred.tsv`, ['sample\tpred\tcv_pred\tscore', ...idx.map((j, s) => `${samples[j]}\t${r.pred[s]}\t${r.cvPred[s]}\t${r.score[s]}`)].join('\n') + '\n');
  writeFileSync(`${dir}/${c.id}_madame_summary.tsv`, ['key\tvalue', `measure\t${r.measure}`, `nlambda\t${r.lambda.length}`, `lambda_min\t${r.lambda[r.iMin]}`, `lambda_1se\t${r.lambda[r.i1se]}`, `i1se\t${r.i1se + 1}`, `imin\t${r.iMin + 1}`,
    `intercept\t${r.intercept}`, `apparent\t${r.apparent}`, `cv_auc\t${r.cvAuc}`, `cv_cor\t${r.cvCor}`, `ntaxa\t${r.taxa.length}`, `nratios\t${r.ratios.length}`, `ms\t${ms.toFixed(0)}`,
    `own_folds_ntaxa\t${own.taxa.length}`, `own_folds_cv\t${c.numeric ? own.cvCor : own.cvAuc}`].join('\n') + '\n');
  console.log(`${c.id}: ${r.measure}, ${r.lambda.length} λ, 1se idx ${r.i1se + 1}, ${r.taxa.length} taxa, apparent ${r.apparent.toFixed(4)}, cv ${(c.numeric ? r.cvCor : r.cvAuc).toFixed(4)}, ${ms.toFixed(0)} ms`);
}
