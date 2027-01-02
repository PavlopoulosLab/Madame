// What the pages show around the statistics: sentences, references, sorting, layout keys and copies between threads.
import { strict as assert } from 'node:assert';
import { exampleDataset } from '../data/example';
import { functionsDataset } from '../data/functions';
import { viromeExample } from '../data/virome';
import { HELP } from '../features/help/helpContent';
import { textsOf } from '../features/help/helpTree';
import { parentOf, tabFromHash, TABS, WORKSPACE } from '../app/navigation';
import { offered } from '../app/postponed';
import { tutorialDataset } from '../features/data/tutorials';
import { sortRows } from '../features/compare/ResultsTable';
import { answer, leftOutText, usableGroups, type AnswerInput } from '../features/compare/wording';
import { combineFiles } from '../features/data/combineFiles';
import { packCounts, unpackCounts } from '../features/data/packCounts';
import { rarefactionCurves } from '../features/data/Rarefaction';
import type { Read, ReadResult } from '../features/data/readUpload';
import type { Uploads } from '../features/data/uploads';
import { rarefiedTable } from '../features/explore/diversityControls';
import { subMatrix, testedGroups } from '../features/explore/names';
import { taxTree } from '../features/explore/taxonomyTree';
import { layoutKey } from '../features/network/layouts';
import { defaultSettings } from '../lib/core/defaults';
import { isMissing } from '../lib/core/missing';
import { parseAnyAbundance, parseMetadata } from '../lib/core/parse';
import { groupsOf, processDataset } from '../lib/core/process';
import type { Dataset, Processed, Settings } from '../lib/core/types';
import { parseViralAnnotation } from '../lib/core/virome';
import { fromSheetText, toTsv } from '../lib/io/export';
import { figureRefs, methodsFor } from '../lib/io/methods';
import { REFERENCES, type Reference, type RefKey } from '../lib/references';
import { analysisScripts, scriptTables } from '../lib/io/scripts';
import { decontam } from '../lib/methods/contamination';
import { TWO_GROUP_METHODS, type DARow } from '../lib/methods/da';
import { cooccurrence, networkTaxa, strongestEdges, type NetEdge } from '../lib/methods/network';
import { alphaDiversity } from '../lib/stats/diversity';
import { TASKS } from '../workers/tasks';

const ds = exampleDataset(), st = defaultSettings(ds), proc = processDataset(ds, st);

// references per figure: the method behind it, and none where a figure needs none
const MODELS = ['glmnet', 'breiman', 'svm', 'smo', 'platt', 'boosting', 'boostingsub', 'xgboost'];
const names: Record<string, string[]> = {
  procrustes: ['vegan'], dbrda_Jaccard: ['dbrda', 'vegan'], logratio_signature: ['coda'], permanova_power: ['permanova'], differential_associations: ['aitchison'],
  nmds_Jaccard: ['kruskal', 'permanova', 'vegan'], ml_roc: ['siamcat', 'glmnet', 'delong'], ml_weights: ['siamcat', 'glmnet'], composition_bars: [], upset: ['upset'], lists_upset: ['upset'],
  'pcoa_Bray–Curtis': ['permanova', 'vegan'], pcoa_Aitchison: ['permanova', 'vegan', 'aitchison'], 'sample_tree_Weighted UniFrac': ['unifrac'],
  'pcoa_Generalised UniFrac (α=0.5)': ['permanova', 'vegan', 'unifrac', 'gunifrac'], 'alpha_Faith PD': ['faith'], alpha_Shannon: [], alpha_over_time_Shannon: ['qiime2long'], 'permdisp_Bray–Curtis': ['permdisp', 'vegan'],
  core_upset: ['core', 'upset'], group_prevalence: ['wilson'], cross_study_overlap: ['upset'], cross_study_heatmap: [], meta_changes_test: ['metafor'], changes_covariate_age: [], samples_available: [],
  ml_compare_roc: MODELS, ml_cross_pr: MODELS, ml_biomarkers: ['upset', ...MODELS, 'stability'], ml_stability: [...MODELS, 'stability'], // bootstrap intervals, so not DeLong
  random_forest: ['breiman'], power_curve: ['jung'], forest_Bacteroides: ['metafor'], meta_batch: ['permanova'], virus_host_network: ['iphop'], phage_host_structure: ['nodf', 'lpawb'],
  volcano_consensus: ['aitchison', 'gloor', 'aldex2', 'linda', 'bh', 'rra'], library_sizes: [], heatmap: [] };
