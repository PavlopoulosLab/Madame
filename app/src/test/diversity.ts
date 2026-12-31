// Diversity results that can be repeated: the exported distance matrix, the permutations as an optional setting, the
// tables with full precision, the methods text and what the archive says about them.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { exampleDataset } from '../data/example';
import { DIVERSITY_TESTS } from '../features/explore/diversityRuns';
import { diversityManifest } from '../features/reproduce/archive';
import { defaultSettings } from '../lib/core/defaults';
import { resolveDesign } from '../lib/core/design';
import { groupsOf, processDataset } from '../lib/core/process';
import { checkSettings } from '../lib/core/settings';
import type { Dataset, Settings } from '../lib/core/types';
import { methodsFor } from '../lib/io/methods';
import { analysisScripts, distanceLines } from '../lib/io/scripts';
import { buildSession, parseSession } from '../lib/io/session';
import { buildState, decodeState, encodeState } from '../lib/io/share';
import { DISTANCES, distanceMatrix, nmdsRuns, NMDS_SEED, permanova } from '../lib/stats/diversity';
import { nmds } from '../lib/stats/nmds';
import { arrangements, groupings, groupsTable, permanovaDesign, permanovaRows, permutationsFor, PERMUTATIONS } from '../lib/stats/permanova';
import { permdisp } from '../lib/stats/permdisp';
import { TASKS } from '../workers/tasks';

const ds = exampleDataset(), st = defaultSettings(ds), proc = processDataset(ds, st);
const labels = proc.samples.map((s) => ds.metadata[s].diagnosis), D = distanceMatrix(proc, 'Bray–Curtis');

// the exported matrix gives back every number exactly, and the names in their order
for (const kind of DISTANCES) {
  const M = distanceMatrix(proc, kind), [head, ...rows] = distanceLines(proc.samples, M, kind).map((l) => l.split('\t'));
  assert.deepEqual(head, [kind, ...proc.samples]);
  assert.deepEqual(rows.map((r) => r[0]), proc.samples);
  assert.deepEqual(rows.map((r) => r.slice(1).map(Number)), M);
}

// without the setting every test takes the number of permutations that it took before
const auto = (n: number) => (['groups', 'design', 'fields'] as const).map((t) => permutationsFor(st, t, n));
assert.deepEqual([auto(60), auto(121), auto(301)], [[999, 999, 499], [999, 999, 199], [999, 199, 99]]);
assert.deepEqual((['groups', 'design', 'fields'] as const).map((t) => permutationsFor({ permutations: 4999 }, t, 301)), [4999, 4999, 4999]);

// sessions and links from before the setting open unchanged; the new settings survive both, and nothing else is accepted
const save = (s: Settings) => parseSession(JSON.stringify(buildSession({ ds, st: s, tab: 'beta', selected: new Set(), lists: [], palette: '' }))).settings;
const chosen: Settings = { ...st, permutations: 9999, distance: 'Aitchison' };
assert.ok(!('permutations' in save(st)) && !('distance' in save(st)));
assert.deepEqual(save(st), JSON.parse(JSON.stringify(st)));
assert.deepEqual(save(chosen), JSON.parse(JSON.stringify(chosen)));
const link = async (s: Settings) => (await decodeState(await encodeState(buildState({ ds, st: s, tab: 'beta', selected: new Set(), lists: [], palette: '' })))).settings;
assert.deepEqual(await link(st), JSON.parse(JSON.stringify(st)));
assert.deepEqual(await link(chosen), JSON.parse(JSON.stringify(chosen)));
for (const bad of [{ permutations: 1000 }, { permutations: '999' }, { permutations: 0 }, { distance: 'Euclidean' }, { distance: 3 }]) assert.throws(() => checkSettings({ ...st, ...bad }), /Invalid analysis setting/);
for (const permutations of PERMUTATIONS) checkSettings({ ...st, permutations });

// the table of the comparison of the groups agrees with the test, and with the sequential test of one term
{
  const test = permanova(D, labels, 199), table = groupsTable(D, labels, 'diagnosis', test, 199);
  const one = permanovaDesign(D, (resolveDesign(ds, proc, { ...st, design: { enabled: true, main: 'diagnosis', covariates: [], block: '', standardise: true } }) as { d: Parameters<typeof permanovaDesign>[1] }).d, 199);
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) <= 1e-10 * Math.max(1, Math.abs(b)), `${a} ${b}`);
  near(table.rows[0].r2, test.R2);
  near(table.rows[0].ss / table.rows[0].df / (table.residual.ss / table.residual.df), test.F);
  for (const k of ['df', 'ss', 'r2', 'F'] as const) near(table.rows[0][k], one.rows[0][k]);
  near(table.residual.ss + table.rows[0].ss, table.total.ss);
  const { header, rows } = permanovaRows(table, { distance: 'Bray–Curtis', samples: labels.length });
  assert.deepEqual(header, ['term', 'Df', 'SumOfSqs', 'R2', 'F', 'p', 'permutations', 'seed', 'distance', 'samples', 'strata']);
  assert.deepEqual(rows.map((r) => r[0]), ['diagnosis', 'Residual', 'Total']);
  assert.deepEqual(rows[0].slice(4), [test.F, test.p, 199, 1, 'Bray–Curtis', labels.length, 'none']);
  const apart = groupsTable([[0, 0, 1], [0, 0, 1], [1, 1, 0]], ['a', 'a', 'b'], 'g', { F: Infinity, p: 1 / 3 }, 199);
  assert.equal(permanovaRows(apart, { distance: 'Jaccard', samples: 3 }).rows[0][4], 'Inf');
}

