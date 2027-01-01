// File parsing: what is read, what is refused, and what the message says.
import { strict as assert } from 'node:assert';
import { cleanName } from '../lib/core/taxonomy';
import { TableTooLargeError } from '../lib/core/large';
import { parseAnyAbundance, parseGrid, parseMetadata, parseTaxonomyConfidence, parseTaxonomyFile } from '../lib/core/parse';
import { leftOutNote, numberReader } from '../lib/core/numbers';
import { parseMagFile } from '../lib/core/mags';
import { parseBreadthTable, parseMappingStats, parseQuast } from '../lib/core/coverage';
import { addResistomeFile, emptyResistome } from '../lib/core/resistome';
import { parseCctyperCrisprs, parseProphageActivity } from '../lib/core/crispr';
import { readUpload } from '../features/data/readUpload';
import { checkMetadata, checkTable } from '../lib/core/validate';
import { exampleDataset } from '../data/example';
import { absoluteExample } from '../lib/core/absolute';
import { defaultSettings } from '../lib/core/defaults';
import { addStrainFile } from '../lib/core/strains';
import { parseViralAnnotation } from '../lib/core/virome';
import { layerFromGrid } from '../lib/methods/integration';
import { edgeListTsv } from '../lib/methods/network';
import { toCsv, toTsv } from '../lib/io/export';
import { execFileSync } from 'node:child_process';
import { curlFile, lit, sh } from '../features/reproduce/quote';
import { cleanColors, cleanLists, cleanStyles, parseSession } from '../lib/io/session';
import { parseNewick } from '../lib/core/newick';
import { buildContext, composition, toTsvTable } from '../../server/analysis';

const table = (text: string, o = {}) => parseAnyAbundance(text, 'x', o);
const plain = (o: object) => ({ ...o }); // the parsers return objects without a prototype

// shape of the text: R tables without a corner cell, trailing separators, long rows, quotes
assert.deepEqual(plain(parseMetadata('group\tage\tbatch\ns1\tA\t20\t1').metadata.s1), { group: 'A', age: '20', batch: '1' });
assert.deepEqual(plain(parseMetadata('id\tg\ta\ns1\tA\t1\t\ns2\tB\t2\t').metadata.s1), { g: 'A', a: '1' });
assert.throws(() => parseMetadata('id,g,note\ns1,A,x\ns2,B,a,b'), /row 2 \(s2\) has 4 cells, but the header has 3/);
const quoted = table('"s1"\t"taxonomy"\n"b c"\t5\t"k__Bacteria; g__A"');
assert.deepEqual([quoted.samples, quoted.features, quoted.taxonomy['b c'][5]], [['s1'], ['b c'], 'A']);
const lines = parseMetadata('id,g,note,z\r\ns1,A,"line1\r\nline2,A",9\r\ns2,B,,8\r\n,,,\r\n').metadata;
assert.deepEqual([Object.keys(lines), lines.s1.note, lines.s1.z], [['s1', 's2'], 'line1 line2,A', '9']);
assert.equal(parseGrid('id,g\ns1,A\n,\n').rows.length, 1, 'a row of separators only is not a sample');
const stray = parseGrid('id\ta\ns1\t"x\ns2\ty');
assert.deepEqual([stray.rows.length, stray.rows[0][1]], [2, '"x']);

// taxonomy names: placeholders are no name, an epithet alone gets its genus
const tax = parseTaxonomyFile('\tFamily\tGenus\tSpecies\na\tL\tNA\tNA\nb\tE\tEscherichia\tcoli\nc\tE\tuncultured\tuncultured_bacterium');
assert.deepEqual([tax.a[5], tax.b[6], tax.c[5], tax.c[6]], ['', 'Escherichia coli', '', '']);
assert.deepEqual(['human_gut_metagenome', 'uncultured_bacterium', 'Bacteroides_fragilis'].map(cleanName), ['', '', 'Bacteroides fragilis']);

// MADAME's own taxonomy file has the IDs under "taxon" and the ranks beside them; a file may also have lineages as IDs
const own = parseTaxonomyFile('taxon\tKingdom\tPhylum\tGenus\nBlautia\tBacteria\tBacillota\tBlautia');
assert.deepEqual(own.Blautia, ['Bacteria', 'Bacillota', '', '', '', 'Blautia', '']);
assert.deepEqual(Object.values(parseTaxonomyFile('Taxon\tConfidence\nk__Bacteria; p__Bacillota\t0.9'))[0].slice(0, 2), ['Bacteria', 'Bacillota']);

