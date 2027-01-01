// Random forest as a learner: the forest of rf.ts, which draws whole subjects when they are given. Without lists of values it has nothing
// to tune. The out-of-bag votes of its training samples take the place of inner scores for the calibration and the threshold.
import { forestVotes, growForest, type Forest } from '../../methods/rf';
import { subProgress } from '../../progress';
import { combine, demandParams, PARAMS, searchText, TREES, valuesOf } from '../params';
import { pick, prevalent, screen, tune } from '../prep';
import type { Learner } from '../types';

/** Copies per sample of each class that come within 12% of equal class totals. Copies stay in one bag, so they act as a weight. */
export function copies(y: number[]): [number, number] {
  const n1 = y.reduce((a, b) => a + b, 0), n0 = y.length - n1, ratio = Math.max(n0, n1) / Math.min(n0, n1);
  let few = 1;
  while (Math.abs(Math.round(few * ratio) / few / ratio - 1) > 0.12) few++;
  const many = Math.round(few * ratio);
  return n1 < n0 ? [few, many] : [many, few];
}
const share = (votes: number[][]) => votes.map((v) => v[1] / (v[0] + v[1])), plain = (rows: Float64Array[], columns: number[]) => pick(rows, columns).map((r) => Array.from(r));

export const forest: Learner = {
  id: 'forest', name: 'Random forest', sparse: false, params: PARAMS.forest, search: (params) => searchText('forest', params),
  fit(rows, y, taxa, { blocks, inner, prep, seed, classWeight, params, tuneBy }) {
    demandParams('forest', params);
    // from simple to complex: large leaves first, few features per split, few trees. A shorter forest is the start of a longer one.
    const counts = valuesOf(params, 'trees', [TREES]), shapes = combine([valuesOf(params, 'minLeaf', [1]).reverse(), valuesOf(params, 'mtry', [0])]), settings = shapes.length * counts.length;
    const grow = (places: number[], columns: number[], trees: number, [minLeaf, mtry]: number[]) => {
      const labels = places.map((i) => y[i]), c = classWeight === 'balanced' ? copies(labels) : [1, 1], at = places.flatMap((i) => new Array<number>(c[y[i]]).fill(i)), weighted = at.length > places.length;
      const table = new Map(plain(places.map((i) => rows[i]), columns).map((r, k) => [places[k], r]));
      const groups = blocks ?? (weighted ? y.map((_, i) => `sample ${i}`) : undefined);
      return { at, grown: growForest(at.map((i) => table.get(i)!), at.map((i) => String(y[i])), { trees, mtry: mtry ? Math.min(mtry, columns.length) : undefined, minLeaf, seed, blocks: groups && at.map((i) => groups[i]) }) };
    };
    const among = prevalent(rows, taxa, prep), best = settings === 1 ? 0 : tune(rows.length, y, inner, settings, (f) => {
      const columns = screen(f.train.map((i) => rows[i]), f.train.map((i) => y[i]), taxa, prep, among), test = plain(f.test.map((i) => rows[i]), columns);
      return shapes.flatMap((shape, s) => {
        const { grown } = subProgress(s / shapes.length, (s + 1) / shapes.length, () => grow(f.train, columns, counts[counts.length - 1], shape)), part = (from: number, to: number): Forest => ({ ...grown, trees: grown.trees.slice(from, to) });
        const total = test.map(() => [0, 0]);
        return counts.map((to, k) => { forestVotes(part(k ? counts[k - 1] : 0, to), test).forEach((v, i) => { total[i][0] += v[0]; total[i][1] += v[1]; }); return share(total); });
      });
    }, tuneBy).best;
    const columns = screen(rows, y, taxa, prep), n = rows.length, [minLeaf, mtry] = shapes[Math.floor(best / counts.length)];
    const { at, grown } = subProgress(settings === 1 ? 0 : inner.length / (inner.length + 1), 1, () => grow(rows.map((_, i) => i), columns, counts[best % counts.length], [minLeaf, mtry]));
    const innerScore = new Array<number>(n).fill(NaN), total = grown.gini.reduce((a, b) => a + b, 0) || 1;
    grown.votes.forEach((v, k) => { if (v[0] + v[1]) innerScore[at[k]] = v[1] / (v[0] + v[1]); });
    return {
      score: (x) => share(forestVotes(grown, plain(x, columns))), scale: 'votes', innerScore,
      columns, native: Array.from(grown.gini, (g) => g / total), tuned: { trees: grown.trees.length, mtry: grown.mtry, minLeaf }, tried: settings,
      searched: Object.fromEntries(Object.entries({ trees: counts, mtry: valuesOf(params, 'mtry', []), minLeaf: valuesOf(params, 'minLeaf', []).reverse() }).filter(([, v]) => v.length > 1)),
    };
  },
};
