// Numbers that were never compared: contributions of taxa to a function, virus–host coupling, strain thresholds,
// length normalisation, the association of community types, the test of the phage–host network, and the drug classes
// of resistance genes. Every test here failed before its fix. Expected values come from the publications and from
// R 4 (stats: fisher.test, chisq.test) on the tables made here.
import { strict as assert } from 'node:assert';
import { applyCoverage, coverMDataset, parseCoverM, withoutLength } from '../lib/core/coverage';
import { contributionShift } from '../lib/core/functional';
import { parseGrid } from '../lib/core/parse';
import { addResistomeFile, emptyResistome, tidyClass } from '../lib/core/resistome';
import { strainSharing, type StrainData } from '../lib/core/strains';
import { mergeAnnotations, parseViralAnnotation } from '../lib/core/virome';
import { corTest } from '../lib/methods/integration';
import { association } from '../lib/stats/contingency';
import { moduleStarts, modules, nodf, nullTest } from '../lib/stats/bipartiteNet';
import { mulberry32, randNormal } from '../lib/stats/stats';
import type { Dataset } from '../lib/core/types';

const near = (x: number, y: number, tol = 1e-6, what = '') => assert.ok(Math.abs(x - y) <= tol, `${what} ${x} is not ${y}`);
const dataset = (d: Partial<Dataset>): Dataset => ({ name: 'test', source: 'upload', samples: [], features: [], counts: [], taxonomy: {}, metadata: {}, metaFields: [], isRelative: false, notes: [], ...d }) as Dataset;

// ---------- who carries a function: shares of the sample, not raw contributions ----------
{
  // K1 holds 40.1% of the functions in A and 37.8% in B, but B is sequenced four times as deep
  const A = [0, 1, 2, 3], B = [4, 5, 6, 7];
  const depth = [1000, 1000, 1000, 1000, 4000, 4000, 4000, 4000];
  const bact = [300, 300, 300, 300, 1134, 1134, 1134, 1134], rose = [101, 101, 101, 101, 378, 378, 378, 378];
  const shift = contributionShift([{ taxon: 'Bacteroides', v: bact }, { taxon: 'Roseburia', v: rose }], depth, A, B);
  assert.ok(shift.every((r) => r.d < 0), `the carriers of a falling function must not rise: ${JSON.stringify(shift)}`);
  near(shift[0].a + shift[1].a, 0.401, 1e-9, 'share of K1 in A');
  near(shift[0].b + shift[1].b, 0.378, 1e-9, 'share of K1 in B');
  // a sample without any function counts as nothing, and does not divide by zero
  assert.deepEqual(contributionShift([{ taxon: 'x', v: [5, 5] }], [0, 10], [0], [1]), [{ taxon: 'x', a: 0, b: 0.5, d: 0.5 }]);
}

// ---------- virus–host coupling: shares on both sides ----------
{
  const rng = mulberry32(5), n = 30;
  const share: number[] = [], depth: number[] = [];
  for (let i = 0; i < n; i++) { share.push(0.001 + rng() * 0.05); depth.push(Math.exp(randNormal(rng) * 1.2) * 1e6); }
  const counts = share.map((s, i) => Math.round(s * depth[i]));
  const total = counts.map((c, i) => Math.round(depth[i]));
  // the host is given exactly the share of the phage; in read counts the depth hides it
  near(corTest(share, counts.map((c, i) => c / total[i]), 'spearman').r, 1, 1e-12, 'coupling of identical shares');
  assert.ok(corTest(share, counts, 'spearman').r < 0.9, 'read counts of the host do not show the coupling');
}

