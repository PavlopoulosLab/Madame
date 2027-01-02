// Every example file of the tooltips and of Help is read by the parser of its place, and gives what its text promises.
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { formatsOf, PLACES, SEQ, type Place } from '../features/help/fileFormats';
import { HELP } from '../features/help/helpContent';
import { parseBgcFile } from '../lib/core/bgc';
import { isQuast, parseBreadthTable, parseMappingStats, parseQuast } from '../lib/core/coverage';
import { addCrisprFile } from '../lib/core/crispr';
import { checkFile } from '../lib/core/files';
import { applyMags, parseMagFile } from '../lib/core/mags';
import { matchAsvs, parseFasta } from '../lib/core/marker';
import { parseNewick } from '../lib/core/newick';
import { parseAnyAbundance, parseGrid, parseMetadata, parseTaxonomyConfidence, parseTaxonomyFile } from '../lib/core/parse';
import { addResistomeFile, emptyResistome, isMobile, tidyClass } from '../lib/core/resistome';
import { addStrainFile } from '../lib/core/strains';
import type { Dataset } from '../lib/core/types';
import { parseViralAnnotation } from '../lib/core/virome';
import { layerFromGrid } from '../lib/methods/integration';

const S = ['S1', 'S2', 'S3'];
const text = (p: Place, tool: string) => { const f = PLACES[p].formats.find((x) => x.tool === tool); assert.ok(f, `${p}: ${tool}`); return f; };
const each = (p: Place, read: (t: string, file: string, tool: string) => void) => PLACES[p].formats.forEach((f) => { try { read(f.text, f.file, f.tool); } catch (e) { throw new Error(`${p}, ${f.tool}: ${(e as Error).message}`); } });

// the name and the first bytes fit the place
for (const [p, { formats, kind, topic }] of Object.entries(PLACES)) {
  for (const f of formats) if (f.text) assert.equal(checkFile(f.file, f.text, kind), null, `${p}, ${f.tool}`);
  assert.equal(new Set(formats.map((f) => f.tool)).size, formats.length, p);
  if (topic) assert.ok(HELP.some((t) => t.id === topic) || PLACES[p as Place].feature, `${p}: no Help topic ${topic}`);
}
const table = (tool: string) => parseAnyAbundance(text('table', tool).text, text('table', tool).file);

// abundance tables
each('table', (t, file) => { const d = parseAnyAbundance(t, file); assert.ok(d.features.length && d.samples.length >= 2, 'nothing was read'); });
assert.deepEqual(table('Any table').samples, S);
assert.equal(table('Any table').taxonomy.ASV1[5], 'Blautia');
assert.equal(table('DADA2').samplesInRows, true); assert.deepEqual(table('DADA2').samples, S);
assert.deepEqual([table('MetaPhlAn').features.length, table('MetaPhlAn').isRelative], [2, true]);
assert.deepEqual([table('Bracken').samples, table('Bracken').counts], [['S1', 'S2'], [[1203, 88], [15, 930]]]);
assert.deepEqual(table('CoverM').coverage?.breadth, [[0.92, 0.31], [0.44, 0.97]]);
assert.equal(table('HUMAnN').kind, 'functions'); assert.deepEqual(table('HUMAnN').samples, S); assert.equal(table('PICRUSt2').taxonomy['ko:K00001'][0], 'KEGG ortholog');

each('meta', (t) => { const m = parseMetadata(t); assert.deepEqual(Object.keys(m.metadata), S); assert.ok(m.fields.includes('group')); });
each('taxonomy', (t) => assert.equal(parseTaxonomyFile(t).ASV2[5], 'Bacteroides'));
each('confidence', (t) => assert.equal(parseTaxonomyConfidence(t)?.ASV1, 0.98));
each('tree', (t) => assert.equal(parseNewick(t).tips.length, 3));
each('fasta', (t) => assert.deepEqual(parseFasta(t), { ASV1: SEQ[0], ASV2: SEQ[1] }));
each('viral', (t, file, tool) => { const v = parseViralAnnotation(t, file); assert.equal(v.tool, tool); assert.deepEqual(Object.keys(v.records), ['vOTU_1', 'vOTU_2']); });
const viral = (tool: string) => parseViralAnnotation(text('viral', tool).text, text('viral', tool).file).records.vOTU_1;
assert.equal(viral('geNomad').taxonomy?.[4 - 1], 'Caudoviricetes'); assert.equal(viral('CheckV').completeness, 96.4); assert.equal(viral('iPHoP').host?.[5], 'Bacteroides'); assert.equal(viral('BACPHLIP').lifestyle, 'temperate');

