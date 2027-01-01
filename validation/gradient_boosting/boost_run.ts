// Step 1 of the validation of the gradient boosted trees. Writes the tables and MADAME's results to work/. Run from
// validation/gradient_boosting (see REPORT.md).
import { mkdirSync, writeFileSync } from 'node:fs';
import { aucDeLong, makeFolds } from '../../app/src/lib/methods/ml';
import { classWeights, pick, screen } from '../../app/src/lib/ml/prep';
import { boost, boostedProbability, boosting, sortColumns } from '../../app/src/lib/ml/learners/boosting';
import { mulberry32, randNormal } from '../../app/src/lib/stats/stats';
import { panel } from '../cross_cohort/data';

mkdirSync('work', { recursive: true });
const save = (f: string, o: unknown) => writeFileSync(`work/${f}.json`, JSON.stringify(o));
const range = (n: number) => Array.from({ length: n }, (_, i) => i), half = (i: number) => i % 2;
const prep = { norm: 'log.std' as const, minMax: 0.001, minPrevalence: 0, top: 0 };

interface Table { name: string; X: Float64Array[]; y: number[]; Xt: Float64Array[]; yt: number[] }
function made(name: string, n: number, p: number, row: (rng: () => number, v: number, j: number) => number, label: (i: number) => number, seed: number): Table {
  const rng = mulberry32(seed), y = range(n).map(label), yt = range(1000).map(half), draw = (v: number) => Float64Array.from({ length: p }, (_, j) => row(rng, v, j));
  return { name, y, X: y.map(draw), yt, Xt: yt.map(draw) };
}
const plane = (name: string, seed: number, point: (r: () => number, i: number) => [number, number, number]): Table => {
  const rng = mulberry32(seed), all = range(1200).map((i) => point(rng, i)), part = all.map((q) => Float64Array.of(q[0], q[1], randNormal(rng), randNormal(rng)));
  return { name, X: part.slice(0, 200), y: all.slice(0, 200).map((q) => q[2]), Xt: part.slice(200), yt: all.slice(200).map((q) => q[2]) };
};
const { data } = panel('Species'), yuj = data.find((d) => d.name === 'YuJ_2015')!, zeller = data.find((d) => d.name === 'ZellerG_2014')!, kept = screen(yuj.rel, yuj.y, yuj.rel[0].length, prep);
const tables: Table[] = [
  made('normal, 3 of 10 informative', 200, 10, (r, v, j) => randNormal(r) + (j < 3 ? 0.7 * v : 0), half, 1),
  made('1 to 9 classes', 200, 10, (r, v, j) => randNormal(r) + (j < 3 ? v : 0), (i) => Number(i % 10 === 0), 2),
  made('more features than samples', 80, 200, (r, v, j) => randNormal(r) + (j < 10 ? 0.8 * v : 0), half, 3),
  made('many zeros', 200, 30, (r, v, j) => (r() < 0.6 - (j < 4 ? 0.25 * v : 0) ? 0 : Math.exp(randNormal(r))), half, 4),
  made('noise', 200, 20, (r) => randNormal(r), half, 5),
  plane('circles', 6, (r, i) => { const a = 2 * Math.PI * r(), d = (i % 2 ? 1 : 2) + 0.25 * randNormal(r); return [d * Math.cos(a), d * Math.sin(a), i % 2]; }),
  plane('XOR', 7, (r, i) => { const a = i % 2, b = (i >> 1) % 2; return [a + 0.25 * randNormal(r), b + 0.25 * randNormal(r), a ^ b]; }),
  { name: 'CRC, YuJ_2015 to ZellerG_2014, species', X: pick(yuj.rel, kept), y: yuj.y, Xt: pick(zeller.rel, kept), yt: zeller.y },
];
save('tables', tables.map((t) => ({ ...t, X: t.X.map((r) => [...r]), Xt: t.Xt.map((r) => [...r]) })));

