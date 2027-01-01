// The API and the saved files with awkward input: what a request that is not as expected gets as an answer, and that a
// damaged session is refused. The server runs here with a stand-in for R and for other sites.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { get, type ClientRequest, type IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { defaultSettings } from '../lib/core/defaults';
import type { Dataset } from '../lib/core/types';
import { strainExample as exampleDataset } from '../lib/core/strains';
import { importMgnify, mgnifyLookup, searchMgnify } from '../lib/io/remote';
import { buildState, decodeState, encodeState } from '../lib/io/share';
import { arena3dTsv } from '../lib/io/networkExport';
import { buildSession, parseSession } from '../lib/io/session';

const folder = mkdtempSync(join(tmpdir(), 'madame-test-'));
const PORT = 47356, API = `http://127.0.0.1:${PORT}/api/v1`;

// ---------- a damaged part of a session is found when the file is opened, not when its page stops ----------
{
  const ds = exampleDataset(), n = ds.features.length;
  const save = (part: Partial<Dataset>) => { const d = { ...ds, ...part }; return JSON.stringify(buildSession({ ds: d, st: defaultSettings(ds), tab: 'data', selected: new Set(), lists: [], palette: 'madame' })); };
  const whole: Partial<Dataset> = {
    rankNames: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], omics: [{ name: 'M', features: ['x'], samples: ds.samples, values: [ds.samples.map(() => 1)] }],
    growth: { source: 'CoPTR', samples: ds.samples, values: {} }, mags: {}, magFunctions: { source: 'DRAM', names: ['x'], values: {} }, assembly: { [ds.samples[0]]: { N50: 5 } },
    copyNumbers: Object.fromEntries(ds.features.map((f) => [f, { cn: 2, rank: 'Domain', name: 'Bacteria' }])), resistome: { hits: [], plasmids: [], sources: [] }, strains: { measure: 'ani', species: {}, sources: [] },
    batchCorrection: { field: 'x', covariates: [], nAdjusted: 1, original: ds.counts },
  };
  const { dataset } = parseSession(save(whole));
  for (const k of Object.keys(whole) as (keyof Dataset)[]) {
    assert.deepEqual(dataset[k], whole[k], k);
    for (const bad of [5, 'x', [null], { a: null }]) assert.throws(() => parseSession(save({ [k]: bad } as Partial<Dataset>)), /session file is damaged: the part with the/, `${k} ${JSON.stringify(bad)}`);
  }
  assert.throws(() => parseSession(save({ batchCorrection: { ...whole.batchCorrection!, original: ds.counts.slice(1) } })), /batch correction is incomplete/);
  assert.equal(parseSession(save({})).dataset.features.length, n);
}

// a link that was cut off says so in words, wherever it ends
{
  const ds = exampleDataset(), token = await encodeState(buildState({ ds, st: defaultSettings(ds), tab: 'beta', selected: new Set(), lists: [], palette: 'madame' }));
  assert.equal((await decodeState(token)).tab, 'beta');
  for (const part of [0.1, 0.5, 0.95]) await assert.rejects(decodeState(token.slice(0, Math.round(token.length * part))), /This shared link is incomplete or damaged/);
}

// the log of nginx leaves out every address that opens a snapshot or an R job, in all the forms that the server accepts
{
  const rules = [...readFileSync('../deploy/nginx.conf.example', 'utf8').matchAll(/^ +~(\S+) +(\S+);/gm)].map(([, test, path]) => ({ test: new RegExp(test), path }));
  const logged = (uri: string) => rules.find((r) => r.test.test(uri))?.path ?? uri;
  for (const uri of ['/s/SECRET', '/api/share/SECRET', '/api/v1/share/SECRET', '/api/r/jobs/SECRET', '/api/v1/r/jobs/SECRET', '/relay/qiita/SECRET']) assert.ok(!logged(uri).includes('SECRET'), uri);
  assert.equal(logged('/api/v1/health'), '/api/v1/health');
}

// weights keep their size: the zeros at the end of 1000 or 1e-10 are not decimals
assert.deepEqual(arena3dTsv([1000, 1e-10, 0.25, 100, 0, 0.123456].map((weight) => ({ source: 'a', target: 'b', weight }))).trim().split('\n').slice(1).map((l) => Number(l.split('\t')[2])), [1000, 1e-10, 0.25, 100, 0, 0.1235]);