// genomes: the same three in every file
const genomes = { name: 'g', source: '', samples: S, features: ['bin.1', 'bin.2', 'bin.3'], counts: [[1, 2, 3], [4, 5, 6], [7, 8, 9]], taxonomy: {}, metadata: {}, metaFields: [], isRelative: false, notes: [] } as unknown as Dataset;
const KINDS: Record<string, string> = { CheckM2: 'quality', 'GTDB-Tk': 'taxonomy', dRep: 'clusters', DRAM: 'functions', CoPTR: 'growth' };
const mags = PLACES.mags.formats.map((f) => { const m = parseMagFile(f.text, f.file, S); assert.equal(m.kind, KINDS[f.tool], f.tool); return m; });
const g = applyMags(genomes, mags);
assert.equal(g.matched, 3);
assert.deepEqual(['bin.1', 'bin.2', 'bin.3'].map((b) => g.ds.mags![b].quality), ['high', 'medium', 'low']);
assert.equal(g.ds.mags!['bin.3'].novelty, 'novel species'); assert.equal(g.ds.mags!['bin.1'].novelty, 'known species');
assert.equal(g.ds.magFunctions!.names.length, 4); assert.deepEqual(g.ds.growth!.values['bin.1'], [0.81, 0.42, 0.77]);

each('mapping', (t, _, tool) => {
  const grid = parseGrid(t);
  assert.equal(isQuast(grid), tool === 'QUAST');
  if (tool === 'QUAST') assert.deepEqual([parseQuast(grid).S2.N50, parseQuast(grid).S2.contigs], [6032, 25110]);
  else if (tool === 'Coverage') assert.deepEqual(parseBreadthTable(grid, genomes).breadth?.[1], [0.44, 0.97, 0.95]);
  else assert.ok(Math.abs(parseMappingStats(grid).S2.rate! - 0.5) < 0.001);
});

let res = emptyResistome();
each('resistome', (t, file, tool) => { const r = addResistomeFile(res, t, file, S, []); res = r.res; assert.ok(r.n > 0); assert.ok(tool === 'geNomad' || res.hits.filter((h) => h.source === file).every((h) => h.ownerKind === 'sample' && S.includes(h.owner))); });
assert.deepEqual([...new Set(res.hits.map((h) => h.tool))].sort(), ['AMRFinderPlus', 'ARG table', 'RGI', 'RGI bwt']);
const onPlasmid = res.hits.filter((h) => isMobile(h, new Set(res.plasmids)));
assert.deepEqual(onPlasmid.map((h) => [h.tool, h.gene]), [['RGI', 'ErmB'], ['AMRFinderPlus', 'erm(B)']]);
assert.ok(!isMobile({ ...onPlasmid[0], owner: 'S2' }, new Set(res.plasmids)), 'the contig of the same name in another sample is another contig');
assert.ok(res.hits.filter((h) => h.tool === 'RGI bwt').every((h) => h.coverage! > 80), 'coverage of RGI bwt');
assert.equal(onPlasmid[1].drugClass, 'macrolide-lincosamide-streptogramin'); assert.equal(onPlasmid[1].mechanism, 'unknown');
assert.equal(tidyClass('penam; cephalosporin; macrolide antibiotic'), 'multidrug');

each('strains', (t, file, tool) => { const s = addStrainFile(undefined, t, file, S); assert.ok(s.n > 0); assert.equal(s.data.measure, tool === 'inStrain' ? 'ani' : 'distance'); assert.ok(Object.values(s.data.species).every((p) => p.length)); });
assert.deepEqual(Object.keys(addStrainFile(undefined, text('strains', 'StrainPhlAn').text, text('strains', 'StrainPhlAn').file, S).data.species), ['SGB17248']);
each('omics', (t) => { const l = layerFromGrid(parseGrid(t), 'x', S).layer; assert.deepEqual(l.samples, S); assert.ok(l.features.length >= 1); });
let crispr: Parameters<typeof addCrisprFile>[0] = { arrays: [], cas: [], hostLineage: {}, sources: [] };
each('crispr', (t, file) => { const r = addCrisprFile(crispr, t, file, S); crispr = r.data; assert.ok(r.n > 0, r.kind); });
each('bgc', (t, file) => { const b = parseBgcFile(t, file); assert.equal(b[0].genome, 'bin.1'); assert.equal(b[0].cls, 'NRPS'); });
each('rna', (t, file) => assert.deepEqual(parseAnyAbundance(t, file).samples, S));
// the other ASV table shares sequences with the DADA2 example of the Load page
const shared = matchAsvs(table('DADA2'), parseAnyAbundance(text('asvs', 'DADA2').text, 'x.tsv'));
assert.equal(shared.shared, 2);
each('asvs', (t, file) => assert.ok(parseAnyAbundance(t, file).features.every((f) => /^[0-9a-f]{32}$/.test(f))));
{ const r = JSON.parse(text('recipe', 'Recipe').text); assert.deepEqual(Object.keys(r), ['rank', 'minDepth', 'minPrevalence', 'minRelAbundance', 'alpha']); }

