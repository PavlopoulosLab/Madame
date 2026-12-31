// False alarms of the check for uneven metadata fields, and associations for field_alarms.R. node field_alarms.mjs OUT.tsv, then Rscript field_alarms.R OUT.tsv
import { writeFileSync } from 'node:fs';
import { unevenFields } from '../../app/src/lib/core/fields';
import { mulberry32 } from '../../app/src/lib/stats/stats';
const rng = mulberry32(5), norm = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
const kinds: Record<string, () => string> = {
  binary50: () => (rng() < 0.5 ? 'y' : 'n'), binary10: () => (rng() < 0.1 ? 'y' : 'n'), rare3: () => (rng() < 0.03 ? 'y' : 'n'),
  five: () => 'v' + Math.floor(rng() * 5), fifteenSkew: () => 'v' + Math.floor(15 * rng() ** 3), normal: () => norm().toFixed(3), skew: () => Math.exp(2 * norm()).toFixed(3) };
const out: string[] = [], dump: unknown[] = [];
const make = (nA: number, nB: number, fields: string[], val: (f: string, i: number) => string, visits = 1) => {
  const samples = Array.from({ length: (nA + nB) * visits }, (_, i) => 's' + i), metadata = Object.fromEntries(samples.map((s, i) => [s, { subject_id: 'p' + Math.floor(i / visits), ...Object.fromEntries(fields.map((f) => [f, val(f, i)])) }]));
  return { ds: { samples, metadata, metaFields: fields } as never, a: samples.slice(0, nA * visits), b: samples.slice(nA * visits) };
};
for (const [nA, nB] of [[6, 6], [10, 10], [25, 25], [100, 100], [10, 60], [60, 10], [25, 200]]) {
  const row = [`${nA}/${nB}`];
  for (const [k, gen] of Object.entries(kinds)) {
    const F = Array.from({ length: 1500 }, (_, i) => 'f' + i), d = make(nA, nB, F, gen), u = unevenFields(d.ds, d.a, d.b, ['A', 'B'], [], null);
    row.push(`${k} ${((100 * (u.uneven.length + u.apart.length)) / 1500).toFixed(2)}`);
  }
  out.push(row.join('  '));
}
for (const [n, v] of [[10, 5], [25, 4]]) for (const w of [0.05, 0.3, 1]) {
  const F = Array.from({ length: 1000 }, (_, i) => 'f' + i), base: Record<string, number> = {};
  const d = make(n, n, F, (f, i) => { const k = f + '|' + Math.floor(i / v); return ((base[k] ??= norm()) + w * norm()).toFixed(3); }, v);
  const u = unevenFields(d.ds, d.a, d.b, ['A', 'B'], [], { field: 'subject_id', subjects: 2 * n, samples: 2 * n * v, crossed: false });
  out.push(`repeats ${n}x${v} within/between ${w}: ${((100 * (u.uneven.length + u.apart.length)) / 1000).toFixed(2)}`);
}
// for R: real associations
for (let t = 0; t < 400; t++) {
  const nA = 5 + Math.floor(rng() * 50), nB = 5 + Math.floor(rng() * 50), number = t % 2 === 0, L = 2 + Math.floor(rng() * 5);
  const d = make(nA, nB, ['f'], (_, i) => { const b = i >= nA; return number ? (norm() + (b ? 1.2 : 0)).toFixed(1) : 'v' + Math.floor(L * rng() ** (b ? 2.5 : 1)); });
  const u = unevenFields(d.ds, d.a, d.b, ['A', 'B'], [], null).uneven[0];
  if (u) dump.push([t, number ? 'num' : 'cat', nA, u.strength, u.p, [...d.a, ...d.b].map((s) => (d.ds as { metadata: Record<string, { f: string }> }).metadata[s].f).join(',')].join('\t'));
}
writeFileSync(process.argv[2], dump.join('\n') + '\n'); console.log(out.join('\n'), '\nfor R:', dump.length);
