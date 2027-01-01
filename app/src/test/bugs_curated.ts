// curatedMetagenomicData: the list from the files of the package, studies as one table, samples that are there twice, the record,
// files that were downloaded by hand, and what is refused.
import assert from 'node:assert/strict';
import { cautions, importCurated, importCuratedFiles, officialFile, repeats, summary } from '../lib/io/curated';
import { readList, readStudies } from '../lib/io/curated.worker';
import { curated } from '../../server/relays/curated';
import { CATALOGUE, DESCRIPTION, fixture, PAPERS } from './curatedFixture';

const metadata = fixture('sampleMetadata.rda'), ALPHA = 'AlphaA_2020', BETA = 'Beta-BetaB_2021', GAMMA = 'GammaC_2019_a';
const dates: Record<string, string> = { [ALPHA]: '2021-10-14' }, name = (s: string) => `${dates[s] ?? '2021-03-31'}.${s}.relative_abundance.rda`;

// ---- the list ----
const ix = readList({ metadata, catalogue: CATALOGUE, description: DESCRIPTION }), of = (s: string) => ix.studies.find((x) => x.study === s)!;
assert.deepEqual([ix.version, ix.profiler], ['9.8.7', 'MetaPhlAn 3']);
assert.deepEqual(ix.studies.map((s) => s.study), [ALPHA, BETA, 'FrankelAE_2017', GAMMA, 'LargeL_2022', 'LeeKA_2022', 'WindTT_2020'], 'only studies with metadata and a profile');
assert.equal(of(ALPHA).date, '2021-10-14', 'the newest profile, not the newest file of another kind');
assert.deepEqual(of(GAMMA).sites, { skin: { samples: 4, people: 2, conditions: { IBD: 4 } }, stool: { samples: 5, people: 3, conditions: { IBD: 5 } } });
assert.ok(of(BETA).fields.includes('smoker') && !of(ALPHA).fields.includes('smoker'), 'fields with a value');
for (const s of ix.studies) assert.ok(!s.fields.some((f) => /HLA|family|location/.test(f)), 'no genotype, family or place');
// before the files are read, one pair is known by its sequencing run
assert.deepEqual(ix.shared.map((x) => [x.studies, x.samples]), [[[ALPHA, BETA], [['A10', 'B14']]]]);
assert.equal(summary(ix, [ALPHA, BETA], 'stool').samples, 25);
assert.equal(repeats(ix, [BETA, ALPHA], '')[0].out, 0, 'the study with fewer conditions gives its copies away');
for (const say of [/2 body sites \(skin, stool\)/, /9 samples of 3 people/]) assert.match(cautions(ix, [GAMMA], '').join(' '), say);
assert.throws(() => readList({ metadata, catalogue: '<html>', description: DESCRIPTION }), /list of files does not have/);
assert.throws(() => readList({ metadata: fixture(name(ALPHA)), catalogue: CATALOGUE, description: DESCRIPTION }), /sample metadata do not have/);

// ---- the tables ----
const file = (s: string, study: string | undefined = s) => ({ label: s, study, bytes: fixture(name(s)) });
const two = readStudies({ files: [file(ALPHA), file(BETA)], metadata, site: 'stool' });
assert.deepEqual(two.shared[0].samples.map((p) => p.join('=')).sort(), ['A07=B11', 'A08=B12', 'A09=B13', 'A10=B14'], 'three by profile, one by run');
const c = readStudies({ files: [file(GAMMA)], metadata, site: '' });
assert.deepEqual(c.samples.map((s) => s.id), ['g1', 'g2', 'g3', 'g4', 'skin1', 'skin2', 'skin3'], 'g5 is g4 again');
assert.deepEqual([c.copies, c.unmatched], [{ [GAMMA]: 1 }, { [GAMMA]: { profiles: 1, rows: 1 } }]);
assert.ok(!('BMI' in c.fields) && !('location' in c.fields));
for (let j = 0; j < 7; j++) assert.ok(Math.abs(c.species.reduce((t, _, i) => t + c.values[i * 7 + j], 0) - 100) < 1e-6);
assert.throws(() => readStudies({ files: [file(ALPHA, BETA)], metadata, site: '' }), /holds “2021-10-14.AlphaA_2020.relative_abundance”/, 'another study than the one that was asked for');
const cut = fixture(name(ALPHA)).subarray(0, 2000);
assert.throws(() => readStudies({ files: [{ label: 'x.rda', bytes: cut }], metadata, site: '' }), /^Error: x\.rda: The bzip2 file is damaged/);

// ---- the whole way, with a stand-in for the sources ----
let down = '';
const asked: string[] = [];
globalThis.fetch = (async (input: string) => {
  const url = String(input);
  asked.push(url);
  if (down && url.includes(down)) return new Response('{"error":"Not now."}', { status: 403, headers: { 'content-type': 'application/json' } });
  const body = url.includes('/relay/curated/') ? fixture(url.replace(/.*\/(20[\d-]+)\/(.*)$/, '$1.$2')) : url.endsWith('sampleMetadata.rda') ? metadata : url.endsWith('metadata.csv') ? CATALOGUE : url.endsWith('DESCRIPTION') ? DESCRIPTION : JSON.stringify(PAPERS);
  return new Response(body as BodyInit);
}) as typeof fetch;

down = 'sampleMetadata';
await assert.rejects(importCurated([ALPHA], 'stool'), /Not now/);
const bare = await importCuratedFiles([new File([fixture(name(GAMMA)) as BlobPart], 'download (1).rda')], 'stool');
assert.deepEqual([bare.samples.length, bare.metaFields], [9, ['study']], 'without the metadata every profile opens');
assert.match(bare.notes.join(' '), /sample metadata of the collection could not be read/);
down = '';

