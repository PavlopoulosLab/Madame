// Files, edits, filters and sessions: wrong results, lost data and untrue messages of the second hunt. Each check failed before its correction.
import { strict as assert } from 'node:assert';
import { readUpload } from '../features/data/readUpload';
import { absoluteMatrix } from '../lib/core/absolute';
import { parseBgcTable } from '../lib/core/bgc';
import { addCrisprFile, emptyCrispr, matchSpacers, parseGenericSpacers } from '../lib/core/crispr';
import { defaultSettings, isReference } from '../lib/core/defaults';
import { saveEdits, undoBatch, undoEdits } from '../lib/core/edits';
import { applyMags, parseMagFile } from '../lib/core/mags';
import { parseAnyAbundance, parseGrid, parseMetadata } from '../lib/core/parse';
import { processDataset } from '../lib/core/process';
import { parseBreadthTable, parseMappingStats } from '../lib/core/coverage';
import { reduceLarge } from '../lib/core/large';
import { addResistomeFile, emptyResistome, resistomeDataset, resistomeMatrix } from '../lib/core/resistome';
import { addStrainFile, strainSharing } from '../lib/core/strains';
import { sampleMatches, subsetDataset } from '../lib/core/subset';
import type { Dataset, Settings } from '../lib/core/types';
import { checkMetadata } from '../lib/core/validate';
import { applyVirome, parseViralAnnotation } from '../lib/core/virome';
import { datasetChecksums } from '../lib/io/provenance';
import { firstComparison } from '../lib/io/qiita';
import { buildSession, parseSession, sessionText } from '../lib/io/session';
import { mulberry32 } from '../lib/stats/stats';

