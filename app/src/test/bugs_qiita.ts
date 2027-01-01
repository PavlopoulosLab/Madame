// Qiita: words as redbiom indexes them, what the relay asks and returns, BIOM 2 files (HDF5), ZIP archives, and the import.
import { strict as assert } from 'node:assert';
import { zipSync, strToU8 } from 'fflate';
import { bytesOf, readFile, unzipFor } from '../lib/core/files';
import { parseAnyAbundance } from '../lib/core/parse';
import { Hdf5 } from '../lib/io/hdf5';
import { firstComparison, openQiita, placeOf } from '../lib/io/qiita';
import { cleanProvenance } from '../lib/io/provenance';
import { readUpload } from '../features/data/readUpload';
import { redbiom, stem, stemsOf } from '../../server/relays/redbiom';
import type { Ask } from '../../server/relay';
import { COUNTS, GENERA, newBiom, oldBiom, OTUS, SAMPLES, zip64 } from './biomFiles';

// ---------- words ----------
// examples of Porter's article and vocabulary, whole algorithm
const PAIRS = `caresses:caress ponies:poni ties:ti cats:cat feed:feed agreed:agre plastered:plaster bled:bled motoring:motor sing:sing conflated:conflat troubled:troubl sized:size hopping:hop
falling:fall hissing:hiss fizzed:fizz filing:file happy:happi sky:sky relational:relat conditional:condit rational:ration digitizer:digit radicalli:radic vietnamization:vietnam operator:oper
feudalism:feudal decisiveness:decis hopefulness:hope formaliti:formal sensibiliti:sensibl triplicate:triplic formative:form electrical:electr goodness:good revival:reviv allowance:allow
airliner:airlin defensible:defens replacement:replac adjustment:adjust adoption:adopt homologou:homolog angulariti:angular bowdlerize:bowdler probate:probat rate:rate cease:ceas controll:control
roll:roll generalizations:gener oscillators:oscil`;
// every stem has samples in the index of redbiom and the word itself has none (asked on 1 January 2027)
const LIVE = 'gastrointestinal:gastrointestin obesity:obes inflammatory:inflammatori biopsies:biopsi antibiotics:antibiot mice:mice microbiology:microbiolog ecology:ecolog possibly:possibl probably:probabl disease:diseas feeding:feed treated:treat healthy:healthi university:univers body:bodi agriculture:agricultur sterilized:steril';
for (const pair of `${PAIRS} ${LIVE}`.split(/\s+/)) { const [word, want] = pair.split(':'); assert.equal(stem(word), want, word); }
assert.deepEqual(stemsOf('The patients with Crohn’s DISEASE, disease'), ['patient', 'crohn', 'diseas']);
assert.deepEqual(stemsOf('EVAL/return 1/../*%2F:soil\n'), ['eval', 'return', 'soil'], 'only letters pass');
assert.deepEqual(stemsOf('the of a 1939 ή'), []);

// ---------- the relay ----------
const asked: string[] = [];
const answers = (found: string[], titles: (string | null)[] = []): Ask => async (q) => {
  asked.push(`${q.method} ${q.url} ${q.body}${q.keep ? ' kept' : ''}`);
  const name = q.body!.split('/')[0];
  return { status: 200, body: Buffer.from(JSON.stringify({ [name]: name === 'HMGET' ? titles : found })) };
};
const search = async (words: string, ask: Ask) => JSON.parse((await redbiom(new URL(`http://x/relay/qiita?words=${encodeURIComponent(words)}`), ask)).body as string);
assert.deepEqual(await search('crohn', answers(['11.a', '2.b', '2.c/d', 'odd'], [null, 'Gut '])), [{ study: '2', title: 'Gut', samples: 2 }, { study: '11', title: '', samples: 1 }]);
assert.deepEqual(asked, ['POST http://redbiom.ucsd.edu:7329/ SMEMBERS/metadata%3Atext-search%3Acrohn', 'POST http://redbiom.ucsd.edu:7329/ HMGET/metadata%3Acategory%3Atitle/11.a/2.b']);
asked.length = 0;
assert.deepEqual(await search('crohn biopsies', answers([])), []);
assert.deepEqual(asked, ['POST http://redbiom.ucsd.edu:7329/ SINTER/metadata%3Atext-search%3Acrohn/metadata%3Atext-search%3Abiopsi'], 'no titles are asked for when nothing was found');
await assert.rejects(search('the 12', answers([])), /Type a word/);
await assert.rejects(search('soil', async () => ({ status: 403, body: Buffer.from('') })), /did not answer as expected/);

