// How uneven may a batch be before it produces false calls? Tables without any true difference; share = part of group B in batch 2, and
// 1 - share of group A. node batch_share.mjs TEMPLATE_DIR OUT_FILE PART PARTS RUNS [FIRST_CASE]   appends one line per table: template n share run calls>=2 calls>=3
import { appendFileSync } from 'node:fs';
import { processDataset } from '../../app/src/lib/core/process';
import { consensusCall, runDA } from '../../app/src/lib/methods/da';
import { loadTemplate, simulate } from './simulator';

const [dir, out] = process.argv.slice(2), [part, parts, runs, first = 0] = process.argv.slice(4).map(Number);
const settings = { rank: 'Genus', minPrevalence: 0.1, minRelAbundance: 0, minDepth: 0, normalisation: 'relative', groupField: 'group', groupA: 'A', groupB: 'B', alpha: 0.05, topN: 15 };
const grid = (sizes: number[], shares: number[]) => (['smokers', 'americangut'] as const).flatMap((template) => sizes.flatMap((n) => shares.map((share) => ({ template, n, share }))));
// the large studies came later, after a check found that weak imbalances matter there; at the end, so that the seeds of the others stay
const cases = [...grid([10, 25, 50, 100], [0.5, 0.6, 0.65, 0.7, 0.8]), ...grid([275], [0.5, 0.55, 0.59])];
for (let run = part; run < runs; run += parts) for (const [k, c] of cases.entries()) {
  if (k < first) continue;
  const t = simulate(loadTemplateOnce(c.template), { n: c.n, effect: 0, share: 0, direction: 'balanced', depthRatio: 1, batch: true, batchShare: c.share }, 1e6 * (k + 1) + run);
  const samples = t.group.map((_, j) => 's' + j), metadata = Object.fromEntries(samples.map((s, j) => [s, { group: t.group[j] ? 'B' : 'A' }]));
  const p = processDataset({ samples, features: t.counts.map((_, i) => 'f' + i), counts: t.counts, taxonomy: {}, metadata, metaFields: ['group'], isRelative: false, notes: [], source: 'test', name: 'test' } as never, settings as never);
  const rows = runDA(p, t.group.flatMap((g, j) => (g ? [] : [j])), t.group.flatMap((g, j) => (g ? [j] : [])), 0.05);
  const calls = (votes: number) => rows.filter((r) => ['up', 'down'].includes(consensusCall(r.votes, r.consensusEffect, votes) as string)).length;
  appendFileSync(out, [c.template, c.n, c.share, run, calls(2), calls(3)].join('\t') + '\n');
}
function loadTemplateOnce(name: string) { const m = ((globalThis as { T?: Record<string, ReturnType<typeof loadTemplate>> }).T ??= {}); return (m[name] ??= loadTemplate(dir, name)); }