// Help shows them, each once, and nothing of a postponed feature
assert.ok(formatsOf('format-mags').length === 5 && formatsOf('format-taxonomy').length === 2); assert.equal(formatsOf('format-crispr').length, 0);

// forms of these files that other versions or options of the tools write
{
  const q = (head: string, row: string) => { const m = parseMagFile(`${head}\n${row}\n`.replace(/ \| /g, '\t'), 'quality_report.tsv', S); assert.equal(m.kind, 'quality'); return m.kind === 'quality' ? [m.tool, m.records['bin.1'].completeness] : []; };
  assert.deepEqual(q('Name | Completeness_General | Contamination | Genome_Size', 'bin.1 | 91.5 | 1.2 | 4512300'), ['CheckM2', 91.5]);
  assert.deepEqual(q('Name | Completeness_Specific | Contamination | Genome_Size', 'bin.1 | 97.3 | 1.2 | 4512300'), ['CheckM2', 97.3]);
  assert.deepEqual(q('Name | Completeness_General | Contamination | Completeness_Specific | Completeness_Model_Used', 'bin.1 | 91.5 | 1.2 | 97.3 | Neural Network (Specific Model)'), ['CheckM2', 97.3]);
  assert.deepEqual(q('Name | Completeness_General | Contamination | Completeness_Specific | Completeness_Model_Used', 'bin.1 | 91.5 | 1.2 | 97.3 | Gradient Boost (General Model)'), ['CheckM2', 91.5]);
  const t = parseMagFile('user_genome\tclassification\nbin.1\tUnclassified Bacteria\nbin.2\tUnclassified\n', 'gtdbtk.bac120.summary.tsv', S);
  assert.ok(t.kind === 'taxonomy'); assert.deepEqual(t.kind === 'taxonomy' && [t.records['bin.1'].novelty, t.records['bin.1'].lineage?.[0], t.records['bin.2'].novelty], ['unclassified', 'Bacteria', 'unclassified']);
  const quast = parseQuast(parseGrid('Assembly\t# contigs (>= 0 bp)\t# contigs\tN50\nS1\t30000\t18240\t9120\n')); // transposed_report.tsv
  assert.deepEqual([quast.S1.contigs, quast.S1.contigs_all, quast.S1.N50], [18240, 30000, 9120]);
  const p = parseViralAnnotation('Accession\tLength\tTYPE\tPhaTYPScore\nvOTU_1\t41230\ttemperate\t0.98\nvOTU_2\t5386\tvirulent\t0.91\nvOTU_3\t900\t-\t0.0\n', 'phatyp_prediction.tsv');
  assert.deepEqual([p.tool, p.records.vOTU_1.lifestyle, p.records.vOTU_1.lifestyleScore, p.records.vOTU_2.lifestyle, p.records.vOTU_3?.lifestyle], ['PhaTYP', 'temperate', 0.98, 'virulent', undefined]);
}

// no file button and no drop box without its example
for (const f of readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.tsx') && !x.startsWith('test'))) {
  const code = readFileSync('src/' + f, 'utf8');
  for (const tag of code.match(/<(FileButton|AddFiles|FilesCard)\b[^]*?onFiles=/g) ?? []) assert.match(tag, /hint=\{<FormatPreview|place="/, `${f}: ${tag.slice(0, 80)}`);
  if (/<FileInput\b/.test(code) && !/ui\/FileInput|app\//.test(f)) assert.match(code, /<(FormatPreview|RequiredFormat)\b/, `${f}: show what the file looks like`);
}
console.log('formats: every example file is read by its page');