// ---------- BIOM 2 ----------
const checkTable = (ds: ReturnType<typeof parseAnyAbundance>, what: string) => {
  assert.deepEqual([ds.features, ds.samples, ds.counts, ds.isRelative], [OTUS, SAMPLES, COUNTS, false], what);
  assert.deepEqual(OTUS.map((f) => ds.taxonomy[f]), GENERA.map((g, k) => ['Bacteria', 'P', 'C', 'O', `F${k}`, g, '']), what);
};
const old = parseAnyAbundance(oldBiom(), 'old.biom'), now = parseAnyAbundance(newBiom(), 'new.biom');
checkTable(old, 'superblock 0'); checkTable(now, 'superblock 2');
assert.deepEqual([old.metaFields.length, now.metaFields.length, now.metadata['11.s05'].age, now.metadata['11.s05']['field_02/x']], [0, 13, '25', 'ä1']);
assert.match(now.notes.join(), /could not be read from the BIOM file: treated/); // yes and no
assert.throws(() => parseAnyAbundance(oldBiom(), 'x', { maxCells: 10 }), /the limit is/);

// damaged files: a message, never a wrong table or an endless loop
const whole = oldBiom();
assert.throws(() => parseAnyAbundance(whole.slice(0, 20000), 'x'), /damaged or incomplete \(it should have 32,816 bytes, but has 20,000\)/);
assert.throws(() => new Hdf5(strToU8('not a table')), /damaged/);
let refused = 0, seed = 3;
const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
for (let k = 0; k < 600; k++) {
  const b = (k % 2 ? newBiom : oldBiom)();
  for (let i = 0; i < 4; i++) b[random(b.length)] = random(256);
  try {
    const ds = parseAnyAbundance(b, 'x');
    // names have no checksum in the file, so one of them can change; two rows that got the same name are added up, with a note
    if (!ds.notes.some((n) => /same name/.test(n))) assert.deepEqual(ds.counts, COUNTS);
  } catch (e) { if (e instanceof assert.AssertionError) throw e; refused++; assert.match((e as Error).message, /^[A-Z].*\.?$/s); assert.ok(!/undefined|Invalid array|offset/i.test((e as Error).message), (e as Error).message); }
}
assert.ok(refused > 50, `${refused} damaged files refused`);

// ---------- files and archives ----------
const file = (name: string, ...parts: BlobPart[]) => new File(parts, name);
const INFO = 'sample_name\tdiagnosis\tplate\tcountry\n' + SAMPLES.map((s, j) => `${s}\t${j < 6 ? 'CD' : 'healthy'}\t${j % 2}\tGreece`).join('\n');
const biomZip = zipSync({ 'BIOM/2720/otu_table.biom': [whole, { level: 0 }], 'processed_data/log.txt': strToU8('a\tb'), '__MACOSX/._otu_table.biom': strToU8('x') });
assert.deepEqual(await readFile(file('table.biom', whole), 'table'), whole);
assert.deepEqual(await readFile(file('artifact_2720.zip', biomZip), 'table'), whole);
assert.equal(await readFile(file('info.zip', zipSync({ 'templates/11_1.txt': strToU8(INFO) })), 'metadata'), INFO);
assert.equal(await readFile(file('info.zip', zip64()), 'metadata'), 'sample_name\tgroup\n11.s00\ta\n');
await assert.rejects(readFile(file('table.tsv', whole), 'table'), /BIOM 2 \(HDF5\), but its name does not end in \.biom/);
await assert.rejects(readFile(file('table.biom', new TextDecoder().decode(whole)), 'table'), /first bytes were changed/);
await assert.rejects(readFile(file('table.tsv', whole), 'metadata'), /This is an abundance table in BIOM 2/);
await assert.rejects(readFile(file('a.zip', zipSync({ 'a.docx': strToU8('x') })), 'table'), /no file that ends in \.biom/);
await assert.rejects(readFile(file('a.zip', biomZip), 'taxonomy'), /Compressed files are not read/);
await assert.rejects(readFile(file('a.zip', 'no archive'), 'table'), /damaged or incomplete/);
await assert.rejects(readFile(file('a.zip', biomZip.slice(0, 9000)), 'table'), /damaged or incomplete/);
const bent = biomZip.slice(); bent[5000] ^= 1;
await assert.rejects(readFile(file('a.zip', bent), 'table'), /damaged or incomplete/, 'the checksum of the archive is compared');

