// Simulator of tables of proportions with an imposed change of absolute abundance. Parameters come from fit_templates.R.
import { readFileSync } from 'node:fs';
import { mulberry32, normCdf, randNormal } from '../../app/src/lib/stats/stats';

export interface Template { name: string; features: string[]; lod: number[]; zmin: number; zstep: number; logq: number[][]; L: number[][]; meanRel: number[]; rel: number[][] }
export const loadTemplate = (dir: string, name: string): Template => JSON.parse(readFileSync(`${dir}/${name}.json`, 'utf8'));

export interface Scenario {
  id: string; label: string; template: 'genus' | 'species';
  nA: number; nB: number;
  effect: number;                                // |log2 fold change| of the absolute abundance
  share: number;                                 // share of changed taxa
  direction: 'balanced' | 'up' | 'dominant';     // half up and half down, all up in group B, or only the most abundant taxon up
  batch: boolean;                                // 75% of group B and 25% of group A in batch 2, effect N(0, 1) log2 per taxon
  zeroPower: number;                             // the share of zeros of every taxon is raised to this power
  lodFactor: number;                             // detection limit relative to the real one
  lodRatio: number;                              // detection limit of group B divided by that of group A
  precision: 'shipped' | 'full' | 4;             // as in the example tables, not rounded, or decimals of the proportion
  minPrevalence: number;
  route: 'two-group' | 'design-batch';
  runs: number;
}
export interface Table { rel: number[][]; group: number[]; batch: number[]; lfc: number[]; loadShift: number }

/** The example tables: six decimals, and values below 0.00001 with seven significant digits. */
export const asShipped = (v: number) => (v >= 1e-5 ? Math.round(v * 1e6) / 1e6 : Number(v.toPrecision(7)));

export function shuffled(k: number, rng: () => number) {
  const o = Array.from({ length: k }, (_, i) => i);
  for (let i = k - 1; i > 0; i--) { const r = Math.floor(rng() * (i + 1)); [o[i], o[r]] = [o[r], o[i]]; }
  return o;
}
const sum = (v: number[]) => v.reduce((x, y) => x + y, 0);

/** The same template with other shares of zeros; the positive values and the latent correlation stay as they are. */
export function resparse(t: Template, power: number): Template {
  if (power === 1) return t;
  const U = t.logq[0].map((_, g) => normCdf(t.zmin + g * t.zstep));
  const logq = t.logq.map((q, i) => {
    const zero = t.rel[i].filter((v) => v === 0).length / t.rel[i].length, now = zero ** power;
    return U.map((u) => {
      const from = u <= now ? (zero * u) / now : zero + ((1 - zero) * (u - now)) / (1 - now);
      let g = U.findIndex((x) => x >= from); if (g < 0) g = U.length - 1;
      if (g === 0 || q[g - 1] < -900) return q[g];
      return q[g - 1] + ((q[g] - q[g - 1]) * (from - U[g - 1])) / (U[g] - U[g - 1]);
    });
  });
  return { ...t, logq };
}

/** rel[taxon][sample]; group 0 = A, 1 = B. loadShift = mean over B samples of log2(total with effect / total without). */
export function simulate(t: Template, s: Scenario, seed: number): Table {
  const rng = mulberry32(seed), p = t.logq.length, n = s.nA + s.nB;
  const group = Array.from({ length: n }, (_, j) => (j < s.nA ? 0 : 1));
  const batch = group.map((g, j) => (s.batch ? Number(g ? j - s.nA < Math.round(0.75 * s.nB) : j >= Math.round(0.75 * s.nA)) : 0));

  const order = shuffled(p, rng), lfc = new Array<number>(p).fill(0);
  const k = s.effect ? Math.round(s.share * p) : 0;
  if (s.direction === 'dominant') lfc[t.meanRel.indexOf(Math.max(...t.meanRel))] = s.effect;
  else for (let i = 0; i < k; i++) lfc[order[i]] = s.direction === 'up' || i % 2 === 0 ? s.effect : -s.effect;
  const batchEffect = Array.from({ length: p }, () => (s.batch ? randNormal(rng) : 0));

  const rel = Array.from({ length: p }, () => new Array<number>(n).fill(0));
  let loadShift = 0;
  for (let j = 0; j < n; j++) {
    const e = Array.from({ length: p }, () => randNormal(rng));
    const base = t.L.map((row, i) => {
      let v = 0; for (let c = 0; c <= i; c++) v += row[c] * e[c];
      const x = Math.min(Math.max((v - t.zmin) / t.zstep, 0), t.logq[i].length - 1.0001), f = Math.floor(x), a = t.logq[i][f], b = t.logq[i][f + 1];
      return a < -900 ? 0 : Math.exp(a + (b - a) * (x - f));
    });
    const actual = base.map((a, i) => (group[j] ? a * 2 ** lfc[i] : a));
    if (group[j]) loadShift += Math.log2(sum(actual) / sum(base)) / s.nB;
    const seen = actual.map((a, i) => (batch[j] ? a * 2 ** batchEffect[i] : a)), total = sum(seen);
    const limit = t.lod[Math.floor(rng() * t.lod.length)] * s.lodFactor * Math.sqrt(s.lodRatio) ** (group[j] ? 1 : -1);
    for (let i = 0; i < p; i++) {
      const v = seen[i] / total;
      rel[i][j] = v < limit ? 0 : s.precision === 'full' ? v : s.precision === 'shipped' ? asShipped(v) : Math.round(v * 10 ** s.precision) / 10 ** s.precision;
    }
  }
  return { rel, group, batch, lfc, loadShift };
}

