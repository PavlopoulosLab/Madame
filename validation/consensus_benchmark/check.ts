// Independent check, added after the main results. From this folder: node check.mjs TEMPLATE_DIR OUT_DIR PART PARTS [only]
// 1. thin_*: no simulator. Real samples get random labels; a change is imposed by binomial thinning of the real counts, so zeros,
//    correlation and dominance stay real. An "up" taxon is thinned to 1/fold in group A, a "down" taxon in group B.
// 2. the other scenarios: the simulator with new random numbers, and settings that the main run left out.
import { appendFileSync } from 'node:fs';
import { processDataset } from '../../app/src/lib/core/process';
import { consensusCall, direction, runDA, TWO_GROUP_METHODS } from '../../app/src/lib/methods/da';
import { mulberry32 } from '../../app/src/lib/stats/stats';
import { loadTemplate, seedOf, simulate, type Table, type Template } from './simulator';

const [dir, out, part, parts, only] = [process.argv[2], process.argv[3], Number(process.argv[4]), Number(process.argv[5]), process.argv[6]];
const T = { smokers: loadTemplate(dir, 'smokers'), americangut: loadTemplate(dir, 'americangut') };
const settings = { rank: 'Genus', minPrevalence: 0.1, minRelAbundance: 0, minDepth: 0, normalisation: 'relative', groupField: 'group', groupA: 'A', groupB: 'B', alpha: 0.05, topN: 15 };

export function thin(t: Template, n: number, effect: number, share: number, seed: number): Table {
  const rng = mulberry32(seed), p = t.counts.length, N = t.counts[0].length;
  const shuffle = (k: number) => { const o = Array.from({ length: k }, (_, i) => i); for (let i = k - 1; i > 0; i--) { const r = Math.floor(rng() * (i + 1)); [o[i], o[r]] = [o[r], o[i]]; } return o; };
  const pick = shuffle(N).slice(0, 2 * n), order = shuffle(p), lfc = new Array<number>(p).fill(0), k = effect ? Math.round(share * p) : 0;
  for (let i = 0; i < k; i++) lfc[order[i]] = i % 2 ? -effect : effect;
  const group = pick.map((_, j) => (j < n ? 0 : 1)), keep = 2 ** -effect;
  const binom = (x: number) => { let s = 0; for (let i = 0; i < x; i++) if (rng() < keep) s++; return s; };
  const counts = t.counts.map((r, i) => pick.map((s, j) => ((lfc[i] > 0 && !group[j]) || (lfc[i] < 0 && group[j]) ? binom(r[s]) : r[s])));
  let loadShift = 0; // change of the total: group B relative to A
  pick.forEach((s, j) => { const a = counts.reduce((x, r) => x + r[j], 0), b = t.counts.reduce((x, r) => x + r[s], 0); loadShift += ((group[j] ? 1 : -1) * Math.log2(a / b)) / n; });
  return { counts, group, subject: pick, batch: group.map(() => 0), lfc, loadShift };
}
const base = { n: 50, share: 0.1, direction: 'balanced', depthRatio: 1 } as const;
type S = { id: string; runs: number; make: (run: number) => Table };
const sim = (id: string, template: 'smokers' | 'americangut', runs: number, change: { effect: number; n?: number }): S => {
  const s = { ...base, ...change, template };
  return { id, runs, make: (run) => simulate(T[template], s, seedOf(s as never, run + 100000)) }; // other tables than in the main run
};
const real = (id: string, template: 'smokers' | 'americangut', n: number, effect: number, k: number): S => ({ id, runs: 500, make: (run) => thin(T[template], n, effect, 0.1, 7e6 * k + run * 104729) });
const LIST: S[] = [
  real('thin_throat_null', 'smokers', 34, 0, 1), real('thin_throat_4fold', 'smokers', 34, 2, 2), real('thin_throat_8fold', 'smokers', 34, 3, 3),
  real('thin_stool_null', 'americangut', 50, 0, 4), real('thin_stool_4fold', 'americangut', 50, 2, 5), real('thin_stool_8fold', 'americangut', 50, 3, 6),
  sim('throat_null_new', 'smokers', 500, { effect: 0 }), sim('throat_base_new', 'smokers', 500, { effect: 2 }), sim('throat_8fold_new', 'smokers', 1000, { effect: 3 }),
  sim('stool_base_new', 'americangut', 500, { effect: 2 }), sim('stool_8fold', 'americangut', 500, { effect: 3 }), sim('stool_n100', 'americangut', 300, { effect: 2, n: 100 }),
];
for (const s of LIST) {
  if (only && !only.split(',').includes(s.id)) continue;
  for (let run = part; run < s.runs; run += parts) {
    const t = s.make(run), samples = t.group.map((_, j) => 's' + j);
    const p = processDataset({ samples, features: t.counts.map((_, i) => 'f' + i), counts: t.counts, taxonomy: {}, metadata: Object.fromEntries(samples.map((x, j) => [x, { group: t.group[j] ? 'B' : 'A' }])), metaFields: ['group'], isRelative: false, notes: [], source: 'test', name: 'test' } as never, settings as never);
    const rows = runDA(p, t.group.flatMap((g, j) => (g ? [] : [j])), t.group.flatMap((g, j) => (g ? [j] : [])), 0.05);
    const lfc = rows.map((r) => t.lfc[Number(r.taxon.slice(1))]), res: Record<string, number[]> = {};
    const score = (id: string, dir: (i: number) => number) => { // calls, true for absolute abundance, wrong direction, true for relative abundance
      const c = [0, 0, 0, 0];
      lfc.forEach((l, i) => { const d = dir(i); if (!d) return; c[0]++; if (l * d > 0) c[1]++; if (l * d < 0) c[2]++; if (d * (l - t.loadShift) >= 0.1) c[3]++; });
      res[id] = c;
    };
    for (const m of TWO_GROUP_METHODS) score(m.id, (i) => { const x = rows[i].methods[m.id]; return x.q < 0.05 ? direction(x) : 0; });
    for (const v of [2, 3, 4]) score('v' + v, (i) => ({ up: 1, down: -1, ns: 0 })[consensusCall(rows[i].votes, rows[i].consensusEffect, v)]);
    appendFileSync(`${out}/check${part}.jsonl`, JSON.stringify({ id: s.id, run, tested: rows.length, changed: lfc.filter(Boolean).length, relShift: t.loadShift, res }) + '\n');
  }
}
