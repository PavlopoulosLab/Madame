// MGnify: the study of an accession, the names of tables, metadata from ENA or from MGnify, old links, the record of an import,
// and networks that are sent to other tools. All answers are made up.
import { strict as assert } from 'node:assert';
import { assertMgnifyUrl, describeTable, importMgnify, mgnifyLookup, searchMgnify } from '../lib/io/remote';
import { sendToArena3d, sendToItol, sendToNorma } from '../lib/io/sendTo';

const FILES = 'https://ftp.ebi.ac.uk/pub/databases/metagenomics/mgnify_results/', EBI = 'https://www.ebi.ac.uk';
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json' } });
type Answer = (url: URL, body: string) => Response | Promise<Response> | undefined;
let asked: string[] = [];
const answer = (...answers: Answer[]) => {
  asked = [];
  globalThis.fetch = (async (address: string, init: RequestInit = {}) => {
    const url = new URL(address, 'http://localhost');
    asked.push(decodeURIComponent(url.href));
    for (const a of answers) { const r = await a(url, String(init.body ?? '')); if (r) return r; }
    return json({ error: 'not expected' }, 400);
  }) as typeof fetch;
};
const times = (part: string) => asked.filter((a) => a.includes(part)).length;
const stored = new Map<string, string>();
Object.assign(globalThis, { sessionStorage: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => { stored.set(k, v); } } });
// ENA rests for ten minutes after it has failed: move the clock to ask it again
const now = Date.now;
let later = 0;
Date.now = () => now() + later;
const wakeEna = () => { later += 11 * 60_000; };

const file = (name: string, where = 'version_5.0/project-summary/') => ({ alias: name, url: `${FILES}ERP1/${where}${name}`, file_type: 'tsv', download_type: 'Taxonomic analysis', short_description: 'Taxonomic assignments' });
const TABLE = 'ERP1_taxonomy_abundances_SSU_v5.0.tsv', PHYLUM = 'ERP1_phylum_taxonomy_abundances_SSU_v5.0.tsv';
const studies: Answer = (u) => {
  if (u.pathname === '/relay/mgnify/studies/insdc/PRJEB100') return json({ accession: 'MGYS00000001' }); // all that MGnify sends
  if (u.pathname.startsWith('/relay/mgnify/studies/insdc/')) return json({ error: 'MGnify does not have this study.' }, 404);
  const id = /^\/relay\/mgnify\/studies\/(MGYS\d+)$/.exec(u.pathname)?.[1];
  return id ? json({ accession: id, title: 'Gut', ena_accessions: ['ERP1', 'PRJEB100'], downloads: [file(PHYLUM), file(TABLE)] }) : undefined;
};
const papers: Answer = (u) => (u.pathname.endsWith('/publications/') ? json({ count: 1, items: [{ pubmed_id: 7, title: 'Title.', published_year: 2020, metadata: { authors: 'A B.', doi: '10.1/x', iso_journal: 'J' } }] }) : undefined);
const table: Answer = (u) => (u.href.startsWith(FILES) ? new Response('#SampleID\tR1\tR2\tR3\nsk__Bacteria;k__;p__A\t1\t2\t3\nsk__Bacteria;k__;p__B\t4\t5\t6\n', { headers: { 'Last-Modified': 'Sun, 03 Sep 2023 02:01:29 GMT' } }) : undefined);
const fields = (i: number): Record<string, string> => ({ sample_title: `t${i}`, disease: i < 3 ? 'yes' : 'no', age: '', center_name: 'X', isolation_source: i < 3 ? 'yes' : 'no' });
/** ENA with three samples in its count, of which it sends `sent` */
const ena = (sent = 3): Answer => (u) => {
  if (!u.href.startsWith(`${EBI}/ena/portal/api/`)) return undefined;
  if (u.pathname.endsWith('/count')) return json({ count: '3' });
  if (u.pathname.endsWith('/search')) return json([1, 2, 3].slice(0, sent).map((i) => ({ ...fields(i), accession: `SAMEA${i}`, sample_accession: `SAMEA${i}`, secondary_sample_accession: `ERS${i}`, surveillance_target: 'only here' })));
  return json([1, 2, 3].map((i) => ({ run_accession: `R${i}`, sample_accession: `SAMEA${i}`, library_strategy: 'AMPLICON', library_source: 'METAGENOMIC', instrument_model: 'MiSeq' })));
};
const noEna: Answer = (u) => (u.pathname.startsWith('/ena/') ? json({ message: 'busy' }, 503) : undefined);
const relay = (runs = true): Answer => (u) => {
  if (u.pathname.endsWith('/samples/')) return json({ count: 3, items: [1, 2, 3].map((i) => ({ accession: `SAMEA${i}`, ena_accessions: [`ERS${i}`], sample_title: `t${i}`, metadata: fields(i) })) });
  if (u.pathname.endsWith('/analyses/')) return runs ? json({ count: 3, items: [1, 2, 3].map((i) => ({ experiment_type: 'Amplicon', run: { accession: `R${i}`, instrument_model: 'MiSeq' }, sample: { accession: `SAMEA${i}` } })) }) : json({ error: 'MGnify has a problem.' }, 400);
  return undefined;
};
const open = (address = `${FILES}ERP1/version_5.0/project-summary/${TABLE}`, signal?: AbortSignal) => importMgnify('MGYS00000001', 'MGYS00000001', 'Gut', address, 'SSU', () => {}, signal);

