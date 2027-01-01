// Shared and study-specific taxa: made-up studies whose answers are worked out by hand.
import assert from 'node:assert/strict';
import { defaultSettings } from '../lib/core/defaults';
import { exactIntersections, inclusiveIntersections, membershipTable, UNKNOWN } from '../lib/core/sets';
import type { Dataset, Settings } from '../lib/core/types';
import { cautions, crossTaxa, pooledChange, resultOf, studySets, testStudies, verdict, whole, withoutStudy, type Rule } from '../lib/methods/crossStudy';
import { metaAnalyse, studyEffects, type Study } from '../lib/methods/meta';
import { judge } from '../lib/methods/changes';
import { splitStudies } from '../lib/methods/evidence';

type Rows = Record<string, number[]>; // "Family/Genus" or "Genus" → reads per sample
function dataset(name: string, nA: number, nB: number, rows: Rows, meta: Record<string, (j: number) => string> = {}, isRelative = false): Dataset {
  const samples = Array.from({ length: nA + nB }, (_, j) => `${name}_${j}`), features = Object.keys(rows);
  return {
    name, source: 'upload', samples, features, counts: features.map((f) => rows[f]), isRelative, notes: [], metaFields: ['group', ...Object.keys(meta)],
    taxonomy: Object.fromEntries(features.map((f) => { const [family, genus] = f.includes('/') ? f.split('/') : ['Fam', f]; return [f, ['Bacteria', 'P', 'C', 'O', family, genus, '']]; })),
    metadata: Object.fromEntries(samples.map((s, j) => [s, { group: j < nA ? 'well' : 'ill', ...Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, v(j)])) }])),
  };
}
const study = (ds: Dataset): Study => ({ id: ds.name, name: ds.name, ds, field: 'group', a: 'well', b: 'ill' });
/** reads in the first `a` well and the first `b` ill samples */
const some = (nA: number, nB: number, a: number, b: number, reads = 20) => Array.from({ length: nA + nB }, (_, j) => (j < nA ? j < a : j - nA < b) ? reads : 0);
const all = (n: number, reads = 1000) => Array.from({ length: n }, (_, j) => reads + 7 * (j % 5));

// three studies of 10 (4 + 6), 40 (20 + 20) and 6 (3 + 3) samples
const P = dataset('P', 4, 6, { Every: all(10), Rare: some(4, 6, 0, 1), Split: some(4, 6, 1, 3), OnlyP: some(4, 6, 2, 2), 'F1/Twin': some(4, 6, 2, 3, 30), 'F2/Twin': some(4, 6, 2, 3, 30) });
const Q = dataset('Q', 20, 20, { Every: all(40), Rare: some(20, 20, 2, 1), Split: some(20, 20, 0, 0), Twin: some(20, 20, 10, 10), 'unclassified Fam': all(40, 50) });
const R = dataset('R', 3, 3, { Every: all(6), Rare: some(3, 3, 1, 0), Split: some(3, 3, 3, 3), Twin: some(3, 3, 1, 1) });
const studies = [P, Q, R].map(study), st: Settings = { ...defaultSettings(P), rank: 'Genus', groupField: 'group', groupA: 'well', groupB: 'ill', minDepth: 0, minPrevalence: 0, minRelAbundance: 0, alpha: 0.05 };
const effects = (list: Study[]) => list.map((s) => studyEffects(s, { ...st, minPrevalence: 0, minRelAbundance: 0 }, 'linda'));
const eff = effects(studies), { taxa, unnamed } = crossTaxa(eff, studies, 'Genus', 0), at = (name: string) => taxa.find((t) => t.taxon.startsWith(name))!;
const found = (name: string) => at(name).a.map((a, s) => { const o = whole(a, at(name).b[s]); return o && `${o.n}/${o.of}`; });

// every study has its own samples and its own denominators
assert.equal(unnamed, 1); // an unclassified group can hold anything
assert.deepEqual(found('Every'), ['10/10', '40/40', '6/6']);
assert.deepEqual(found('Rare'), ['1/10', '3/40', '1/6']);
assert.deepEqual([at('Split').a[0], at('Split').b[0]].map((o) => `${o!.n}/${o!.of}`), ['1/4', '3/6']);
// a row without reads, a row that is not there, and two rows that both fit the name
assert.deepEqual(at('Split').in[1], 'zero');
assert.deepEqual(at('OnlyP').in.slice(1), ['absent', 'absent']);
assert.equal(at('Twin').in[0], 'shared');
assert.deepEqual(found('OnlyP'), ['4/10', null, null]);