// samples in rows
const byRow = 'sample,Bacteroides,Prevotella\ns1,1,2\ns2,3,4', turned = table(byRow, { orientation: 'rows' });
assert.deepEqual([turned.samples, turned.counts, turned.samplesInRows], [['s1', 's2'], [[1, 3], [2, 4]], true]);
const rowWarning = (t: string) => checkTable(t, 'x', table(t)).some((i) => i.severity === 'warning' && /Samples appear to be in rows/.test(i.text));
assert.deepEqual([rowWarning(byRow), rowWarning(byRow.replace('sample', 'id'))], [true, false]);
assert.equal(rowWarning('#SampleID\tERR1\tERR2\nsk__Bacteria;k__;p__Bacillota\t1\t2'), false, 'MGnify: lineages are the rows');
const swapped = 'id\tgroup\ns1\tA\ns2\tB';
assert.ok(checkMetadata(swapped, 'm', parseMetadata(swapped), ['Bacteroides'], ['s1', 's2']).some((i) => i.severity === 'error' && /samples are in rows/.test(i.text)));

// decimal commas, and cells that are not abundances: the message names the cell and the remedy
assert.deepEqual(table('id;s1;s2\nB;10,5;20,1').counts, [[10.5, 20.1]]);
assert.throws(() => table('id;s1;s2\nB;1,234;2,345'), /two ways/);
for (const [cell, hint] of [['10,5', /dot as the decimal/], ['40.5%', /percent/], ['NA', /Write 0/], ['-1', /Log or CLR/]] as const)
  assert.throws(() => table(`id\ts1\ts2\nA\t3\t${cell}`), (e: Error) => e.message.includes(`“${cell}”`) && /nonnegative/.test(e.message) && hint.test(e.message), cell);