for (const [name, keys] of Object.entries(names)) {
  assert.deepEqual(figureRefs(name, { ds, proc, st }), keys, name);
  assert.ok(keys.every((k) => k in REFERENCES), name);
}
const relative = { ds: { ...ds, isRelative: true }, proc: { ...proc, isRelative: true } }, design = { enabled: true, main: 'diagnosis', covariates: ['age', 'sex'], block: '', standardise: true };
assert.deepEqual(figureRefs('volcano_clr_t', { ...relative, st: { ...st, design } }), ['aitchison', 'gloor', 'bh']);

// the methods paragraph says what was done, no more; every number points at a reference
const text = (d: Dataset, over: Partial<Settings> = {}, analyses = ['volcano']) => { const s = { ...defaultSettings(d), ...over }; return methodsFor(analyses, { ds: d, proc: processDataset(d, s), st: s }); };
const bareTable = parseAnyAbundance('id\ts1\ts2\nA\t900\t800\nB\t500\t700', 'x');
assert.match(text(bareTable).text, /analysed as supplied, without taxonomic aggregation/);
assert.doesNotMatch(text(bareTable).text, /collapsed/);
assert.match(text(functionsDataset()).text, /at function level/);
assert.match(text(viromeExample()).text, /at vOTU level/);
assert.match(text(ds).text, /collapsed to genus level/);
const adjusted = text({ ...ds, isRelative: true }, { design });
assert.match(adjusted.text, /regression model adjusted for age, sex/);
assert.ok(!adjusted.refs.some((r) => /Kolde/.test(r)) && text(ds).refs.some((r) => /Kolde/.test(r)));
assert.doesNotMatch(text(ds, { design: { ...design, covariates: [] } }).text, /adjusted for/);
// the procedure for many tests is named for a design too; one model on proportions has no rankings to combine
assert.match(text(ds, { design }).text, /using the Benjamini–Hochberg procedure\. Rankings were combined by robust rank aggregation\. .*no guaranteed false discovery rate/);
assert.match(adjusted.text, /using the Benjamini–Hochberg procedure \[/);
assert.doesNotMatch(adjusted.text, /rank aggregation/);
// a batch correction of the counts is part of the methods
const corrected = text({ ...ds, batchCorrection: { field: 'country', covariates: ['diagnosis'], nAdjusted: 40, original: ds.counts } });
assert.match(corrected.text, /Counts were adjusted for country with a port of MMUPHin adjust_batch, protecting diagnosis \(40 features adjusted\) \[2, 3\]\./);
assert.ok(corrected.refs.some((r) => /MMUPHin/.test(r)) && !/MMUPHin/.test(text(ds).text));
const partly = { ...ds, metadata: { ...ds.metadata, [ds.samples[0]]: { ...ds.metadata[ds.samples[0]], country: '' } } };
assert.match(text({ ...partly, batchCorrection: { field: 'country', covariates: [], nAdjusted: 1, original: ds.counts } }).text, /\(1 feature adjusted; 1 sample without these values unchanged\)/);
// blanks and samples have shares of their own
{
  const p = { samples: ['a', 'b', 'n'], taxa: ['x', 'y'], counts: [[1, 3, 9], [9, 7, 1]] } as Processed;
  const [x] = decontam(p, { neg: [false, false, true], conc: null, method: 'prevalence', threshold: 0.1 });
  assert.ok(Math.abs(x.freqSamples - 0.2) < 1e-12 && Math.abs(x.freqNeg - 0.9) < 1e-12);
}
const saved = methodsFor(['volcano'], { ds, proc, st }, ['pcoa_Aitchison']);
const cited = [...saved.text.matchAll(/\[([\d, ]+)\]/g)].flatMap((m) => m[1].split(', ').map(Number));
assert.deepEqual([...new Set(cited)].sort((a, b) => a - b), saved.refs.map((_, i) => i + 1));
assert.match(saved.text, /published methods \[2, 8, 9\]/, 'a reference cited twice keeps its number');

// the sentence on top of the differential page
const row = (q: number, effect: number, call: DARow['call'], id = 'clr_lm') => ({ taxon: `t${q}`, methods: { [id]: { q, p: q, effect } }, nSig: 0, consensusEffect: effect, call, meanA: 0.1, meanB: 0.2 }) as unknown as DARow;
const one = [{ id: 'clr_lm', name: 'linear model', short: 'LM', desc: '' }], ask: AnswerInput = { da: [row(0.01, 1, 'ns'), row(0.5, 1, 'ns')], methods: one, ds, proc, st, contrast: { a: 'A', b: 'B', numeric: false } };
assert.deepEqual([answer(ask).headline, answer(ask).up.length, answer(ask).down.length], ['1 of 2 taxa passes the cut-off of the linear model, B vs A', 1, 0]);
const byAge = { ...st, design: { ...design, main: 'age' } };
assert.equal(answer({ ...ask, st: byAge, contrast: { a: '', b: '', numeric: true } }).headline, '1 of 2 taxa passes the cut-off of the linear model, change with age');
assert.equal(answer({ ...ask, da: [row(0.5, 1, 'ns')] }).headline, 'No taxon passed the cut-off');
assert.equal(answer({ ...ask, methods: TWO_GROUP_METHODS }).headline, 'No taxon met the agreement rule');
// a vote of several methods is an exploratory rule, and the sentence says so
assert.equal(answer({ ...ask, da: [{ ...row(0.01, 1, 'up', 'clr_t'), nSig: 2 }, row(0.5, 1, 'ns', 'clr_t')], methods: TWO_GROUP_METHODS }).headline, '1 of 2 taxa meets the agreement rule, B vs A');

// groups a test can use: samples without a value and single samples are left out and counted
const g = ['x', 'x', '', 'NA', 'y', undefined, 'unknown'], small = { ...ds, metadata: Object.fromEntries(g.map((v, i) => ['s' + i, v === undefined ? {} : { g: v }])) as Dataset['metadata'] };
const ids = g.map((_, i) => 's' + i), usable = usableGroups(small, ids, 'g');
assert.deepEqual(usable, { groups: { x: [0, 1] }, missing: 4, small: ['y'] });
assert.equal(leftOutText(1, 'g'), '1 sample without a value for g is left out.');
const levels = groupsOf(small, ids, 'g'), kept = testedGroups({ levels: [...levels.keys()], groups: levels, proc: { ...proc, samples: ids } });
assert.deepEqual(kept, { levels: ['x', 'y'], keep: [0, 1, 4], labels: ['x', 'x', 'y'], left: 4 });
const M = [[0, 1, 2], [1, 0, 3], [2, 3, 0]];
assert.equal(subMatrix(M, [0, 1, 2]), M);
assert.deepEqual(subMatrix(M, [0, 2]), [[0, 2], [2, 0]]);

// results that could not be computed go last, whichever way the table is sorted
const sorted = (dir: 1 | -1) => sortRows([row(NaN, 1, 'ns'), row(0.2, 1, 'ns'), row(0.1, 1, 'ns')], { k: 'clr_lm', dir }).map((r) => r.taxon);
assert.deepEqual([sorted(1), sorted(-1)], [['t0.1', 't0.2', 'tNaN'], ['t0.2', 't0.1', 'tNaN']]);

// the taxonomy tree, the rarefaction curves and the rarefied table
assert.deepEqual(taxTree([['B', 'x', 'g1'], ['B', 'x', 'g2'], ['A', 'x', 'g1'], ['f']], [1, 2, 3, 4]), { name: 'All', id: '', children: [
  { name: 'B', id: 'B', children: [{ name: 'x', id: 'B|x', children: [{ name: 'g1', id: 'B|x|g1', value: 1 }, { name: 'g2', id: 'B|x|g2', value: 2 }] }] },
  { name: 'A', id: 'A', children: [{ name: 'x', id: 'A|x', children: [{ name: 'g1', id: 'A|x|g1', value: 3 }] }] }, { name: 'f', id: 'f', value: 4 }] });
const humann = parseAnyAbundance('# Pathway\ts1\ts2\nPWY-1: a\t1\t2\nPWY-1: a|g__Blautia\t1\t2', 'x');
assert.ok(humann.notes.some((n) => n.endsWith(`contributions kept for ${TABS.find((t) => t.id === 'functions')!.label}.`)), 'the page has the name that the note gives');
const observed = alphaDiversity(proc).Observed;
rarefactionCurves(proc).forEach((c, j) => {
  assert.deepEqual(c.at(-1), [proc.depth[j], observed[j]]);
  assert.ok(c.every(([, y], i) => !i || y >= c[i - 1][1] - 1e-6), 'a curve never falls');
});
assert.ok(Math.abs(rarefactionCurves({ counts: [[2, 24], [2, 0]], depth: [4, 24] })[0][2][1] - (2 - 2 / 6)) < 1e-9, 'two of four reads, two taxa of two');
const flat = processDataset(ds, { ...st, normalisation: 'rarefy' }), before = JSON.stringify([flat.counts, flat.rel]), rare = rarefiedTable(flat);
assert.deepEqual(new Set(flat.samples.map((_, j) => rare.proc.counts.reduce((s, r) => s + r[j], 0))), new Set([Math.min(...flat.depth)]));
assert.equal(rare.depth, Math.min(...flat.depth));
assert.equal(JSON.stringify([flat.counts, flat.rel]), before);

// a table that went through the worker is the same table, and IDs such as "constructor" are found only when present
const table = parseAnyAbundance('id\ts1\ts2\nv1\t1\t2\nv2\t3\t4', 'x');
const sent = (read: Read): ReadResult => ({ read, label: 'x', issues: [] });
const through = (r: ReadResult) => unpackCounts(structuredClone(packCounts(r).packed));
assert.equal(JSON.stringify(through(sent({ slot: 'table', table }))), JSON.stringify(sent({ slot: 'table', table })));
const meta = through(sent({ slot: 'meta', text: '', ...parseMetadata('id\tg\ns1\tA') })).read;
assert.ok(meta?.slot === 'meta' && meta.metadata.constructor === undefined && meta.metadata.s1.g === 'A');
const chosen = Object.fromEntries(([{ slot: 'tree', newick: '(v1:1,v2:2);' }, { slot: 'viral', records: parseViralAnnotation('contig_id\tcheckv_quality\nv1\tComplete').records }] as Read[]).map((read) => [read.slot, { ...sent(read), file: null }]));
const input = JSON.stringify(table), joined = combineFiles(table, { base: null, files: chosen, reading: {} } as unknown as Uploads);
assert.deepEqual([joined.newick, joined.virome?.v1?.quality, JSON.stringify(table)], ['(v1:1,v2:2);', 'Complete', input]);

// networks: the edges to draw, a kept SparCC matrix, and what moves the layout
const edges = Array.from({ length: 40 }, (_, i): NetEdge => ({ source: 'a' + (i % 7), target: 'b' + i, weight: (i % 2 ? -1 : 1) * (0.3 + i / 100), q: 0.01 }));
assert.equal(strongestEdges([{ edges }], 40), null);
const [drawn] = strongestEdges([{ edges }], 5)!, ends = (es: NetEdge[]) => new Set(es.flatMap((e) => [e.source, e.target]));
assert.deepEqual(ends(drawn), ends(edges));
const weak = [{ source: 'a0', target: 'a1', weight: 0.31, q: 0 }, { source: 'a1', target: 'a2', weight: 0.9, q: 0 }, { source: 'a0', target: 'a2', weight: 0.8, q: 0 }], strong = weak.map((e, i) => ({ ...e, weight: [0.95, 0.2, 0.3][i] }));
assert.ok(strongestEdges([{ edges: weak }, { edges: strong }], 1)!.every((es) => es.some((e) => e.target === 'a1')), 'a pair drawn in one network is drawn in the other');
const all = proc.samples.map((_, j) => j), opts = { method: 'sparcc' as const, minAbs: 0.3, alpha: 0.05, minPrev: 0.8 };
const [kept20] = TASKS.sparccMatrices({ counts: [networkTaxa(proc, all, 0.8).map((i) => proc.counts[i])] }), direct = cooccurrence(proc, all, opts);
const { nets } = TASKS.networks({ proc, sets: [all], opts, sc: [kept20], draw: 3000 });
assert.ok(direct.edges.length > 0);
assert.deepEqual([nets[0].edges, nets[0].nodes], [direct.edges, direct.nodes]);
assert.equal(TASKS.networks({ proc, sets: [all], opts, sc: [kept20!.map((r) => r.map(() => 0))], draw: 3000 }).nets[0].edges.length, 0, 'the kept matrix is the one used');
const node = (size: number, group: string) => [{ id: 'a', size, group }, { id: 'b', size: 1, group: 'g' }], key = (layout: 'force' | 'grouped', size: number, group: string) => layoutKey(node(size, group), [{ source: 'a', target: 'b' }], layout, 600);
assert.equal(key('force', 1, 'g'), key('force', 9, 'h'));
assert.notEqual(key('grouped', 1, 'g'), key('grouped', 1, 'h'));

// the exported scripts: same samples, same term order and same group names as in the app
{
  const words = ['unknown', 'Not Collected', 'missing: control sample', 'NA', ' null '], names: Record<string, string> = { Control: '+', IBD: '-80C' };
  const metadata = Object.fromEntries(ds.samples.map((s, i) => [s, { ...ds.metadata[s], diagnosis: i % 9 === 4 ? words[i % 5] : names[ds.metadata[s].diagnosis], age: i === 7 ? 'none' : ds.metadata[s].age }]));
  const gapped: Dataset = { ...ds, metadata }, set: Settings = { ...st, groupField: 'diagnosis', groupA: '+', groupB: '-80C' }, p = processDataset(gapped, set), by = groupsOf(gapped, p.samples, 'diagnosis');
  const scripts = (over: Partial<Settings> = {}, of: Dataset = gapped) => analysisScripts({ ds: of, proc: p, st: { ...set, ...over }, idxA: by.get('+')!, idxB: by.get('-80C')!, contrast: { numeric: false } });
  const { R, Python, warning } = scripts();
  assert.equal(warning, '');
  // the pattern in the scripts keeps and drops what the app does (R and Python trim the cell first)
  for (const [, pattern] of [/grepl\((".*?"), trimws/.exec(R)!, /fullmatch\((".*?"), case/.exec(Python)!])
    for (const v of [...words, '', 'n/a', 'NaN', 'not applicable', 'restricted access', 'none', '0', 'no', 'Nanopore', 'missing teeth', '+', '-80C'])
      assert.equal(new RegExp(JSON.parse(pattern), 'i').test(v.trim()), isMissing(v), v);
  assert.ok(R.includes('meta <- meta[has_value(meta$diagnosis), , drop = FALSE]') && R.includes('ref = "+"') && Python.includes('== "-80C"'));
  assert.doesNotMatch(scripts({}, { ...ds, metadata: Object.fromEntries(ds.samples.map((s) => [s, { diagnosis: '+' }])) }).R, /has_value/);
  // covariates first, so the group is adjusted for them; "none" is no age
  const modelled = scripts({ design: { ...design, block: 'country' } }).R;
  assert.match(modelled, /adonis2\(bc ~ age \+ sex \+ diagnosis, .*blocks = sample_data\(ps\)\$country/);
  assert.ok(modelled.includes('has_value(meta$diagnosis) & has_value(meta$age, none_counts = TRUE) & has_value(meta$sex) & has_value(meta$country, none_counts = TRUE)') && modelled.includes('meta$age <- as.numeric(meta$age)'));
  assert.match(scripts({ groupB: 'x"; q()' }).warning, /Review field names/);
  // where only the CLR table is loaded, it is read in the same way, so its sample names lose the apostrophe too
  const short = scripts({ groupB: 'x"; q()' }), reader = (script: string, from: string, to: string) => script.slice(script.indexOf(from), script.indexOf(to));
  assert.equal(reader(short.R, 'plain <-', 'clr <-'), reader(R, 'plain <-', 'counts <-'));
  assert.equal(reader(short.Python, 'MARK =', 'clr ='), reader(Python, 'MARK =', 'counts ='));
  assert.ok(short.R.endsWith('clr <- read_madame("madame_clr.tsv")\n') && short.Python.endsWith('clr = read_madame("madame_clr.tsv")\n'));
  // the tables stay safe in a spreadsheet, and every name can be read back, by the scripts too
  const lines = scriptTables(gapped, p)['madame_metadata.tsv']().split('\n').map((l) => l.split('\t')), at = lines[0].indexOf('diagnosis');
  assert.deepEqual(new Set(lines.slice(1).map((l) => l[at]).filter((v) => /[+-]/.test(v))), new Set(["'+", "'-80C"]));
  assert.deepEqual(lines.slice(1).map((l) => fromSheetText(l[at])), p.samples.map((s) => metadata[s].diagnosis));
  const mark = JSON.parse(/sub\((".*?"), "", x/.exec(R)![1]);
  for (const name of ['+', '-80C', '=1+1', '"=1"', "'-b", "''+", '-1.5', "5' end", "'quoted'", '@x']) {
    const cell = toTsv([name], []);
    assert.doesNotMatch(cell, /^[\s"]*[=+@-](?!1\.5$)/);
    assert.deepEqual([fromSheetText(cell), cell.replace(new RegExp(mark), '')], [name, name]);
  }
}

// every page has a help topic, its own or that of its parent
const topics = new Set(HELP.map((t) => t.id));
assert.deepEqual(TABS.filter((t) => !['home', 'help', 'about', 'licences'].includes(t.id) && !topics.has(t.id) && !topics.has(parentOf(t.id))).map((t) => t.id), []);
// postponed features are named nowhere a reader looks; old links lead to a page that exists
{
  const names = /Lotka|gLV|CRISPR|antiSMASH|biosynthetic gene|complementarity|RNA\/DNA|cross-feeding|transmission network/i;
  const shown = HELP.filter((t) => !t.feature || offered(t.feature));
  assert.deepEqual(shown.filter((t) => names.test([t.title, t.words, ...textsOf(t), ...Object.entries(t.refs ?? {}).filter(([k]) => !(REFERENCES[k as RefKey] as Reference).postponed).flat()].join(' '))).map((t) => t.id), []);
  assert.ok(!TABS.some((t) => names.test(`${t.label} ${t.blurb}`)) && !WORKSPACE.some((g) => names.test(`${g.label} ${g.blurb}`)));
  assert.equal(tabFromHash('#crispr'), 'virome');
  assert.equal(tutorialDataset('crispr').ref?.kind, 'example'); // links and sessions that name the example still open it
  assert.ok(TABS.find((t) => t.id === 'power')?.experimental);
}
console.log('Wording, references, sorting and helper checks passed');