// ---------- the study of an accession ----------
answer(studies, papers, ena(), relay());
assert.equal((await mgnifyLookup(' prjeb100 '))?.downloads.length, 1, 'a BioProject has the tables of its study');
assert.equal((await mgnifyLookup('PRJEB100'))?.best, `${FILES}ERP1/version_5.0/project-summary/${TABLE}`);
assert.equal(await mgnifyLookup('PRJEB404'), null);
assert.equal(await mgnifyLookup('not an accession'), null);
assert.ok(![...stored.values()].some((v) => /disease|SAMEA/.test(v)), 'metadata of samples stay out of the storage of the browser');

answer((u) => (u.pathname.endsWith('/studies/') ? new Response('<html>Maintenance</html>', { headers: { 'Content-Type': 'text/plain' } }) : json({ error: 'The relay is busy.' }, 400)));
await assert.rejects(searchMgnify({ search: 'maintenance' }), /MGnify did not answer as expected/);
await assert.rejects(mgnifyLookup('MGYS00000009'), /The relay is busy/);

// ---------- names of tables ----------
for (const [name, pipeline, marker] of [
  ['SRP1_taxonomy_abundances_v2.0.tsv', '2.0', /^rRNA/], ['SRP1_taxonomy_abundances_SSU_v4.1.tsv', '4.1', /^small/], ['SRP1_taxonomy_abundances_unite_v5.0.tsv', '5.0', /UNITE/],
  ['SRP1_SILVA-SSU_study_summary.tsv', '6', /^small/], ['SRP1_silva-lsu_study_summary.tsv', '6', /^large/], ['SRP1_DADA2-SILVA_16S-V3-V4_study_summary.tsv', '6', /DADA2, SILVA.*region 16S V3 V4$/],
  ['SRP1_DADA2-PR2_18S-V9_study_summary.tsv', '6', /DADA2, PR2/], ['SRP1_PR2_study_summary.tsv', '6', /^protists/], ['SRP1_motus_study_summary.tsv', '6', /mOTUs/],
] as const) {
  const t = describeTable(name);
  assert.equal(t.pipeline, pipeline, name);
  assert.match(t.marker, marker, name);
}
{
  const six = (name: string) => file(name, 'study-summaries/');
  answer((u) => (u.pathname.endsWith('/studies/MGYS00000006') ? json({ accession: 'MGYS00000006', title: 'Reef', ena_accessions: [], downloads: [file(TABLE), six('ERP1_PR2_study_summary.tsv'), six('ERP1_DADA2-SILVA_16S-V4_study_summary.tsv'), six('ERP1_SILVA-SSU_study_summary.tsv')] }) : undefined), relay());
  assert.deepEqual((await mgnifyLookup('MGYS00000006'))!.downloads.map((d) => d.file), ['ERP1_SILVA-SSU_study_summary.tsv', 'ERP1_DADA2-SILVA_16S-V4_study_summary.tsv', 'ERP1_PR2_study_summary.tsv', TABLE], 'pipeline 6 before 5, SSU first');
}