// decimal commas in the other files: read when it is clear what they mean, refused when it is not, never a wrong number
const mag = (text: string, name = 'x.csv') => { const f = parseMagFile(text, name); return f.kind === 'quality' ? plain(f.records) : f.kind === 'growth' ? plain(f.growth.values) : f.kind === 'functions' ? plain(f.functions.values) : null; };
const quality = mag('Name;Completeness;Contamination;Genome_Size;GC\nbin1;45,2;1,5;2100000;0,45\nbin2.fa;95,75;-;3000000;0,5') as Record<string, { completeness: number; contamination?: number; size: number; gc: number; quality?: string }>;
assert.deepEqual([quality.bin1.completeness, quality.bin1.contamination, quality.bin1.gc, quality.bin2.completeness, quality.bin2.contamination, quality.bin2.quality], [45.2, 1.5, 45, 95.75, undefined, undefined]);
assert.deepEqual((mag('Name\tCompleteness\tContamination\tGenome_Size\nb\t95.5%\t1\t2,345') as typeof quality).b.size, 2345, 'a length in bp has no decimals');
assert.throws(() => mag('Name\tCompleteness\tContamination\nbin1\t95,75\t1'), /Column Completeness holds “95,75” \(row bin1\).*dot as the decimal/);
assert.throws(() => mag('Name\tCompleteness\tContamination\nbin1\t95,123\t1'), /thousands/);
assert.throws(() => mag('Name;Completeness;Contamination\nbin1;95,123;1,234'), /column Completeness.*two ways/);
assert.throws(() => mag('Name\tCompleteness\tContamination\nbin1\thigh\t1'), /cannot be read as a number/);
assert.deepEqual(mag('genome;s1;s2\nbin1;1,25;2', 'growth.csv'), { bin1: [1.25, 2] });
assert.deepEqual(mag('genome;m1;m2;note\nbin1;0,5;True;a\nbin2;1;False;b'), { bin1: [0.5, 1], bin2: [1, 0] });
assert.throws(() => mag('genome\tm1\tm2\nbin1\t1\t1\nbin2\t0\t1\nbin3\t0,5\t1'), /Column m1 holds/);
assert.deepEqual(parseMappingStats(parseGrid('sample;total;mapped;mapping_rate\ns1;1000;955;95,5\ns2;1000;10;1%')).s1, { total: 1000, mapped: 955, rate: 0.955 });
assert.equal(parseMappingStats(parseGrid('sample\ttotal\tmapped\ns1\t2,345,678\t12,345')).s1.total, 2345678);
assert.deepEqual(parseBreadthTable(parseGrid('id;s1;s2\nA;0,9;-'), table('id\ts1\ts2\nA\t1\t2')).breadth, [[0.9, NaN]]);
assert.deepEqual(parseQuast(parseGrid('Assembly;a1\nN50;1200\nGC (%);45,5')).a1, { N50: 1200, GC: 45.5 });
assert.equal(parseViralAnnotation('contig_id;checkv_quality;completeness\nv1;Complete;55,2').records.v1.completeness, 55.2);
assert.deepEqual(parseViralAnnotation('id\thost\tconfidence\nv1\tBlautia\thigh').records.v1.hostConfidence, undefined, 'words are not a score');
assert.deepEqual(addResistomeFile(emptyResistome(), 'gene;class;s1\ntetA;tetracycline;0,5', 'args.csv', ['s1'], []).res.hits.map((h) => h.reads), [0.5]);
assert.equal(parseCctyperCrisprs('Contig\tCRISPR\tStart\tEnd\tConsensus_repeat\nc1\tc1_1\t1,200\t1,500\tACGT')[0].start, 1200);
assert.deepEqual(plain(parseTaxonomyConfidence('Feature ID;Taxon;Confidence\na;"k__Bacteria; p__A";0,98\nb;k__Bacteria;1')!), { a: 0.98, b: 1 });
const omics = parseGrid('id;s1;s2;s3\nbutyrate;12,1;4;1,234');
numberReader(omics);
assert.deepEqual(omics.rows[0], ['butyrate', '12.1', '4', '1.234'], 'one sure column settles the others');
// 12.345 beside decimal commas is 12345 in the same spreadsheet
assert.throws(() => mag('Name;Completeness;Contamination;Contig_N50;Total_Contigs\nb;95,5;1,2;12.345;1.234'), /Column Contig_N50 holds “12.345” \(row b\).*two ways/);
assert.throws(() => mag('Name;Completeness;Contamination;Contig_N50\nb;95;1;12.345'), /two ways/, 'a length has no decimals');
assert.throws(() => parseMappingStats(parseGrid('sample;total;mapped;mapping_rate\ns1;12.345;955;95,5')), /Column total holds “12.345”/);
assert.equal((mag('Name;Completeness;Contamination;GC\nb;95.123;1;0.45') as typeof quality).b.completeness, 95.123, 'no comma in the file');
assert.match(parseMetadata('id;age;dose\ns1;1,5;12.345').notes[1], /dose.*12\.345.*thousands/);

// genome × function and growth tables: columns with a word or NA are left out and listed, an empty cell is 0
const leftOut = (text: string, name = 'x.tsv') => { const f = parseMagFile(text, name); return 'leftOut' in f && [f.kind === 'functions' ? f.functions.names : f.growth.samples, f.leftOut]; };
assert.deepEqual(leftOut('genome\tm1\tm2\tm3\nb1\t0.9\t1\t1\nb2\tNA\t0\t1\nb3\t1\t1\t'), [['m2', 'm3'], ['m1 (“NA”)']]);
assert.deepEqual(leftOut('genome\tm1\tm2\tstrain\tcurated\nb1\t1\t1\t12\tTRUE\nb2\t0\t1\tK12\tpartly\nb3\t1\t0\t\tFALSE'), [['m1', 'm2'], ['strain (“K12”)', 'curated (“partly”)']]);
assert.deepEqual(mag('genome\tm1\tm2\nb1\tTRUE\t0.5\nb2\tFalse\t'), { b1: [1, 0.5], b2: [0, 0] });
assert.deepEqual(leftOut('genome\ts1\tstrain\nb1\t1.2\t12\nb2\tNA\tK12', 'growth.tsv'), [['s1'], ['strain (“K12”)']]);
// a sample is not a remark: its unreadable cell is named, and a table without any sample is refused
assert.throws(() => parseMagFile('genome\ta\tb\ng1\t1.2\tn.d.\ng2\tNA\t2', 'growth.tsv', ['a', 'b']), /Column b holds “n\.d\.”/);
assert.throws(() => parseMagFile('genome\ta\tb\ng1\t1.2\tlow\ng2\tlow\t2', 'growth.tsv'), /No sample column/);
assert.equal(leftOutNote(['a', 'b', 'c', 'd', 'e', 'f', 'g']), 'Left out, because not all their values are numbers: a, b, c, d, e and 2 more.');

