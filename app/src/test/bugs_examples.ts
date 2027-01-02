// The reader of R's data files (lib/io/rdata.ts) and the published studies that are read from their official sources
// (lib/io/publicExamples.ts). The small .rda files below were written by R 4 with made-up values.
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { allowed } from '../lib/io/download';
import { fileUrl, loadPublicExample, PUBLIC_EXAMPLES } from '../lib/io/publicExamples';
import { applyAbsolute } from '../lib/core/absolute';
import { defaultSettings } from '../lib/core/defaults';
import { processDataset } from '../lib/core/process';
import { asText, crc32, element, matrix, NA_INT, readRda, rowNames, slot, unpackR, unxz, type RVector } from '../lib/io/rdata';
import { sourceById } from '../lib/io/sources';
import { measureOf, type Dataset } from '../lib/core/types';
import { sourceFile } from './examples';

const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, 'base64'));
// save(m, df, ps, pl, e, version = 2, compress = "xz"): a matrix, a data frame, a phyloseq object, a pairlist and a list
const XZ = bytes('/Td6WFoAAAFpIt42AgAhARwAAAAQz1jM4AfWAjtdACkRB1RXIuRuUsqfktklIP4IcDzBJ2UZp+5zyeybtkpL1JGhWPdJTOEYJ+Kmt4xwYLvr7MEbCfGz+XXLszQRNnlP6aF083zrF8eg+wIQeogbhZcIwMJoQloIyI6L6zbWrxfJWXoRWVxdqQiya4fiq6o0xE4Qi07gRM8LWuOrYvNf/UKYnLgfYNygrNK+Pat1wgO0WuELbc/ZpuEvVvRGOFAdnWHtB+EU3PdSDMrpniPI0f4XrpLh835SYQOJuJFxKYMJ0eb5qeeORcKYd6AlX5CJi/zlfW9v+SwrUW4kvlbfNfhNchsePtuTHnN6px05kewqNEfuD5STlkNIMi7GmBlqkLGIe+w9JHP/R/BBhCTOp5q7doJkY7K03s/t9Ss0ONT/DRLqu6ugCLRl8L3feCRmLBo0ZA6zEakBHi58IdhJqrMc8HxCtz3v0adqrKDfdsz4WaFerv8m8ObE9JwwYoGUrPJdhPIeKltQBWyTdAr2YvqcQXE+HXJspY4JBr1INJxzV0CGGyA3ooAuTWFVpwOgm9j21pIwNVr9dPV5d73e9ypMRtrTxzzJ9+lDVWha2CvnwN9Rlj7Hw3ay5rN3lziskR0pA7PhGCkXe0HIwg7tuxHq18RUHbtbaIxDPNOjOP3cLmyj1i3QRbUVi4utKkQpg/ua8USgYjO+wN1dpFW8Ki+sekYi5oo8WFnrmJxNh2eHVl+knIvEJbVcVLgbWP4e5fgqfCfh+NgofLzkS0O3e+x68Fme4d2tQwAAAACaF2kAAdME1w8AAIHaoBI+MA2LAgAAAAABWVo=');
// save(compact, txt, real, w, version = 3, compress = "bzip2"): 1:12, as.character(5:7), as.numeric(3:6), sort(c(3L, 1L, 2L)), all in short forms
const BZ2 = bytes('QlpoOTFBWSZTWQ5TAVoAAOb/gf/3xAAAQggA7CAaQL+n/MAAAUABsADLYGSammp6Q1MTAINkjbU0aNHpqDTVQ8kz1TaJppoZAaGmjQB6mEiqaaBkADEwgAAANz56I6GOUuzPoYQ1SBSt0QGyFiCQm8rP1yAvx69pysIKElWIHFyYUOJC9/otWcqYIVARA0gAgYE2wJIRA0FdAwjaUqBghMbGgJmCAqFUqCAiFTCQFRBZM8hwRK5rMnOmFnHdCO0d2GsVXbIfVtxczDEaMaj+vdFHXigYGJiVwLjboxPpa5lrXyQZcyV9MHwIkAgkgCCdiAQ9i7kinChIBymArQA=');
// save(f): a function, and save(m, compress = FALSE)
const CODE = bytes('H4sIAAAAAAAAAwtyiTDmiuBiYGBgZmBhY2JgZgUyGThCg3Udg509PRkYWJiAfEYGFgZOEJ0GFGAGMv6iS1QAid9A/I+Bgek/iAYAXKm9VVkAAAA='), PLAIN = bytes('UkRYMwpYCgAAAAMABAYCAAMFAAAAAAhVUy1BU0NJSQAABAIAAAABAAQACQAAAAFtAAACDgAAAAgAAAAAAAAAAEAIAAAAAAAAQCgAAAAAAABAHAAAAAAAAD/wAAAAAAAAAAAAAAAAAAB/8AAAAAAHokAEAAAAAAAAAAAEAgAAAAEABAAJAAAAA2RpbQAAAA0AAAACAAAABAAAAAIAAAQCAAAAAQAEAAkAAAAIZGltbmFtZXMAAAATAAAAAgAAABAAAAAEAAQACQAAAAJ0MQAEAAkAAAACdDIABAAJAAAAAnQzAAQACQAAAAJ0NAAAABAAAAACAAQACQAAAAFBAAQACQAAAAFCAAAA/gAAAP4=');

