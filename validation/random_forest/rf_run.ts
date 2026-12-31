// Step 1 of the random forest validation. Writes the data sets, the outer folds and MADAME's results to work/.
// Run from validation/random_forest (see REPORT.md): node work/rf_run.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { processDataset } from '../../app/src/lib/core/process';
import { defaultSettings } from '../../app/src/lib/core/defaults';
import { mulberry32, randNormal } from '../../app/src/lib/stats/stats';
import { forestVotes, growForest, randomForest } from '../../app/src/lib/methods/rf';

const SEEDS = 20, TREES = 500, FOLDS = 5;
mkdirSync('work', { recursive: true });
const save = (f: string, o: unknown) => writeFileSync(`work/${f}.json`, JSON.stringify(o));

interface Set_ { name: string; X: number[][]; y: number[]; features: string[] }

/** Relative abundances as the Prediction page makes them (default filters of the app). */
function real(name: string, id: string, rank: 'Species' | 'Genus', field: string, pos: string, only?: [string, string]): Set_ {
  const ds = JSON.parse(readFileSync(`../../app/public/examples/${id}.json`, 'utf8'));
  if (only) {
    const keep = ds.samples.map((s: string, j: number) => (ds.metadata[s][only[0]] === only[1] ? j : -1)).filter((j: number) => j >= 0);
    ds.samples = keep.map((j: number) => ds.samples[j]);
    ds.counts = ds.counts.map((r: number[]) => keep.map((j: number) => r[j]));
  }
  const p = processDataset(ds, { ...defaultSettings(ds), rank });
  return { name, X: p.samples.map((_, j) => p.rel.map((r) => r[j])), y: p.samples.map((s) => (ds.metadata[s][field] === pos ? 1 : 0)), features: p.taxa };
}

/** Zero-inflated log-normal abundances closed to proportions; the first `signal` features are shifted in class 1. */
function simulate(name: string, n: number, p: number, signal: number, shift: number, seed: number): Set_ {
  const rng = mulberry32(seed), mu = Array.from({ length: p }, () => 1.5 * randNormal(rng)), zero = mu.map((_, f) => (f < signal ? 0.3 : 0.7) * rng());
  const y = Array.from({ length: n }, (_, i) => i % 2);
  const X = y.map((c) => {
    const v = mu.map((m, f) => { const z = randNormal(rng), u = rng(); return u < zero[f] ? 0 : Math.exp(m + (f < signal && c ? shift : 0) + z); });
    const s = v.reduce((a, b) => a + b, 0);
    return v.map((x) => x / s);
  });
  return { name, X, y, features: mu.map((_, f) => (f < signal ? 'signal' : 'noise') + f) };
}

const SETS = [
  real('zeller_species', 'crc_zeller', 'Species', 'Group', 'CRC'),
  real('zeller_genus', 'crc_zeller', 'Genus', 'Group', 'CRC'),
  real('yu_species', 'crc_multistudy', 'Species', 'study_condition', 'CRC', ['study', 'YuJ_2015']),
  real('smokers_genus', 'smokers', 'Genus', 'smoker', 'smoker'),
  real('smokers_species', 'smokers', 'Species', 'smoker', 'smoker'),
  simulate('sim_signal', 100, 200, 10, 1, 11),
];

/** Stratified folds, the same for both programs and all seeds. */
function folds(y: number[]): number[] {
  const rng = mulberry32(2024), out = new Array(y.length).fill(0);
  for (const c of [0, 1]) {
    const idx = y.map((v, i) => (v === c ? i : -1)).filter((i) => i >= 0);
    for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    idx.forEach((i, k) => { out[i] = k % FOLDS; });
  }
  return out;
}
const lab = (y: number[]) => y.map((v) => (v ? 'c1' : 'c0'));
const frac = (v: number[]) => (v[0] + v[1] ? v[1] / (v[0] + v[1]) : null);

for (const s of SETS) {
  const fold = folds(s.y), runs = [];
  const t0 = Date.now();
  for (let seed = 1; seed <= SEEDS; seed++) {
    const f = growForest(s.X, lab(s.y), { trees: TREES, seed });
    let leaves = 0, impure = 0;
    if (seed === 1) for (const { tree, oob } of f.trees) {
      // the in-bag samples (without their multiplicity) that reach each leaf
      const inBag = s.y.map((_, i) => i).filter((i) => !oob.includes(i)), at = new Map<number, Set<number>>();
      for (const i of inBag) { let k = 0; while (tree[k].f >= 0) k = s.X[i][tree[k].f] <= tree[k].t ? tree[k].l : tree[k].r; if (!at.has(k)) at.set(k, new Set()); at.get(k)!.add(s.y[i]); }
      leaves += at.size; for (const v of at.values()) if (v.size > 1) impure++;
    }
    const oof = new Array(s.y.length).fill(0);
    for (let k = 0; k < FOLDS; k++) {
      const tr = fold.map((v, i) => (v !== k ? i : -1)).filter((i) => i >= 0), te = fold.map((v, i) => (v === k ? i : -1)).filter((i) => i >= 0);
      const g = growForest(tr.map((i) => s.X[i]), lab(tr.map((i) => s.y[i])), { trees: TREES, seed: 1000 * seed + k });
      forestVotes(g, te.map((i) => s.X[i])).forEach((v, q) => { oof[te[q]] = frac(v); });
    }
    const gs = f.gini.reduce((a, b) => a + b, 0);
    runs.push({ oob: f.votes.map(frac), oof, gini: [...f.gini].map((g) => g / gs), leaves, impure });
  }
  const mda = [];
  for (let seed = 1; seed <= 5; seed++) {
    const r = randomForest(s.X, lab(s.y), { trees: TREES, seed });
    // the page's own function gives the same votes as growForest
    if (JSON.stringify(r.votes.map(frac)) !== JSON.stringify(runs[seed - 1].oob)) throw Error('votes differ');
    mda.push({ oobError: r.oobError, classError: r.classError, mda: r.mda, mtry: r.mtry });
  }
  save(s.name, { X: s.X, y: s.y, features: s.features, fold, mtry: mda[0].mtry, trees: TREES });
  save(s.name + '_madame', { runs, mda });
  console.log(s.name, s.X.length, 'x', s.X[0].length, 'mtry', mda[0].mtry, ((Date.now() - t0) / 1000).toFixed(0) + ' s');
}

// pure noise: 200 simulated tables without any difference, and the smokers table with 200 shuffles of the labels
const noise = [];
for (let r = 0; r < 200; r++) noise.push({ ...simulate('noise', 60, 100, 0, 0, 5000 + r), seed: r + 1 });
const base = SETS[3], rng = mulberry32(77);
const shuffled = [];
for (let r = 0; r < 200; r++) {
  const y = [...base.y];
  for (let i = y.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [y[i], y[j]] = [y[j], y[i]]; }
  shuffled.push({ X: base.X, y, seed: r + 1 });
}
for (const [name, list] of [['noise', noise], ['shuffled', shuffled]] as const) {
  save(name, name === 'noise' ? list.map((d) => ({ X: d.X, y: d.y })) : list.map((d) => ({ y: d.y })));
  save(name + '_madame', list.map((d) => { const f = growForest(d.X, lab(d.y), { trees: TREES, seed: d.seed }); return f.votes.map(frac); }));
  console.log(name);
}