// ---------- strain threshold with few unrelated pairs ----------
{
  const samples = ['P1_t1', 'P1_t2', 'P1_t3', 'P2_t1', 'P2_t2', 'P2_t3'];
  const ds = dataset({ samples, features: ['f'], counts: [samples.map(() => 10)], metadata: Object.fromEntries(samples.map((s) => [s, { subject: s.split('_')[0] }])), metaFields: ['subject'] });
  const pairs: StrainData['species']['sp'] = [];
  let k = 0;
  for (let i = 0; i < samples.length; i++) for (let j = i + 1; j < samples.length; j++) {
    const same = samples[i].split('_')[0] === samples[j].split('_')[0];
    pairs.push({ a: samples[i], b: samples[j], d: same ? 0.0001 + 0.0001 * (k++ % 5) : 0.15 + 0.005 * (k++ % 10) });
  }
  const data: StrainData = { measure: 'distance', species: { sp: pairs }, sources: ['t'] };
  const r = strainSharing(ds, data, { subjectField: 'subject' });
  assert.equal(r.perSpecies[0].basis, 'different people');
  near(r.perSpecies[0].threshold, 0.15, 1e-9, 'threshold from the pairs of different people');
  assert.deepEqual(r.perSpecies[0].byRel['same person'], { n: 6, shared: 6 }, 'every repeat of one person keeps its strain');
  // with ten unrelated pairs or more the rule of Valles-Colomer et al. is used as it is
  const people = Array.from({ length: 6 }, (_, i) => `Q${i + 1}`);
  const many: StrainData['species']['sp'] = [];
  for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) many.push({ a: people[i], b: people[j], d: 0.1 + 0.01 * (i + j) });
  const r2 = strainSharing(dataset({ samples: people, metadata: Object.fromEntries(people.map((s) => [s, { subject: s }])), metaFields: ['subject'] }), { measure: 'distance', species: { sp: many }, sources: [] }, { subjectField: 'subject' });
  assert.equal(r2.perSpecies[0].basis, 'unrelated');
  near(r2.perSpecies[0].threshold, 0.11, 1e-9, '3rd percentile of 15 unrelated pairs');
  // samples of one person only: no threshold can be taken, and nothing is called shared
  const one = ['P1_t1', 'P1_t2'];
  const r3 = strainSharing(dataset({ samples: one, metadata: { P1_t1: { subject: 'P1' }, P1_t2: { subject: 'P1' } }, metaFields: ['subject'] }), { measure: 'distance', species: { sp: [{ a: one[0], b: one[1], d: 0.0002 }] }, sources: [] }, { subjectField: 'subject' });
  assert.equal(r3.perSpecies[0].basis, 'none');
  assert.ok(Number.isNaN(r3.perSpecies[0].threshold) && r3.perSpecies[0].shared === 0, 'no threshold, no call');
}

// ---------- length normalisation ----------
{
  const ds = dataset({ samples: ['S1'], features: ['a', 'b'], counts: [[100], [900]], coverage: { source: 'CheckM2', lengths: { a: 2_000_000 } } });
  assert.deepEqual(withoutLength(ds), ['b']);
  const norm = applyCoverage(ds, 0, true);
  assert.deepEqual([norm.features, norm.counts], [['a'], [[0.05]]], 'a feature without a length is left out, not set to zero');
  assert.match(norm.notes.join(' '), /1 feature has no known length and is left out \(b\)/);
  // the breadth of the features that are left must stay aligned with them
  const withBreadth = applyCoverage({ ...ds, coverage: { ...ds.coverage!, breadth: [[0.9], [0.1]] } }, 0.5, true);
  assert.deepEqual([withBreadth.features, withBreadth.coverage!.breadth], [['a'], [[0.9]]]);
  // CoverM metrics that are already divided by the length are never divided again
  const cm = parseCoverM(parseGrid('Contig\tS1 Mean\tS1 Length\nc_short\t10\t1000\nc_long\t10\t100000\n'))!;
  const cov = coverMDataset(cm, 'covm');
  assert.equal(cov.coverage?.lengths, undefined, 'mean coverage is not normalised by length again');
  assert.deepEqual(applyCoverage(cov, 0, true).counts, [[10], [10]], 'two contigs covered ten times stay equal');
  assert.match(cov.notes.join(' '), /lengths are not used/);
  // read counts keep their lengths
  const counted = coverMDataset(parseCoverM(parseGrid('Contig\tS1 Read Count\tS1 Length\nc_short\t10\t1000\nc_long\t1000\t100000\n'))!, 'covm');
  assert.deepEqual(applyCoverage(counted, 0, true).counts, [[10], [10]]);
}

// ---------- the host of two annotation files ----------
{
  const iphop = parseViralAnnotation('Virus,Host genus,Confidence score,List of methods\nv1,d__Bacteria;p__Bacteroidota;c__;o__;f__;g__Bacteroides,95,iPHoP\n', 'Host_prediction_to_genus_m90.csv');
  const paired = parseViralAnnotation('virus,host\nv1,Roseburia\n', 'crispr_pairs.csv');
  for (const [a, b] of [[iphop, paired], [paired, iphop]] as const) {
    const m = mergeAnnotations(a.records, b.records).v1;
    assert.equal(m.host?.[5], 'Bacteroides', 'the confident prediction stays the host, whatever the order of the files');
    assert.equal(m.hostConfidence, 95);
    assert.equal(m.hostMethod, 'iPHoP', 'the method belongs to its own host');
    assert.equal(m.hosts?.[0].lineage[5], 'Bacteroides', 'the host and the host list agree');
  }
}