{
  const { m, df, ps, pl, e } = readRda(unpackR(XZ)), t = matrix(m);
  assert.deepEqual([t.rows, t.columns, t.at(1, 0), t.at(0, 1), t.at(3, 1)], [['t1', 't2', 't3', 't4'], ['A', 'B'], 3, 1, 2.5]);
  assert.ok(Number.isNaN(t.at(2, 1)));
  assert.deepEqual(['g', 'n', 'i', 's', 'l'].map((k) => asText(element(df, k))), [['x', '', 'y'], ['1.5', '', '100000'], ['1', '', '3'], ['é', 'b', ''], ['1', '', '0']]);
  assert.deepEqual(rowNames(df), ['r1', 'r2', 'r3']);
  assert.equal((element(df, 'i') as RVector).values[1], NA_INT);
  assert.deepEqual([...Array(8).keys()].map((i) => matrix(slot(ps, 'otu_table')).at(i % 4, i >> 2)).filter((v) => !Number.isNaN(v)), [0, 3, 12, 7, 1, 0, 2.5]);
  assert.deepEqual([asText(element(slot(ps, 'sam_data'), 'site')), slot(ps, 'refseq'), asText(element(slot(ps, 'phy_tree'), 'tip.label'))], [['gut', 'skin'], null, ['t1', 't2', 't3', 't4']]);
  assert.deepEqual([asText(element(pl, 'a')), asText(element(pl, 'b')), (e as { list: unknown[] }).list[0]], [['1'], ['z'], null]);
  for (const wrong of [() => element(df, 'nothing'), () => slot(ps, 'nothing'), () => slot(df, 'g'), () => matrix(df), () => asText(df)]) assert.throws(wrong, /The R object/);

  const short = readRda(unpackR(BZ2)), of = (k: string) => Array.from((short[k] as RVector).values as ArrayLike<unknown>);
  assert.deepEqual([of('compact'), of('txt'), of('real'), of('w')], [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], ['5', '6', '7'], [3, 4, 5, 6], [1, 2, 3]]);
  assert.deepEqual(matrix(readRda(unpackR(PLAIN)).m).rows, t.rows);
  assert.throws(() => readRda(unpackR(CODE)), /type 3 are not read/, 'code is refused');

  // a file that was cut off or changed on the way is never read as data
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  for (const file of [XZ, BZ2, CODE]) for (let n = 8; n < file.length; n += 3) assert.throws(() => readRda(unpackR(file.subarray(0, n))), /damaged|not an .rda file/);
  for (let i = 0; i < XZ.length; i++) { const wrong = XZ.slice(); wrong[i] ^= 1 << (i % 8); assert.throws(() => unxz(wrong), /damaged|not supported|larger than expected/, `byte ${i}`); }
  for (let i = 10; i < CODE.length; i++) { const wrong = CODE.slice(); wrong[i] ^= 1 << (i % 8); let out; try { out = unpackR(wrong); } catch (x) { assert.match((x as Error).message, /gzip file is damaged/); continue; } assert.deepEqual(out, unpackR(CODE), `byte ${i}`); } // only unused bits may differ
  const open = unpackR(XZ);
  for (let n = 8; n < open.length; n += 7) assert.throws(() => readRda(open.subarray(0, n)), /damaged/);
}