const say = (rule: Rule, name: string, tests: Parameters<typeof verdict>[4] = null) => studies.map((_, s) => verdict(at(name), s, rule, eff, tests));
assert.deepEqual(say({ membership: 'detected', prevalence: 0 }, 'Rare'), [true, true, true]);
// 1 of 10 is exactly 10%; 3 of 40 is not, although 5 of all 56 samples are close to it
assert.deepEqual(say({ membership: 'prevalent', prevalence: 0.1 }, 'Rare'), [true, false, true]);
assert.deepEqual(say({ membership: 'prevalent', prevalence: 0 }, 'Split'), [true, false, true]); // no reads is never a member
assert.deepEqual(say({ membership: 'detected', prevalence: 0 }, 'OnlyP'), [true, 'absent', 'absent']);
assert.deepEqual(say({ membership: 'detected', prevalence: 0 }, 'Twin'), ['shared', true, true]);
// without tests nobody knows whether a taxon differs
assert.deepEqual(say({ membership: 'significant', prevalence: 0 }, 'Every'), ['untested', 'untested', 'untested']);

const sets = studySets(taxa, eff, { membership: 'prevalent', prevalence: 0.1 }, null, ['#000']);
assert.deepEqual(sets.map((s) => [...s.members].sort().join()), ['Every,OnlyP,Rare,Split', 'Every,Twin', 'Every,Rare,Split,Twin']);
const size = (list: { key: string; entities: string[] }[]) => Object.fromEntries(list.map((x) => [x.key, x.entities.length]));
assert.deepEqual(size(exactIntersections(sets)), { 111: 1, 100: 1, 101: 2, '011': 1 });
assert.deepEqual(size(inclusiveIntersections(sets).list), { 111: 1, 100: 4, 101: 3, '011': 2, '001': 4 });
const table = membershipTable(sets), row = (name: string) => table.rows.find((r) => r[0].startsWith(name))!.slice(1);
assert.deepEqual(row('OnlyP'), ['yes', UNKNOWN.absent, UNKNOWN.absent]);
assert.deepEqual(row('Split'), ['yes', 'no', 'yes']);

// a detection threshold: 20 of about 1,030 reads is 1.9%
assert.deepEqual(crossTaxa(eff, studies, 'Genus', 0.01).taxa.find((t) => t.taxon === 'Rare')!.b[0]!.n, 1);
assert.deepEqual(crossTaxa(eff, studies, 'Genus', 0.05).taxa.find((t) => t.taxon === 'Rare')!.b[0]!.n, 0);

// ---- differences inside each study ----
// Up is ten times higher in the ill of A and B, and ten times lower in those of C, but small, so that it does not dilute the others; Flat never differs; Thin is filtered out of B
const wave = (n: number, k: number, base: number) => Array.from({ length: n }, (_, j) => base + ((j * 13 + k * 7) % 11) * Math.round(base / 20));
const grown = (n: number, k: number, well: number, ill: number) => wave(n, k, 1).map((_, j) => wave(n, k, j < n / 2 ? well : ill)[j]);
const made = (name: string, n: number, up: [number, number], extra: Rows) => dataset(name, n / 2, n / 2, { Up: grown(n, 1, ...up), ...Object.fromEntries(Array.from({ length: 40 }, (_, k) => [`Flat${k}`, wave(n, k + 2, 1000)])), ...extra });
const A = made('A', 24, [40, 400], { 'F1/Two': wave(24, 3, 500), 'F2/Two': some(12, 12, 1, 0, 300) }), B = made('B', 30, [40, 400], { Thin: some(15, 15, 1, 1, 50), 'F1/Two': wave(30, 3, 500) }), C = made('C', 20, [400, 40], { Thin: some(10, 10, 5, 5, 50) });
const more = [A, B, C].map(study), set: Settings = { ...st, minPrevalence: 0.1 }, effs = effects(more), cross = crossTaxa(effs, more, 'Genus', 0).taxa, tests = testStudies(more, set);
assert.ok(tests.every((t) => !t.error));
const results = (name: string) => more.map((_, s) => resultOf(cross.find((t) => t.taxon.startsWith(name))!, s, effs, tests));
assert.deepEqual(results('Up'), ['up', 'up', 'down']);
assert.deepEqual(results('Flat3'), ['ns', 'ns', 'ns']);
assert.deepEqual(results('Thin'), [null, 'filtered', 'ns']); // no row, 2 of 30 samples, 10 of 20 samples
// "Two (F1)" is called "Two" once the filter has removed "Two (F2)": its result is still found
const two = cross.find((t) => t.labels.includes('Two (F1)'))!;
assert.ok(two && typeof two.in[0] === 'object' && effs[0].taxa[two.in[0].at] === 'Two (F1)');
assert.equal(resultOf(two, 0, effs, tests), 'ns');
const members = (membership: Rule['membership']) => studySets(cross, effs, { membership, prevalence: 0 }, tests, ['#000']).map((s) => s.members.has('Up'));
assert.deepEqual(members('significant'), [true, true, true]);
assert.deepEqual([members('up'), members('down')], [[true, true, false], [false, false, true]]); // significant everywhere, but not the same finding
assert.equal(verdict(cross.find((t) => t.taxon === 'Thin')!, 1, { membership: 'significant', prevalence: 0 }, effs, tests), 'filtered');
// one sample per group cannot be tested, which is not "no difference"
const lone = study(dataset('L', 1, 1, { Up: [5, 50], Flat1: [90, 91] })), loneEff = effects([lone]), loneTest = testStudies([lone], set);
assert.ok(loneTest[0].error);
assert.equal(resultOf(crossTaxa(loneEff, [lone], 'Genus', 0).taxa[0], 0, loneEff, loneTest), 'untested');

