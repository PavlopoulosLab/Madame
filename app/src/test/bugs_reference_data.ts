// Reference data that are read on demand: the rules for BugSigDB and the traits, a source that is not reached, and the
// table of copy numbers that the user opens. All files here are made up.
import { strict as assert } from 'node:assert';
import { existsSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { copyNumberFor, copyNumberRelease, type CopyNumberTable } from '../lib/core/marker';
import { defaultSettings } from '../lib/core/defaults';
import type { Dataset } from '../lib/core/types';
import { allowed } from '../lib/io/download';
import { openCopyNumbers, openedCopyNumbers } from '../lib/io/referenceCopyNumbers';
import { LIBRARIES, LIBRARY_SOURCES, librariesText } from '../lib/io/referenceLibraries';
import { buildBugSigDB, buildTraits, csvRows } from '../lib/io/referenceRules';
import { buildSession, parseSession } from '../lib/io/session';
import { candidateKeys, conditionSets, traitSets } from '../lib/methods/enrichment';
import { exampleDataset } from '../data/example';

// ---------- CSV, as Python reads it ----------
assert.deepEqual([...csvRows('a,b\r\n"x, ""y""\r\nz", 1 \n\n,\n"q"r,s')], [['a', 'b'], ['x, "y"\r\nz', ' 1 '], ['', ''], ['qr', 's']]);
assert.throws(() => [...csvRows('a,"b')], /ends inside a cell/);

// ---------- BugSigDB ----------
const HEAD = 'BSDB ID,PMID,Year,Review state,Host species,Body site,Condition,Group 0 name,Group 1 name,Abundance in Group 1,MetaPhlAn taxon names,State';
const lineage = (...taxa: string[]) => `"${taxa.map((t) => `k__Bacteria|p__Bacillota|f__Fam_A|g__${t}`).join(',')}"`;
const row = (id: string, direction: string, taxa: string, over: { state?: string; review?: string; condition?: string; year?: string; pmid?: string; group?: string } = {}) =>
  [`bsdb:${id}`, over.pmid ?? '123', over.year ?? '2020', over.review ?? 'Reviewed', 'Homo sapiens', 'Feces', over.condition ?? 'Colitis', 'healthy', over.group ?? 'ill', direction, taxa, over.state ?? 'Complete'].join(',');
const BUGS = ['# BugSigDB 2026-11-19_20:59_UTC, License: Creative Commons Attribution 4.0 International', HEAD,
  row('1/1/1', 'increased', lineage('Beta', 'Alpha_x', 'Gamma')), row('1/1/2', 'decreased', lineage('Alpha_x')), row('2/1/1', 'increased', lineage('Gamma', 'Beta', 'Alpha_x'), { group: '"' + '\u{1F9A0}'.repeat(71) + '"', year: 'NA', pmid: 'NA', condition: '' }),
  row('3/1/1', '', lineage('Nowhere')), row('3/1/2', 'increased', 'NA'), row('3/1/3', 'increased', lineage('Nowhere'), { review: 'Pending', state: 'Draft' }), row('4/1/1', 'increased', '"k__Bacteria|p__|g__Delta|s__Delta_one"', { review: 'Pending' })].join('\n');
const lib = buildBugSigDB(BUGS);
assert.equal(lib.release, '2026-11-19_20:59_UTC');
assert.deepEqual(lib.names, { genus: ['Beta', 'Alpha x', 'Gamma', 'Delta'], family: ['Fam A'], species: ['Delta one'], phylum: ['Bacillota'] });
assert.deepEqual([lib.conditions, lib.sites, lib.hosts], [['Colitis', 'NA'], ['Feces'], ['Homo sapiens']]);
assert.deepEqual(lib.signatures, [
  ['1/1/1', 0, 0, 0, 1, '123', 'healthy', 'ill', 2020, [0, 1, 2], [0], [], [0]], ['1/1/2', 0, 0, 0, -1, '123', 'healthy', 'ill', 2020, [1], [0], [], [0]],
  ['2/1/1', 1, 0, 0, 1, '', 'healthy', '\u{1F9A0}'.repeat(70), 0, [0, 1, 2], [0], [], [0]], ['4/1/1', 0, 0, 0, 1, '123', 'healthy', 'ill', 2020, [3], [], [0], []]]);
assert.deepEqual(conditionSets(lib, 'Genus', { host: 'any', site: 'any', minSignatures: 1 }).map((s) => [s.name, [...s.keys]]), [['Colitis ↑', ['beta', 'alpha x', 'gamma', 'delta']], ['NA ↑', ['beta', 'alpha x', 'gamma']]]);
for (const [text, why] of [['<!doctype html>\n<p>', /does not name a release/], ['# BugSigDB 1, x\na,b\n1,2', /no column BSDB ID/], [`# BugSigDB 1, x\n${HEAD}\n`, /no signatures/]] as const) assert.throws(() => buildBugSigDB(text), why);

// ---------- traits ----------
const TRAITS = ['"species","genus","metabolism","gram_stain","sporulation","motility"', ...[1, 2, 3].map((i) => `s${i},Zeta,anaerobic,positive,yes,${i < 3 ? 'flagella' : 'no'}`), 's4,Alpha,obligate anaerobic,NA,no,no', 's5,NA,aerobic,positive,yes,yes'].join('\n');
const traits = buildTraits(TRAITS);
// two of three species of Zeta move, which is less than 70%
assert.deepEqual(traits.sets, [{ trait: 'gram', value: 'Gram-positive', genera: ['Zeta'] }, { trait: 'motility', value: 'non-motile', genera: ['Alpha'] }, { trait: 'oxygen', value: 'anaerobe', genera: ['Alpha', 'Zeta'] }, { trait: 'spore', value: 'non-spore-forming', genera: ['Alpha'] }, { trait: 'spore', value: 'spore-forming', genera: ['Zeta'] }]);
assert.ok(traitSets(traits).some((s) => candidateKeys('Zeta', 'Genus').some((k) => s.keys.has(k))));
assert.throws(() => buildTraits('<html>'), /no column genus/);

// ---------- reading: cancel, a source that is not reached, another file than expected ----------
const real = globalThis.fetch;
const answer = (f: (url: string, init?: RequestInit) => Promise<Response>) => { globalThis.fetch = ((u: string, i?: RequestInit) => f(String(u), i)) as typeof fetch; };
for (const s of Object.values(LIBRARY_SOURCES)) { assert.ok(allowed(s.url), s.url); assert.match(s.url, /\/v1\.4\.0\/|\/[0-9a-f]{40}\//, 'a fixed version'); }
{
  const { bugsigdb, traits: other } = LIBRARIES;
  answer((_, init) => new Promise((_ok, stop) => init!.signal!.addEventListener('abort', () => stop(new Error('aborted')))));
  const first = bugsigdb.read();
  assert.match(bugsigdb.get().step ?? '', /Reading BugSigDB/);
  bugsigdb.cancel();
  await first;
  assert.deepEqual(bugsigdb.get(), {}, 'cancelled, without a message');

  answer(async () => new Response('', { status: 404 }));
  await bugsigdb.read();
  assert.match(bugsigdb.get().error ?? '', /GitHub does not have this file/);
  answer(async () => new Response('<html>hotel login</html>'));
  await bugsigdb.read();
  assert.match(bugsigdb.get().error ?? '', /could not be used: the first line does not name a release/);
  assert.equal(librariesText(() => '[1]'), '');

  // the other library does not depend on it, and "Try again" works
  const asked: string[] = [];
  answer(async (url) => { asked.push(url); return new Response(url.includes('BugSigDB') ? BUGS : TRAITS); });
  await other.read();
  assert.equal(other.get().lib?.sets.length, 5);
  await bugsigdb.read(); await bugsigdb.read();
  assert.equal(bugsigdb.get().lib?.signatures.length, 4);
  assert.equal(asked.length, 2, 'kept in memory');
  assert.equal(bugsigdb.get().record?.changed, true, 'a made-up file is not the one that was checked');
  assert.match(librariesText((k) => `<${k}>`), /^Taxon sets were taken from BugSigDB \(release 1\.4\.0, SHA-256 [0-9a-f]{64}\) <bugsigdb> and from the Madin trait table \(commit 96fb616, SHA-256 [0-9a-f]{64}\) <madin>\.$/);
  globalThis.fetch = real;
}

// ---------- copy numbers ----------
const COPIES = ['taxid\trank\tname\tchildcount\tmin\tmax\tmode\tmedian\tmean\tstddev\tsum16slist', ...[['2', 'domain', 'Bacteria', '56', '2.04'], ['2157', 'domain', 'Archaea', '8', '1.19'], ['1', 'phylum', 'Bacillota', '10', '4.34'], ['3', 'genus', 'Blautia', '7', '5.10'], ['4', 'species', 'Blautia x', '2', '9']]
  .map(([id, rank, name, n, mean]) => [id, rank, name, n, 1, 9, 2, 2, mean, 0, '[1]'].join('\t'))].join('\n');
const NAME = 'rrnDB-5.11_pantaxa_stats_NCBI.tsv';
const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([n, t]) => [n, strToU8(t)])));
const file = (name: string, content: string | Uint8Array) => new File([content as BlobPart], name);
const no = (f: File, why: RegExp) => assert.rejects(openCopyNumbers(f), why, f.name);
await no(file('table.xlsx', 'x'), /\.xlsx are not accepted/); await no(file('table', 'x'), /no extension/); await no(file('x.zip', ''), /empty/);
await no(file(`${NAME}.zip`, COPIES), /not a ZIP archive/); await no(file(NAME, zip({ [NAME]: COPIES })), /is a ZIP archive/); await no(file('x.zip', zip({ 'readme.txt': 'x' })), /does not hold the table/);
await no(file('x.zip', zip({ 'rrnDB-5.10_pantaxa_stats_RDP.tsv': COPIES })), /names of RDP/); await no(file('rrnDB-5.10_pantaxa_stats_RDP.tsv', COPIES), /names of RDP/);
await no(file('x.zip', zip({ [NAME]: COPIES }).slice(0, 200)), /archive is damaged/);
await no(file('copies.tsv', COPIES), /does not tell the release/); await no(file(NAME, '<html>'), /not the table of pan-taxa statistics/);
await no(file(NAME, COPIES.replace('\t4.34\t', '\tx\t')), /Line 4 .* no valid copy number/); await no(file(NAME, COPIES.split('\n').slice(0, 4).join('\n')), /a part seems to be missing/);
assert.equal(openedCopyNumbers(), null, 'nothing is kept of a wrong file');