// resistance gene table: only the columns of loaded samples hold abundances
const args = (text: string) => addResistomeFile(emptyResistome(), text, 'args.tsv', ['s1', 's2'], []);
const lengths = args('gene\tclass\tlength\ts1\ts2\nt\ttetracycline\t1,200\t5\tNA');
assert.deepEqual([lengths.res.hits.map((h) => [h.owner, h.reads]), lengths.notes.map((n) => /name: length\.|0, gene not found \(s2\)/.test(n))], [[['s1', 5]], [true, true]]);
assert.throws(() => args('gene\tclass\ts1\nt\ttetracycline\tmany'), /Column s1 holds “many”/);
assert.throws(() => args('gene\tclass\tx1\nt\ttetracycline\t5'), /no column has the name of a loaded sample/);

// strain pairs, prophage activity
const pairsOf = (text: string) => plain(addStrainFile(undefined, text, 'pairs.csv', ['a', 'b', 'c']).data.species);
assert.deepEqual(pairsOf('species;sample1;sample2;distance\nA;a;b;0,1\nA;a;c;1\nA;b;c;NA'), { A: [{ a: 'a', b: 'b', d: 0.1 }, { a: 'a', b: 'c', d: 1 }] });
assert.deepEqual(pairsOf('species;sample1;sample2;distance\nA;a;b;0,1\nA;a;c;1E-05'), { A: [{ a: 'a', b: 'b', d: 0.1 }, { a: 'a', b: 'c', d: 0.00001 }] }, 'write.csv2 writes 1e-05 without a comma');
const pairHead = 'species\tsample1\tsample2\tdistance\n', kept = addStrainFile(undefined, pairHead + 'A\ta\tb\t0.1', '1.tsv', ['a', 'b', 'c']).data;
assert.throws(() => addStrainFile(kept, pairHead + 'A\ta\tc\t0.001\nA\tb\tc\tclose', '2.tsv', ['a', 'b', 'c']), /holds “close”/);
assert.deepEqual(plain(kept.species), { A: [{ a: 'a', b: 'b', d: 0.1 }] }, 'a refused file adds nothing');
assert.throws(() => pairsOf('species\tsample1\tsample2\tdistance\nA\ta\tb\tclose'), /Column distance holds “close”/);
assert.deepEqual(pairsOf('genome;name1;name2;popANI;percent_compared\nA;a.bam;b.bam;0,99999;0,9\nA;a.bam;c.bam;1;0,4'), { A: [{ a: 'a', b: 'b', d: 0.99999 }] });
const prophages = (text: string) => plain(parseProphageActivity(parseGrid(text))!.records);
assert.deepEqual(prophages('prophage;host;active;prophage-host_ratio\np1|x;h;active;2,5\np2;h;dormant;NA'), { p1: { active: true, ratio: 2.5 }, p2: { active: false, ratio: undefined } });
assert.equal(parseProphageActivity(parseGrid('contig\tactive\nc\t1')), null);