// several tables in one archive: the user chooses
const two = file('two.zip', zipSync({ 'a/all.biom': whole, 'b/reference-hit.biom': newBiom() }));
const choice = await readUpload('table', two, 'auto');
assert.deepEqual([choice.read, choice.inside, choice.mayTurn], [null, ['a/all.biom', 'b/reference-hit.biom'], undefined]);
assert.equal((await unzipFor(two, 'table', 'b/reference-hit.biom')).name, 'reference-hit.biom');
const read = await readUpload('table', file('artifact_2720.zip', biomZip), 'auto');
assert.ok(read.read?.slot === 'table' && read.label === 'artifact_2720.zip');
checkTable(read.read.table, 'upload');

// of an archive of 1.2 GB only the list and the table are read
const GAP = 1.2e9;
const u16 = (...x: number[]) => x.flatMap((v) => [v & 255, v >>> 8]), u32 = (...x: number[]) => x.flatMap((v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24]);
const view = new DataView(biomZip.buffer), crc = view.getUint32(14, true), path = [...strToU8('BIOM/2720/otu_table.biom')];
const front = biomZip.slice(0, 30 + path.length + whole.length), list = [...u32(0x02014b50), ...u16(20, 20, 0, 0, 0, 0), ...u32(crc, whole.length, whole.length), ...u16(path.length, 0, 0, 0, 0), ...u32(0, 0), ...path];
const back = Uint8Array.from([...list, ...u32(0x06054b50), ...u16(0, 0, 1, 1), ...u32(list.length, front.length + GAP), ...u16(0)]);
let bytesRead = 0;
const huge = { name: 'artifact_2517.zip', size: front.length + GAP + back.length, slice: (from: number, to: number) => {
  bytesRead += to - from;
  const out = new Uint8Array(to - from);
  for (const [at, b] of [[0, front], [front.length + GAP, back]] as const) { const a = Math.max(from, at), z = Math.min(to, at + b.length); if (a < z) out.set(b.subarray(a - at, z - at), a - from); }
  return new Blob([out]);
} } as unknown as File;
assert.deepEqual(await readFile(huge, 'table'), whole);
assert.ok(bytesRead < 200_000, `${bytesRead} bytes read`);
assert.equal((await bytesOf(huge, 'table')).name, 'otu_table.biom');

// ---------- the import ----------
const table = file('artifact_2720_010127.zip', biomZip), info = file('sample_information.zip', zipSync({ 'templates/11_1.txt': strToU8(INFO) }));
assert.deepEqual([await placeOf(table, 'meta'), await placeOf(info, 'table'), await placeOf(file('11_1.txt', INFO), 'table'), await placeOf(file('x.biom', ''), 'meta'), await placeOf(file('x.pdf', ''), 'meta')], ['table', 'meta', 'meta', 'table', 'meta']);
const data = { ...old, metaFields: ['plate', 'country', 'diagnosis'], metadata: Object.fromEntries(SAMPLES.map((s, j) => [s, { plate: String(j % 2), country: 'Greece', diagnosis: j < 6 ? 'CD' : 'healthy' }])) };
const ds = await openQiita('11', 'A title', data, [{ kind: 'table', file: table }, { kind: 'metadata', file: info }]);
assert.deepEqual([ds.name, ds.source, ds.ref, ds.metaFields], ['Qiita 11 · A title', 'Qiita', { kind: 'upload' }, ['diagnosis', 'plate', 'country']]);
assert.deepEqual(firstComparison(ds), { groupField: 'diagnosis', groupA: 'healthy', groupB: 'CD' });
const p = ds.provenance!;
assert.deepEqual([p.source, p.repository, p.accessions, p.urls], ['qiita', 'Qiita', ['study 11'], ['https://qiita.ucsd.edu/public/?study_id=11']]);
assert.deepEqual(Object.keys(p.files!), ['artifact_2720_010127.zip', 'sample_information.zip']);
assert.match(p.files!['artifact_2720_010127.zip'], /^[0-9a-f]{64}$/);
assert.deepEqual(cleanProvenance(JSON.parse(JSON.stringify(p))), p, 'a saved session keeps the record');
await assert.rejects(openQiita('12', '', data, []), /does not belong to study 12: its sample names do not start with “12\.” \(for example 11\.s00, 11\.s01\)/);

console.log(`Qiita passed: ${refused} of 600 damaged files refused, ${bytesRead.toLocaleString('en')} bytes read of an archive of 1.2 GB`);