const fromZip = await openCopyNumbers(file('download (1).zip', zip({ [NAME]: COPIES, ['__MACOSX/._' + NAME]: 'x' }))), fromText = await openCopyNumbers(file(NAME, COPIES.replace(/\n/g, '\r\n')));
assert.equal(fromZip.release, '5.11');
assert.deepEqual(fromZip.table, fromText.table);
assert.deepEqual(fromZip.table.map((t) => ({ ...t })), [{ Bacteria: [2.04, 56], Archaea: [1.19, 8] }, { Bacillota: [4.34, 10] }, {}, {}, {}, { Blautia: [5.1, 7] }]);
assert.equal(openedCopyNumbers(), fromText, 'kept for the open page');
const of = (l: string[], t: CopyNumberTable = fromZip) => copyNumberFor(l, t);
assert.deepEqual([of(['Bacteria', 'Firmicutes', '', '', '', 'Blautia_A']), of(['Bacteria', 'Firmicutes', '', '', '', 'Roseburia']), of(['Archaea', 'x'])].map((c) => [c.cn, c.rank]), [[5.1, 'Genus'], [4.34, 'Phylum'], [1.19, 'Domain']]);
assert.equal(of(['Bacteria', '', '', '', '', 'constructor']).cn, 2.04);

// a session keeps the release; one from before it was recorded holds release 5.10 and opens as it did
{
  const ds = exampleDataset(), copyNumbers = Object.fromEntries(ds.features.map((f) => [f, of(ds.taxonomy[f])])), { table: _, ...copyNumberTable } = fromZip;
  const again = (d: Dataset) => parseSession(JSON.stringify(buildSession({ ds: d, st: { ...defaultSettings(ds), marker: { copyNumber: true } }, tab: 'marker', selected: new Set(), lists: [], palette: 'madame' }))).dataset;
  const now = again({ ...ds, copyNumbers, copyNumberTable }), old = again({ ...ds, copyNumbers });
  assert.deepEqual([copyNumberRelease(now), copyNumberRelease(old)], ['5.11', '5.10']);
  assert.deepEqual(old.copyNumbers, copyNumbers);
}

for (const f of ['enrichment', 'data/rrndb_copy_numbers.json']) assert.ok(!existsSync(`public/${f}`), `public/${f} is not for MADAME to pass on`);
console.log('reference data: libraries, sources that fail and copy numbers ok');