// how many arrangements there are: with few samples they limit p, not the number of permutations
{
  assert.deepEqual([arrangements(['a', 'a', 'a', 'b', 'b', 'b']), groupings(['a', 'a', 'a', 'b', 'b', 'b']), groupings(['a', 'b', 'b', 'b'])], [20, 10, 4]);
  assert.deepEqual([arrangements(['a', 'b', 'a', 'b', 'b', 'a'], ['1', '1', '2', '2', '3', '3']), groupings(['a', 'a', 'b', 'b', 'c', 'c'])], [8, 15]);
  assert.equal(arrangements(Array.from({ length: 400 }, (_, i) => String(i))), Infinity);
  const x = [0, 1, 2, 10, 11, 12], apart = x.map((a) => x.map((b) => Math.abs(a - b)));
  for (const m of PERMUTATIONS) assert.ok(Math.abs(permanova(apart, ['a', 'a', 'a', 'b', 'b', 'b'], m).p - 0.1) < 0.03);
}

// two published datasets against vegan 2.7-8 in R: adonis2(D ~ group) on vegdist "bray", vegdist "jaccard" (binary) and dist
// of the exported CLR table; each row is F, R2 and the sum of squares of the group
for (const [id, field, reference] of [
  ['smokers', 'smoker', [[2.80292438268821, 0.040738448370277, 0.370985685595533], [2.09174455576147, 0.0307195030676369, 0.235626496701365], [2.46542750601261, 0.0360098168640823, 269.357072336224]]],
  ['dietswap', 'group', [[2.48565220322814, 0.0221961666903297, 0.816780155333853], [2.78595871143039, 0.0248112831150168, 0.00524014789826514], [2.41091311299268, 0.0215431457570046, 435.706066541203]]],
] as const) {
  const d = JSON.parse(readFileSync(`public/examples/${id}.json`, 'utf8')) as Dataset;
  const p = processDataset(d, { ...defaultSettings(d), rank: 'Genus', minPrevalence: 0.1, minRelAbundance: 0, minDepth: d.isRelative ? 0 : 1000, normalisation: 'relative' }), of = p.samples.map((s) => d.metadata[s][field]);
  DISTANCES.forEach((kind, k) => {
    const lines = distanceLines(p.samples, distanceMatrix(p, kind), kind), M = lines.slice(1).map((l) => l.split('\t').slice(1).map(Number));
    const test = permanova(M, of, 9), { r2, ss } = groupsTable(M, of, field, test, 9).rows[0];
    [test.F, test.R2, ss].forEach((v, i) => assert.ok(Math.abs(v - reference[k][i]) <= 1e-10 * Math.max(1, reference[k][i]), `${id} ${kind}: ${v} instead of ${reference[k][i]}`));
    assert.ok(Math.abs(r2 - test.R2) < 1e-14);
  });
}

// the seeds and runs that the archive names are the ones the calculations use
{
  const runs = nmdsRuns(proc.samples.length), groups = [...new Set(labels)].sort();
  assert.deepEqual(TASKS.nmds({ D, k: 2 }), nmds(D, 2, { ...runs, seed: NMDS_SEED }));
  assert.deepEqual([nmdsRuns(100).tries, nmdsRuns(101).tries, nmdsRuns(301).tries, nmdsRuns(301).iters], [30, 10, 3, 100]);
  assert.deepEqual(await TASKS.permdisp({ D, labels, groups, perms: 199 }), permdisp(D, labels, 199, 1, { groups }));
  const design = { enabled: true, main: 'diagnosis', covariates: ['age', 'sex'], block: 'country', standardise: true };
  const describe = (over: Partial<Settings>, distances: string[] = DISTANCES) => {
    const s = { ...st, ...over }, info = resolveDesign(ds, proc, s);
    return diversityManifest({ st: s, proc, ds, design: info?.ok ? { d: info.d, col: info.col, label: info.label } : null, groups: groupsOf(ds, proc.samples, s.groupField), div: { distances, phylo: null } as never });
  };
  const plain = describe({});
  assert.deepEqual([plain.distance, plain.distanceMatrix, plain.permanova?.permutations, plain.permanova?.seed, plain.permanova?.permutationsChosenBy, plain.permanovaDesign, plain.resultsSeen.length], ['Bray–Curtis', 'madame_distance_matrix.tsv', 999, 1, 'automatic', null, 0]);
  const full = describe({ ...chosen, design });
  assert.deepEqual([full.distance, full.permdisp?.permutations, full.permanovaDesign?.formula, full.permanovaDesign?.strata, full.permanovaDesign?.permutationsChosenBy, full.varianceExplained?.permutations], ['Aitchison', 9999, '~ age + sex + diagnosis', 'country', 'user', 9999]);
  assert.deepEqual([describe({ distance: 'Weighted UniFrac' }).distanceMatrix, describe({ distance: 'Weighted UniFrac' }).permanova], [null, null], 'a distance that needs a missing tree');
}

