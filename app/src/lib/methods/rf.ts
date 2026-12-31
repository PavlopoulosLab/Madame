// Random forest classification (Breiman 2001), as in randomForest/MicrobiomeAnalyst: bootstrap samples, √p features
// tried per split (Gini), trees grown until a leaf is pure or none of the features tried can split it. Checked against
// scikit-learn in validation/random_forest. Reports the out-of-bag (OOB) error overall and per class, the
// OOB confusion matrix, Gini importance for every feature and permutation importance (mean decrease in OOB accuracy)
// for the 30 features with the highest Gini importance.
import { mulberry32 } from '../stats/stats';
import { notRecorded } from '../core/missing';
import { reportProgress } from '../progress';

interface Node { f: number; t: number; l: number; r: number; cls: number }
/** One feature: its distinct values in increasing order and, for each sample, the position of its value among them. */
interface Ranked { values: Float64Array; rank: Int32Array }

function rankFeature(X: Float64Array[], f: number): Ranked {
  const values = Float64Array.from(new Set(X.map((r) => r[f]))).sort();
  const at = new Map(Array.from(values, (v, k) => [v, k]));
  return { values, rank: Int32Array.from(X, (r) => at.get(r[f])!) };
}

/** buf: work space for at least rows.length values. */
function growTree(X: Float64Array[], ranked: Ranked[], y: Int32Array, nCls: number, rows: number[], mtry: number, rng: () => number, gini: Float64Array, minLeaf: number, buf: Int32Array): Node[] {
  const nodes: Node[] = [];
  const p = X[0].length;
  const counts = (idx: number[]) => { const c = new Float64Array(nCls); for (const i of idx) c[y[i]]++; return c; };
  const imp = (c: Float64Array, n: number) => { let s = 1; for (let k = 0; k < nCls; k++) s -= (c[k] / n) ** 2; return s; };
  const build = (idx: number[]): number => {
    const id = nodes.length;
    const c = counts(idx);
    let maj = 0; for (let k = 1; k < nCls; k++) if (c[k] > c[maj]) maj = k;
    nodes.push({ f: -1, t: 0, l: -1, r: -1, cls: maj });
    const n = idx.length;
    if (n <= minLeaf || c[maj] === n) return id;
    const parent = imp(c, n);
    let best = { gain: 1e-12, f: -1, t: 0 };
    // sample mtry distinct features
    const feats = new Set<number>();
    while (feats.size < Math.min(mtry, p)) feats.add(Math.floor(rng() * p));
    for (const f of feats) {
      const { values, rank } = ranked[f];
      const left = new Float64Array(nCls), right = Float64Array.from(c);
      // Samples at the lowest value (usually the zeros) start on the left and need no sorting; the others are sorted
      // as one integer each, rank × classes + class.
      let r0 = Infinity, nl = 0, m = 0;
      for (const i of idx) if (rank[i] < r0) r0 = rank[i];
      for (const i of idx) {
        if (rank[i] === r0) { left[y[i]]++; right[y[i]]--; nl++; }
        else buf[m++] = rank[i] * nCls + y[i];
      }
      const rest = buf.subarray(0, m).sort();
      for (let k = 0; k < m; k++, nl++) {
        const r1 = Math.floor(rest[k] / nCls), yi = rest[k] - r1 * nCls;
        if (r1 !== r0) {
          const nr = n - nl;
          const g = parent - (nl / n) * imp(left, nl) - (nr / n) * imp(right, nr);
          if (g > best.gain) {
            // between two neighbouring floating-point numbers the midpoint rounds to one of them; at the upper one
            // the split would separate nothing and the node would be split for ever
            const mid = (values[r0] + values[r1]) / 2;
            best = { gain: g, f, t: mid < values[r1] ? mid : values[r0] };
          }
          r0 = r1;
        }
        left[yi]++; right[yi]--;
      }
    }
    if (best.f < 0) return id;
    gini[best.f] += best.gain * n;
    const L = idx.filter((i) => X[i][best.f] <= best.t), R = idx.filter((i) => X[i][best.f] > best.t);
    nodes[id].f = best.f; nodes[id].t = best.t;
    nodes[id].l = build(L); nodes[id].r = build(R);
    return id;
  };
  build(rows);
  return nodes;
}

function predict(tree: Node[], x: Float64Array, permF = -1, permV = 0): number {
  let k = 0;
  while (tree[k].f >= 0) { const v = tree[k].f === permF ? permV : x[tree[k].f]; k = v <= tree[k].t ? tree[k].l : tree[k].r; }
  return tree[k].cls;
}

export interface RFResult { classes: string[]; trees: number; mtry: number; oobError: number; classError: number[]; confusion: number[][]; gini: number[]; mda: { f: number; mda: number }[]; votes: number[][] }
export interface RFOptions { trees?: number; mtry?: number; seed?: number; minLeaf?: number; blocks?: string[]; /** false: every tree sees all samples once (used to check single trees) */ bootstrap?: boolean }
export interface Forest { classes: string[]; mtry: number; trees: { tree: Node[]; oob: number[] }[]; gini: Float64Array; votes: number[][] }

