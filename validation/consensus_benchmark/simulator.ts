// Simulator of realistic 16S count tables with an imposed change of absolute abundance. Parameters come from fit_templates.R.
import { readFileSync } from 'node:fs';
import { mulberry32, randNormal, randPoisson } from '../../app/src/lib/stats/stats';

export interface Template { name: string; features: string[]; depth: number[]; mu: number[]; theta: number[]; pi: number[]; zmin: number; zstep: number; logq: number[][]; L: number[][]; counts: number[][] }
export const loadTemplate = (dir: string, name: string): Template => JSON.parse(readFileSync(`${dir}/${name}.json`, 'utf8'));

export interface Scenario {
  id: string; template: 'smokers' | 'americangut';
  n: number;                                     // samples per group
  effect: number;                                // |log2 fold change| of the absolute abundance
  share: number;                                 // share of changed features
  direction: 'balanced' | 'up';                  // half up and half down, or all up in group B
  depthRatio: number;                            // sequencing depth of group B divided by that of group A
  subject?: 'paired' | 'nested';                 // paired: each subject once in both groups; nested: 4 samples per subject, all in one group
  batch?: boolean;                               // 75% of group B and 25% of group A in batch 2, batch effect N(0, 1) log2 per feature
  batchShare?: number;                           // another share than 75% (batch_share.ts)
  route: 'two-group' | 'design' | 'design-block' | 'design-batch' | 'sum-subjects' | 'rarefy';
  runs: number; label: string;
}
export const RHO = 0.65;                         // latent correlation of two samples of one subject (fit_templates.R)
export const PER_SUBJECT = 4;

export interface Table { counts: number[][]; group: number[]; subject: number[]; batch: number[]; lfc: number[]; loadShift: number }

/** counts[feature][sample]; group 0 = A, 1 = B. loadShift = mean over B samples of log2(total with effect / total without). */
export function simulate(t: Template, s: Pick<Scenario, 'n' | 'effect' | 'share' | 'direction' | 'depthRatio' | 'subject' | 'batch' | 'batchShare'>, seed: number): Table {
  const rng = mulberry32(seed), p = t.mu.length, n = 2 * s.n;
  const group = Array.from({ length: n }, (_, j) => (j < s.n ? 0 : 1));
  const subject = group.map((g, j) => (s.subject === 'paired' ? j % s.n : s.subject === 'nested' ? Math.floor(j / PER_SUBJECT) : j));
  const inB2 = Math.round((s.batchShare ?? 0.75) * s.n);
  const batch = group.map((g, j) => (s.batch ? Number(g ? j - s.n < inB2 : j >= inB2) : 0));

  // imposed change
  const order = Array.from({ length: p }, (_, i) => i);
  for (let i = p - 1; i > 0; i--) { const r = Math.floor(rng() * (i + 1)); [order[i], order[r]] = [order[r], order[i]]; }
  const k = s.effect ? Math.round(s.share * p) : 0;
  const lfc = new Array<number>(p).fill(0);
  for (let i = 0; i < k; i++) lfc[order[i]] = s.direction === 'up' || i % 2 === 0 ? s.effect : -s.effect;
  const batchEffect = Array.from({ length: p }, () => (s.batch ? randNormal(rng) : 0));

  // latent normal vector with the correlation of the template
  const latent = () => { const e = Array.from({ length: p }, () => randNormal(rng)); return t.L.map((row, i) => { let v = 0; for (let j = 0; j <= i; j++) v += row[j] * e[j]; return v; }); };
  const shared = new Map<number, number[]>();
  const counts = Array.from({ length: p }, () => new Array<number>(n).fill(0));
  let loadShift = 0;
  for (let j = 0; j < n; j++) {
    let z = latent();
    if (s.subject) {
      if (!shared.has(subject[j])) shared.set(subject[j], latent());
      const u = shared.get(subject[j])!;
      z = z.map((v, i) => Math.sqrt(1 - RHO) * v + Math.sqrt(RHO) * u[i]);
    }
    const base = z.map((v, i) => { // gamma quantile, linear in z between grid points
      const x = Math.min(Math.max((v - t.zmin) / t.zstep, 0), t.logq[i].length - 1.0001), f = Math.floor(x), a = t.logq[i][f], b = t.logq[i][f + 1];
      return a < -900 ? 0 : Math.exp(a + (b - a) * (x - f));
    });
    const actual = base.map((a, i) => (group[j] ? a * 2 ** lfc[i] : a));
    const sum = (v: number[]) => v.reduce((x, y) => x + y, 0);
    if (group[j]) loadShift += Math.log2(sum(actual) / sum(base)) / s.n;
    const seen = actual.map((a, i) => (batch[j] ? a * 2 ** batchEffect[i] : a)); // technical bias acts before sequencing
    const total = sum(seen);
    const depth = t.depth[Math.floor(rng() * t.depth.length)] * Math.sqrt(s.depthRatio) ** (group[j] ? 1 : -1);
    for (let i = 0; i < p; i++) counts[i][j] = seen[i] > 0 ? randPoisson((depth * seen[i]) / total, rng) : 0; // gamma-Poisson = negative binomial
  }
  return { counts, group, subject, batch, lfc, loadShift };
}