// every study stays the same: names, order, values, lineages, metadata, notes, tree, second table. The first seven are those that were part
// of MADAME before they were read from their source
const SAME: Record<string, string> = {
  globalpatterns: '498d0646d21f01dcb8091edefdaced0903d65801fa110c1c3178b49c2dc54048',
  smokers: '15648a0b4ade1e30800b1ba852863f839eac76dd329d70575737a3a02166bf0d',
  dietswap: '8d941e47684d0b62122dd1dab0c5fb3fe4d9f75013c3fb837c2a1e04117b4bbd',
  crc_zeller: '6e36dfef6cfa6d8d688922c0686d681ceb4ba773b72fa2bdca4c136b219ab309',
  crc_multistudy: 'ad5a1bcdad389610b871da7e4373aae659bb706a3bc617db56ca986fa8a83da0',
  hmp2_ibd: 'f40677a4800e93507e864c8ddeb7a974a8542ae9826a3d822f94ec740fb5d45f',
  twins: '1ca84c8b50723e008c780b5c7158cd99262406b6073b4f91f21887da578f6efa',
  hintikka_xo: '07381fb35db6dc808744d08443561fda0420ed7d656ca26c1add2e13bc43d272',
  tito2024_qmp: 'cbe657d527724ad0bc0eba8c727038bbc2ffa7f24021acd9d9b317657de66f46',
};
let change = (_url: string, b: Uint8Array): Response => new Response(b as BodyInit);
const asked: string[] = [];
globalThis.fetch = (async (url: string) => { asked.push(url); const b = sourceFile(url); return b ? change(url, b) : new Response('', { status: 404 }); }) as typeof fetch;
const content = (d: Dataset) => createHash('sha256').update(JSON.stringify([d.name, d.samples, d.features, d.counts, d.features.map((f) => d.taxonomy[f]), d.samples.map((s) => Object.entries(d.metadata[s])), d.metaFields, d.isRelative, d.measure ?? '', d.notes, d.newick ?? '', ...(d.omics ?? [])])).digest('hex');
const opened = new Map<string, Dataset>();
for (const e of PUBLIC_EXAMPLES) {
  const told: (number | undefined)[] = [], d = await loadPublicExample(e.id, (_text, done) => told.push(done)), p = d.provenance!;
  opened.set(e.id, d);
  assert.equal(content(d), SAME[e.id], e.id);
  assert.deepEqual([d.ref, d.source, p.source, p.publications?.length], [{ kind: 'public', id: e.id }, 'example-public', e.id, e.refs.length]);
  assert.ok(p.sha256 && sourceById(e.id)?.kind === 'example' && p.terms?.url && p.publications!.every((x) => x.doi && x.text));
  if (!e.from) { assert.equal(e.id, 'dietswap'); continue; }
  assert.match(e.from.commit, /^[0-9a-f]{40}$/);
  for (const f of e.from.files) { const url = fileUrl(e.from, f.path); assert.ok(allowed(url) && p.urls.includes(url) && asked.includes(url), url); assert.equal(p.files![f.path.split('/').pop()!], f.sha256); }
  assert.ok(told.at(-1) === 1 && told[0] === 0);
}
assert.deepEqual(asked.filter((u) => u.startsWith('./examples/')), ['./examples/dietswap.json'], 'no other study is part of MADAME');