// a second table on the same samples: either way round, with decimal commas, remarks and masses beside the numbers
const layer = (text: string) => { const { layer: l, leftOut: out } = layerFromGrid(parseGrid(text), 'x', ['s1', 's2', 's3', 's4', 's5']); return [l.samples, l.features, l.values, out]; };
const five = ['s1', 's2', 's3', 's4', 's5'];
assert.deepEqual(layer('id;s1;s2;s3;s4;s5\nbutyrate;12,1;4;5;6;7,5\ndeoxycholate;1,5;2,5;3,5;4,5;5'), [five, ['butyrate', 'deoxycholate'], [[12.1, 4, 5, 6, 7.5], [1.5, 2.5, 3.5, 4.5, 5]], []]);
assert.deepEqual(layer('id\tmass\tclass\ts1\ts2\ts3\tother\nlabel\t\t\tA\tB\tA\tB\nx\t88.1\tacid\t1\tNA\t3\t9\ny\t90\tacid\t1\t2\t3\t9'), [['s1', 's2', 's3'], ['y'], [[1, 2, 3]], ['label (“A”)', 'x (fewer than 3 values)']]);
assert.deepEqual(layer('id\tx\tstrain\ns1\t1\t12\ns2\t2\tK12\ns3\t3\t\nz\tbad\t'), [['s1', 's2', 's3'], ['x'], [[1, 2, 3]], ['strain (“K12”)']]);
assert.throws(() => layer('id\ts1\ts2\ts3\nx\t1,5\t2\t3'), /Row x holds “1,5” \(column s1\).*dot as the decimal/);
assert.throws(() => layer('id\tq1\ts2\ts3\nx\t1\t2\t3'), /Only 2 sample IDs/);
assert.throws(() => layer('id\ts1\ts2\ts3\nx\tlow\t2\t3'), /no feature with numbers.*x \(“low”\)/);

const ages = parseMetadata('id;age;dose\ns1;1,5;1,234\ns2;;2,345');
assert.deepEqual([plain(ages.metadata.s1), ages.notes.map((n) => /decimal points in age|dose.*kept as text/.test(n))], [{ age: '1.5', dose: '1,234' }, [true, true]]);
assert.match(parseMetadata('id\tage\ns1\t1,5').notes[0], /age.*kept as text/);

// an upload: a table that only reads the other way round can still be turned, and a bad confidence keeps the lineages
const upload = (slot: 'table' | 'taxonomy', text: string, orientation: 'auto' | 'rows' = 'auto') => readUpload(slot, new File([text], 'x.tsv'), orientation);
const withTaxonomy = 'id\ts1\ttaxonomy\nA\t1\td__Bacteria', repeated = 'sample\tBlautia\tBlautia\ns1\t1\t2';
const [a, b, c, hdf, json, conf] = await Promise.all([upload('table', withTaxonomy, 'rows'), upload('table', repeated), upload('table', repeated, 'rows'), upload('table', '\uFFFDHDF\r\n'), upload('table', '{"a":'), upload('taxonomy', 'Feature ID\tTaxon\tConfidence\na\tk__Bacteria\t0,98')]);
assert.deepEqual([a, b, c, hdf, json].map((r) => [!!r.read, !!r.mayTurn]), [[false, true], [false, true], [true, false], [false, false], [false, false]]);
assert.match(hdf.issues[0].text, /BIOM 2/);
assert.ok(conf.read?.slot === 'taxonomy' && conf.read.taxonomy.a[0] === 'Bacteria' && conf.read.confidence === null);
assert.match(conf.issues[0].text, /confidence was left out.*0,98/);

// files of another kind, and columns or rows that are not samples or taxa
assert.throws(() => table('Feature ID\tTaxon\tConfidence\na\td__B; p__C\t0.9'), /taxonomy file/);
assert.deepEqual(table('name\ttaxonomy_id\ts1\ts2\nA\t816\t10\t20').samples, ['s1', 's2']);
const bracken = table('name\ttaxonomy_id\ttaxonomy_lvl\tS1.bracken_num\tS1.bracken_frac\nA\t816\tG\t30\t0.3\nB\t817\tG\t70\t0.7');
assert.deepEqual([bracken.samples, bracken.counts, bracken.isRelative], [['S1'], [[30], [70]], false]);
const totals = table('id\ts1\ts2\tTotal\nA\t1\t2\t3\nB\t3\t4\t7\nTotal\t4\t6\t10');
assert.deepEqual([totals.samples, totals.features], [['s1', 's2'], ['A', 'B']]);
assert.deepEqual(table('id\ts1\ts2\tTotal\nA\t1\t2\t30\nB\t3\t4\t7').samples, ['s1', 's2', 'Total'], 'a column that is not the sum is a sample');