// ---------- a resistance file without a sample ID in its name ----------
{
  const bwt = 'ARO Term\tAll Mapped Reads\tDrug Class\tResistance Mechanism\tAMR Gene Family\ntetQ\t120\ttetracycline antibiotic\tantibiotic target protection\ttet\n';
  const r = addResistomeFile(emptyResistome(), bwt, 'patient9.gene_mapping_data.txt', ['S1', 'S2'], []);
  assert.deepEqual(r.res.hits.map((h) => [h.owner, h.ownerKind]), [['patient9', 'file']], 'an unassigned file is not a sample of its own');
  const named = addResistomeFile(emptyResistome(), bwt, 'S2.gene_mapping_data.txt', ['S1', 'S2'], []);
  assert.deepEqual(named.res.hits.map((h) => [h.owner, h.ownerKind]), [['S2', 'sample']]);
}

// ---------- drug classes ----------
{
  assert.equal(tidyClass('MLS'), 'macrolide-lincosamide-streptogramin', 'MLS is not a plural');
  assert.equal(tidyClass('MACROLIDE/LINCOSAMIDE/STREPTOGRAMIN'), tidyClass('MLS'), 'one class, one name');
  assert.equal(tidyClass('tetracycline antibiotic'), 'tetracycline');
  assert.equal(tidyClass('Aminoglycosides'), 'aminoglycoside');
  assert.equal(tidyClass('AMINOGLYCOSIDE'), 'aminoglycoside');
}

// ---------- association of community types with the groups ----------
{
  // fisher.test(matrix(c(1,29,1,1), 2)) = 0.1230; chisq.test(correct = FALSE) gives 0.0083
  const small = association([[1, 1], [29, 1]]);
  assert.ok(small.permuted && small.p > 0.05, `a table with expected counts below 5 is tested by permutation: ${small.p}`);
  near(small.chi, 6.9689, 1e-3, 'chi-square of the small table');
  assert.ok(Math.abs(small.p - 0.123) < 0.04, `the permutation p is near Fisher's 0.123, not ${small.p}`);
  near(association([[3, 0], [5, 20]]).p, 0.0171, 0.01, "near Fisher's exact p");
  // large expected counts keep the chi-square approximation: chisq.test(matrix(c(20,10,10,20), 2), correct = FALSE)
  const big = association([[20, 10], [10, 20]]);
  assert.ok(!big.permuted, 'a table with large expected counts needs no permutation');
  near(big.p, 0.009823, 1e-5, 'chi-square p');
  // no association: at most the level, never far above it
  const rng = mulberry32(42);
  let sig = 0;
  const reps = 400;
  for (let t = 0; t < reps; t++) {
    const tab = [[0, 0], [0, 0]];
    [2, 30].forEach((g, i) => { for (let s = 0; s < g; s++) tab[i][rng() < 0.9 ? 0 : 1]++; });
    if (association(tab, 300, t + 1).p < 0.05) sig++;
  }
  assert.ok(sig / reps <= 0.06, `${(100 * sig) / reps}% false positives with a group of two samples`);
}

// ---------- the test of the phage–host network ----------
{
  const rng = mulberry32(3);
  for (let t = 0; t < 8; t++) {
    const nr = 6 + Math.floor(rng() * 12), nc = 3 + Math.floor(rng() * 5);
    const M = Array.from({ length: nr }, () => Array.from({ length: nc }, () => (rng() < 0.35 ? 1 : 0)));
    M.forEach((row) => { if (!row.some((v) => v)) row[Math.floor(rng() * nc)] = 1; });
    const shown = modules(M, moduleStarts(M)).Q;
    const tested = nullTest(M, (A) => modules(A, moduleStarts(M)).Q, 'curveball', 19, 13);
    near(tested.observed, shown, 1e-12, 'the Q of the test is the Q the page shows');
  }
  // one host per vOTU: the null model can only exchange rows, so there is nothing to test
  const one = Array.from({ length: 12 }, (_, i) => Array.from({ length: 3 }, (_, j) => (j === i % 3 ? 1 : 0)));
  const q = nullTest(one, (A) => modules(A, moduleStarts(A)).Q, 'curveball', 49, 13);
  const n = nullTest(one, (A) => nodf(A).nodf, 'curveball', 49, 11);
  assert.ok(q.nullSd < 1e-9 && !(n.nullSd > 1e-9), 'the null values are all the same, which the page must say instead of a z');
}

console.log('bugs_hunt3_numbers: all checks passed');