/** Grows the trees and collects the out-of-bag votes. rng is left where the trees stopped. */
export function growForest(X: number[][], labels: string[], opts: RFOptions = {}, rng: () => number = mulberry32(opts.seed ?? 123)): Forest {
  const classes = [...new Set(labels)].sort();
  const y = Int32Array.from(labels.map((l) => classes.indexOf(l)));
  const n = X.length, p = X[0]?.length ?? 0, nCls = classes.length;
  const trees = opts.trees ?? 500, mtry = opts.mtry ?? Math.max(1, Math.floor(Math.sqrt(p)));
  // Sample whole subjects with replacement. All observations of a held out
  // subject must receive votes from exactly the same trees.
  const units = new Map<string, number[]>();
  if (opts.blocks && opts.blocks.length !== n) throw Error('Provide one block per sample.');
  for (let i=0; i<n; i++) {
    if (opts.blocks && notRecorded(opts.blocks[i])) throw Error('Missing block identifier for sample ' + (i+1) + '. “unknown”, “NA” or “none” is not an ID.');
    const key = opts.blocks ? opts.blocks[i].trim() : String(i);
    if (!units.has(key)) units.set(key,[]);
    units.get(key)!.push(i);
  }
  const bags = [...units.values()];
  if (bags.length < 2) throw Error('At least two independent blocks are required.');
  const Xf = X.map((r) => Float64Array.from(r));
  const ranked = Array.from({ length: p }, (_, f) => rankFeature(Xf, f));
  // the largest possible bag draws the largest block every time
  const buf = new Int32Array(bags.length * bags.reduce((m, b) => Math.max(m, b.length), 0));
  const gini = new Float64Array(p);
  const votes = Array.from({ length: n }, () => new Array(nCls).fill(0));
  const forest: { tree: Node[]; oob: number[] }[] = [];
  for (let t = 0; t < trees; t++) {
    const inBag = new Uint8Array(n), rows: number[] = [];
    for (let k=0; k<bags.length; k++) {
      const unit = opts.bootstrap === false ? bags[k] : bags[Math.floor(rng()*bags.length)];
      for (const i of unit) { rows.push(i); inBag[i]=1; }
    }
    const tree = growTree(Xf, ranked, y, nCls, rows, mtry, rng, gini, opts.minLeaf ?? 1, buf);
    const oob: number[] = [];
    for (let i = 0; i < n; i++) if (!inBag[i]) { oob.push(i); votes[i][predict(tree, Xf[i])]++; }
    forest.push({ tree, oob });
    if (t % 10 === 0) reportProgress((0.8 * t) / trees);
  }
  return { classes, mtry, trees: forest, gini, votes };
}

/** Votes of a grown forest for new samples: one row per sample, one count per class. */
export function forestVotes(forest: Forest, X: number[][]): number[][] {
  return X.map((r) => {
    const x = Float64Array.from(r), v = new Array(forest.classes.length).fill(0);
    for (const { tree } of forest.trees) v[predict(tree, x)]++;
    return v;
  });
}

/** X: samples × features; labels: class per sample. */
export function randomForest(X: number[][], labels: string[], opts: Omit<RFOptions, 'bootstrap'> = {}): RFResult {
  const rng = mulberry32(opts.seed ?? 123);
  const { classes, mtry, trees: forest, gini, votes } = growForest(X, labels, opts, rng);
  const y = labels.map((l) => classes.indexOf(l)), nCls = classes.length, trees = forest.length;
  const Xf = X.map((r) => Float64Array.from(r));
  const pred = votes.map((v) => (v.some((x) => x > 0) ? v.indexOf(Math.max(...v)) : -1));
  const confusion = classes.map(() => new Array(nCls).fill(0));
  pred.forEach((p0, i) => { if (p0 >= 0) confusion[y[i]][p0]++; });
  const tot = confusion.flat().reduce((a, b) => a + b, 0) || 1;
  const oobError = 1 - confusion.reduce((s, r, k) => s + r[k], 0) / tot;
  const classError = confusion.map((r, k) => { const s = r.reduce((a, b) => a + b, 0); return s ? 1 - r[k] / s : NaN; });
  // permutation importance for the top 30 features by Gini
  const top = [...gini].map((g, f) => ({ g, f })).sort((a, b) => b.g - a.g).slice(0, 30).map((x) => x.f);
  const mda = top.map((f, k) => {
    let drop = 0, cnt = 0;
    for (const { tree, oob } of forest) {
      if (!oob.length) continue;
      const perm = [...oob];
      for (let q = perm.length - 1; q > 0; q--) { const r = Math.floor(rng() * (q + 1)); [perm[q], perm[r]] = [perm[r], perm[q]]; }
      let a = 0, b = 0;
      oob.forEach((i, q) => { if (predict(tree, Xf[i]) === y[i]) a++; if (predict(tree, Xf[i], f, Xf[perm[q]][f]) === y[i]) b++; });
      drop += (a - b) / oob.length; cnt++;
    }
    reportProgress(0.8 + (0.2 * (k + 1)) / top.length);
    return { f, mda: cnt ? drop / cnt : 0 };
  }).sort((a, b) => b.mda - a.mda);
  const gsum = gini.reduce((a, b) => a + b, 0) || 1;
  return { classes, trees, mtry, oobError, classError, confusion, gini: [...gini].map((g) => g / gsum), mda, votes };
}