// size limits hold before memory is reserved
const axis = (n: number) => Array.from({ length: n }, (_, i) => ({ id: 'n' + i }));
const biom = JSON.stringify({ rows: axis(10001), columns: axis(10001), matrix_type: 'sparse', data: [[0, 0, 1]] });
assert.throws(() => table(biom), TableTooLargeError);
assert.throws(() => table('id\ts1\ts2\nA\t1\t2', { maxCells: 1 }), TableTooLargeError);
assert.throws(() => table('sample\tfunction\ttaxon\ttaxon_function_abun\n' + axis(10001).map(({ id }) => `s${id}\tK${id}\tt${id}\t1`).join('\n')), TableTooLargeError);

// IDs that are also names on every object
const viral = parseViralAnnotation('contig_id\tcheckv_quality\n__proto__\tLow-quality\nv1\tComplete').records;
assert.deepEqual([({} as { quality?: string }).quality, viral.v1.quality], [undefined, 'Complete']);
const strains = addStrainFile(undefined, 'species\tsample1\tsample2\tdistance\nconstructor\ta\tb\t0.1', 'pairs.tsv', ['a', 'b']);
assert.deepEqual([strains.n, strains.data.species.constructor], [1, [{ a: 'a', b: 'b', d: 0.1 }]]);

