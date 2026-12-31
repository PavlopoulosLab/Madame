// node depth_summary.mjs OUT_FILES...   writes depth_cells.tsv and depth_criteria.tsv from the lines of depth_criterion.ts
import { readFileSync, writeFileSync } from 'node:fs';
const rows = process.argv.slice(2).flatMap((f) => readFileSync(f, 'utf8').trim().split('\n')).map((l) => { const [template, n, truth, run, ratio, p, two, three] = l.split('\t'); return { template, n: +n, truth: +truth, run: +run, ratio: +ratio, p: +p, two: +two, three: +three }; });
const CRITERIA = {
  a: ['ratio > 1.5', (r) => r.ratio > 1.5],
  b: ['ratio > 1.25', (r) => r.ratio > 1.25],
  b2: ['ratio > 1.35', (r) => r.ratio > 1.35],
  c: ['P < 0.01', (r) => r.p < 0.01],
  d: ['ratio > 1.5, or ratio >= 1.2 and P < 0.01', (r) => r.ratio > 1.5 || (r.ratio >= 1.2 && r.p < 0.01)],
  e: ['ratio > 1.5 or P < 0.01', (r) => r.ratio > 1.5 || r.p < 0.01],
  f: ['ratio >= 1.2 and P < 0.01', (r) => r.ratio >= 1.2 && r.p < 0.01],
  g: ['ratio > 1.5, or ratio >= 1.1 and P < 0.01', (r) => r.ratio > 1.5 || (r.ratio >= 1.1 && r.p < 0.01)], // the one in the app, after the check in the larger study
};
const share = (xs, f) => (100 * xs.filter(f).length) / xs.length, one = (v) => v.toFixed(1), avg = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const cells = new Map();
for (const r of rows) { const k = [r.template, r.n, r.truth].join('\t'); cells.set(k, [...(cells.get(k) ?? []), r]); }
const table = [...cells].map(([key, xs]) => { const calls = share(xs, (r) => r.two > 0); return { key, n: xs[0].n, truth: xs[0].truth, xs, calls, harmful: calls >= 10, flags: Object.fromEntries(Object.entries(CRITERIA).map(([id, [, f]]) => [id, share(xs, f)])) }; });
writeFileSync('depth_cells.tsv', [['template', 'samples_per_group', 'true_depth_ratio', 'tables', 'any_call_2_votes_percent', 'se', 'any_call_3_votes_percent', 'harmful', ...Object.keys(CRITERIA).map((c) => 'flagged_' + c)].join('\t'),
  ...table.map((c) => [c.key, c.xs.length, one(c.calls), one(Math.sqrt((c.calls * (100 - c.calls)) / c.xs.length)), one(share(c.xs, (r) => r.three > 0)), c.harmful ? 'yes' : 'no', ...Object.values(c.flags).map(one)].join('\t'))].join('\n') + '\n');
// the criteria are judged on the planned cells; the larger study only tests the lowest ratio
const planned = table.filter((c) => c.n <= 100), even = planned.filter((c) => c.truth === 1), bad = planned.filter((c) => c.harmful), mild = planned.filter((c) => !c.harmful && c.truth > 1);
const lines = Object.entries(CRITERIA).map(([id, [name, f]]) => {
  const of = (cs) => cs.map((c) => c.flags[id]), called = bad.flatMap((c) => c.xs).filter((r) => r.two > 0);
  return [id, name, one(avg(of(even))), one(Math.max(...of(even))), `${bad.filter((c) => c.flags[id] >= 80).length} of ${bad.length}`, one(100 - avg(of(bad))), one(100 - share(called, f)), one(avg(of(mild)))].join('\t');
});
writeFileSync('depth_criteria.tsv', ['criterion\trule\tfalse_alarms_mean_percent\tfalse_alarms_highest_cell\tharmful_cells_covered\tmissed_in_harmful_cells_percent\tmissed_tables_with_a_call_percent\tflagged_in_harmless_unequal_cells_percent', ...lines].join('\n') + '\n');
console.log(`largest standard error ${Math.max(...table.map((c) => Math.sqrt((c.calls * (100 - c.calls)) / c.xs.length))).toFixed(1)}`);
console.log(`${rows.length} tables, ${new Set(rows.map((r) => [r.template, r.n, r.truth, r.run].join())).size} distinct`);