// ---------- metadata: ENA, and MGnify where ENA fails ----------
answer(studies, papers, ena(), relay(), table);
const direct = await open();
assert.equal(times('/samples/'), 0, 'ENA has them all, so MGnify is not asked');
assert.deepEqual(direct.metadata.R1, { sample_accession: 'SAMEA1', disease: 'yes', sample_title: 't1', run_accession: 'R1', sequencing_type: 'Amplicon', instrument: 'MiSeq' });
assert.match(direct.notes[0], /European Nucleotide Archive/);
const p = direct.provenance!;
assert.deepEqual([p.source, p.accessions, p.pipeline, p.publications], ['mgnify', ['MGYS00000001', 'ERP1', 'PRJEB100'], 'MGnify pipeline 5.0', [{ text: 'A B. Title. J (2020)', doi: '10.1/x', pmid: '7' }]]);
assert.match(p.files![TABLE], /^[0-9a-f]{64}$/);
assert.equal(p.settings!.Table, TABLE);
assert.deepEqual([p.release, p.settings!['Table last changed']], ['2023-09-03', 'Sun, 03 Sep 2023 02:01:29 GMT'], 'the date that the file server gives');
assert.ok(p.urls.every((u) => u.startsWith('https://')));

for (const [what, source] of [['an error', noEna], ['an answer without one of the samples', ena(2)]] as const) {
  wakeEna();
  answer(studies, papers, source, relay(), table);
  const other = await open();
  assert.deepEqual(other.metadata, direct.metadata, `${what} of ENA: MGnify has the same`);
  assert.deepEqual(other.provenance!.sha256, p.sha256, 'the checksum does not depend on who has answered');
  assert.match(other.notes[0], /Sample metadata from MGnify/);
  const before = times('/ena/');
  await open();
  assert.equal(times('/ena/'), before, 'ENA is left in peace for a while');
}
answer(studies, papers, relay(false), table);
const noRuns = await open();
assert.match(noRuns.notes[0], /The list of runs could not be read: MGnify has a problem\. 3 of 3 samples are therefore in no group/);
answer(studies, papers, table, (u) => (u.pathname.endsWith('/analyses/') ? json({ count: 0, items: [] }) : u.pathname.endsWith('/samples/') ? json({ count: 1, items: [{ accession: 'R1', metadata: { site: 'gut' } }] }) : undefined));
assert.match((await open()).notes[0], /2 of 3 samples have no metadata from MGnify/);

