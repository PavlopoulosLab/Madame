// Step 1 of the SVM validation. Writes the tables, the folds and MADAME's results to work/. Run from validation/svm (see REPORT.md).
import { mkdirSync, writeFileSync } from 'node:fs';
import { aucDeLong, makeFolds } from '../../app/src/lib/methods/ml';
import { classWeights, fitScaler } from '../../app/src/lib/ml/prep';
import { gram, radial, solveDual, usualGamma, svmLinear, svmRadial } from '../../app/src/lib/ml/learners/svm';
import { mulberry32, randNormal } from '../../app/src/lib/stats/stats';
import { panel } from '../cross_cohort/data';

mkdirSync('work', { recursive: true });
const save = (f: string, o: unknown) => writeFileSync(`work/${f}.json`, JSON.stringify(o));
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const prep = { norm: 'log.std' as const, minMax: 0.001, minPrevalence: 0, top: 0 };

// ---------- 1. one fit, on tables that are ready for it ----------
interface Table { name: string; X: Float64Array[]; y: number[]; Xt: Float64Array[] }
function made(name: string, n: number, p: number, row: (rng: () => number, v: number, j: number) => number, label: (i: number) => number, seed: number): Table {
  const rng = mulberry32(seed), y = range(n).map(label), draw = (v: number) => Float64Array.from({ length: p }, (_, j) => row(rng, v, j));
  return { name, y, X: y.map(draw), Xt: range(100).map((i) => draw(i % 2)) };
}
const half = (i: number) => i % 2, separable = made('separable', 80, 5, (r, v, j) => randNormal(r) + (j < 2 ? 6 * v : 0), half, 1);
const overlap = made('overlapping', 200, 10, (r, v, j) => randNormal(r) + (j < 3 ? 0.7 * v : 0), half, 2);
const rare = made('1 to 9 classes', 200, 10, (r, v, j) => randNormal(r) + (j < 3 ? v : 0), (i) => Number(i % 10 === 0), 3);
const wide = made('more features than samples', 60, 300, (r, v, j) => randNormal(r) + (j < 10 ? 0.8 * v : 0), half, 4);
const noise = made('noise', 100, 20, (r) => randNormal(r), half, 5);
// every sample three times, and a few of the copies with the other label: kernels that are exactly singular
const third = made('each sample three times', 50, 6, (r, v, j) => randNormal(r) + (j < 2 ? v : 0), half, 6);
const copies: Table = { ...third, X: range(150).map((i) => third.X[i % 50]), y: range(150).map((i) => (i < 8 ? 1 - third.y[i] : third.y[i % 50])) };
const plane = (name: string, seed: number, point: (r: () => number, i: number) => [number, number, number]): Table => {
  const rng = mulberry32(seed), all = range(300).map((i) => point(rng, i));
  return { name, X: all.slice(0, 200).map((q) => Float64Array.of(q[0], q[1])), y: all.slice(0, 200).map((q) => q[2]), Xt: all.slice(200).map((q) => Float64Array.of(q[0], q[1])) };
};
const circles = plane('circles', 7, (r, i) => { const a = 2 * Math.PI * r(), d = (i % 2 ? 1 : 2) + 0.25 * randNormal(r); return [d * Math.cos(a), d * Math.sin(a), i % 2]; });
const xor = plane('XOR', 8, (r, i) => { const a = i % 2, b = (i >> 1) % 2; return [a + 0.25 * randNormal(r), b + 0.25 * randNormal(r), a ^ b]; });
const { data } = panel('Species'), crcRows = data.slice(0, 4).flatMap((d) => d.rel), crcY = data.slice(0, 4).flatMap((d) => d.y), scale = fitScaler(crcRows, crcY, crcRows[0].length, prep);
const crc: Table = { name: 'CRC, four cohorts, species', X: scale.apply(crcRows), y: crcY, Xt: scale.apply(data[4].rel) };
const tables = [separable, overlap, rare, wide, noise, copies, circles, xor, crc];

