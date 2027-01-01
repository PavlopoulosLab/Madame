// Gradient boosted trees for two classes (Friedman 2001, with the random subsets of Friedman 2002): each small tree is fitted to what the
// trees before it leave of the logistic loss. Splits and leaf values use first and second derivatives with an L2 penalty, as written by
// Chen & Guestrin (2016); all split points are tried. Own code, not XGBoost. Checked against scikit-learn in validation/gradient_boosting.
import { mulberry32 } from '../../stats/stats';
import { BOOST, combine, demandParams, DEPTHS, FEW_FEATURES, PARAMS, searchText, stopsOf, valuesOf } from '../params';
import { classWeights, pick, prevalent, screen, tune } from '../prep';
import type { Learner } from '../types';

export interface BoostOptions { rounds: number; rate: number; depth: number; minLeaf: number; rowShare: number; columnShare: number; l2: number; seed: number }
/** A side of a split with less curvature than this has settled already; scikit-learn uses the same limit. */
const LEAST_HESSIAN = 1e-3;

/** The table by columns, and the samples in increasing order of each column. */
export interface Sorted { rows: Float64Array[]; column: Float64Array[]; order: Int32Array[] }
export function sortColumns(rows: Float64Array[]): Sorted {
  const column = Array.from({ length: rows[0].length }, (_, f) => Float64Array.from(rows, (r) => r[f]));
  return { rows, column, order: column.map((v) => Int32Array.from(v.keys()).sort((a, b) => v[a] - v[b] || a - b)) };
}

/** feature −1: a leaf with its value in `cut`. The right child follows the left one. */
interface Tree { feature: number[]; cut: number[]; left: number[] }
export interface Boosted { base: number; trees: Tree[]; gain: Float64Array }
const leafOf = ({ feature, cut, left }: Tree, x: Float64Array) => { let k = 0; while (feature[k] >= 0) k = x[feature[k]] <= cut[k] ? left[k] : left[k] + 1; return cut[k]; };
const probability = (f: number) => 1 / (1 + Math.exp(-f));

/** Work space of a tree: for each drawn column the samples of the tree in its order, n places per column. The samples of a node
 * have the same places in every column, so a scan reads one stretch of memory. */
interface Space { list: Int32Array; spare: Int32Array; right: Uint8Array }

/** g, h: first and second derivatives; used: 1 for the samples of this tree. */
function growTree({ column, order }: Sorted, g: Float64Array, h: Float64Array, used: Uint8Array, columns: number[], o: BoostOptions, gain: Float64Array, { list, spare, right }: Space): Tree {
  const n = used.length, tree: Tree = { feature: [], cut: [], left: [] }, add = () => { tree.feature.push(-1); tree.cut.push(0); tree.left.push(-1); };
  let size = 0, G0 = 0, H0 = 0;
  columns.forEach((f, c) => { const all = order[f]; let to = c * n; for (let k = 0; k < n; k++) { const i = all[k]; list[to] = i; to += used[i]; } size = to - c * n; });
  for (let i = 0; i < n; i++) if (used[i]) { G0 += g[i]; H0 += h[i]; }
  const split = (id: number, from: number, to: number, G: number, H: number, level: number) => {
    tree.cut[id] = (o.rate * G) / (H + o.l2);
    if (level === o.depth || to - from < 2 * o.minLeaf) return;
    const whole = G ** 2 / (H + o.l2);
    let best = 0, feature = -1, cut = 0, GL = 0, HL = 0, place = 0;
    for (let c = 0; c < columns.length; c++) {
      const v = column[columns[c]], start = c * n + from, end = c * n + to, last = end - o.minLeaf;
      if (v[list[start]] === v[list[end - 1]]) continue;
      let gl = 0, hl = 0;
      for (let k = start; k < last; k++) {
        const i = list[k];
        gl += g[i]; hl += h[i];
        if (k - start + 1 < o.minLeaf) continue;
        const hr = H - hl, s = gl ** 2 / (hl + o.l2) + (G - gl) ** 2 / (hr + o.l2) - whole;
        // two columns that split the samples alike differ by rounding only: the first one is kept
        if (s > best * (1 + 1e-10) + 1e-12) {
          const low = v[i], high = v[list[k + 1]], mid = (low + high) / 2;
          if (low !== high && hl >= LEAST_HESSIAN && hr >= LEAST_HESSIAN) { best = s; feature = c; cut = mid < high ? mid : low; GL = gl; HL = hl; place = k - c * n + 1; }
        }
      }
    }
    if (feature < 0) return;
    const f = columns[feature], left = tree.feature.length;
    gain[f] += best;
    tree.feature[id] = f; tree.cut[id] = cut; tree.left[id] = left;
    add(); add();
    if (level + 1 < o.depth) {
      for (let k = feature * n + from; k < feature * n + to; k++) right[list[k]] = Number(k >= feature * n + place);
      for (let c = 0; c < columns.length; c++) {
        let l = c * n + from, r = 0;
        for (let k = l; k < c * n + to; k++) { const i = list[k], side = right[i]; list[l] = i; spare[r] = i; l += 1 - side; r += side; }
        for (let k = 0; k < r; k++) list[l + k] = spare[k];
      }
    }
    split(left, from, place, GL, HL, level + 1);
    split(left + 1, place, to, G - GL, H - HL, level + 1);
  };
  add();
  split(0, 0, size, G0, H0, 0);
  return tree;
}

