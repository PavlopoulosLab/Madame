import { writeFileSync } from 'node:fs';
import { enetLogistic, aucDeLong, prCurve } from '../../app/src/lib/methods/ml';
import { mulberry32, randNormal } from '../../app/src/lib/stats/stats';
const rng = mulberry32(9);
const n = 80, p = 30;
const X = Array.from({ length: n }, () => Float64Array.from({ length: p }, () => randNormal(rng)));
const beta = Array.from({ length: p }, (_, j) => (j < 5 ? 1.2 - 0.3 * j : 0));
const y = X.map((x) => (rng() < 1 / (1 + Math.exp(-x.reduce((s, v, j) => s + v * beta[j], -0.3))) ? 1 : 0));
writeFileSync('ml/X.tsv', X.map((r) => Array.from(r).join('\t')).join('\n'));
writeFileSync('ml/y.tsv', y.join('\n'));
const out: string[] = ['alpha\tlambda\tb0\t' + Array.from({ length: p }, (_, j) => `b${j + 1}`).join('\t')];
for (const alpha of [1, 0.5, 0.1]) for (const lambda of [0.2, 0.08, 0.03, 0.01]) { const f = enetLogistic(X, y, lambda, alpha); out.push([alpha, lambda, f.b0, ...f.beta].join('\t')); }
writeFileSync('ml/enet_madame.tsv', out.join('\n'));
// metrics on noisy scores with ties
const s = y.map((v) => Math.round((v * 0.8 + randNormal(rng)) * 4) / 4);
const a = aucDeLong(s, y), pr = prCurve(s, y);
writeFileSync('ml/metrics_madame.tsv', `auc\tse\tlo\thi\tap\n${a.auc}\t${a.se}\t${a.ci[0]}\t${a.ci[1]}\t${pr.ap}`);
writeFileSync('ml/scores.tsv', s.join('\n'));