// ---- one file with several studies ----
const both = dataset('file', 8, 8, { Every: all(16), New: some(8, 8, 2, 3) }, { cohort: (j) => (j % 8 < 4 ? 'north' : 'south'), platform: (j) => (j % 8 < 4 ? 'X' : 'Y') });
const parts = splitStudies(both, { ...st, groupA: 'well', groupB: 'ill' }, 'cohort');
assert.deepEqual(parts.map((s) => [s.name, s.ds.samples.length]), [['north', 8], ['south', 8]]);
const partEff = effects(parts), partTaxa = crossTaxa(partEff, parts, 'Genus', 0).taxa;
assert.deepEqual(partTaxa.find((t) => t.taxon === 'New')!.in[1], 'zero'); // all five samples with it are in the north
const notes = (list: Study[]) => { const e = effects(list); return cautions(list, e, crossTaxa(e, list, 'Genus', 0).taxa); };
assert.deepEqual(notes(parts).map((w) => /platform/.test(w)), [true]); // the same file, so nothing else to warn about
assert.ok(notes([...parts, study(both)]).some((w) => /^16 samples are in more than one study/.test(w)));
assert.ok(notes(studies).some((w) => /from 3 tables/.test(w)) && notes(studies).some((w) => /^1 name fits several rows/.test(w)));
const shares = dataset('S', 3, 3, { Every: Array(6).fill(0.9), Foreign: Array(6).fill(0.1) }, {}, true);
assert.ok(notes([study(P), study(shares)]).some((w) => /Read counts \(P\) stand beside proportions \(S\)/.test(w)));
assert.ok(notes([study(P), { ...study(R), ds: { ...R, metadata: Object.fromEntries(R.samples.map((s, j) => [s, { group: j < 3 ? 'well' : 'sick' }])) }, b: 'sick' }]).some((w) => /ill vs well; sick vs well/.test(w)));
assert.ok(notes([study(dataset('U', 3, 3, { One: all(6), Two: all(6), Same: all(6) })), study(dataset('V', 3, 3, { Three: all(6), Same: all(6) }))]).some((w) => /^3 of 4 names are in the table of one study only/.test(w)));

// ---- how the pooled result changes ----
const fit = (e: typeof effs, least: number, test: 'z' | 'knha' = 'z') => metaAnalyse(e, 'Genus', 'REML', least, 0, test), about = { id: 'x', label: 'x', from: 'a', to: 'b', why: '', quantities: ['q' as const] };
const z = fit(effs, 2), left = fit(withoutStudy(effs, 2), 2), apart = fit(effects(more.slice(0, 2)), 2), same = (x: typeof z) => new Map(x.map((r) => [r.taxon, [r.fit.est, r.fit.p, r.q]]));
assert.deepEqual(same(left), same(apart)); // a silent study gives what the others give alone
const without = pooledChange(z, left, about, { from: 'was not there', to: 'too few' });
assert.deepEqual(without.rows.find((r) => r.taxon === 'Thin'), { taxon: 'Thin', from: without.rows.find((r) => r.taxon === 'Thin')!.from, to: null, lostBecause: 'too few' });
assert.equal(judge(without, 0.05).find((r) => r.taxon === 'Thin')!.outcome, 'apart');
// with "in all studies", one study less can add taxa
const added = pooledChange(fit(effs, 3), left, about, { from: 'was not there', to: 'too few' }).rows.find((r) => r.taxon.startsWith('Two'));
assert.ok(added && added.from === null && added.to && added.lostBecause === 'was not there');
const tested = pooledChange(z, fit(effs, 2, 'knha'), about, { from: '', to: '' });
assert.ok(tested.rows.every((r) => r.from && r.to && Math.abs(r.from.effect - r.to.effect) < 1e-12)); // the test does not move the estimate

// nothing to compare
assert.deepEqual(crossTaxa([], [], 'Genus', 0), { taxa: [], unnamed: 0 });
assert.deepEqual(studySets([], eff, { membership: 'detected', prevalence: 0 }, null, ['#000']).map((s) => s.members.size), [0, 0, 0]);
console.log('cross-study: ok');
