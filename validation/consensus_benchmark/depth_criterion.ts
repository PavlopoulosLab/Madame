// When does a difference in read depth between the groups deserve a warning? Tables without any true difference. The design is in REPORT.md.
// node depth_criterion.mjs TEMPLATE_DIR OUT_FILE PART PARTS RUNS [FIRST_CASE]   appends one line per table: template n depth_ratio run observed_ratio p calls>=2 calls>=3
import { appendFileSync } from 'node:fs';
import { processDataset } from '../../app/src/lib/core/process';
import { consensusCall, runDA } from '../../app/src/lib/methods/da';
import { mean, welchT } from '../../app/src/lib/stats/stats';
import { loadTemplate, simulate } from './simulator';

const [dir, out] = process.argv.slice(2), [part, parts, runs, first = 0] = process.argv.slice(4).map(Number);
const settings = { rank: 'Genus', minPrevalence: 0.1, minRelAbundance: 0, minDepth: 0, normalisation: 'relative', groupField: 'group', groupA: 'A', groupB: 'B', alpha: 0.05, topN: 15 };
const templates = { smokers: loadTemplate(dir, 'smokers'), americangut: loadTemplate(dir, 'americangut') };
const grid = (template: 'smokers' | 'americangut', sizes: number[], ratios: number[]) => sizes.flatMap((n) => ratios.map((depthRatio) => ({ template, n, depthRatio })));
const main = (['smokers', 'americangut'] as const).flatMap((template) => grid(template, [10, 25, 50, 100], [1, 1.1, 1.25, 1.35, 1.5, 1.75, 2]));
// a larger study came later, to test the lowest ratio of the chosen criterion; at the end, so that the seeds of the others stay
const cases = [...main, ...grid('smokers', [275], [1, 1.1, 1.15, 1.2])];
for (let run = part; run < runs; run += parts) for (const [k, c] of cases.entries()) {
  if (k < first) continue;
  const t = simulate(templates[c.template], { n: c.n, effect: 0, share: 0, direction: 'balanced', depthRatio: c.depthRatio }, 3e8 + 1e6 * k + run);
  const samples = t.group.map((_, j) => 's' + j), metadata = Object.fromEntries(samples.map((s, j) => [s, { group: t.group[j] ? 'B' : 'A' }]));
  const p = processDataset({ samples, features: t.counts.map((_, i) => 'f' + i), counts: t.counts, taxonomy: {}, metadata, metaFields: ['group'], isRelative: false, notes: [], source: 'test', name: 'test' } as never, settings as never);
  const of = (g: number) => t.group.flatMap((v, j) => (v === g ? [j] : [])), a = of(0).map((j) => p.depth[j]), b = of(1).map((j) => p.depth[j]);
  const ratio = Math.max(mean(a), mean(b)) / Math.min(mean(a), mean(b)), log = (x: number[]) => x.map(Math.log10);
  const rows = runDA(p, of(0), of(1), 0.05);
  const calls = (votes: number) => rows.filter((r) => ['up', 'down'].includes(consensusCall(r.votes, r.consensusEffect, votes) as string)).length;
  appendFileSync(out, [c.template, c.n, c.depthRatio, run, ratio.toFixed(4), welchT(log(a), log(b)).p.toExponential(3), calls(2), calls(3)].join('\t') + '\n');
}
