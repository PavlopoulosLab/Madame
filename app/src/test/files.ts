// The rule for uploads: a file of the wrong kind or with the wrong extension is refused with a message, everywhere.
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { acceptOf, checkFile, readFile, type FileKind } from '../lib/core/files';
import { HELP } from '../features/help/helpContent';

const ok = (kind: FileKind, name: string, text: string) => assert.equal(checkFile(name, text, kind), null, `${name} as ${kind}`);
const no = (kind: FileKind, name: string, text: string, why: RegExp) => assert.match(checkFile(name, text, kind)?.text ?? 'accepted', why, `${name} as ${kind}`);
const T = 'id\ts1\ts2\nA\t1\t2', J = '{"rows":[]}', N = '(a:1,b:2);', F = '>a\nACGT';

// what fits
ok('table', 'otu.tsv', T); ok('table', 'OTU.CSV', T.replace(/\t/g, ',')); ok('table', 'x.biom', J); ok('table', 'x.json', J); ok('table', 'merged.abundance.txt', '\uFEFF' + T);
ok('metadata', 'm.tab', T); ok('taxonomy', 'taxonomy.tsv', T); ok('viral', 'x.fna.bacphlip', T); ok('grid', 'report.tsv', T);
ok('tree', 'tree.nwk', N); ok('tree', 'x.treefile', N); ok('strains', 'RAxML_bestTree.s__Bifidobacterium_longum.StrainPhlAn4.tre', N); ok('strains', 'genomeWide_compare.tsv', T);
ok('bgc', 'genome1.json', J); ok('bgc', 'clusters.tsv', T); ok('fasta', 'dna-sequences.fasta', F); ok('crispr', 'crisprs_all.tab', T); ok('crispr', 'spacers.fa', F); ok('crispr', 'minced.txt', "Sequence 'c1' (100 bp)\n\nCRISPR 1");
ok('session', 'study.madame.json', '{"madame":"session"'); ok('recipe', 'recipe.json', J); ok('metadata', 'm.csv', 'Probe,Größe\ns1,\uFFFD');

// the wrong extension, whatever is inside
for (const kind of ['table', 'metadata', 'taxonomy', 'viral', 'grid', 'resistome', 'strains', 'crispr', 'bgc'] as const) no(kind, 'table.docx', T, /end in \.docx are not accepted here.*must end in/);
no('table', 'table', T, /no extension.*\.tsv/); no('metadata', 'x.json', J, /\.json are not accepted/); no('session', 'x.tsv', T, /\.tsv are not accepted/); no('fasta', 'x.tsv', F, /not accepted/); no('tree', 'x.csv', N, /not accepted/);
// a known kind of file gets the way out
no('table', 'x.xlsx', '', /Spreadsheets/); no('table', 'x.qza', 'PK\u0003\u0004', /qiime tools export/); no('grid', 'x.tsv.gz', '', /Decompress/); no('metadata', 'x.rds', '', /write\.table/); no('table', 'reads.fastq', '@r\nACGT\n+', /raw reads/);
// the right extension, but something else inside
no('table', 'x.tsv', 'PK\u0003\u0004..', /ZIP archive/); no('metadata', 'x.csv', '%PDF-1.7', /PDF/); no('table', 'x.tsv', '<!doctype html><html>', /web page/); no('grid', 'x.tsv', '<html lang="en">', /web page/);
no('table', 'x.biom', '\uFFFDHDF\r\n', /BIOM 2/); no('table', 'x.biom', T, /does not hold JSON.*\.tsv/); no('session', 'x.json', T, /does not hold JSON/); no('metadata', 'x.tsv', J, /This is a JSON file/);
no('table', 'x.tsv', F, /FASTA/); no('tree', 'x.nwk', T, /text table, but a tree/); no('metadata', 'x.tsv', N, /a tree \(Newick\), but/); no('fasta', 'x.fa', T, /text table, but sequences/);
no('table', 'x.tsv', '\uFFFD\uFFFDi\u0000d\u0000\t\u0000', /UTF-16/); no('grid', 'x.txt', '\uFFFD\u0001\uFFFD\u0002\uFFFD', /does not hold text/); no('taxonomy', 'x.tsv', ' \n', /empty/);
no('table', 'x.json', '{"madame":"session","version":1}', /Open session/);

// a rooted tree starts with a comment; a table in an old code page is told so
ok('tree', 'rooted.nwk', '[&R] ((A:1,B:1):0.5,C:2);'); ok('tree', 'x.nwk', '[100][&U](a,b);'); no('tree', 'x.nwk', '["a","b"]', /JSON/);
no('metadata', 'm.csv', 'sample;\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD\nS1;\uFFFD\uFFFD\uFFFD\uFFFD', /not saved as UTF-8/);

assert.equal(await readFile(new File([T], 'a.tsv'), 'table'), T);
await assert.rejects(readFile(new File([T], 'a.pdf'), 'table'), /\.pdf are not accepted/);

// every example of the Help page passes the check of a place that takes it
for (const { example } of HELP) if (example) assert.ok((['table', 'metadata', 'taxonomy', 'tree', 'fasta', 'grid', 'crispr'] as const).some((k) => !checkFile(example.name, example.content, k)), example.name);

// no page has an input of its own, or reads a file past the check
const sources = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !f.startsWith('test'));
for (const f of sources) {
  const code = readFileSync('src/' + f, 'utf8');
  if (!f.endsWith('ui/FileInput.tsx')) assert.ok(!/type=["'{]+file/.test(code), `${f}: use FileInput or FileButton for files`);
  if (!f.endsWith('core/files.ts')) assert.ok(!/\b(f|file)\.(text|arrayBuffer|stream)\(/.test(code) && !/FileReader/.test(code), `${f}: read files with readFile()`);
}
assert.ok(acceptOf('tree').includes('.treefile'));