// ---------- a study of MGnify in which the metadata do not cover every sample ----------
{
  const web = globalThis.fetch;
  const file = 'ERP1_taxonomy_abundances_SSU_v5.0.tsv', address = `https://ftp.ebi.ac.uk/pub/databases/metagenomics/mgnify_results/${file}`;
  const record = { accession: 'MGYS00000001', title: 'Study', ena_accessions: [], downloads: [{ file_type: 'tsv', download_type: 'Taxonomic analysis', alias: file, url: address }] };
  globalThis.fetch = (async (url: string) => {
    if (String(url) === address) return new Response('#SampleID\tS1\tS2\tS3\nk__Bacteria;p__A\t1\t2\t3\nk__Bacteria;p__B\t4\t5\t6\n');
    const items = /\/samples\//.test(url) ? [{ accession: 'S1', metadata: { site: 'gut' } }] : [];
    return new Response(JSON.stringify(/\/MGYS\d+$/.test(url) ? record : { count: items.length, items }), { headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  const ds = await importMgnify('PRJ1', 'MGYS00000001', 'Study', address, 'phylum');
  // MGnify is under maintenance, or the relay says why it does not answer
  globalThis.fetch = (async () => new Response('<html>Maintenance</html>', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })) as typeof fetch;
  await assert.rejects(searchMgnify({ search: 'maintenance' }), /MGnify/);
  await assert.rejects(mgnifyLookup('PRJNA111'), /MGnify/);
  globalThis.fetch = (async () => new Response('{"error":"The relay is busy."}', { status: 403, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;
  await assert.rejects(mgnifyLookup('PRJNA222'), /The relay is busy/);
  globalThis.fetch = web;
  assert.equal(ds.metadata.S1.site, 'gut');
  assert.match(ds.notes[0], /2 of 3 samples have no metadata from MGnify/);
}

// ---------- the server, with stand-ins ----------
// this "Rscript" lists every package, and as a job writes LinDA results, or sleeps when it was asked for ALDEx2 too
const script = join(folder, 'Rscript');
writeFileSync(script, `#!/bin/sh
if [ "$1" = "-e" ]; then echo "R version 4"; for p in ANCOMBC maaslin3 MicrobiomeStat ALDEx2 jsonlite phyloseq; do echo "$p 1.0"; done; exit 0; fi
mkdir -p "$3/results"
if ! grep -q ancombc2 "$3/spec.json"; then printf 'feature\\teffect\\tse\\tp\\tq\\textra\\nF1\\t1\\t1\\t0.5\\t0.5\\t\\n' > "$3/results/linda.tsv"; fi
if grep -q aldex2 "$3/spec.json"; then exec sleep 20; fi
`);
chmodSync(script, 0o700);
Object.assign(process.env, { PORT: String(PORT), MADAME_R: 'on', MADAME_RSCRIPT: script, MADAME_R_TIMEOUT_S: '1', MADAME_SHARE_MAX_MB: '5 MB', MADAME_SHARE_DIR: join(folder, 'shares'), MADAME_STATIC: folder, MADAME_API_PER_MIN: '1000', MADAME_RELAY_MB: '40' });
const http = globalThis.fetch;
let answer = '', reachable = true;
globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
  if (String(url).startsWith(new URL(API).origin)) return http(url, init);
  if (!reachable) throw new TypeError('fetch failed'); // as fetch does without a connection
  return Object.defineProperty(new Response(answer, { headers: { 'Content-Type': 'application/json' } }), 'url', { value: String(url) });
}) as typeof fetch;
const logError = console.error;
const surprises: unknown[] = [];
console.error = (e) => { if (e instanceof Error) surprises.push(e.message); }; // the server logs what it answers with 500

const post = async (path: string, body: unknown) => {
  const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: r.status, body: await r.json() as any };
};
const finished = async (id: string) => {
  for (let i = 0; i < 100; i++) {
    const j = await (await fetch(`${API}/r/jobs/${id}`)).json() as any;
    if (j.status === 'done' || j.status === 'error') return j;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw Error('the job did not finish');
};

try {
  const server = join(folder, 'api.mjs');
  execFileSync('node_modules/.bin/esbuild', ['server/index.ts', '--bundle', '--platform=node', '--format=esm', '--target=node20', '--log-level=warning', `--outfile=${server}`]);
  await import(pathToFileURL(server).href);
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${API}/r/status`)).ok) break; } catch (e) { if (i > 50) throw e; }
    await new Promise((r) => setTimeout(r, 50));
  }

  // a limit that is not a number is the usual limit, not none
  assert.equal((await (await fetch(`${API}/health`)).json() as any).snapshots.maxMB, 20);

  // analyses
  const kept = async (type: string, body: string) => (await (await fetch(`${API}/summary`, { method: 'POST', headers: { 'Content-Type': type }, body })).json() as any).samples?.kept;
  assert.equal(await kept('application/json', '\ufeff{"example":true}'), 50, 'JSON that starts with a byte order mark');
  const part = (disposition: string, text: string) => `--x\r\nContent-Disposition: form-data; ${disposition}\r\n\r\n${text}\r\n`;
  const table = 'taxon\ts1\ts2\ts3\nk__B; g__A\t4000\t5000\t6000\nk__B; g__C\t4000\t5000\t6000\n';
  const biom = '\ufeff{"rows":[{"id":"a"},{"id":"b"}],"columns":[{"id":"s1"},{"id":"s2"},{"id":"s3"}],"matrix_type":"dense","shape":[2,3],"data":[[4000,5000,6000],[4000,5000,6000]]}';
  assert.equal(await kept('multipart/form-data; boundary=x', part('name="table"; filename="t.biom"', biom) + '--x--'), 3, 'a BIOM file that starts with a byte order mark');
  assert.match((await post('/send/itol', '\ufeff{}')).body.error, /API key/, 'the mark in front of other JSON');
  assert.equal(await kept('multipart/form-data; boundary=x', part('filename="t.tsv"; name="table"', table) + '--x--'), 3, 'the file name before the field name');

  // R jobs: every input that R cannot use is refused with a reason
  const samples = ['a', 'b', 'c', 'd'];
  const job = { taxa: ['t1', 't2'], samples, counts: [[5, 6, 7, 8], [1, 2, 3, 4]], main: 'g', mainType: 'categorical', reference: 'x', contrast: 'y', methods: ['linda'],
    metadata: Object.fromEntries(samples.map((s, i) => [s, { g: i < 2 ? 'x' : 'y', age: String(20 + i), n: i }])) };
  const numeric = { ...job, main: 'age', mainType: 'numeric', reference: undefined, contrast: undefined };
  for (const [what, body, reason] of [
    ['no object', 'null', /JSON object/], ['methods not a list', { ...job, methods: 5 }, /methods must/], ['methods missing', { ...job, methods: undefined }, /methods must/],
    ['an unknown type', { ...job, mainType: 'x' }, /mainType/], ['no type', { ...job, mainType: undefined }, /mainType/],
    ['text as a number', { ...numeric, main: 'g' }, /number.*"x"/], ['a number without an end', { ...numeric, metadata: { ...job.metadata, a: { age: 'Infinity' } } }, /number/],
    ['proportions', { ...job, counts: [[0.1, 0.2, 0.3, 0.4], [0.9, 0.8, 0.7, 0.6]] }, /read counts/], ['alpha', { ...job, alpha: 7 }, /alpha/],
  ] as [string, unknown, RegExp][]) {
    const r = await post('/r/jobs', body);
    assert.equal(r.status, 400, `${what}: ${JSON.stringify(r.body)}`);
    assert.match(r.body.error, reason, what);
  }
  const ok = await post('/r/jobs', { ...job, main: 'n', mainType: 'numeric', reference: undefined, contrast: undefined });
  assert.equal(ok.status, 202, `numbers as numbers: ${JSON.stringify(ok.body)}`);
  assert.equal((await finished(ok.body.id)).results.linda[0].effect, 1);

  // a job that takes too long says so, for each method that has no result
  const some = await finished((await post('/r/jobs', { ...job, methods: ['linda', 'aldex2'] })).body.id);
  assert.equal(some.status, 'done');
  assert.match(some.failed.aldex2, /^Stopped after 1 s/);
  const none = await finished((await post('/r/jobs', { ...job, methods: ['ancombc2', 'aldex2'] })).body.id);
  assert.equal(none.status, 'error');
  assert.match(none.error, /^Stopped after 1 s/);

  // sending a tree to iTOL
  const tree = { apiKey: 'k', projectName: 'p', files: [{ name: 'a.tree', content: '(a,b);' }] };
  assert.equal((await post('/send/itol', { ...tree, files: [...tree.files, null] })).status, 400);

  // answers of MGnify that are not as documented
  const relay = `${new URL(API).origin}/relay/mgnify/studies/MGYS0000000`;
  for (const [k, text] of ['<html>Maintenance</html>', ''].entries()) {
    answer = text;
    const r = await fetch(relay + k);
    assert.equal(r.status, 502, `MGnify answers ${text}`);
    assert.match((await r.json() as any).error, /MGnify/);
  }
  // an answer is held in memory until the visitor has taken it, so one who does not read cannot ask for more and more
  answer = JSON.stringify({ items: ['x'.repeat(12e6)] });
  const idle: ClientRequest[] = [];
  const open = (path: string) => new Promise<IncomingMessage>((ok, fail) => { idle.push(get(path, ok).on('error', fail)); });
  assert.equal((await open(`${relay}3`)).statusCode, 200);
  const more = await open(`${relay}4`);
  assert.deepEqual([more.statusCode, more.headers['retry-after']], [429, '60']);
  for (const x of idle) x.on('error', () => {}).destroy();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await (await fetch(`${relay}5`)).arrayBuffer()).byteLength, answer.length, 'the memory is free again');

  // a service that cannot be reached is not an error of this server
  reachable = false;
  const silent = await fetch(`${relay}6`);
  assert.equal(silent.status, 502);
  assert.match((await silent.json() as any).error, /MGnify could not be reached/);
  const itol = await post('/send/itol', tree);
  assert.equal(itol.status, 502);
  assert.match(itol.body.error, /could not be reached/);
  assert.deepEqual(surprises, []);
} finally {
  console.error = logError;
  for (const f of [folder, join(tmpdir(), `madame-r-${PORT}`)]) rmSync(f, { recursive: true, force: true });
}
console.log('Server and saved files: all checks passed');
process.exit(0);