const failed: string[] = [];
const check = async (what: string, run: () => void | Promise<void>) => { try { await run(); } catch (e) { failed.push(`${what}: ${(e as Error).message.slice(0, 400)}`); } };
const table = (text: string) => parseAnyAbundance(text, 'x');
const upload = (slot: 'table' | 'meta', text: string) => readUpload(slot, new File([text], 'x.tsv'), 'auto');
const say = async (slot: 'table' | 'meta', text: string) => (await upload(slot, text)).issues.map((i) => i.text).join(' ');
const near = (a: number, b: number, what = '') => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${what} ${a} is not ${b}`);
const data = (counts: number[][], more: Partial<Dataset> = {}): Dataset => {
  const samples = counts[0].map((_, j) => `S${j}`), features = counts.map((_, i) => 'ABCDEFGH'[i]);
  return { name: 'x', source: 'table', samples, features, counts, taxonomy: {}, metadata: Object.fromEntries(samples.map((s) => [s, {}])), metaFields: [], isRelative: false, notes: [], ...more };
};
const settings = (ds: Dataset, more: Partial<Settings>): Settings => ({ ...defaultSettings(ds), minDepth: 0, ...more });

// ---------- absolute abundance: share of all reads × load ----------
{
  const n = 20, ds = data([Array(n).fill(500), Array(n).fill(500), Array.from({ length: n }, (_, j) => (j ? 0 : 9000))], { metaFields: ['load'] });
  ds.metadata = Object.fromEntries(ds.samples.map((s) => [s, { load: '1000000' }]));
  const amount = (more: Partial<Settings>, taxon = 'A') => {
    const st = settings(ds, { normalisation: 'absolute', absolute: { method: 'load', loadField: 'load' }, ...more }), p = processDataset(subsetDataset(ds, st), st);
    return p.norm[p.taxa.indexOf(taxon)];
  };
  await check('a hidden taxon keeps its part of the load', () => {
    for (const minPrevalence of [0, 0.1]) { near(amount({ minPrevalence })[0], 50_000); near(amount({ minPrevalence })[1], 500_000); }
    near(amount({ minPrevalence: 0, minCount: 400, minCountPrev: 0.5 })[0], 50_000, 'low counts');
  });
  await check('QMP draws the reads of the hidden taxa too', () => {
    const qmp = { method: 'load' as const, loadField: 'load', qmp: true };
    // every sample has the same load, so S0 is rarefied from 10,000 to 1,000 reads, of which A has about 50; the amounts of A + B + C are the load
    const [all, some] = [0, 0.1].map((minPrevalence) => amount({ minPrevalence, absolute: qmp })[0]);
    assert.equal(all, some); assert.ok(all > 20_000 && all < 90_000, String(all)); near(amount({ absolute: qmp })[1], 500_000);
    assert.deepEqual(absoluteMatrix([[1, 1]], [[10, 10]], [1, 1], true, false, 42), [[1, 1]]);
  });
  await check('contaminants do not take part in a measured load', () => near(amount({ minPrevalence: 0, removedFeatures: ['C'] })[0], 500_000));
}
await check('a spike-in gives reads per spike-in read, whatever else is filtered', () => {
  const ds = data([[100, 300], [700, 100], [200, 600], [50, 100]]), spike = { method: 'spike' as const, spike: ['D'], spikeAmount: 1000 };
  const amount = (from: Dataset, more: Partial<Settings>) => { const st = settings(from, { minPrevalence: 0, normalisation: 'absolute', absolute: spike, ...more }), p = processDataset(subsetDataset(from, st), st); return p.norm[p.taxa.indexOf('A')]; };
  const expected = [(100 / 50) * 1000, (300 / 100) * 1000];
  amount(ds, {}).forEach((v, j) => near(v, expected[j]));
  amount(ds, { removedFeatures: ['B'] }).forEach((v, j) => near(v, expected[j], 'without a contaminant'));
  amount({ ...ds, mags: { B: { quality: 'low' } } }, { magQuality: 'medium' }).forEach((v, j) => near(v, expected[j], 'without a genome of low quality'));
  // the spike-in has no lineage in the reference, as a made-up sequence has none
  const named = { ...ds, taxonomy: { A: ['Bacteria', 'P', 'C', 'O', 'F', 'A', ''], B: ['Bacteria', 'P', 'C', 'O', 'F', 'B', ''], C: ['Bacteria', 'P', 'C', 'O', 'F', 'C', ''] } };
  amount(named, { rank: 'Genus', marker: { unassigned: true } }).forEach((v, j) => near(v, expected[j], 'unassigned features removed'));
});
await check('a table that was reduced keeps the part of the load that its rows hold', () => {
  const ds = data([[50, 100], [30, 100], [20, 0]], { metaFields: ['load'], metadata: { S0: { load: '1000' }, S1: { load: '1000' } } }), small = reduceLarge(ds).ds; // C is seen in one sample only
  const norm = (d: Dataset, more: Partial<Settings>) => { const st = settings(d, { minPrevalence: 0, normalisation: 'absolute', absolute: { method: 'load', loadField: 'load' }, ...more }); return processDataset(subsetDataset(d, st), st).norm; };
  assert.deepEqual(small.features, ['A', 'B']);
  near(norm(small, {})[0][0], 500); near(norm(small, {})[0][1], 500); near(norm(small, { excluded: ['S1'] })[0][0], 500);
  near(norm({ ...small, mags: { B: { quality: 'low' } } }, { magQuality: 'medium' })[0][0], 500);
  near(norm(small, { absolute: { method: 'spike', spike: ['B'], spikeAmount: 60 } })[0][0], (50 / 30) * 60, 'spike-in');
});

// ---------- the default reference group ----------
const withGroups = (...levels: string[]) => { const v = levels.flatMap((l) => [l, l, l]), ds = data([v.map(() => 5), v.map(() => 6)], { metaFields: ['disease'] }); ds.metadata = Object.fromEntries(ds.samples.map((s, j) => [s, { disease: v[j] }])); return ds; };
await check('a patient group is not taken for the controls', () => {
  for (const [levels, ref] of [[['HCC', 'Healthy'], 'Healthy'], [['Unhealthy', 'healthy'], 'healthy'], [['HCC', 'cirrhosis', 'control'], 'control'], [['controlled asthma', 'uncontrolled', 'well'], 'controlled asthma'], [['HC', 'PD'], 'HC'], [['PD', 'hc_1'], 'hc_1'], [['a', 'healthy_controls'], 'healthy_controls'], [['case', 'NormalControl'], 'NormalControl'], [['drug', 'placebo-controlled'], 'placebo-controlled'], [['drug', 'none'], 'none']] as const) assert.equal(defaultSettings(withGroups(...levels)).groupA, ref, levels.join());
  for (const l of ['HCC', 'HCV', 'Unhealthy', 'un-healthy', 'non-healthy', 'not healthy', 'uncontrolled', 'poorly controlled', 'nonobese']) assert.equal(isReference(l), false, l);
  assert.equal(firstComparison(withGroups('uncontrolled', 'healthy')).groupA, 'healthy');
  assert.equal(firstComparison(withGroups('aged', 'wild-type')).groupA, 'wild-type');
});

// ---------- tables ----------
await check('a pipe in a name is no MetaPhlAn profile', () => {
  for (const [a, b] of [['k141_1||full', 'k141_2||0_partial'], ['gi|170079663|ref|NC_010473.1|', 'gi|2|ref|N|'], ['tr|A0A024|A_HUMAN', 'sp|P01|B_HUMAN']]) {
    const d = table(`id\tS1\tS2\n${a}\t5\t6\n${b}\t7\t8`);
    assert.deepEqual([d.features, d.counts, d.source], [[a, b], [[5, 6], [7, 8]], 'table']);
  }
});
await check('a MetaPhlAn profile of phyla keeps the phyla', () => {
  const d = table('clade_name\tS1\tS2\nk__Bacteria\t100\t100\nk__Bacteria|p__F\t60.5\t20\nk__Bacteria|p__P\t39.5\t80');
  assert.deepEqual([d.features, d.taxonomy['k__Bacteria|p__F'][1]], [['k__Bacteria|p__F', 'k__Bacteria|p__P'], 'F']);
  assert.match(d.notes.join(), /kept phylum-level rows \(2\)/);
  assert.deepEqual(table('clade_name\tS1\nk__B|g__G|s__G_t__x\t100').features, ['k__B|g__G|s__G_t__x']);
});
await check('rows that begin with # are left out and named', async () => {
  assert.match(table('id\tS1\tS2\n#1\t5\t6\nB\t7\t8\n#3\t1\t1').notes.join(), /2 rows begin with # and were left out as a remark \(#1, #3\)/);
  assert.match(table('\tS1\tS2\n"#1"\t5\t6\nB\t7\t8').notes.join(), /1 row begins with #.*\(#1\)/);
  const text = 'sample\tgroup\n#1\tA\n2\tB', meta = parseMetadata(text);
  assert.match(checkMetadata(text, 'm', meta, ['1', '2']).map((i) => i.text).join(), /1 row begins with #/);
  for (const quiet of ['# Constructed from biom file\n#OTU ID\tS1\tS2\nA\t1\t2\n# the end', 'sample\tgroup\n#q2:types\tcategorical\nS1\tA']) assert.equal(parseGrid(quiet).remarks, undefined);
});
await check('a metadata column without a name is named in a message', () => {
  const note = (t: string) => parseMetadata(t).notes.join();
  assert.match(note('sample\tgroup\t\nS1\tA\tx\nS2\tB\ty'), /Column 3 has no name and was left out/);
  assert.equal(note('sample\tgroup\t\t\nS1\tA\t\t\nS2\tB\t\t'), '');
});
await check('numbers written in another way are no metadata', async () => {
  const percent = await say('table', 'id\tS1\tS2\nA\t50%\t20%\nB\t50%\t80%'), comma = await say('table', 'id\tS1\tS2\nA\t0,5\t0,2\nB\t0,5\t0,8');
  assert.match(percent, /Remove the percent signs/); assert.match(comma, /Use a dot as the decimal separator/);
  assert.match(await say('table', 'id\tgroup\tsite\nS1\tA\tx\nS2\tB\ty'), /looks like a sample metadata table/);
});
const biom = (more: object) => table(JSON.stringify({ rows: [{ id: 'a' }], columns: [{ id: 's1' }], matrix_type: 'dense', data: [[1]], ...more }));
await check('BIOM 1 as BIOM 2 and as biom-format read it', () => {
  assert.deepEqual(biom({ rows: [{ id: 'a', metadata: { Taxonomy: ['k__Bacteria', 'p__X'] } }] }).taxonomy.a.slice(0, 2), ['Bacteria', 'X']);
  assert.deepEqual(biom({ matrix_type: 'sparse', data: [[0, 0, 1], [0, 0, 2]] }).counts, [[3]]); // biom-format 2.1.18 gives 3
  assert.deepEqual({ ...biom({ columns: [{ id: 's1', metadata: { a: null, b: ['x', 'y'], c: { d: 1 }, e: 0 } }] }).metadata.s1 }, { a: '', b: 'x; y', c: '{"d":1}', e: '0' });
  assert.throws(() => biom({ rows: [null] }), /Row 1 of this BIOM table has no ID/);
  assert.throws(() => biom({ matrix_type: 'sparse', data: [null] }), /Invalid BIOM index/);
});
await check('the same sequence in small letters is one feature', () => {
  const q = 'ACGT'.repeat(15), d = table(`\tS1\tS2\n${q}\t5\t6\n${q.toLowerCase()}\t7\t8`);
  assert.deepEqual([d.features.length, d.counts], [1, [[12, 14]]]); assert.match(d.notes.join(), /were added up|values were added/);
});
await check('a value of spaces is no number for a range', () => {
  const d = biom({ columns: [{ id: 's1', metadata: { age: ' ' } }] });
  assert.equal(sampleMatches(d, 's1', { kind: 'range', field: 'age', min: 0, max: 10 }), false);
  assert.equal(sampleMatches(d, 's1', { kind: 'range', field: 'age', min: 0, max: 10, keepMissing: true }), true);
});
await check('HUMAnN: a file with stratified rows only', () => {
  const d = table('# Pathway\tS1_Abundance\tS2_Abundance\nPWY-1: a|g__X.s__X_y\t1.5\t2\nPWY-1: a|unclassified\t1\t2');
  assert.deepEqual([d.features, d.counts, d.taxonomy['PWY-1'][6], d.contrib!.rows['PWY-1'].length], [['PWY-1'], [[2.5, 4]], 'PWY-1: a', 2]);
  assert.match(d.notes.join(), /sums over the contributing taxa/);
  assert.deepEqual(table('# Gene Family\tS1_Abundance-RPKs\nREADS_UNMAPPED\t10\nUniRef90_A\t5').features, ['UniRef90_A'], 'HUMAnN 4');
  // where the community row is there, it counts
  assert.deepEqual(table('# Pathway\tS1\nP\t9\nP|unclassified\t1').counts, [[9]]);
});
await check('names such as __proto__ keep their annotation', () => {
  const ds = { ...data([[1], [1]]), features: ['__proto__', 'constructor'] }, m = applyMags(ds, [parseMagFile('Name\tCompleteness\tContamination\n__proto__\t99\t1\nconstructor\t60\t1')]);
  assert.deepEqual([m.matched, Object.getOwnPropertyDescriptor(m.ds.mags!, '__proto__')?.value.quality], [2, 'high']);
  assert.equal(Object.getOwnPropertyDescriptor(table('# Pathway\tS1\n__proto__\t1.5').taxonomy, '__proto__')?.value[6], '__proto__');
  const arg = addResistomeFile(emptyResistome(), 'gene\tclass\tS0\nconstructor\tbeta-lactam\t5', 'a.tsv', ['S0'], []).res;
  assert.equal(resistomeDataset(arg, data([[1]])).taxonomy['constructor' as string][1], 'beta-lactam');
});
await check('quoted cells of a BGC table', () => {
  const [a, b] = parseBgcTable('genome,product,contig_edge\nMAG1,"NRPS,T1PKS",True\nMAG2,terpene,False', 'x.csv');
  assert.deepEqual([a.product, a.cls, a.contigEdge, b.cls, b.contigEdge], ['NRPS,T1PKS', 'NRPS–PKS hybrid', true, 'Terpene', false]);
  assert.deepEqual(parseBgcTable('"genome"\t"product"\n"MAG1"\t"NRPS"', 'x.tsv').map((x) => [x.genome, x.cls]), [['MAG1', 'NRPS']]);
});

// ---------- results of other programs ----------
await check('CoverM: a contig that is listed twice does not move the breadths of the others', () => {
  const d = table('Contig\tS1 Read Count\tS1 Covered Fraction\nc1\t5\t0.1\nc2\t1\t0.5\nc1\t2\t0.9\nc3\t7\t0.3');
  assert.deepEqual([d.features, d.counts, d.coverage!.breadth], [['c1', 'c2', 'c3'], [[7], [1], [7]], [[0.9], [0.5], [0.3]]]);
});
await check('names of BAM files with two extensions', () => {
  assert.deepEqual(Object.keys(parseMappingStats(parseGrid('sample\ttotal\tmapped\nS1.sorted.bam\t10\t5\nS2.bam.flagstat\t10\t6\nS3.flagstat.txt\t4\t1'))), ['S1', 'S2', 'S3']);
  assert.deepEqual(table('Contig\tS1.sorted.bam Read Count\nc1\t5').samples, ['S1']);
  assert.deepEqual(parseBreadthTable(parseGrid('id\tS0.sorted.bam\nA\t0.5'), data([[1]])).breadth, [[0.5]]);
});
await check('virus–host pairs: the most certain host, with its own confidence', () => {
  const r = parseViralAnnotation('virus\thost\tconfidence\nv1\tAa\t0.5\nv1\tBb\t0.9\nv1\tCc\t0.1').records.v1;
  assert.deepEqual([r.host![5], r.hostConfidence, r.hosts!.length], ['Bb', 0.9, 3]);
});
await check('strains: two runs of a sample are one sample, and other ways to write the files', () => {
  const ds = { ...data([[1, 2, 3]]), samples: ['S1', 'S2', 'S3'] }, tree = '((S1_r1:1,S1_r2:1):1,(S2:1,S3:3):1);', open = (t: string) => addStrainFile(undefined, t, 's__X.tre', ds.samples).data;
  assert.deepEqual(strainSharing(ds, open(tree), { fixed: 0.5 }).pairRates.map((p) => [p.a, p.b, p.profiled, p.shared]), [['S1', 'S2', 1, 1], ['S1', 'S3', 1, 0], ['S2', 'S3', 1, 1]]);
  assert.deepEqual(open(`[&R] ${tree}`), open(tree));
  assert.deepEqual(open('organism\tsample1\tsample2\tdistance\nX\tS1\tS2\t0.1').species.X, [{ a: 'S1', b: 'S2', d: 0.1 }]);
  assert.deepEqual(open('species\torganism\tsample1\tsample2\tdistance\nX\ty\tS1\tS2\t0.1').species.X.length, 1);
  assert.throws(() => open('organism\tsample1\tsample2\nX\tS1\tS2'), /no column holds the distance or the ANI/);
});
await check('reads, genes of an assembly and copies in genomes are not added up', () => {
  const ds = data([[1, 2, 3]]), add = (files: [string, string][]) => files.reduce((o, [name, text]) => addResistomeFile(o.res, text, name, ds.samples, ['A_genome', ...ds.features]), { res: emptyResistome(), notes: [] as string[] });
  const reads: [string, string] = ['S0.gene_mapping_data.txt', 'ARO Term\tAll Mapped Reads\tDrug Class\ng\t500\tx'], found: [string, string] = ['S1_rgi.txt', 'Contig\tBest_Hit_ARO\tCut_Off\tDrug Class\nc_1\tg\tStrict\tx'], genome: [string, string] = ['A_rgi.txt', found[1]];
  const both = add([reads, found]), m = resistomeMatrix(both.res, ds);
  assert.deepEqual([m.values, m.unit], [[[500, 0, 0]], 'reads']); assert.match(both.notes.join(), /cannot be added up/);
  assert.deepEqual(resistomeMatrix(add([reads, found, genome]).res, ds).values, [[1e6, 1e6, 1e6]]);
  assert.deepEqual([add([found]).notes, resistomeMatrix(add([found]).res, ds).values], [[], [[0, 1, 0]]]);
});

// ---------- CRISPR ----------
{
  const rnd = mulberry32(7), dna = (n: number) => Array.from({ length: n }, () => 'ACGT'[Math.floor(rnd() * 4)]).join('');
  const minced = (contig: string, spacer: string) => `Sequence '${contig}' (5000 bp)\n\nCRISPR 1   Range: 100 - 200\nPOSITION\tREPEAT\t\tSPACER\n100\t\tGTTTTAGAGCTATGCTGTTT\t${spacer}\t[ 20, 30 ]\n150\t\tGTTTTAGAGCTATGCTGTTT\n`;
  const S = ['S1', 'S2'], [one, two] = [dna(30), dna(30)];
  const add = (files: [string, string][]) => files.reduce((d, [name, text]) => addCrisprFile(d, text, name, S).data, emptyCrispr());
  await check('equal contig names of two samples stay apart', () => {
    const both: [string, string][] = [['S1.minced.txt', minced('k141_1', one)], ['S2.minced.txt', minced('k141_1', two)]], d = add(both);
    assert.deepEqual(d.arrays.map((a) => a.spacers), [[one], [two]]); assert.equal(new Set(d.arrays.map((a) => a.id)).size, 2);
    assert.deepEqual(add([...both, both[1], both[0]]).arrays, d.arrays, 'a file that is loaded again takes the place of its arrays');
    assert.match(addCrisprFile(add(both.slice(0, 1)), both[1][1], both[1][0], S).kind, /1 array renamed/);
    // what belongs to one sample is not given to the other
    const bins = add([...both, ['S2.contig2bin.tsv', 'k141_1\tbin.7\nk141_2\tbin.8\nk141_3\tbin.8']]);
    assert.deepEqual(bins.arrays.map((a) => a.host), ['k141_1', 'bin.7']);
    assert.deepEqual(add([['a.txt', minced('c1', one)], ['a_spacers.fa', `>c1_CRISPR_1_spacer_1\n${two}\n`]]).arrays.map((a) => a.spacers), [[two]]);
    assert.deepEqual(parseGenericSpacers(`array\tsample\tspacer\nA1\tS1\t${one}\nA1\tS2\t${two}`).map((a) => [a.sample, a.spacers]), [['S1', [one]], ['S2', [two]]]);
  });
  await check('spacers: everything that a comparison of all places finds', () => {
    const fits = (s: string, v: string, mm: number) => Array.from({ length: v.length - s.length + 1 }, (_, i) => i).some((i) => { let d = 0; for (let q = 0; q < s.length; q++) if (s[q] !== v[i + q]) d++; return d <= mm; });
    for (const mm of [0, 1, 2]) for (const len of [20, 23, 32]) {
      const viruses: Record<string, string> = {}, arrays = Array.from({ length: 40 }, (_, k) => {
        const v = viruses[`v${k}`] = dna(300), s = [...v.slice(60, 60 + len)];
        for (const at of [5, 15].slice(0, mm)) s[at] = s[at] === 'A' ? 'C' : 'A';
        return { id: `a${k}`, host: 'h', spacers: [s.join('')] };
      });
      assert.ok(arrays.every((a, k) => fits(a.spacers[0], viruses[`v${k}`], mm)));
      assert.equal(matchSpacers(arrays, viruses, mm).filter((m) => m.array.slice(1) === m.virus.slice(1)).length, 40, `${len} nt, ${mm} mismatches`);
    }
  });
}

// ---------- edits and batch correction ----------
{
  const ds = data([[5, 6], [7, 8]]), correct = (d: Dataset, counts: number[][]): Dataset => ({ ...d, counts, batchCorrection: { field: 'run', covariates: [], nAdjusted: 1, original: d.counts }, notes: [...d.notes, 'Batch correction (MMUPHin-style) for run: 1 features adjusted.'] });
  await check('an edit before the correction can be undone after it', () => {
    const edited = saveEdits(ds, [{ kind: 'value', row: 'A', column: 'S0', from: 5, to: 50 }]), now = correct(edited, [[37, 6], [7, 8]]);
    const back = undoBatch(saveEdits(now, undoEdits(now)));
    assert.deepEqual([back.counts, back.edits, back.notes, back.batchCorrection], [[[5, 6], [7, 8]], [], [], undefined]);
    assert.deepEqual(undoBatch(now).counts, [[50, 6], [7, 8]]); assert.equal(undoBatch(now).edits!.length, 1);
    assert.deepEqual(saveEdits(undoBatch(now), undoEdits(undoBatch(now))).counts, ds.counts);
  });
  await check('an edit after the correction stays when the correction is undone', () => {
    const now = correct(ds, [[5, 6], [9, 8]]), edited = saveEdits(now, [{ kind: 'value', row: 'B', column: 'S0', from: 9, to: 0 }]), back = undoBatch(edited);
    assert.deepEqual([back.counts, back.edits], [[[5, 6], [0, 8]], [{ kind: 'value', row: 'B', column: 'S0', from: 7, to: 0 }]]); assert.match(back.notes.join(), /1 abundance value/);
    assert.deepEqual(saveEdits(back, undoEdits(back)).counts, ds.counts);
    const same = saveEdits(edited, undoEdits(edited));
    assert.deepEqual([same.counts, same.batchCorrection, same.edits], [now.counts, now.batchCorrection, []]);
    assert.deepEqual(now.batchCorrection!.original, ds.counts, 'nothing given is changed');
    assert.deepEqual(undoBatch(saveEdits(now, [{ kind: 'value', row: 'B', column: 'S0', from: 9, to: 7 }])).edits, [], 'the value that was there is no change');
    const st = settings(edited, {}), file = parseSession(sessionText(buildSession({ ds: edited, st, tab: 'data', selected: [], lists: [], palette: '', figureStyles: {}, figureColors: {} })));
    assert.deepEqual(undoBatch(file.dataset).edits, back.edits);
  });
}

// ---------- session files and checksums ----------
await check('a damaged part of a session is named, not opened', () => {
  const ds = data([[5, 6], [7, 8]]), open = (more: object) => parseSession(JSON.stringify({ ...buildSession({ ds, st: settings(ds, {}), tab: 'data', selected: [], lists: [], palette: '', figureStyles: {}, figureColors: {} }), dataset: { ...ds, ...more } }));
  open({});
  const edit = (e: object) => ({ edits: [{ kind: 'value', row: 'A', column: 'S0', from: 1, to: 2, ...e }] });
  open(edit({}));
  for (const [part, why] of [[{ newick: 5 }, 'tree'], [{ bgcs: 5 }, 'gene clusters'], [{ bgcs: [null] }, 'gene clusters'], [edit({ row: 'zz' }), 'changes by hand'], [edit({ column: 'zz' }), 'changes by hand'], [edit({ kind: 'taxonomy', column: 'Tribe', from: '', to: 'x' }), 'changes by hand'], [{ features: ['A', 'A'] }, 'same name'],
    [{ crispr: { arrays: [{ id: 'a' }], cas: [], hostLineage: {} } }, 'CRISPR'], [{ virome: { A: { host: 5 } } }, 'viruses'], [{ contrib: { taxa: ['t'], samples: ['S0'], rows: { A: 5 } } }, 'contributions'], [{ activity: { samples: [], features: ['x'], counts: [] } }, 'RNA'], [{ mapping: { S0: 1 } }, 'mapping'], [{ prophageActivity: 1 }, 'prophages'],
    [{ sequences: { A: 1 } }, 'sequences'], [{ taxConfidence: { A: 'x' } }, 'confidence'], [{ strains: { species: { x: 5 } } }, 'strain'], [{ resistome: { hits: [1] } }, 'resistance'], [{ batchCorrection: { field: 'f', covariates: [], nAdjusted: 1, original: [[1], [2]] } }, 'batch correction']] as [object, string][])
    assert.throws(() => open(part), (e: Error) => /^The session file is damaged/.test(e.message) && e.message.includes(why), why);
});
await check('every part of the data comes back from a session', () => {
  const base = table('Contig\tS1 Read Count\tS1 Covered Fraction\tS1 Length\tS2 Read Count\tS2 Covered Fraction\tS2 Length\nc1\t5\t0.5\t900\t6\tNA\t900\nc2\t7\t0.9\tNA\t8\t0.1\tNA'), samples = ['S1', 'S2'];
  let d: Dataset = applyVirome({ ...base, metadata: { S1: { g: 'a' }, S2: { g: 'b' } }, metaFields: ['g'] }, parseViralAnnotation('seq_name\tlength\ttopology\tvirus_score\ttaxonomy\nc1\t900\tDTR\t0.9\tViruses;Duplodnaviria;;;Caudoviricetes;;').records).ds;
  d = applyMags(d, [parseMagFile('log2(PTR):genome_id/sample_id\tS1\tS2\nc1\t0.5\t', '', samples), parseMagFile('genome\tK1\tK2\nc1\tTrue\tFalse'), parseMagFile('Name\tCompleteness\tContamination\nc2\t99\tNA')]).ds;
  d = { ...d, strains: addStrainFile(undefined, 'species\tsample1\tsample2\tpopANI\nX\tS1\tS2\t0.99', 'p.tsv', samples).data, resistome: addResistomeFile(emptyResistome(), 'gene\tclass\tS1\ng\tx\t5', 'a.tsv', samples, []).res, mapping: parseMappingStats(parseGrid('sample\ttotal\tmapped\nS1\t10\tNA\nS2\t10\t5')),
    crispr: addCrisprFile(emptyCrispr(), 'array\tspacer\nc1_1\tACGTACGTACGTACGTACGTACGTAC', 'x_spacers.tsv', samples).data, activity: { source: 'x', samples, features: ['c1'], counts: [[1, 2]], rnaTotals: [5, 6] }, prophageActivity: { c1: { active: true, ratio: 2 } }, bgcs: parseBgcTable('genome\tproduct\nc1\tNRPS', 'x.tsv'), sequences: { c1: 'ACGT' }, taxConfidence: { c1: 0.5 }, newick: '(c1,c2);', loadShare: { S1: 0.5, S2: 1 } };
  const back = parseSession(sessionText(buildSession({ ds: d, st: settings(d, {}), tab: 'data', selected: [], lists: [], palette: '', figureStyles: {}, figureColors: {} }))).dataset;
  // parts without a value are left out of a file, and it does not matter whether an object has a prototype
  const plain = (x: unknown): unknown => (Array.isArray(x) ? x.map(plain) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).map(([k, v]) => [k, plain(v)])) : x);
  for (const k of Object.keys(d) as (keyof Dataset)[]) assert.deepEqual(plain(back[k]), plain(d[k]), k);
  assert.deepEqual([back.growth!.values.c1, back.coverage!.breadth![0], back.coverage!.lengths!.c2], [[0.5, NaN], [0.5, NaN], NaN]);
});
await check('two different tables have two checksums', async () => {
  const sums = (metadata: Dataset['metadata'], features = ['f'], samples = ['s'], counts = [[1]]) => datasetChecksums({ samples, features, counts, metadata });
  const different = await Promise.all([{ a: 'x\tb=y' }, { a: 'x', b: 'y' }, { 'a=x\tb': 'y' }, { 'a=x': 'y' }, { a: 'x=y' }, { a: 'x\\tb=y' }].map((s) => sums({ s: s as unknown as Record<string, string> })));
  assert.equal(new Set(different.map((d) => d!.metadata)).size, 6);
  assert.notEqual((await sums({}, ['f\t0:1'], ['s'], [[0]]))!.table, (await sums({}))!.table);
});

assert.deepEqual(failed, [], failed.join('\n'));
console.log('files, edits, filters and sessions of the second hunt: all checks passed');
