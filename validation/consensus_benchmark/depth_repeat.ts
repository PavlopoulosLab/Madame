// An independent repeat of ten cells of depth_criterion.ts with new seeds, and 14 cells with the wider spread of depth of the twins, also with groups of unequal size.
// node depth_repeat.mjs TEMPLATE_DIR OUT_FILE PART PARTS   appends one line per table: set template n_A n_B depth_ratio(B:A) run observed_ratio p calls>=2
// node depth_repeat.mjs summary OUT_FILES...   prints depth_repeat.tsv
import { appendFileSync, readFileSync } from 'node:fs';
import { processDataset } from '../../app/src/lib/core/process';
import { consensusCall, runDA } from '../../app/src/lib/methods/da';
import { mean, welchT } from '../../app/src/lib/stats/stats';
import { loadTemplate, simulate, type Template } from './simulator';

type Case = [set: 'repeat' | 'twins', template: string, nA: number, nB: number, depthRatio: number, runs: number];
const cases: Case[] = [
  ...([['smokers', 100, 1], ['smokers', 100, 1.25], ['smokers', 100, 1.35], ['smokers', 50, 1.5], ['smokers', 25, 1.75], ['smokers', 10, 1.5], ['americangut', 100, 1.5], ['americangut', 10, 2]] as const).map(([t, n, r]): Case => ['repeat', t, n, n, r, 300]),
  ...[50, 100].flatMap((n) => [1, 1.25, 1.35, 1.5].map((r): Case => ['twins', 'wide', n, n, r, 200])),
  ...[1, 1.25, 1.35, 1.5].map((r): Case => ['twins', 'wide', 175, 56, r, 200]),
  ...[1.25, 1.5].map((r): Case => ['twins', 'wide', 56, 175, r, 200]),
  ...[1.15, 1.2].map((r): Case => ['repeat', 'smokers', 275, 275, r, 200]),
];

function summary(files: string[]) {
  const rows = files.flatMap((f) => readFileSync(f, 'utf8').trim().split('\n')).map((l) => l.split('\t'));
  console.log('set\ttemplate\tsamples_a\tsamples_b\ttrue_depth_ratio_b_to_a\ttables\tany_call_2_votes_percent\tse\tflagged_a\tflagged_c\tflagged_g');
  for (const c of cases) {
    const xs = rows.filter((r) => c.slice(0, 5).every((v, i) => r[i] === String(v))).map((r) => ({ ratio: +r[6], p: +r[7], calls: +r[8] }));
    const share = (f: (x: typeof xs[0]) => boolean) => (100 * xs.filter(f).length) / xs.length, calls = share((x) => x.calls > 0);
    console.log([...c.slice(0, 5), xs.length, ...[calls, Math.sqrt((calls * (100 - calls)) / xs.length), share((x) => x.ratio > 1.5), share((x) => x.p < 0.01), share((x) => x.ratio > 1.5 || (x.ratio >= 1.1 && x.p < 0.01))].map((v) => v.toFixed(1))].join('\t'));
  }
}

function run(dir: string, out: string, part: number, parts: number) {
  const twins = JSON.parse(readFileSync('../../app/public/examples/twins.json', 'utf8')) as { samples: string[]; counts: number[][] };
  const depth = twins.samples.map((_, j) => twins.counts.reduce((sum, r) => sum + r[j], 0)).filter((d) => d >= 900); // the default filter of the example
  const smokers = loadTemplate(dir, 'smokers'), templates: Record<string, Template> = { smokers, americangut: loadTemplate(dir, 'americangut'), wide: { ...smokers, depth } };
  const settings = { rank: 'Genus', minPrevalence: 0.1, minRelAbundance: 0, minDepth: 0, normalisation: 'relative', groupField: 'group', groupA: 'A', groupB: 'B', alpha: 0.05, topN: 15 };
  const jobs = cases.flatMap((c, k) => Array.from({ length: c[5] }, (_, i) => [k, i]));
  for (let q = part; q < jobs.length; q += parts) {
    const [k, i] = jobs[q], [set, template, nA, nB, depthRatio] = cases[k], n = Math.max(nA, nB);
    const t = simulate(templates[template], { n, effect: 0, share: 0, direction: 'balanced', depthRatio }, 7e8 + 1e6 * k + i);
    const use = t.group.flatMap((g, j) => (j % n < (g ? nB : nA) ? [j] : [])), group = use.map((j) => t.group[j]), counts = t.counts.map((r) => use.map((j) => r[j]));
    const samples = group.map((_, j) => 's' + j), metadata = Object.fromEntries(samples.map((s, j) => [s, { group: group[j] ? 'B' : 'A' }]));
    const p = processDataset({ samples, features: counts.map((_, f) => 'f' + f), counts, taxonomy: {}, metadata, metaFields: ['group'], isRelative: false, notes: [], source: 'test', name: 'test' } as never, settings as never);
    const of = (g: number) => group.flatMap((v, j) => (v === g ? [j] : [])), a = of(0).map((j) => p.depth[j]), b = of(1).map((j) => p.depth[j]), log = (x: number[]) => x.map(Math.log10);
    const calls = runDA(p, of(0), of(1), 0.05).filter((r) => ['up', 'down'].includes(consensusCall(r.votes, r.consensusEffect, 2) as string)).length;
    appendFileSync(out, [set, template, nA, nB, depthRatio, i, (Math.max(mean(a), mean(b)) / Math.min(mean(a), mean(b))).toFixed(5), welchT(log(a), log(b)).p.toExponential(4), calls].join('\t') + '\n');
  }
}

const args = process.argv.slice(2);
if (args[0] === 'summary') summary(args.slice(1)); else run(args[0], args[1], +args[2], +args[3]);
