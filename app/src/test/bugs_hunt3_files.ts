// Files as the programs write them, damaged sessions and what the browser keeps: the third hunt. Each check failed before its correction.
import { strict as assert } from 'node:assert';
import { combineFiles } from '../features/data/combineFiles';
import { parseMappingStats } from '../lib/core/coverage';
import { parseProphageActivity } from '../lib/core/crispr';
import { defaultSettings } from '../lib/core/defaults';
import { copyNumbers, detectMarker, kingdomShares, nonTargetFeatures, parseFasta, renewCopyNumbers, type CopyNumberTable } from '../lib/core/marker';
import { parseAnyAbundance, parseGrid, parseTaxonomyConfidence, parseTaxonomyFile } from '../lib/core/parse';
import { addResistomeFile, emptyResistome } from '../lib/core/resistome';
import { parseLineage } from '../lib/core/taxonomy';
import type { Dataset } from '../lib/core/types';
import { parseViralAnnotation } from '../lib/core/virome';
import { readNotes, writeNotes } from '../lib/io/checklistKeys';
import { buildSession, parseSession, restoreFigurePrefs } from '../lib/io/session';
import { changePrefs, notStored, readPrefs, withEntry } from '../lib/io/tabPrefs';

const failed: string[] = [];
const check = (what: string, run: () => void) => { try { run(); } catch (e) { failed.push(`${what}: ${(e as Error).message.slice(0, 400)}`); } };
const table = (text: string, orientation?: 'rows' | 'columns') => parseAnyAbundance(text, 'x', { orientation });
const names = (l: string[]) => l.filter(Boolean).join(';');
const plain = (x: unknown) => JSON.parse(JSON.stringify(x));

// ---------- lineages ----------
check('a kingdom without a name does not delete the domain (MGnify)', () => {
  const ds = table('#SampleID\tR1\tR2\nsk__Bacteria;k__;p__Firmicutes;c__Clostridia\t60\t50\nsk__Archaea;k__;p__Euryarchaeota\t30\t30\nsk__Eukaryota;k__Viridiplantae;p__Streptophyta\t5\t5\nsk__Eukaryota;k__;p__X\t1\t1');
  assert.deepEqual(kingdomShares(ds).map((s) => s.kingdom), ['Bacteria', 'Archaea', 'Viridiplantae', 'Eukaryota']);
  assert.equal(detectMarker(ds), '16S');
  assert.equal(nonTargetFeatures(ds, { unassigned: true }).size, 0);
  assert.equal(names(parseLineage('d__Bacteria;k__;p__X')), 'Bacteria;X');
  assert.equal(parseLineage('d__Bacteria|k__Bacillati|p__Bacillota')[0], 'Bacteria', 'the kingdoms that NCBI gave to bacteria');
  assert.equal(parseLineage('k__Fungi;p__Ascomycota')[0], 'Fungi');
});

