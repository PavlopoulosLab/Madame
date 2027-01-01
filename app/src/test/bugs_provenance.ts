// The record of retrieved data: checksums, the comparison with a shared link, the texts in which the source is named, and
// that data of a repository never become a snapshot.
import { strict as assert } from 'node:assert';
import { rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { browserName, sourceParagraph } from '../features/reproduce/archive';
import { defaultSettings } from '../lib/core/defaults';
import { potentialAsFunctions } from '../lib/core/mags';
import { processDataset } from '../lib/core/process';
import { resistomeDataset } from '../lib/core/resistome';
import type { Dataset, Provenance } from '../lib/core/types';
import { hostLevelDataset } from '../lib/core/virome';
import { methodsFor } from '../lib/io/methods';
import { cleanProvenance, compareProvenance, datasetChecksums, describeProvenance, recordProvenance, repositoryOf } from '../lib/io/provenance';
import { analysisScripts } from '../lib/io/scripts';
import { buildSession, cleanRef, parseSession } from '../lib/io/session';
import { buildState, compareWithSender, contactOf, decodeState, encodeState, listsOf, type ShareState } from '../lib/io/share';

const samples = Array.from({ length: 8 }, (_, j) => `S${j + 1}`), features = ['a', 'b', 'c'];
const plain: Dataset = {
  name: 'Gut study', source: 'MGnify', samples, features, counts: features.map((_, i) => samples.map((_, j) => 1000 + 100 * i + ((i * 7 + j * 5) % 11))), isRelative: false,
  taxonomy: { a: ['Bacteria', 'P', 'C', 'O', 'F', 'Bacteroides', ''], b: ['Bacteria', 'P', 'C', 'O', 'F', 'Blautia', ''], c: ['Bacteria', 'P', 'C', 'O', 'Lachnospiraceae', '', ''] },
  metaFields: ['group'], metadata: Object.fromEntries(samples.map((s, j) => [s, { group: j < 4 ? 'A' : 'B' }])), notes: ['Imported.'],
  ref: { kind: 'mgnify', accession: 'PRJ1', mgys: 'MGYS00000001', studyName: 'Gut study', tableUrl: 'https://ftp.ebi.ac.uk/pub/databases/metagenomics/mgnify_results/x.tsv', label: 'SSU' },
};
const record = { source: 'mgnify', repository: 'MGnify', accessions: ['MGYS00000001', 'PRJ1'], urls: ['https://www.ebi.ac.uk/metagenomics/studies/MGYS00000001'], pipeline: 'MGnify pipeline 5.0',
  publications: [{ text: 'Doe J. A study of the gut. Gut 2020', doi: '10.1000/xyz' }, { text: 'Zeller', doi: '10.15252/MSB.20145645' }], terms: { text: 'EMBL-EBI Terms of Use', url: 'https://www.ebi.ac.uk/about/terms-of-use/' } };
const ds = await recordProvenance(plain, record), from = ds.provenance!;
const settings = { ...defaultSettings(ds), groupField: 'group', groupA: 'A', groupB: 'B' };

// ---------- checksums ----------
// pinned: another reading of the same table, or another rule, would call every shared link changed
assert.deepEqual(await datasetChecksums({ samples: ['s2', 's1'], features: ['y', 'x'], counts: [[0, 1.5], [3, 1e-7]], metadata: { s1: { b: '2', a: '1', empty: '' }, s2: {} } }),
  { table: '95c24d624ab02b5c9166a4fd93df52ec24d7db624ccb3a627ae19b5993a0136e', metadata: '78215ca9c406f322368bc251187af3b80ec18ec50677f3c362f81f205a06de13' });
{
  const turned: Dataset = { ...plain, samples: [...samples].reverse(), features: [...features].reverse(), counts: [...plain.counts].reverse().map((r) => [...r].reverse()) };
  assert.deepEqual(await datasetChecksums(turned), from.sha256, 'the order of samples and taxa does not matter');
  const other = (await datasetChecksums({ ...plain, counts: plain.counts.map((r, i) => r.map((v, j) => (i === 1 && j === 2 ? v + 1 : v))) }))!;
  assert.equal(compareProvenance(from, { sha256: other }), 'table');
  const sex = (await datasetChecksums({ ...plain, metadata: { ...plain.metadata, S1: { group: 'B' } } }))!;
  assert.equal(compareProvenance(from, { sha256: sex }), 'metadata');
  assert.equal(compareProvenance(from, { sha256: undefined }), 'unknown');
}

// ---------- a session keeps the record, and the checksum of what it holds ----------
{
  const text = JSON.stringify(buildSession({ ds, st: settings, tab: 'data', selected: new Set(), lists: [], palette: 'madame' })), back = parseSession(text).dataset;
  assert.deepEqual(JSON.parse(JSON.stringify(back.provenance)), JSON.parse(JSON.stringify(from)));
  assert.deepEqual(await datasetChecksums(back), from.sha256, 'saving and opening changes no value');
  const bad = cleanProvenance({ ...from, repository: 'MGnify\nsystem("x")', urls: ['javascript:alert(1)', 'https://ok.org/'], terms: { text: 'x', url: 'http://plain.org' }, sha256: { table: 'x', metadata: 'y' } })!;
  assert.deepEqual([bad.repository, bad.urls, bad.terms, bad.sha256], ['MGnify system("x")', ['https://ok.org/'], undefined, undefined]);
  for (const broken of [null, 5, {}, { ...from, v: 2 }, { ...from, retrieved: 'yesterday' }]) assert.equal(cleanProvenance(broken), undefined);
}

// studies whose names have a hyphen are still those of the collection
assert.deepEqual(cleanRef({ kind: 'curated', studies: ['Castro-NallarE_2015'], site: 'stool' }), { kind: 'curated', studies: ['Castro-NallarE_2015'], site: 'stool' });
assert.deepEqual(cleanRef({ kind: 'curated', studies: ['../x'], site: 'stool' }), { kind: 'upload' });

// ---------- links ----------
const link = async (d: Dataset) => decodeState(await encodeState(buildState({ ds: d, st: settings, tab: 'beta', selected: new Set(), lists: [], palette: 'madame' })));
{
  const sent = (await link(ds)).dataset;
  assert.deepEqual(sent.check, { retrieved: from.retrieved, release: undefined, metadataFrom: undefined, sha256: from.sha256 });
  const again = async (change: Partial<Dataset>) => compareWithSender(sent, await recordProvenance({ ...plain, ...change }, { ...record, release: '2' }));
  assert.equal((await again({})).kind, 'same');
  assert.match((await again({})).text, /identical to those of the sender, retrieved on \d+ \w+ \d{4}\./);
  const table = await again({ counts: plain.counts.map((r) => r.map((v) => v + 1)) });
  assert.deepEqual([table.kind, table.size], ['changed', false]);
  assert.match(table.text, /The table has changed since the sender retrieved it on/);
  assert.match((await again({ metadata: { ...plain.metadata, S1: { group: 'B' } } })).text, /table is identical .* but the sample metadata have changed since the sender/);
  assert.match((await again({ metadata: {}, metaFields: [] })).text, /sample metadata could not be loaded this time/, 'missing is not changed');
  // another service gave the metadata: not a change of the source
  const via = (service: string) => recordProvenance({ ...plain, metadata: { ...plain.metadata, S1: { group: service } } }, { ...record, settings: { 'Sample metadata from': service } });
  assert.match(compareWithSender((await link(await via('the European Nucleotide Archive'))).dataset, await via('MGnify')).text, /table is identical.*came from MGnify this time and from the European Nucleotide Archive for the sender/);
  const smaller = await again({ features: ['a', 'b'], counts: plain.counts.slice(0, 2) });
  assert.deepEqual([smaller.kind, smaller.size], ['changed', true]);
  assert.match(smaller.text, /who had 8 samples and 3 taxa on .*Now there are 8 samples and 2 taxa/);

  // made before 2027: no check, or data without a record
  const old = (await link(plain)).dataset;
  assert.equal(old.check, undefined);
  assert.equal(compareWithSender(old, ds).kind, 'unverified');
  assert.match(compareWithSender(old, ds).text, /made before checksums were recorded/);
  assert.match(compareWithSender(sent, { ...ds, provenance: { ...from, sha256: undefined } }).text, /could not compute a checksum/);
}
{
  const state = buildState({ ds, st: settings, tab: 'beta', selected: new Set(), lists: [], palette: 'madame' });
  const crafted = async (dataset: unknown) => (await decodeState(await encodeState({ ...state, dataset } as ShareState))).dataset;
  const size = { name: 'x', samples: 1, features: 1 };
  // a source that is not known, or with parts that are not as expected, is never asked
  for (const d of [{ kind: 'qiita', study: 5 }, { kind: 'curated', studies: ['../x'], site: '' }, { kind: 'mgnify', mgys: {} }, { kind: 'elsewhere', url: 'https://x.org' }])
    assert.deepEqual(contactOf(await crafted({ ...d, ...size })), null, JSON.stringify(d));
  await assert.rejects(crafted({ kind: 'example', name: { a: 1 }, samples: 1, features: 1 }), /Invalid shared settings/);
  await assert.rejects(crafted({ kind: 'example', name: 'x', samples: '1', features: 1 }), /Invalid shared settings/);
  assert.equal((await crafted({ ...state.dataset, check: { retrieved: 'never', sha256: from.sha256 } })).check, undefined);
  assert.match(contactOf(ds.ref!)!.what, /^MGYS00000001 from MGnify \(EMBL-EBI\)$/);
  assert.match(contactOf({ kind: 'curated', studies: ['A_2001', 'B_2002', 'C_2003', 'D_2004', 'E_2005'], site: '' })!.what, /^A_2001, B_2002, C_2003 and 2 more from curatedMetagenomicData/);
  assert.match(contactOf({ kind: 'public', id: 'globalpatterns' })!.what, /GlobalPatterns.*GitHub/);
  assert.equal(contactOf({ kind: 'public', id: 'dietswap' }), null, 'comes with MADAME');
  assert.equal(contactOf({ kind: 'example' }), null);
}

// ---------- taxon lists of other projects ----------
{
  const list = (name: string, ...taxa: string[]) => ({ id: name, name, taxa, source: '' });
  const { here, elsewhere } = listsOf(ds, [list('id', 'a'), list('genus', 'Nothing', 'Blautia (F)'), list('unnamed', 'unclassified Lachnospiraceae'), list('other', 'Vibrio'), list('empty'), list('proto', 'constructor')]);
  assert.deepEqual([here.map((l) => l.name), elsewhere.map((l) => l.name)], [['id', 'genus', 'unnamed'], ['other', 'empty', 'proto']]);
}

// ---------- texts ----------
{
  const c = (d: Dataset) => ({ ds: d, proc: processDataset(d, settings), st: settings });
  const { text, refs } = methodsFor([], c(ds));
  assert.match(text, /were analysed with MADAME \[1\]\. Data were retrieved from MGnify \(MGYS00000001, PRJ1; MGnify pipeline 5\.0\) on \d+ \w+ \d{4} \[2, 3, 4\]\./);
  assert.match(refs[1], /MGnify/);
  assert.equal(refs[2], 'Doe J. A study of the gut. Gut 2020. https://doi.org/10.1000/xyz');
  assert.match(refs[3], /^Zeller G, .*Mol Syst Biol/, 'a publication that MADAME knows has its full entry');
  assert.match(methodsFor([], c({ ...ds, edited: true })).text, /\[2, 3, 4\] and then changed in MADAME\./);
  const own = methodsFor([], c({ ...plain, ref: { kind: 'upload' } }));
  assert.doesNotMatch(own.text, /retrieved/);
  assert.equal(own.refs.length, 1);
  assert.match(describeProvenance({ ...from, source: 'qiita', repository: 'Qiita', pipeline: undefined }), /^Data were downloaded from Qiita \(.*\) and opened in MADAME on/);
  assert.match(describeProvenance({ ...from, source: 'dietswap', repository: 'Dryad' }), /copy that comes with MADAME/);

  const readme = sourceParagraph(ds).join('\n');
  for (const part of [/MGYS00000001/, /EMBL-EBI Terms of Use, https:/, /apply if you pass these files on/, /How to cite: Cite MGnify/, /- Doe J\./]) assert.match(readme, part);
  assert.deepEqual(sourceParagraph(plain), []);
}
{
  const scripts = (p?: Provenance) => analysisScripts({ ds: { ...ds, provenance: p }, proc: processDataset(ds, settings), st: settings, idxA: [0, 1, 2, 3], idxB: [4, 5, 6, 7], contrast: { numeric: false } });
  const bare = scripts(), named = scripts({ ...from, repository: 'X\nq()\u2028import os' });
  for (const lang of ['R', 'Python'] as const) {
    assert.ok(named[lang].endsWith(bare[lang]), 'the script itself stays as it was');
    const head = named[lang].slice(0, -bare[lang].length).trim().split(/[\n\r\u2028]/);
    assert.equal(head.length, 3);
    assert.ok(head.every((l) => l.startsWith('# ')), 'a name cannot leave the comment');
  }
}
for (const [agent, name] of [
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', 'Chrome 140'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0', 'Edge 140'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:145.0) Gecko/20100101 Firefox/145.0', 'Firefox 145'],
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15', 'Safari 26'], ['something', 'unknown']] as const) assert.equal(browserName(agent), name);

// ---------- no snapshot of data from a repository ----------
{
  assert.equal(repositoryOf(ds), 'MGnify');
  assert.equal(repositoryOf(plain), 'MGnify', 'a session that was saved before the record existed');
  assert.equal(repositoryOf({ ref: { kind: 'upload' } }), undefined);
  assert.equal(repositoryOf({}), undefined);
  const folder = mkdtempSync(join(tmpdir(), 'madame-shares-'));
  process.env.MADAME_SHARE_DIR = folder;
  const { createShare } = await import('../../server/share');
  const store = (dataset: object, kind = 'upload') => createShare(Buffer.from(JSON.stringify({ dataset, state: { v: 1, dataset: { kind } } })), '192.0.2.1');
  const mine = { ...plain, ref: { kind: 'upload' } };
  assert.ok((await store(mine)).deleteToken, 'the user’s own data');
  assert.ok((await store({ ...plain, ref: undefined }, 'example')).deleteToken, 'simulated data');
  for (const [d, kind] of [[plain], [{ ...mine, provenance: from }], [{ ...mine, ref: { kind: 'curated' } }], [{ ...mine, ref: { kind: 'public' } }], [mine, 'mgnify']] as const)
    await assert.rejects(store(d, kind), (e: any) => e.status === 422 && /come from a public repository.*settings link/.test(e.message));
  // tables made from data of a repository still hold its metadata
  const derived = (d: Dataset) => [hostLevelDataset(d), resistomeDataset({ hits: [], plasmids: [], sources: [] }, d), potentialAsFunctions({ ...d, magFunctions: { source: 'DRAM', names: ['x'], values: { a: [1] } } })!];
  for (const d of derived(ds)) {
    assert.deepEqual([d.provenance, d.edited], [from, true], d.source);
    await assert.rejects(store(d), (e: any) => e.status === 422, d.source);
  }
  for (const d of derived(plain)) assert.ok(!('provenance' in d) && !('edited' in d), d.source);
  rmSync(folder, { recursive: true, force: true });
}
console.log('provenance: checksums, links, texts and snapshots ok');
process.exit(0);