/** `after` is called with each new tree and the number of trees so far. units: samples that are drawn together. */
export function boost(data: Sorted, y: number[], weight: number[], o: BoostOptions, units?: number[][], after?: (tree: Tree, rounds: number, base: number) => void): Boosted {
  const n = y.length, p = data.column.length, rng = mulberry32(o.seed), groups = units ?? y.map((_, i) => [i]);
  const ones = y.reduce((s, v, i) => s + v * weight[i], 0), base = Math.log(ones / (weight.reduce((a, b) => a + b, 0) - ones));
  const F = new Float64Array(n).fill(base), g = new Float64Array(n), h = new Float64Array(n), used = new Uint8Array(n), gain = new Float64Array(p), trees: Tree[] = [];
  // the first `take` places of a list after as many swaps: a draw without replacement
  const draw = (list: number[], share: number, least: number) => {
    const take = Math.max(least, Math.round(share * list.length));
    if (take >= list.length) return list;
    for (let k = 0; k < take; k++) { const r = k + Math.floor(rng() * (list.length - k)); [list[k], list[r]] = [list[r], list[k]]; }
    return list.slice(0, take);
  };
  const space: Space = { list: new Int32Array(n * p), spare: new Int32Array(n), right: new Uint8Array(n) };
  const groupList = groups.map((_, k) => k), columnList = Array.from({ length: p }, (_, f) => f);
  for (let t = 1; t <= o.rounds; t++) {
    for (let i = 0; i < n; i++) { const q = probability(F[i]); g[i] = weight[i] * (y[i] - q); h[i] = weight[i] * q * (1 - q); }
    used.fill(0);
    for (const k of draw(groupList, o.rowShare, 1)) for (const i of groups[k]) used[i] = 1;
    const tree = growTree(data, g, h, used, draw(columnList, o.columnShare, FEW_FEATURES), o, gain, space);
    for (let i = 0; i < n; i++) F[i] += leafOf(tree, data.rows[i]);
    trees.push(tree);
    after?.(tree, t, base);
  }
  return { base, trees, gain };
}
export const boostedProbability = ({ base, trees }: Boosted, rows: Float64Array[]) => rows.map((x) => probability(trees.reduce((s, t) => s + leafOf(t, x), base)));

const together = (places: number[], blocks?: string[]) => {
  if (!blocks) return undefined;
  const m = new Map<string, number[]>();
  places.forEach((i, k) => { const id = blocks[i].trim(); m.set(id, [...(m.get(id) ?? []), k]); });
  return [...m.values()];
};

/** From simple to complex; the number of trees comes last, because one run passes all of them. */
const SHAPE = ['depth', 'rate', 'minLeaf', 'rowShare', 'columnShare', 'l2'] as const, CAREFUL_WHEN_LARGE = ['minLeaf', 'l2'];

export const boosting: Learner = {
  id: 'boosting', name: 'Gradient boosted trees', sparse: false, params: PARAMS.boosting, search: (params) => searchText('boosting', params),
  fit(rows, y, taxa, { blocks, inner, prep, seed, classWeight, params, tuneBy }) {
    demandParams('boosting', params);
    const lists = SHAPE.map((k) => { const v = valuesOf(params, k, k === 'depth' ? DEPTHS : [BOOST[k]]); return CAREFUL_WHEN_LARGE.includes(k) ? [...v].reverse() : v; });
    const shapes = combine(lists).map((v) => Object.fromEntries(SHAPE.map((k, i) => [k, v[i]])) as Record<(typeof SHAPE)[number], number>), stops = stopsOf(params);
    // one run per shape gives the scores for every number of trees on the way: stopping early costs nothing and uses training samples only
    const among = prevalent(rows, taxa, prep), { best, innerScore } = tune(rows.length, y, inner, shapes.length * stops.length, (f) => {
      const training = f.train.map((i) => rows[i]), labels = f.train.map((i) => y[i]), columns = screen(training, labels, taxa, prep, among);
      const data = sortColumns(pick(training, columns)), Xt = pick(f.test.map((i) => rows[i]), columns), weight = classWeights(labels, classWeight), units = together(f.train, blocks);
      return shapes.flatMap((shape) => {
        const out: number[][] = [], F = new Float64Array(Xt.length);
        boost(data, labels, weight, { ...shape, seed, rounds: stops[stops.length - 1] }, units, (tree, t, base) => {
          Xt.forEach((x, i) => { F[i] += leafOf(tree, x); });
          if (stops.includes(t)) out.push(Array.from(F, (v) => probability(base + v)));
        });
        return out;
      });
    }, tuneBy);
    const columns = screen(rows, y, taxa, prep), shape = shapes[Math.floor(best / stops.length)], rounds = stops[best % stops.length];
    const model = boost(sortColumns(pick(rows, columns)), y, classWeights(y, classWeight), { ...shape, seed, rounds }, together(rows.map((_, i) => i), blocks));
    const total = model.gain.reduce((a, b) => a + b, 0) || 1;
    return {
      score: (x) => boostedProbability(model, pick(x, columns)), scale: 'probability', innerScore,
      columns, native: Array.from(model.gain, (v) => v / total), tuned: { rounds, ...shape }, tried: shapes.length * stops.length,
      searched: Object.fromEntries([['rounds', stops] as const, ...SHAPE.map((k, i) => [k, lists[i]] as const)].filter(([, v]) => v.length > 1)),
    };
  },
};