// ---------- abundance tables ----------
check('MetaPhlAn profiles with the names of GTDB', () => {
  const ds = table('#clade_name\tS1\nd__Bacteria\t100\nd__Bacteria;p__Firmicutes_A\t60\nd__Bacteria;p__Firmicutes_A;c__Clostridia\t60\nd__Bacteria;p__Bacteroidota\t40\nd__Bacteria;p__Bacteroidota;c__Bacteroidia\t40');
  assert.deepEqual(ds.counts, [[60], [40]]);
  assert.match(ds.notes.join(), /kept class-level rows \(2\)/);
});
check('.shared files of mothur', () => {
  for (const [a, b] of [['101', '102'], ['F3D0', 'F3D1']]) for (const way of [undefined, 'rows', 'columns'] as const) {
    const ds = table(`label\tGroup\tnumOtus\tOtu0001\tOtu0002\tOtu0003\t\n0.03\t${a}\t3\t5\t6\t0\t\n0.03\t${b}\t3\t1\t2\t3\t\n`, way);
    assert.deepEqual([ds.samples, ds.features, ds.counts, ds.samplesInRows], [[a, b], ['Otu0001', 'Otu0002', 'Otu0003'], [[5, 1], [6, 2], [0, 3]], true]);
  }
  assert.throws(() => table('label\tGroup\tnumOtus\tOtu1\n0.03\tA\t1\t5\n0.05\tA\t1\t5'), /2 levels \(0\.03, 0\.05\)/);
});
check('the table of a taxa bar plot of QIIME 2 holds metadata too', () => {
  const ds = table('index,d__Bacteria;p__Firmicutes,d__Bacteria;p__Bacteroidota,Unassigned;__,age,sex\nS1,5,6,1,30,f\nS2,7,8,2,40,m');
  assert.deepEqual([ds.samples, ds.features, ds.counts], [['S1', 'S2'], ['d__Bacteria;p__Firmicutes', 'd__Bacteria;p__Bacteroidota', 'Unassigned;__'], [[5, 7], [6, 8], [1, 2]]]);
  assert.match(ds.notes.join(), /not taxa were left out: age, sex\./);
  assert.deepEqual(table('index,d__Bacteria,Unassigned,age,bmi,day\nS1,5,1,30,20,1').features, ['d__Bacteria', 'Unassigned'], 'more metadata than taxa');
  const dada = `x,${'ACGT'.repeat(15)},${'AACC'.repeat(15)}\nS1,1,2\nS2,3,4`;
  assert.equal(table(dada).features.length, 2);
});
check('measurements of sequences are no samples', () => {
  for (const [tool, text] of [['jgi_summarize', 'contigName\tcontigLen\ttotalAvgDepth\tS1.bam\tS1.bam-var\nc1\t100\t3\t3\t1'], ['samtools coverage', '#rname\tstartpos\tendpos\tnumreads\tcovbases\tcoverage\tmeandepth\tmeanbaseq\tmeanmapq\nc1\t1\t100\t3\t3\t1\t1\t1\t1'],
    ['salmon', 'Name\tLength\tEffectiveLength\tTPM\tNumReads\ng1\t100\t90\t5\t7'], ['kallisto', 'target_id\tlength\teff_length\test_counts\ttpm\ng1\t100\t90\t5\t7']])
    assert.throws(() => table(text), (e: Error) => e.message.includes(`output of ${tool}`), tool);
});
check('a first line of data is not taken for names', () => {
  for (const text of ['d__Bacteria\t5000\nd__Bacteria|p__Firmicutes\t3000', 'contig_1\t1000\t50\t2\ncontig_2\t900\t5\t2\n*\t0\t0\t3']) assert.throws(() => table(text), /first line already holds data/);
  for (const first of ['#OTU ID', 'Taxa', '']) assert.deepEqual(table(`${first}\t101\t102\nASV1\t1\t2\nASV2\t3\t4`).samples, ['101', '102'], 'samples may have numbers as names');
});
check('exports of spreadsheets', () => {
  assert.deepEqual(table('\uFEFFsep=;\r\nid;S1;S2\r\nA;1,5;2\r\n').counts, [[1.5, 2]]);
  for (const v of ['1 234', '1\u00a0234', '1\u202f234', '1’234']) assert.throws(() => table(`id\tS1\tS2\nA\t${v}\t1`), /separate thousands/, v);
});

// ---------- taxonomy files ----------
check('taxonomy files of SINTAX, RDP and DADA2, and files without column names', () => {
  const all = (text: string) => Object.values(parseTaxonomyFile(text)).map(names);
  const sintax = (id: string, p: string) => `${id}\td:Bacteria(1.0000),p:${p}(0.9800),c:Clostridia(0.4000)\t+`;
  assert.deepEqual(all(`${sintax('Zotu1', 'Firmicutes')}\n${sintax('Zotu2', 'Bacteroidetes')}`), ['Bacteria;Firmicutes;Clostridia', 'Bacteria;Bacteroidetes;Clostridia']);
  assert.deepEqual(all(`${sintax('Zotu1', 'Firmicutes')}\td:Bacteria,p:Firmicutes\n${sintax('Zotu2', 'X')}\td:Bacteria`), ['Bacteria;Firmicutes', 'Bacteria'], 'the ranks above the cut-off');
  const rdp = 'Zotu1\t\tBacteria\tdomain\t1.0\t"Firmicutes"\tphylum\t0.9\tClostridia\tclass\t0.8\nZotu2\t\tBacteria\tdomain\t1.0\t"Bacteroidetes"\tphylum\t0.7';
  assert.deepEqual(all(rdp), ['Bacteria;Firmicutes;Clostridia', 'Bacteria;Bacteroidetes']);
  assert.deepEqual(plain(parseTaxonomyConfidence(rdp)), { Zotu1: 0.8, Zotu2: 0.7 });
  assert.deepEqual(all('"","tax.Kingdom","tax.Phylum","tax.Genus","boot.Kingdom","boot.Phylum","boot.Genus"\n"ASV1","Bacteria","Firmicutes","Blautia","100","99","70"'), ['Bacteria;Firmicutes;Blautia']);
  assert.deepEqual(all('ASV1\tBacteria;Firmicutes\nASV2\tBacteria;Bacteroidota'), ['Bacteria;Firmicutes', 'Bacteria;Bacteroidota']);
  assert.deepEqual(all('ASV1\tBacteria\tFirmicutes\nASV2\tBacteria\tBacteroidota'), ['Bacteria;Firmicutes', 'Bacteria;Bacteroidota']);
  assert.deepEqual(all('OTU1\tk__Bacteria;p__A\t0.98\nOTU2\tk__Bacteria;p__B\t0.5'), ['Bacteria;A', 'Bacteria;B'], 'the confidence is no rank');
});