// the two studies of the mia package: numbers worked out in R from the same files
const total = (v: number[]) => v.reduce((a, b) => a + b, 0), column = (d: Dataset, s: string) => total(d.counts.map((r) => r[d.samples.indexOf(s)]));
const sizes = (d: Dataset, f: string) => Object.fromEntries([...new Set(d.samples.map((s) => d.metadata[s][f]))].sort().map((v) => [v, d.samples.filter((s) => d.metadata[s][f] === v).length]));
const ranked = (d: Dataset, r: number) => d.features.filter((f) => d.taxonomy[f][r]).length;
{
  const d = opened.get('hintikka_xo')!, genus = (g: string) => total(d.features.flatMap((f, i) => (d.taxonomy[f][5] === g ? d.counts[i] : []))), st = defaultSettings(d), nmr = d.omics![0];
  assert.deepEqual([d.features.length, d.samples.length, total(d.counts.flat()), column(d, 'C1'), column(d, 'C40'), genus('Lactobacillus'), genus('Akkermansia')], [2594, 40, 2434597, 60559, 48454, 8291, 96341]);
  assert.ok(d.counts.every((r) => r.every(Number.isInteger) && r.filter((v) => v > 0).length >= 4) && !d.isRelative && measureOf(d) === 'counts');
  assert.deepEqual([sizes(d, 'fat'), sizes(d, 'xos'), sizes(d, 'diet')], [{ '10% fat (low)': 20, '60% fat (high)': 20 }, { 'no XOS': 20, XOS: 20 }, { 'High-fat': 10, 'High-fat + XOS': 10, 'Low-fat': 10, 'Low-fat + XOS': 10 }]);
  for (const s of d.samples) { const m = d.metadata[s]; assert.equal(m.diet, `${m.fat.includes('high') ? 'High' : 'Low'}-fat${m.xos === 'XOS' ? ' + XOS' : ''}`); }
  assert.deepEqual([d.metaFields, st.groupField, st.groupA, st.groupB, st.normalisation], [['fat', 'xos', 'diet'], 'fat', '10% fat (low)', '60% fat (high)', 'relative']);
  assert.deepEqual([d.omics!.length, nmr.features.length, nmr.samples, nmr.values[nmr.features.indexOf('Butyrate')][0], nmr.values[nmr.features.indexOf('Acetate')][39]], [1, 38, d.samples, 0.9441, 17.4534]);
  assert.equal(nmr.values.flat().filter(Number.isNaN).length, 27, 'missing values stay missing');
  assert.deepEqual([0, 1, 4, 5, 6].map((r) => ranked(d, r)), [2591, 2591, 2525, 1960, 52], 'every phylum of the file is one of bacteria');
  assert.ok(d.features.every((f) => d.taxonomy[f].every((v) => !/D_\d|uncultured|unidentified|metagenome|ambiguous|\bbacterium\b|sp\./i.test(v))));
  assert.ok(d.features.every((f) => !d.taxonomy[f][6] || d.taxonomy[f][5].split('-').includes(d.taxonomy[f][6].split(' ')[0])), 'a species belongs to its genus');
}
{
  const d = opened.get('tito2024_qmp')!, st = defaultSettings(d), first = d.counts[d.features.indexOf('Faecalibacterium_prausnitzii')][0], load = (s: string) => Number(d.metadata[s].cells_per_g);
  assert.deepEqual([d.features.length, d.samples.length, measureOf(d), d.isRelative, sizes(d, 'diagnosis')], [595, 589, 'absolute', true, { CRC: 47, Control: 205, Polyps: 337 }]);
  assert.deepEqual([first, load('LCPM10457'), load('LCPM10463')], [13031980319.8032, 8333333333, 271e9]);
  assert.ok(d.samples.every((s) => Math.abs(column(d, s) - load(s)) < 0.01), 'the load is the sum of the table');
  assert.deepEqual(d.metaFields, ['diagnosis', 'cells_per_g'], 'the reason for the colonoscopy is left out');
  assert.deepEqual([st.groupField, st.groupA, st.groupB, st.normalisation, st.absolute], ['diagnosis', 'Control', 'CRC', 'absolute', { method: 'load', loadField: 'cells_per_g', unit: 'cells/g' }]);
  // the amounts of the page are those of the file again: share of the sample × load
  const made = processDataset(applyAbsolute(d, st.absolute), { ...st, rank: 'Species', minPrevalence: 0 }), at = made.taxa.indexOf('Faecalibacterium prausnitzii');
  assert.ok(Math.abs(made.norm[at][0] / first - 1) < 1e-9);
  const without = d.features.filter((f) => !d.taxonomy[f][1]);
  assert.deepEqual([d.features.length - without.length, without.length, Math.round((100 * total(without.flatMap((f) => d.counts[d.features.indexOf(f)]))) / total(d.counts.flat()))], [398, 197, 24]);
  assert.ok(d.notes.some((n) => n.includes('398 names. The other 197 (24% of the cells)')));
  for (const [name, ranks] of Object.entries({
    'Blautia_obeum': ['Bacteria', 'Bacillota', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', 'Blautia', 'Blautia obeum'], 'Prevotella_9_copri': ['Bacteria', 'Bacteroidota', 'Bacteroidia', 'Bacteroidales', 'Prevotellaceae', 'Prevotella 9', 'Prevotella copri'],
    '[Ruminococcus] torques group_lactaris': ['Bacteria', 'Bacillota', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', '[Ruminococcus] torques group', '[Ruminococcus] lactaris'],
    // brackets say that the genus is not meant, so nothing is taken from Eubacterium; a family in the name is used
    '[Eubacterium] hallii group_hallii': ['', '', '', '', '', '[Eubacterium] hallii group', '[Eubacterium] hallii'], 'Prevotellaceae UCG-001_unclassified': ['Bacteria', 'Bacteroidota', 'Bacteroidia', 'Bacteroidales', 'Prevotellaceae', 'Prevotellaceae UCG-001', ''],
    'uc_o_Clostridia UCG-014_unclassified': ['Bacteria', 'Bacillota', 'Clostridia', 'Clostridia UCG-014', '', '', ''], 'uc_f_Ruminococcaceae_unclassified': ['Bacteria', 'Bacillota', 'Clostridia', 'Eubacteriales', 'Oscillospiraceae', '', ''],
    'Escherichia-Shigella_coli': ['Bacteria', 'Pseudomonadota', 'Gammaproteobacteria', 'Enterobacterales', 'Enterobacteriaceae', 'Escherichia-Shigella', 'Escherichia coli'], 'Escherichia-Shigella_sonnei': ['Bacteria', 'Pseudomonadota', 'Gammaproteobacteria', 'Enterobacterales', 'Enterobacteriaceae', 'Escherichia-Shigella', 'Shigella sonnei'],
    'uc_f_Lachnospiraceae_unclassified': ['Bacteria', 'Bacillota', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', '', ''], 'uc_o_Rhodospirillales_unclassified': ['Bacteria', 'Pseudomonadota', 'Alphaproteobacteria', 'Rhodospirillales', '', '', ''], 'uc_o_Gastranaerophilales_unclassified': ['', '', '', 'Gastranaerophilales', '', '', ''],
    'Agathobacter_unclassified': ['', '', '', '', '', 'Agathobacter', ''], 'Lachnospiraceae NK4A136 group_bacterium': ['Bacteria', 'Bacillota', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', 'Lachnospiraceae NK4A136 group', ''],
  })) assert.deepEqual(d.taxonomy[name], ranks, name);
  // one family never stands in two places of a tree
  const above = new Map<string, string>();
  for (const f of d.features) d.taxonomy[f].slice(0, 6).forEach((v, r, all) => { if (v) assert.equal(above.get(`${r}|${v}`) ?? all.slice(0, r).join('|'), all.slice(0, r).join('|'), v); if (v) above.set(`${r}|${v}`, all.slice(0, r).join('|')); });
}

// what the user reads when something is wrong
await assert.rejects(loadPublicExample('americangut'), /birth dates and postal codes[\s\S]*10317[\s\S]*MGYS00000596/);
await assert.rejects(loadPublicExample('hiv_msm'), /HIV status and the sexual practice/);
for (const id of ['nothing', 'constructor', '../x']) await assert.rejects(loadPublicExample(id), /no featured study named/);
change = (_url, b) => { b[b.length >> 1] ^= 1; return new Response(b as BodyInit); };
await assert.rejects(loadPublicExample('twins'), /(Twins\.csv|TwinStudy\.t) from GitHub \(mtmorgan\/DirichletMultinomial\) is not the one that MADAME expects/);
for (const [id, file] of [['hintikka_xo', 'HintikkaXOData'], ['tito2024_qmp', 'Tito2024QMP']]) await assert.rejects(loadPublicExample(id), new RegExp(`${file}\\.rda from GitHub \\(microbiome/mia\\) is not the one that MADAME expects`));
change = () => { throw new TypeError('Failed to fetch'); };
await Promise.all(['hintikka_xo', 'tito2024_qmp'].map((id) => assert.rejects(loadPublicExample(id), /GitHub could not be reached/)));
change = () => new Response('', { status: 404 });
await assert.rejects(loadPublicExample('smokers'), /GitHub does not have this file/);
await assert.rejects(loadPublicExample('smokers', undefined, AbortSignal.abort(new Error('stopped'))), /stopped/);
console.log('R data files and the published studies from their sources passed');
