// node summarise.mjs OUT   reads part*.jsonl and perm*.jsonl, writes results.tsv, paired.tsv, permutations.tsv and rule.tsv
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const dir = process.argv[2], here = new URL('.', import.meta.url).pathname;
const read = (re) => readdirSync(dir).filter((f) => re.test(f)).flatMap((f) => readFileSync(`${dir}/${f}`, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
const se = (x) => { const m = mean(x); return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1) / x.length); };
const f = (x, d = 4) => (Number.isFinite(x) ? x.toFixed(d) : 'NA');
const by = (rows, key = (r) => r.id) => { const m = new Map(); for (const r of rows) { if (!m.has(key(r))) m.set(key(r), []); m.get(key(r)).push(r); } return m; };
const tsv = (name, rows) => writeFileSync(here + name, rows.map((r) => r.join('\t')).join('\n') + '\n');
const share = (part, c) => part / Math.max(1, c[0]); // 0 when nothing is called
const fdp = (c) => share(c[0] - c[1], c);

const sim = by(read(/^part\d+\.jsonl$/)), flat = (x) => [f(mean(x)), f(se(x))];
const results = [['scenario', 'rule', 'tables', 'any_call', 'any_call_se', 'any_false_call', 'any_false_call_se', 'fdr', 'fdr_se', 'sensitivity', 'sensitivity_se', 'fdr_clr', 'fdr_clr_se', 'fdr_relative', 'fdr_relative_se', 'calls_per_table', 'fdr_when_called', 'direction_errors', 'mean_tested', 'mean_changed', 'mean_zeros']];
const paired = [['scenario', 'consensus minus', 'fdr', 'fdr_se', 'sensitivity', 'sensitivity_se']];
const rule = [['condition', 'rule', 'measure', 'value', 'se', 'within_5%_plus_2_se']];
for (const [id, rows] of sim) {
  const changed = rows.some((r) => r.changed), hit = rows.filter((r) => r.changed);
  for (const name of Object.keys(rows[0].res)) {
    const c = rows.map((r) => r.res[name]);
    results.push([id, name, c.length, ...flat(c.map((x) => +(x[0] > 0))), ...flat(c.map((x) => +(x[0] > x[1]))), ...flat(c.map(fdp)),
      ...(changed ? flat(hit.map((r) => r.res[name][1] / r.changed)) : ['NA', 'NA']), ...flat(c.map((x) => share(x[3], x))), ...flat(c.map((x) => share(x[4], x))),
      f(mean(c.map((x) => x[0])), 2), f(mean(c.filter((x) => x[0]).map(fdp))), c.reduce((a, x) => a + x[2], 0), f(mean(rows.map((r) => r.tested)), 1), f(mean(rows.map((r) => r.changed)), 1), f(mean(rows.map((r) => r.zeros)), 3)]);
    const v = c.map(fdp); // equals the share of tables with a call when nothing differs
    rule.push([id, name, changed ? 'mean FDP' : 'tables with a call', ...flat(v), mean(v) <= 0.05 + 2 * se(v) ? 'yes' : 'no']);
  }
  if (rows[0].res.consensus) for (const other of ['clr_t', 'wilcox']) paired.push([id, other, ...flat(rows.map((r) => fdp(r.res.consensus) - fdp(r.res[other]))), ...(changed ? flat(hit.map((r) => (r.res.consensus[1] - r.res[other][1]) / r.changed)) : ['NA', 'NA'])]);
}
tsv('results.tsv', results);
tsv('paired.tsv', paired);

const perm = [['table', 'rank', 'taxa', 'n_control', 'n_case', 'permutations', 'rule', 'any_call', 'any_call_se', 'calls_per_permutation', 'max_calls']];
for (const rows of by(read(/^perm\d+\.jsonl$/), (r) => r.id + r.rank).values()) for (const name of Object.keys(rows[0].res)) {
  const x = rows.map((r) => r.res[name]), any = x.map((v) => +(v > 0));
  perm.push([rows[0].id, rows[0].rank, rows[0].tested, rows[0].nA, rows[0].nB, rows.length, name, ...flat(any), f(mean(x), 3), Math.max(...x)]);
  rule.push([`${rows[0].id}_${rows[0].rank}`, name, 'permutations with a call', ...flat(any), mean(any) <= 0.05 + 2 * se(any) ? 'yes' : 'no']);
}
tsv('permutations.tsv', perm);
tsv('rule.tsv', rule);
for (const [id, rows] of sim) console.log(id, rows.length);