// ---------- 1. without random subsets, and 2. with them ----------
const base = { rounds: 1, rate: 1, depth: 1, minLeaf: 1, rowShare: 1, columnShare: 1, l2: 0, seed: 1 }, wanted = [
  ...[1, 2, 3].flatMap((depth) => [1, 5, 20].map((minLeaf) => ({ ...base, depth, minLeaf }))),
  ...[1, 2, 3].flatMap((depth) => [0, 1, 10].flatMap((l2) => [5, 20].map((minLeaf) => ({ ...base, rounds: 100, rate: 0.1, depth, minLeaf, l2 })))),
  ...[1, 2, 3].flatMap((depth) => [1, 2, 3].map((seed) => ({ ...base, rounds: 100, rate: 0.1, depth, minLeaf: 5, rowShare: 0.8, columnShare: 0.5, seed }))),
];
save('fits', tables.flatMap((t, at) => wanted.flatMap((o) => (['none', 'balanced'] as const).map((mode) => {
  const weight = classWeights(t.y, mode), m = boost(sortColumns(t.X), t.y, weight, o), all = [...t.X, ...t.Xt];
  return { table: at, mode, ...o, prob: boostedProbability(m, all), base: m.base, trees: o.rounds === 1 || o.depth === 3 ? m.trees : [] };
}))));

// ---------- 3. seeds: both programs draw their own random subsets ----------
save('seeds', tables.map((t) => [0, 1].map((l2) => range(20).map((seed) => aucDeLong(boostedProbability(boost(sortColumns(t.X), t.y, t.y.map(() => 1), { rounds: 100, rate: 0.1, depth: 2, minLeaf: 5, rowShare: l2 ? 1 : 0.8, columnShare: 0.5, l2, seed }), t.Xt), t.yt).auc))));

// ---------- 4. the whole procedure, one study left out ----------
const inner = (y: number[], seed: number) => { const f = makeFolds(y, 5, mulberry32(seed)); return range(5).map((k) => ({ train: range(y.length).filter((i) => f[i] !== k), test: range(y.length).filter((i) => f[i] === k) })); };
const whole = data.flatMap((test, c) => {
  const rest = data.filter((_, i) => i !== c), rows = rest.flatMap((d) => d.rel), y = rest.flatMap((d) => d.y), splits = inner(y, 1);
  return [1, 2, 3, 4, 5].map((seed) => { const m = boosting.fit(rows, y, rows[0].length, { inner: splits, prep, seed, classWeight: 'none' }), score = m.score(test.rel); return { cohort: test.name, c, seed, tuned: m.tuned, score, auc: aucDeLong(score, test.y).auc }; });
});
save('whole', { data: data.map((d) => ({ name: d.name, rel: d.rel.map((r) => [...r]), y: d.y })), inner: data.map((_, c) => inner(data.filter((_, i) => i !== c).flatMap((d) => d.y), 1)), results: whole });
for (const w of whole) console.log(w.cohort, w.seed, w.tuned.depth, w.tuned.rounds, w.auc.toFixed(4));

// ---------- 5. nothing to learn ----------
save('null', range(100).map((s) => {
  const rng = mulberry32(1000 + s), y = range(60).map(half), row = () => Float64Array.from({ length: 30 }, () => randNormal(rng)), X = y.map(row), Xt = range(200).map(row), yt = range(200).map(half);
  const m = boosting.fit(X, y, 0, { inner: inner(y, s), prep, seed: s, classWeight: 'none' });
  return { test: aucDeLong(m.score(Xt), yt).auc, inner: aucDeLong(m.innerScore, y).auc };
}));

// ---------- 6. processor time of a complete fit (search on 5 inner folds and the last fit) ----------
for (const [n, p] of [[551, 200], [150, 80]]) {
  const t = made('', n, p, (r, v, j) => 10 ** (randNormal(r) - 3 + (j < 10 ? 0.3 * v : 0)), half, 9), a = process.cpuUsage().user, m = boosting.fit(t.X, t.y, p, { inner: inner(t.y, 1), prep, seed: 1, classWeight: 'none' });
  console.log(`${n} x ${p}: ${Math.round((process.cpuUsage().user - a) / 1000)} ms (${JSON.stringify(m.tuned)})`);
}
