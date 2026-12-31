// node summarise.mjs OUT_DIR   reads part*.jsonl, check*.jsonl, perm*.jsonl, ancombc*.jsonl and writes results.tsv, check.tsv, permutations.tsv, ancombc.tsv, paired.tsv, decision.tsv
// Decision rule, written before the summary was run for the first time. Scenarios with independent samples, no batch and no
// one-directional change count. Among the vote rules (2, 3, 4 of 4), the best default has the highest sensitivity among those whose
// mean FDP exceeds 0.05 by no more than two Monte Carlo standard errors in all of these scenarios, and whose chance of any call
// without an effect is at most 0.05 plus two standard errors. If no rule passes, report that and compare the excess.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const dir = process.argv[2], here = new URL('.', import.meta.url).pathname;
const read = (re) => readdirSync(dir).filter((f) => re.test(f)).flatMap((f) => readFileSync(`${dir}/${f}`, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)));
const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
const se = (x) => { const m = mean(x); return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1) / x.length); };
const f = (x, d = 4) => (Number.isFinite(x) ? x.toFixed(d) : 'NA');
const by = (rows) => { const m = new Map(); for (const r of rows) { if (!m.has(r.id)) m.set(r.id, []); m.get(r.id).push(r); } return m; };
const head = ['scenario', 'rule', 'tables', 'any_call', 'any_call_se', 'any_false_call', 'any_false_call_se', 'fdr', 'fdr_se', 'sensitivity', 'sensitivity_se', 'precision', 'precision_se', 'calls_per_table', 'direction_errors', 'direction_error_per_call', 'fdr_clr', 'fdr_clr_se', 'fdr_relative', 'fdr_relative_se', 'mean_tested', 'mean_changed'];
function stats(id, rule, rows) {
  const c = rows.map((r) => r.res[rule]), n = c.length;
  const fdp = c.map((x) => (x[0] - x[1]) / Math.max(1, x[0])), anyF = c.map((x) => +(x[0] > x[1])), any = c.map((x) => +(x[0] > 0));
  const ch = rows[0].changed > 0, sens = rows.filter((r) => r.changed).map((r) => r.res[rule][1] / r.changed);
  const calls = mean(c.map((x) => x[0])), prec = mean(c.map((x) => x[1])) / calls; // pooled over tables, delta-method standard error
  const precSe = se(c.map((x) => (x[1] - prec * x[0]) / calls)), dir_ = c.reduce((a, x) => a + x[2], 0);
  const clr = c.map((x) => x[3] / Math.max(1, x[0])), rel = c.map((x) => x[4] / Math.max(1, x[0]));
  return [id, rule, n, f(mean(any)), f(se(any)), f(mean(anyF)), f(se(anyF)), f(mean(fdp)), f(se(fdp)), ...(ch ? [f(mean(sens)), f(se(sens)), f(prec), f(precSe)] : ['NA', 'NA', 'NA', 'NA']), f(calls, 2), dir_, f(calls ? dir_ / (calls * n) : NaN), f(mean(clr)), f(se(clr)), f(mean(rel)), f(se(rel)), f(mean(rows.map((r) => r.tested)), 1), f(mean(rows.map((r) => r.changed)), 1)];
}
const tsv = (name, h, rows) => writeFileSync(here + name, [h, ...rows].map((r) => r.join('\t')).join('\n') + '\n');
const sim = by(read(/^part\d+\.jsonl$/));
tsv('results.tsv', head, [...sim].flatMap(([id, rows]) => Object.keys(rows[0].res).map((r) => stats(id, r, rows))));

// check.ts: calls, true (absolute), wrong direction, true (relative); the CLR truth was not scored there
const chk = by(read(/^check\d+\.jsonl$/).map((r) => ({ ...r, res: Object.fromEntries(Object.entries(r.res).map(([k, c]) => [k, [c[0], c[1], c[2], NaN, c[0] - c[3]]])) })));
if (chk.size) tsv('check.tsv', head, [...chk].flatMap(([id, rows]) => Object.keys(rows[0].res).map((r) => stats(id, r, rows))));

// two votes against three, and against each single method, on the same tables
const pair = [];
for (const [id, rows] of sim) for (const [a, b] of [['v2', 'v3'], ['v2', 'linda'], ['v2', 'clr_t'], ['v2', 'wilcox'], ['v3', 'wilcox'], ['v3', 'aldex']]) {
  if (!rows[0].res[a] || !rows[0].res[b]) continue;
  const fdp = (x) => (x[0] - x[1]) / Math.max(1, x[0]);
  const d = rows.map((r) => fdp(r.res[a]) - fdp(r.res[b])), s = rows.filter((r) => r.changed).map((r) => (r.res[a][1] - r.res[b][1]) / r.changed);
  pair.push([id, `${a} - ${b}`, f(mean(d)), f(se(d)), s.length ? f(mean(s)) : 'NA', s.length ? f(se(s)) : 'NA']);
}
tsv('paired.tsv', ['scenario', 'difference', 'fdr', 'fdr_se', 'sensitivity', 'sensitivity_se'], pair);

// first 50 tables per scenario, each once (a resumed run can leave a repeated line)
const anc = by([...new Map(read(/^ancombc\d+\.jsonl$/).filter((r) => r.run < 50).map((r) => [r.id + '#' + r.run, r])).values()]);
const arow = [];
for (const [id, rows] of anc) {
  const own = new Map(sim.get(id).map((r) => [r.run, r]));
  const merged = rows.map((r) => ({ ...r, res: { ...own.get(r.run).res, ...r.res } })).sort((a, b) => a.run - b.run);
  for (const rule of Object.keys(merged[0].res)) arow.push(stats(id, rule, merged));
}
if (arow.length) tsv('ancombc.tsv', head, arow);

const perm = by(read(/^perm\d+\.jsonl$/)), prow = [];
for (const [id, rows] of perm) for (const rule of Object.keys(rows[0].res)) { const x = rows.map((r) => r.res[rule]); const any = x.map((v) => +(v > 0)); prow.push([id, rows[0].tested, rows[0].nA, rows[0].nB, rows.length, rule, f(mean(any)), f(se(any)), f(mean(x), 3), Math.max(...x)]); }
if (prow.length) tsv('permutations.tsv', ['table', 'taxa', 'n_A', 'n_B', 'permutations', 'rule', 'any_call', 'any_call_se', 'calls_per_permutation', 'max_calls'], prow);

// the decision rule at the top of this file; the design route and the follow-up scenarios are not part of it
const counted = [...sim.keys()].filter((id) => !/up|batch|paired|nested|design|rarefied|depth\d/.test(id));
const drow = Object.keys(sim.get('null')[0].res).map((rule) => {
  const fail = counted.filter((id) => { const x = sim.get(id).map((r) => (r.res[rule][0] - r.res[rule][1]) / Math.max(1, r.res[rule][0])); return mean(x) > 0.05 + 2 * se(x); });
  return [rule, counted.length, fail.length, fail.join(', ') || '-', fail.filter((id) => !/depth/.test(id)).length];
});
tsv('decision.tsv', ['rule', 'scenarios', 'above_limit', 'which', 'above_limit_at_equal_depth'], drow);
for (const [id, rows] of sim) console.log(id, rows.length);