// a name that a spreadsheet would run as a formula is written as text; numbers are not touched
assert.equal(toTsv(['=1+1'], [['"=1+1"'], ['-1.5'], [-1.5]]), "'=1+1\n'\"=1+1\"\n-1.5\n-1.5");
assert.equal(toCsv(['id'], [['=1+1']]), "id\n'=1+1");
assert.match(edgeListTsv({ edges: [{ source: '=1+1', target: 'B', weight: -0.5, q: 0.01 }] }), /\n'=1\+1\tB\t-0\.5000\t/);

// and MADAME reads such names back as they were; other names with an apostrophe stay as they are
const odd = ['=1+1', '-b', '+c', '@d', '"=e"', "5'-nucleotidase", "'Candidatus' X", "'-1.5", '-1.5', "'x", "'=x"];
assert.deepEqual(table(toTsv(['id', '=s1', 's2'], odd.map((n) => [n, 1, 2]))).features, odd);
assert.deepEqual(table(toCsv(['id', '=s,1', 's2'], [['=a,b', 1, 2]])), { ...table('id\t=s,1\ts2\n=a,b\t1\t2') });
assert.deepEqual(table("id\ts1\n'-1.5\t1\n5'-x\t1").features, ["'-1.5", "5'-x"], 'names in a file from elsewhere');
const oddMeta = parseMetadata(toTsv(['id', '=g'], [['=s1', '-low']]));
assert.deepEqual([Object.keys(oddMeta.metadata), oddMeta.fields, oddMeta.metadata['=s1']['=g']], [['=s1'], ['=g'], '-low']);
assert.deepEqual(Object.keys(parseTaxonomyFile(toTsv(['taxon', 'Kingdom', 'Genus'], [['=1+1', 'Bacteria', 'X']]))), ['=1+1']);

const names = buildContext({ table: 't\t=1+1\ts2\n=HYPERLINK(1)\t10\t20\n-b\t3\t4', settings: { minDepth: 0, minPrevalence: 0 } });
const safe = toTsvTable('composition', composition(names))!;
assert.ok(["\t'=1+1", "\n'=HYPERLINK(1)", "\n'-b"].every((x) => safe.includes(x)), safe);
// sample names: the message names the repeated one, and metadata rows that match no sample are listed
assert.throws(() => table('id\ts1\ts2\ts2\nA\t1\t2\t3'), /“s2” appears more than once/);
assert.throws(() => table(JSON.stringify({ rows: axis(1), columns: [{ id: 'a' }, { id: ' ' }], matrix_type: 'dense', data: [[1, 2]] })), /A sample has no name/);
const typo = 'id\tg\nS-1\tA\nS2\tB';
assert.match(checkMetadata(typo, 'm', parseMetadata(typo), ['S1', 'S2'])[0].text, /1 of 2 .*“S1”.*without a sample in the table: “S-1”\. Samples without metadata are left out/);

// only the example with loads opens on the absolute scale
const loads = absoluteExample(exampleDataset()), start = defaultSettings(loads);
assert.deepEqual([start.normalisation, start.absolute?.loadField], ['absolute', 'cells_per_g']);
assert.deepEqual([defaultSettings({ ...loads, ref: { kind: 'upload' } }).normalisation, defaultSettings({ ...loads, ref: undefined }).absolute], ['relative', undefined]);

// names that every object has are ordinary names
for (const name of ['constructor', '__proto__', 'toString']) {
  assert.equal(parseTaxonomyFile('id\ttaxon\nx\tk__B')[name], undefined, name);
  assert.equal(parseTaxonomyFile(`id\ttaxon\n${name}\tk__B`)[name]?.[0], 'B', name);
  const md = parseMetadata(`id\tgroup\n${name}\tA`).metadata;
  assert.equal(md[name].group, 'A', name);
  assert.equal(parseMetadata('id\tgroup\nx\tA').metadata[name], undefined, name);
}
// crafted files take time in proportion to their size
const quick = (what: string, run: () => void) => { const t = performance.now(); run(); const ms = performance.now() - t; assert.ok(ms < 2000, `${what} took ${Math.round(ms)} ms`); };
quick('a quoted cell of blanks', () => parseGrid(`id\ts1\nA\t"1${' '.repeat(300_000)}x"`));
quick('a tree of open brackets', () => assert.throws(() => parseNewick('['.repeat(300_000))));
assert.equal(parseNewick('(a[x],b[y]);').tips.length, 2);
assert.deepEqual(parseGrid('id\ts1\n"A \n  b"\t1').rows[0], ['A b', '1']);
// where the separator is a semicolon, a formula may also start behind one
assert.equal(toCsv(['id'], [['x;=1+1']]), `id\n"x;'=1+1"`);
assert.equal(toCsv(['id'], [['a;b']]), 'id\n"a;b"');

// snippets to paste: a name never leaves its quotes
for (const name of [`x'; echo RUN; '`, '$(echo RUN)', '`echo RUN`', 'a"b\\c', '!!', "'"]) {
  assert.equal(execFileSync('/bin/sh', ['-c', `printf %s ${sh(name)}`]).toString(), name);
  assert.equal(execFileSync('/bin/sh', ['-c', `printf '%s|' ${curlFile('table', name)}`]).toString(), `-F|table=@"${name.replace(/[\\"]/g, '\\$&')}"|`);
  assert.equal(JSON.parse(lit(name)), name);
}
assert.ok(!sh('a\nb').includes('\n'));

// what a session or a link brings along is checked before it is stored
assert.deepEqual(cleanLists(null), []);
assert.deepEqual(cleanLists([null, 1, { id: 'a' }, { id: 'b', taxa: ['x', 5, null] }, { id: 'c', name: {}, taxa: [], source: 1, group: 'g' }]),
  [{ id: 'b', name: 'b', taxa: ['x'], source: '' }, { id: 'c', name: 'c', taxa: [], source: '', group: 'g' }]);
assert.deepEqual(cleanStyles({ f: { text: 1.5, axis: 99, points: 'x', font: 'mono', legendPos: 'left', bold: 1, grid: false, constructor: 1, other: 2 }, g: 5, h: { width: 1 } }), { f: { text: 1.5, font: 'mono', grid: false } });
assert.deepEqual(cleanColors({ f: { palette: 'vivid', custom: { '#112233': '#AABBCC', '#445566': 'url(https://example.org)', x: '#112233' } }, g: { palette: 5 }, h: null }), { f: { palette: 'vivid', custom: { '#112233': '#AABBCC' } } });
const example = exampleDataset(), openRef = (ref: unknown) => parseSession(JSON.stringify({ madame: 'session', version: 1, dataset: { ...example, ref, hostOf: example }, settings: defaultSettings(example) })).dataset;
const study = { kind: 'mgnify', accession: 'a', mgys: 'MGYS00001', studyName: 'n', tableUrl: 'u', label: 'l' };
for (const ref of [undefined, study, { kind: 'public', id: 'x' }, { kind: 'example', example: 'ibd' }]) assert.deepEqual(openRef(ref).ref, ref);
for (const ref of [null, 5, { kind: 'other' }, { kind: 'public', id: {} }, { ...study, mgys: '../x' }, { ...study, label: {} }]) assert.deepEqual(openRef(ref).ref, { kind: 'upload' });
assert.equal(openRef(undefined).hostOf, undefined);
console.log('File parsing, size limits and safe export passed');