const fits = tables.flatMap((t, at) => {
  const n = t.y.length, sign = Int8Array.from(t.y, (v) => (v ? 1 : -1)), usual = usualGamma(t.X), G = gram(t.X, t.X), Gt = gram(t.Xt, t.X), sq = (X: Float64Array[]) => Float64Array.from(X, (r) => r.reduce((a, b) => a + b * b, 0));
  return [0, usual / 4, usual, usual * 4].flatMap((gamma) => {
    const K = gamma ? radial(G, sq(t.X), sq(t.X), gamma) : G, Kt = gamma ? radial(Gt, sq(t.Xt), sq(t.X), gamma) : Gt;
    return [0.01, 1, 30].flatMap((C) => (['none', 'balanced'] as const).flatMap((mode) => [1e-3, 1e-8].map((tolerance) => {
      const weight = classWeights(t.y, mode), s = solveDual(K, sign, Float64Array.from(weight, (w) => C * w), tolerance), at2 = (k: Float64Array, m: number) => range(m).map((i) => s.coef.reduce((v, c, j) => v + c * k[i * n + j], s.b));
      return { table: at, gamma, C, mode, w0: weight[t.y.indexOf(0)], w1: weight[t.y.indexOf(1)], tolerance, coef: [...s.coef], b: s.b, objective: s.objective, steps: s.steps, converged: s.converged, train: at2(K, n), test: at2(Kt, t.Xt.length) };
    })));
  });
});
save('tables', tables.map((t) => ({ name: t.name, X: t.X.map((r) => [...r]), y: t.y, Xt: t.Xt.map((r) => [...r]) })));
save('fits', fits);
tables.forEach((t, i) => { for (const [k, X] of [['train', t.X], ['test', t.Xt]] as const) writeFileSync(`work/t${i}_${k}.tsv`, X.map((r, q) => [k === 'train' ? t.y[q] : 0, ...r].join('\t')).join('\n')); });
writeFileSync('work/settings.tsv', fits.map((f, i) => ({ f, i })).filter(({ f }) => f.tolerance === 1e-8).map(({ f, i }) => [i, f.table, f.gamma, f.C, f.w0, f.w1].join('\t')).join('\n'));
console.log('single fits:', fits.length, 'not converged:', fits.filter((f) => !f.converged).length, 'most steps:', Math.max(...fits.map((f) => f.steps)));

// ---------- 2. the whole procedure: screen, scale, search on inner folds, fit, test ----------
const inner = (y: number[], seed: number) => { const f = makeFolds(y, 5, mulberry32(seed)); return range(5).map((k) => ({ train: range(y.length).filter((i) => f[i] !== k), test: range(y.length).filter((i) => f[i] === k) })); };
const whole = data.flatMap((test, c) => {
  const rest = data.filter((_, i) => i !== c), rows = rest.flatMap((d) => d.rel), y = rest.flatMap((d) => d.y), splits = inner(y, 1);
  return [svmLinear, svmRadial].flatMap((L) => (['none', 'balanced'] as const).map((mode) => {
    const m = L.fit(rows, y, rows[0].length, { inner: splits, prep, seed: 1, classWeight: mode }), score = m.score(test.rel);
    return { cohort: test.name, c, model: L.id, mode, tuned: m.tuned, tried: m.tried, innerScore: m.innerScore, score, auc: aucDeLong(score, test.y).auc };
  }));
});
save('whole', { data: data.map((d) => ({ name: d.name, rel: d.rel.map((r) => [...r]), y: d.y })), inner: data.map((_, c) => inner(data.filter((_, i) => i !== c).flatMap((d) => d.y), 1)), results: whole });
for (const w of whole) console.log(w.cohort, w.model, w.mode, JSON.stringify(w.tuned), w.auc.toFixed(4));

// ---------- 3. nothing to learn ----------
const nothing = range(100).map((s) => {
  const rng = mulberry32(1000 + s), y = range(60).map(half), row = () => Float64Array.from({ length: 30 }, () => randNormal(rng)), X = y.map(row), Xt = range(200).map(row), yt = range(200).map(half);
  return [svmLinear, svmRadial].map((L) => { const m = L.fit(X, y, 0, { inner: inner(y, s), prep, seed: s, classWeight: 'none' }); return { test: aucDeLong(m.score(Xt), yt).auc, inner: aucDeLong(m.innerScore, y).auc }; });
});
save('null', nothing);

// ---------- 4. processor time of a complete fit (search on 5 inner folds and the last fit) ----------
for (const [n, p] of [[551, 200], [150, 80]]) {
  const t = made('', n, p, (r, v, j) => 10 ** (randNormal(r) - 3 + (j < 10 ? 0.3 * v : 0)), half, 9), ms = (L: typeof svmLinear) => { const a = process.cpuUsage().user, m = L.fit(t.X, t.y, p, { inner: inner(t.y, 1), prep, seed: 1, classWeight: 'none' }); return `${Math.round((process.cpuUsage().user - a) / 1000)} ms (${JSON.stringify(m.tuned)})`; };
  console.log(`${n} x ${p}: linear ${ms(svmLinear)}, radial ${ms(svmRadial)}`);
}