const base: Omit<Scenario, 'id' | 'label' | 'template'> = { nA: 50, nB: 50, effect: 2, share: 0.1, direction: 'balanced', batch: false, zeroPower: 1, lodFactor: 1, lodRatio: 1, precision: 'shipped', minPrevalence: 0.1, route: 'two-group', runs: 500 };
type Change = Partial<typeof base>;
const n = (k: number): Change => ({ nA: k, nB: k });
const N0: Change = { effect: 0, runs: 1000 };
/** One factor changes at a time from the base case. Fixed before the results, except where noted below. */
const FACTORS: [string, string, Change, boolean?][] = [ // last: also for the species template
  ['null', 'no difference', { ...N0 }, true],
  ['null_n10', 'no difference, 10 per group', { ...N0, ...n(10) }, true],
  ['null_n25', 'no difference, 25 per group', { ...N0, ...n(25) }],
  ['null_n100', 'no difference, 100 per group', { ...N0, ...n(100) }, true],
  ['null_88v53', 'no difference, 88 v 53', { ...N0, nA: 88, nB: 53 }, true],
  ['null_lod01', 'no difference, detection limit a tenth', { ...N0, lodFactor: 0.1 }],
  ['null_lod10', 'no difference, detection limit ten times', { ...N0, lodFactor: 10 }],
  ['null_prev0', 'no difference, no prevalence filter', { ...N0, minPrevalence: 0 }, true],
  ['null_prev5', 'no difference, 5% prevalence filter', { ...N0, minPrevalence: 0.05 }, true],
  ['null_prev20', 'no difference, 20% prevalence filter', { ...N0, minPrevalence: 0.2 }, true],
  ['null_full', 'no difference, values not rounded', { ...N0, precision: 'full' }],
  ['null_round4', 'no difference, four decimals', { ...N0, precision: 4 }],
  ['null_limit2', 'no difference, detection limit 2:1', { ...N0, lodRatio: 2 }, true],
  ['null_limit4', 'no difference, detection limit 4:1', { ...N0, lodRatio: 4 }, true],
  ['null_batch', 'no difference, batch 75:25 ignored', { ...N0, batch: true }, true],
  ['null_batch_adjusted', 'no difference, batch in the formula', { ...N0, batch: true, route: 'design-batch' }, true],
  ['base', 'base case', {}, true],
  ['n10', '10 per group', n(10), true],
  ['n25', '25 per group', n(25), true],
  ['n100', '100 per group', n(100), true],
  ['88v53', '88 v 53', { nA: 88, nB: 53 }, true],
  ['weak', '2-fold', { effect: 1 }, true],
  ['strong', '8-fold', { effect: 3 }, true],
  ['share5', '5% changed', { share: 0.05 }, true],
  ['share20', '20% changed', { share: 0.2 }, true],
  ['up10', '10% changed, all up', { direction: 'up' }, true],
  ['up20', '20% changed, all up', { direction: 'up', share: 0.2 }, true],
  ['dominant4', 'most abundant taxon up 4-fold', { direction: 'dominant' }, true],
  ['dominant8', 'most abundant taxon up 8-fold', { direction: 'dominant', effect: 3 }, true],
  ['lod01', 'detection limit a tenth', { lodFactor: 0.1 }],
  ['lod10', 'detection limit ten times', { lodFactor: 10 }],
  ['prev0', 'no prevalence filter', { minPrevalence: 0 }, true],
  ['prev5', '5% prevalence filter', { minPrevalence: 0.05 }, true],
  ['prev20', '20% prevalence filter', { minPrevalence: 0.2 }, true],
  ['full', 'values not rounded', { precision: 'full' }],
  ['round4', 'values with four decimals', { precision: 4 }],
  ['limit2', 'detection limit 2:1', { lodRatio: 2 }],
  ['limit4', 'detection limit 4:1', { lodRatio: 4 }, true],
  ['batch', 'batch 75:25 ignored', { batch: true }, true],
  ['batch_adjusted', 'batch in the formula', { batch: true, route: 'design-batch' }, true],
];
const make = (template: Scenario['template'], [id, label, change]: (typeof FACTORS)[number]): Scenario => ({ ...base, ...change, id: `${template}_${id}`, label, template });
export const SCENARIOS: Scenario[] = [
  ...FACTORS.map((f) => make('genus', f)),
  ...FACTORS.filter((f) => f[3]).map((f) => make('species', f)),
  make('species', ['null_n275', 'no difference, 275 per group', { ...N0, ...n(275) }]),
  make('species', ['n275', '275 per group', n(275)]),
  // added after the first results, because the detection limit hardly changed the zeros of the taxa that pass the prevalence filter
  ...(['genus', 'species'] as const).flatMap((t) => [
    make(t, ['null_zeros_few', 'no difference, few zeros', { ...N0, zeroPower: 2 }]),
    make(t, ['null_zeros_many', 'no difference, many zeros', { ...N0, zeroPower: 0.4 }]),
    make(t, ['zeros_few', 'few zeros', { zeroPower: 2 }]),
    make(t, ['zeros_many', 'many zeros', { zeroPower: 0.4 }]),
  ]),
];
// Scenarios that differ only in the analysis, the filter, the rounding or the detection limit see the same underlying samples.
export const seedOf = (s: Scenario, run: number) => {
  let h = 2166136261;
  for (const c of JSON.stringify([s.template, s.nA, s.nB, s.effect, s.share, s.direction, s.batch])) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h + Math.imul(run, 7919)) >>> 0;
};