// ---------- other tables ----------
check('unmapped reads are not the mapping rate', () => {
  for (const text of ['Sample\ttotal reads\tunmapped %\tmapped %\nS1\t200\t20\t80', 'Sample\treads_unmapped_percent\treads_mapped_percent\nS1\t20\t80', 'Sample\treads_mapped_and_paired_percent\treads_mapped_percent\nS1\t20\t80'])
    assert.equal(parseMappingStats(parseGrid(text)).S1.rate, 0.8);
});
check('viral contigs of geNomad are no plasmids', () => {
  const add = (text: string) => addResistomeFile(emptyResistome(), text, 'S1_summary.tsv', ['S1'], []).res.plasmids;
  assert.throws(() => add('seq_name\tlength\tvirus_score\tn_hallmarks\ttaxonomy\nc1\t900\t0.9\t3\tViruses'), /_plasmid_summary\.tsv/);
  assert.throws(() => add('seq_name\tchromosome_score\tplasmid_score\tvirus_score\nc1\t0.9\t0.05\t0.05'), /_plasmid_summary\.tsv/);
  assert.deepEqual(add('seq_name\tlength\tplasmid_score\tn_hallmarks\tconjugation_genes\nc1\t900\t0.9\t3\tNA'), ['S1\tc1']);
});
check('hosts and lineages of PhaBOX 2', () => {
  const { records: r } = parseViralAnnotation('Accession\tLength\tHost\tCHERRYScore\tMethod\nv1\t100\t-\t-\t-\nv2\t100\tEscherichia coli\t0.9\tCRISPR\nv3\t10\tBacteroides\t0.5\tx\nv4\t10\tClostridium sensu stricto 1\t0.5\tx');
  assert.deepEqual([r.v1.host, r.v2.host!.slice(5), r.v2.hostConfidence, r.v3.host!.slice(5), r.v4.host![5]], [undefined, ['Escherichia', 'Escherichia coli'], 0.9, ['Bacteroides', ''], 'Clostridium sensu stricto 1']);
  const lin = parseViralAnnotation('Accession\tLength\tLineage\tPhaGCNScore\nv1\t100\trealm:Duplodnaviria;kingdom:Heunggongvirae;phylum:Uroviricota;class:Caudoviricetes;subfamily:Xvirinae\t0.9\nv2\t1\t-\t-').records;
  assert.deepEqual([lin.v1.taxonomy, lin.v2.taxonomy], [['Duplodnaviria', 'Heunggongvirae', 'Uroviricota', 'Caudoviricetes', '', ''], undefined]);
});
check('one active provirus makes its contig active', () => {
  for (const rows of [['c|provirus_1_5000\tactive\t3', 'c|provirus_9_20\tdormant\t1'], ['c|provirus_9_20\tdormant\t1', 'c|provirus_1_5000\tactive\t3']])
    assert.deepEqual(plain(parseProphageActivity(parseGrid(['prophage\tactive\tprophage-host_ratio', ...rows].join('\n')))!.records), { c: { active: true, ratio: 3 } });
});
check('FASTA with the line ends of old Mac programs', () => assert.deepEqual({ ...parseFasta('>a x\rACGT\rAC\r>b\rGG\r') }, { a: 'ACGTAC', b: 'GG' }));