const steps: number[] = [];
const ds = await importCurated([ALPHA, BETA], 'stool', (_, done) => { if (done !== undefined) steps.push(done); });
assert.ok(steps.every((x, i) => x >= 0 && x <= 1 && (!i || x >= steps[i - 1])), 'the bar never goes back');
assert.equal(ds.samples.length, 12 + 14 - 4);
assert.ok(!ds.samples.includes('A07') && ds.samples.includes('B11'), 'kept in the study with more conditions');
assert.equal(ds.metaFields[0], 'condition');
assert.match((await importCurated([GAMMA], '')).notes.join('\n'), /Left out: 1 profile that has no metadata under its name \(GammaC_2019_a\), 1 sample that has metadata but no profile \(GammaC_2019_a\)/);
assert.deepEqual(ds.ref, { kind: 'curated', studies: [ALPHA, BETA], site: 'stool' });
assert.match(ds.notes.join('\n'), /4 samples are in both AlphaA_2020 and Beta-BetaB_2021\. Each is used once, as part of Beta-BetaB_2021/);
assert.match(ds.notes.join('\n'), /AlphaA_2020, Alpha A et al\. 2020, PMID 11111111; Beta-BetaB_2021, Beta Consortium 2021, PMID 22222222/);
assert.ok(!Object.keys(ds.metadata.B11).some((f) => /HLA|family|location/.test(f)));
const p = ds.provenance!;
assert.deepEqual([p.source, p.release, p.pipeline, p.accessions], ['curated', '9.8.7', 'MetaPhlAn 3', [ALPHA, BETA]]);
assert.ok(p.urls.includes(officialFile('2021-10-14', ALPHA)) && p.urls.every((u) => u.startsWith('https://')));
assert.deepEqual(Object.keys(p.files!), ['sampleMetadata.rda', 'metadata.csv', 'DESCRIPTION', name(ALPHA), name(BETA)]);
assert.deepEqual(p.publications![0], { pmid: '11111111', text: 'Alpha A et al. A made-up study of Genus & tumours. J Tests (2020)', doi: '10.1000/alpha' });
assert.equal((await importCurated([BETA, ALPHA], 'stool')).provenance!.sha256!.table, p.sha256!.table, 'the order of the choice does not matter');

// Europe PMC is not needed
down = 'europepmc';
assert.match((await importCurated([GAMMA], 'skin')).notes.join(' '), /GammaC_2019_a, PMID 33333333/);
down = '';

// files that were downloaded by hand give the same table, whatever their names are
const own = (s: string, as: string) => new File([fixture(name(s)) as BlobPart], as);
const again = await importCuratedFiles([own(ALPHA, 'a.rda'), own(BETA, 'b (2).RDA')], 'stool');
assert.deepEqual([again.provenance!.sha256, again.ref], [p.sha256, { kind: 'upload' }]);
await assert.rejects(importCuratedFiles([own(ALPHA, 'a.tsv')], ''), /a\.tsv was not opened/);
await assert.rejects(importCuratedFiles([new File(['<html>'], 'a.rda')], ''), /inside it is not a file/);
await assert.rejects(importCuratedFiles([own(ALPHA, 'a.rda'), own(ALPHA, 'b.rda')], ''), /two files of AlphaA_2020/);
await assert.rejects(importCuratedFiles([new File([metadata as BlobPart], 'sampleMetadata.rda')], ''), /^Error: sampleMetadata\.rda: The file has no matrix/);

await assert.rejects(importCurated([], ''), /at least one/);
await assert.rejects(importCurated(['Nobody_2000'], ''), /no study named Nobody_2000/);
await assert.rejects(importCurated([ALPHA], 'skin'), /no samples of the body site skin/);
await assert.rejects(importCurated(['LargeL_2022'], 'stool'), /At most 3,000/);
const stop = new AbortController();
stop.abort(new Error('left'));
await assert.rejects(importCurated([ALPHA], 'stool', undefined, stop.signal), /left/);
assert.ok(asked.every((u) => /^(\.\/relay\/curated\/|https:\/\/(raw\.githubusercontent\.com\/waldronlab|www\.ebi\.ac\.uk\/europepmc)\/)/.test(u)), 'nobody else is asked');

// ---- the relay asks for one file only, at an address that it makes itself ----
const relayed: string[] = [], answer = (status: number) => async (q: { url: string }) => { relayed.push(q.url); return { status, body: Buffer.from('BZh') }; };
const relay = (path: string, status = 200) => curated(new URL(path, 'http://localhost'), answer(status));
assert.equal((await relay(`/relay/curated/2021-10-14/${ALPHA}.relative_abundance.rda`)).body.toString(), 'BZh');
assert.deepEqual(relayed, [officialFile('2021-10-14', ALPHA)]);
for (const bad of ['2021-10-14/../x.relative_abundance.rda', `2021-10-14/${ALPHA}.gene_families.rda`, `x/${ALPHA}.relative_abundance.rda`, `2021-10-14/${ALPHA}%2f.relative_abundance.rda`, '']) await assert.rejects(relay(`/relay/curated/${bad}`), /no such file/);
assert.equal(relayed.length, 1);
await assert.rejects(relay(`/relay/curated/2021-10-14/${ALPHA}.relative_abundance.rda`, 404), /has no profile/);
await assert.rejects(relay(`/relay/curated/2021-10-14/${ALPHA}.relative_abundance.rda`, 301), /error 301/);
process.env.MADAME_CURATED = 'off';
await assert.rejects(relay(`/relay/curated/2021-10-14/${ALPHA}.relative_abundance.rda`), /does not pass on files/);
console.log('curatedMetagenomicData passed');