const base = { template: 'smokers', n: 50, effect: 2, share: 0.1, direction: 'balanced', depthRatio: 1, route: 'two-group', runs: 200 } as const;
const make = (id: string, label: string, change: Partial<Scenario> = {}): Scenario => ({ ...base, id, label, ...change });
const ag = { template: 'americangut' } as const;
/** One factor changes at a time from the base case. The list was fixed before the results, apart from one test table of six scenarios and the last four entries. */
export const SCENARIOS: Scenario[] = [
  make('null', 'No effect, n = 50', { effect: 0, runs: 500 }),
  make('null_n10', 'No effect, n = 10', { effect: 0, n: 10, runs: 500 }),
  make('null_depth', 'No effect, depth 4:1', { effect: 0, depthRatio: 4, runs: 500 }),
  make('base', 'Base case', { runs: 500 }),
  make('n10', 'n = 10', { n: 10 }),
  make('n25', 'n = 25', { n: 25 }),
  make('n100', 'n = 100', { n: 100 }),
  make('weak', 'Weak effect (2-fold)', { effect: 1 }),
  make('strong', 'Strong effect (8-fold)', { effect: 3 }),
  make('share5', '5% changed', { share: 0.05 }),
  make('share20', '20% changed', { share: 0.2 }),
  make('up10', '10% changed, all up', { direction: 'up' }),
  make('up20', '20% changed, all up', { direction: 'up', share: 0.2 }),
  make('depth', 'Depth 4:1', { depthRatio: 4 }),
  make('design', 'Base case, design route (~ group)', { route: 'design' }),
  make('paired_ignored', '25 pairs, pairing ignored', { n: 25, subject: 'paired' }),
  make('paired_block', '25 pairs, subject as block', { n: 25, subject: 'paired', route: 'design-block' }),
  make('null_paired_ignored', 'No effect, 25 pairs, pairing ignored', { effect: 0, n: 25, subject: 'paired' }),
  make('null_paired_block', 'No effect, 25 pairs, subject as block', { effect: 0, n: 25, subject: 'paired', route: 'design-block' }),
  make('null_nested_ignored', 'No effect, 10 subjects x 4 samples per group, treated as 40 independent', { effect: 0, n: 40, subject: 'nested' }),
  make('null_nested_summed', 'No effect, same tables, reads summed per subject (n = 10)', { effect: 0, n: 40, subject: 'nested', route: 'sum-subjects' }),
  make('batch_unadjusted', 'Batch 75:25, unadjusted', { batch: true }),
  make('batch_adjusted', 'Batch 75:25, in the design', { batch: true, route: 'design-batch' }),
  make('null_batch_unadjusted', 'No effect, batch 75:25, unadjusted', { effect: 0, batch: true }),
  make('null_batch_adjusted', 'No effect, batch 75:25, in the design', { effect: 0, batch: true, route: 'design-batch' }),
  make('ag_null', 'No effect, n = 50', { ...ag, effect: 0, runs: 500 }),
  make('ag_null_depth', 'No effect, depth 4:1', { ...ag, effect: 0, depthRatio: 4 }),
  make('ag_base', 'Base case', { ...ag, runs: 500 }),
  make('ag_n10', 'n = 10', { ...ag, n: 10 }),
  make('ag_n25', 'n = 25', { ...ag, n: 25 }),
  make('ag_weak', 'Weak effect (2-fold)', { ...ag, effect: 1 }),
  make('ag_share20', '20% changed', { ...ag, share: 0.2 }),
  make('ag_up20', '20% changed, all up', { ...ag, direction: 'up', share: 0.2 }),
  make('ag_depth', 'Depth 4:1', { ...ag, depthRatio: 4 }),
  // added after the first results, to follow up the false calls under unequal depth
  make('null_depth2', 'No effect, depth 2:1', { effect: 0, depthRatio: 2 }),
  make('null_depth15', 'No effect, depth 1.5:1', { effect: 0, depthRatio: 1.5 }),
  make('null_depth_rarefied', 'No effect, depth 4:1, rarefied first', { effect: 0, depthRatio: 4, route: 'rarefy' }),
  make('depth_rarefied', 'Depth 4:1, rarefied first', { depthRatio: 4, route: 'rarefy' }),
];
// the null pairs with "ignored"/"modelled" must see the same tables: the seed depends on the data-generating part only
const dataKey = (s: Scenario) => JSON.stringify([s.template, s.n, s.effect, s.share, s.direction, s.depthRatio, s.subject ?? '', !!s.batch]);
export const seedOf = (s: Scenario, run: number) => { let h = 2166136261; for (const c of dataKey(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h + Math.imul(run, 7919)) >>> 0; };