// ---------- links ----------
answer(studies, papers, relay(), table);
for (const old of [`/proxy/mgnify-files/ERP1/version_5.0/project-summary/${TABLE}`, `/proxy/mgnify/studies/MGYS00000001/pipelines/5.0/file/${TABLE}`, `${EBI}/metagenomics/api/v1/studies/MGYS00000001/pipelines/5.0/file/${TABLE}`]) {
  const ds = await open(old);
  assert.deepEqual(ds.counts, direct.counts, old);
  assert.equal((ds.ref as { tableUrl: string }).tableUrl, `${FILES}ERP1/version_5.0/project-summary/${TABLE}`, 'a new link has the present address');
}
assert.match((await open(`/proxy/mgnify/studies/MGYS00000001/pipelines/5.0/file/${PHYLUM}`)).provenance!.urls[1], /phylum/, 'also a table that is not offered any more');
await assert.rejects(open(`${EBI}/metagenomics/api/v1/studies/MGYS00000001/pipelines/3.0/file/gone.tsv`), /earlier interface of MGnify.*“gone\.tsv” is no longer/);
assert.equal(times('/api/v1/'), 0, 'the first interface is not asked');
for (const bad of ['https://example.org/x.tsv', 'https://ftp.ebi.ac.uk/pub/other/x.tsv', `${FILES}../../x.tsv`, 'https://ftp.ebi.ac.uk.example.org/pub/databases/metagenomics/mgnify_results/x', '/api/v1/share/x', '/proxy/mgnify-files/../other', '/relay/curated/x', 'javascript:alert(1)'])
  assert.throws(() => assertMgnifyUrl(bad), /outside MGnify/, bad);

answer(studies, papers, relay(), (u) => (u.href.startsWith(FILES) ? new Response('taxonomy\tR1\tR2\n') : undefined));
await assert.rejects(open(), /is empty/);
const stop = new AbortController();
answer(studies, papers, relay(), (u) => { if (u.href.startsWith(FILES)) stop.abort(new Error('left')); return undefined; });
await assert.rejects(open(undefined, stop.signal), /left/);

// ---------- networks for other tools ----------
const sent: { url: string; body: any }[] = [];
const tool = (r: () => Response) => answer((u, body) => { sent.push({ url: u.href, body: JSON.parse(body) }); return r(); });
tool(() => json({ url: 'https://www.arena3d.org/?f=1' }));
assert.equal((await sendToArena3d([{ source: 'a', target: 'b' }, { source: 'a', target: 'c', weight: 0.5, sourceLayer: 'X', targetLayer: 'Y' }])).url, 'https://www.arena3d.org/?f=1');
assert.deepEqual(sent[0], { url: 'https://www.arena3d.org/api/open', body: { layout: 'Fruchterman-Reingold', edges: [{ source: 'a', target: 'b', source_layer: 'Network', target_layer: 'Network' }, { source: 'a', target: 'c', source_layer: 'X', target_layer: 'Y', weight: 0.5 }] } });
await assert.rejects(sendToArena3d(Array.from({ length: 10_001 }, () => ({ source: 'a', target: 'b' }))), /at most 10,000 edges, and this network has 10,001/);
assert.equal(sent.length, 1, 'a network that is too large is not sent');
tool(() => json({ url: 'https://normaviz.org/?t=1', expiresInHours: 24 }));
assert.equal((await sendToNorma('n', [{ source: 'a', target: 'b', weight: 2 }, { source: 'a', target: 'a' }], { g: ['a'] })).expires, '24 hours');
assert.deepEqual(sent[1].body, { name: 'n', edges: [{ source: 'a', target: 'b' }], groups: { g: ['a'] } });
tool(() => json({ message: 'Too many payloads are held for your address.' }, 429));
await assert.rejects(sendToNorma('n', [{ source: 'a', target: 'b' }], {}), /Too many payloads/);
tool(() => new Response('', { status: 429 }));
await assert.rejects(sendToArena3d([{ source: 'a', target: 'b' }]), /too many networks from your internet address/);
for (const url of ['https://notarena3d.org/x', 'http://www.arena3d.org/x', 'https://example.org', undefined]) {
  tool(() => json({ url }));
  await assert.rejects(sendToArena3d([{ source: 'a', target: 'b' }]), /did not return a link of its own/, String(url));
}
tool(() => json({ error: 'iTOL: ERR 3 wrong key' }, 502));
await assert.rejects(sendToItol({ apiKey: 'k', projectName: 'p', treeName: 't', files: [] }), /wrong key/);
assert.match(sent.at(-1)!.url, /^http:\/\/localhost\/api\/v1\/send\/itol$/);

console.log('MGnify and networks for other tools: all checks passed');