// ---------- copy numbers and confidence belong to their taxonomy ----------
const data = (more: Partial<Dataset> = {}): Dataset => ({ name: 'x', source: 'table', samples: ['S1', 'S2'], features: ['A', 'B'], counts: [[5, 6], [7, 8]], taxonomy: { A: ['Bacteria', '', '', '', '', '', ''], B: ['Bacteria', '', '', '', '', '', ''] }, metadata: { S1: {}, S2: {} }, metaFields: [], isRelative: false, notes: [], ...more });
check('copy numbers follow the taxonomy', () => {
  const rrn: CopyNumberTable = { release: '5.10', table: [{ Bacteria: [2, 9], Archaea: [1, 9] }, {}, {}, {}, {}, { Genus1: [8, 1] }] };
  const old = data(), with16S = { ...old, copyNumbers: copyNumbers(old, rrn), copyNumberTable: { release: '5.10' } };
  const now = { ...with16S, taxonomy: { ...old.taxonomy, A: ['Bacteria', '', '', '', '', 'Genus1', ''] } };
  assert.deepEqual(renewCopyNumbers(with16S, now, rrn).copyNumbers, copyNumbers(now, rrn));
  for (const t of [null, { ...rrn, release: '5.11' }]) assert.deepEqual([renewCopyNumbers(with16S, now, t).copyNumbers, renewCopyNumbers(with16S, now, t).copyNumberTable], [undefined, undefined]);
  const other = { ...with16S, taxonomy: { ...old.taxonomy }, metaFields: ['g'] };
  assert.equal(renewCopyNumbers(with16S, other, null), other, 'the same lineages');
});
check('the confidence of a replaced lineage goes with it', () => {
  const taxonomy = { A: parseLineage('d__Bacteria;p__X') }, file = (confidence: Record<string, number> | null) => ({ files: { taxonomy: { file: { name: 't.tsv' }, issues: [], label: 't.tsv', read: { slot: 'taxonomy', taxonomy, confidence } } }, reading: {} }) as never;
  const ds = data({ taxConfidence: { A: 0.1, B: 0.9 } });
  assert.deepEqual(plain(combineFiles(ds, file(null)).taxConfidence), { B: 0.9 });
  assert.deepEqual(plain(combineFiles(ds, file({ A: 0.8 })).taxConfidence), { A: 0.8, B: 0.9 });
});

// ---------- sessions ----------
check('damaged parts of a session are named', () => {
  const ds = data(), open = (more: object) => parseSession(JSON.stringify({ ...buildSession({ ds, st: defaultSettings(ds), tab: 'data', selected: [], lists: [], palette: '' }), dataset: { ...ds, ...more } })).dataset;
  assert.throws(() => open({ omics: [{ features: ['m'], samples: ['S1'], values: [[1]] }] }), /second table/);
  const cn = { cn: 2, rank: 'Domain', name: 'Bacteria' };
  assert.throws(() => open({ copyNumbers: { A: cn } }), /copy numbers/);
  assert.deepEqual(open({ copyNumbers: { A: cn, B: cn } }).copyNumbers!.B, cn);
  assert.deepEqual(open({ taxonomy: { A: ['Bacteria', null, 'C', '', '', '', ''] } }).taxonomy.A.slice(0, 3), ['Bacteria', '', 'C']);
  assert.throws(() => open({ taxonomy: { A: 'Bacteria' } }), /lineage of A/);
});

// ---------- what the browser keeps ----------
const disk = new Map<string, string>();
let full = false;
Object.assign(globalThis, {
  window: new EventTarget(),
  localStorage: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => { if (full) throw Error('QuotaExceededError'); disk.set(k, v); } },
});
check('notes of two tabs are both kept, and each tab keeps its own', () => {
  const ds = data({ name: 'two tabs' });
  writeNotes(ds, { '1.1': 'one' });
  const key = [...disk.keys()].pop()!;
  disk.set(key, JSON.stringify({ '2.1': 'two' })); // another tab with an older state
  assert.deepEqual(readNotes(ds), { '1.1': 'one' });
  writeNotes(ds, { '1.1': 'one', '3.1': 'three' });
  assert.deepEqual(readNotes(ds), { '1.1': 'one', '3.1': 'three' });
  assert.deepEqual(JSON.parse(disk.get(key)!), { '2.1': 'two', '3.1': 'three' }, 'only what changed is written');
});
check('notes and styles work without storage', () => {
  full = true;
  const ds = data({ name: 'full' });
  writeNotes(ds, { '1.1': 'one' });
  changePrefs('styles', (all) => withEntry(all, 'Composition', { text: 1.2 }));
  assert.deepEqual([readNotes(ds), readPrefs('styles'), notStored()], [{ '1.1': 'one' }, { Composition: { text: 1.2 } }, true]);
  full = false;
  changePrefs('styles', (all) => withEntry(all, 'Composition'));
  assert.deepEqual([readPrefs('styles'), notStored()], [{}, false]);
});
check('a session in another tab leaves the styles of this one', () => {
  const ds = data(), style = { '*': { text: 1.5 } };
  restoreFigurePrefs({ figureStyles: style });
  disk.set('madame-figure-style', '{}');
  assert.deepEqual(buildSession({ ds, st: defaultSettings(ds), tab: 'data', selected: [], lists: [], palette: '' }).figureStyles, style);
});

if (failed.length) { console.error(failed.join('\n')); process.exit(1); }
console.log('Files of the third hunt: all checks passed');