// the methods text names the measures and tests of the diversity pages, and only where groups are compared
{
  const text = (over: Partial<Settings> = {}, d: Dataset = ds, analyses: readonly string[] = DIVERSITY_TESTS) => { const s = { ...st, ...over }; return methodsFor([...analyses], { ds: d, proc: processDataset(d, s), st: s }); };
  const plain = text();
  assert.match(plain.text, /Alpha diversity was measured as observed richness, Shannon entropy, .*Chao1.*Faith’s phylogenetic diversity \[2\]\. Faith’s diversity used a tree built from the taxonomy and all features of the samples, before the filters on taxa and the collapse of ranks\. The measures were compared between IBD and Control by the Wilcoxon rank sum test/);
  assert.match(plain.text, /compared by PERMANOVA \[3, 4\] on Bray–Curtis dissimilarities of relative abundances, with diagnosis as grouping variable \(2 groups, \d+ samples\) and 999 random permutations\. P was \(b \+ 1\)\/\(m \+ 1\).*\(seed 1\)\. .*PERMDISP \[5\].* 999 random permutations\./);
  assert.ok(['Faith DP', 'Anderson MJ', 'Oksanen J'].every((a) => plain.refs.some((r) => r.startsWith(a))));
  const design = { enabled: true, main: 'diagnosis', covariates: ['age', 'sex'], block: 'country', standardise: true };
  assert.match(text({ ...chosen, design }).text, /on Aitchison distances \(Euclidean distances of CLR values\) \[\d\], with diagnosis as grouping variable \(2 groups, \d+ samples\) and 9999 random permutations, and with the model ~ age \+ sex \+ diagnosis \(sequential sums of squares, covariates first; \d+ samples\) and 9999 random permutations within the blocks of country\./);
  assert.match(text({ normalisation: 'rarefy' }).text, /on counts rarefied to \d+ reads per sample \(seed 42\)\. Faith’s diversity used .* all features and reads .* relative abundances, without rarefying, with/);
  // only what ran is described
  assert.doesNotMatch(text({ design }, ds, ['permanova']).text, /Alpha|the model|PERMDISP/);
  assert.doesNotMatch(text({ design }, ds, ['permanovaDesign']).text, /Alpha|grouping variable|PERMDISP/);
  assert.match(text({}, ds, ['permdisp']).text, /dispersion between the groups of diagnosis were tested by PERMDISP \[2\] on Bray–Curtis dissimilarities of relative abundances, with distances to group centroids and 999 random permutations\./);
  assert.doesNotMatch(text({}, ds, ['permdisp']).text, /PERMANOVA|pseudo-F/);
  assert.match(text({ distance: 'Generalised UniFrac (α=0.5)' }).text, /on generalised UniFrac \(α=0\.5\) distances on a tree built from the taxonomy \[[\d, ]+\], from all features before the filters/);
  for (const none of [text({ groupField: '', groupA: '', groupB: '' }), text({}, { ...ds, metadata: {}, metaFields: [] }), text({}, ds, ['volcano'])]) assert.doesNotMatch(none.text, /PERMANOVA|Alpha diversity/);
  const three = { ...ds, metadata: Object.fromEntries(ds.samples.map((s, i) => [s, { ...ds.metadata[s], diagnosis: i % 5 ? ds.metadata[s].diagnosis : 'Other' }])) };
  assert.match(text({}, three).text, /across the 3 groups of diagnosis by the Kruskal–Wallis test and between IBD and Control by the Wilcoxon/);
}

// the example scripts repeat the test with the same distance and number of permutations
{
  const groups = groupsOf(ds, proc.samples, 'diagnosis');
  const scripts = (over: Partial<Settings> = {}) => analysisScripts({ ds, proc, st: { ...st, ...over }, idxA: groups.get('Control')!, idxB: groups.get('IBD')!, contrast: { numeric: false } });
  assert.match(scripts().R, /adonis2\(bc ~ diagnosis, .*permutations = 999, /);
  assert.match(scripts().R, /generator \(seed 1\)/);
  assert.match(scripts(chosen).R, /adonis2\(ait ~ diagnosis, .*permutations = 9999, [\s\S]*permutest\(betadisper\(ait, .*type = "centroid"\), permutations = 9999\)/);
  assert.match(scripts(chosen).Python, /permanova\(ait, meta, column="diagnosis", permutations=9999\)/);
  assert.match(scripts({ distance: 'Weighted UniFrac' }).R, /as\.dist\(as\.matrix\(read_madame\("madame_distance_matrix\.tsv"\)\)/);
}
console.log('Diversity export, settings, methods and manifest checks passed');
