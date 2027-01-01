// The server with the input that the bug hunt of January 2027 found wrong: files that arrive damaged or in another encoding,
// defaults of a comparison, R jobs with numbers and missing values, and what happens when a source or the server itself stops.
// The server runs as a program of its own, with stand-ins for R and for other sites. Where R and MaAsLin 3 are installed, a job
// with a number is also compared with the packages themselves.
import { strict as assert } from 'node:assert';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openapi } from '../../server/openapi';
import { referenceOf } from '../lib/core/defaults';

const PORT = 30_100 + (process.pid % 2_500), // each run has its own
   ORIGIN = `http://127.0.0.1:${PORT}`, API = `${ORIGIN}/api/v1`;
const folder = mkdtempSync(join(tmpdir(), 'madame-hunt2-')), at = (name: string) => join(folder, name);
for (const d of ['app', 'tmp', 'shares']) mkdirSync(at(d));
writeFileSync(at('app/index.html'), '<!doctype html><title>x</title>');
writeFileSync(at('app/.DS_Store'), 'names of files');

// other sites answer with what stands in answer.json, and the clock goes two hours ahead once there is a file "later"
writeFileSync(at('stand-in.mjs'), `
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
globalThis.fetch = async (url) => { appendFileSync(${JSON.stringify(at('asked'))}, url + '\\n'); return new Response(readFileSync(${JSON.stringify(at('answer'))}), { headers: { 'Content-Type': 'application/json' } }); };
const interval = globalThis.setInterval, now = Date.now;
globalThis.setInterval = (f, ms, ...rest) => interval(f, ms >= 60_000 ? 40 : ms, ...rest);
Date.now = () => now() + (existsSync(${JSON.stringify(at('later'))}) ? 7_200_000 : 0);
`);
// this "Rscript" keeps what it was given, and waits when it was asked for ALDEx2
writeFileSync(at('Rscript'), `#!/bin/sh
if [ "$1" = "-e" ]; then echo "R version 4"; for p in ANCOMBC maaslin3 MicrobiomeStat ALDEx2 jsonlite phyloseq; do echo "$p 1.0"; done; exit 0; fi
cp "$3/spec.json" "$3/meta.tsv" ${JSON.stringify(folder)}
if grep -q aldex2 "$3/spec.json"; then echo $$ > ${JSON.stringify(at('pid'))}; exec sleep 30; fi
mkdir -p "$3/results"; printf 'feature\\teffect\\tse\\tp\\tq\\textra\\nF1\\t1\\t1\\t0.5\\t0.5\\t\\n' > "$3/results/linda.tsv"
`);
chmodSync(at('Rscript'), 0o700);

const program = at('api.mjs');
execFileSync('node_modules/.bin/esbuild', ['server/index.ts', '--bundle', '--platform=node', '--format=esm', '--target=node20', '--log-level=warning', `--outfile=${program}`]);
let log = '', child: ChildProcess;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (what: string, test: () => unknown) => { for (let i = 0; !(await test()); i++) { assert.ok(i < 400, `${what}: ${log}`); await pause(25); } };
const start = async (env: Record<string, string> = {}) => {
  child = spawn(process.execPath, ['--import', at('stand-in.mjs'), program], { env: { ...process.env, PORT: String(PORT), MADAME_STATIC: at('app'), MADAME_SHARE_DIR: at('shares'), TMPDIR: at('tmp'), MADAME_R: 'on', MADAME_RSCRIPT: at('Rscript'), MADAME_API_PER_MIN: '10000', MADAME_R_PER_HOUR: '10000', MADAME_R_PER_IP: '5', ...env } });
  for (const s of [child.stdout!, child.stderr!]) s.on('data', (d) => { log += d; });
  await until('the server did not start', () => fetch(`${API}/health`).then((r) => r.ok, () => false));
};
const stop = async () => { const gone = new Promise((r) => child.once('close', r)); child.kill('SIGTERM'); await gone; };

const send = async (path: string, body: BodyInit, type = 'application/json') => { const r = await fetch(API + path, { method: 'POST', headers: { 'Content-Type': type }, body }); return { status: r.status, body: await r.json() as any }; };
const post = (path: string, body: unknown) => send(path, JSON.stringify(body));
const CRLF = '\r\n', part = (disposition: string, text: string) => `--x${CRLF}Content-Disposition: form-data; ${disposition}${CRLF}${CRLF}${text}${CRLF}`;
const form = (text: string, path = '/summary') => send(path, text, 'multipart/form-data; boundary=x');
const sheet = (rows: unknown[][]) => rows.map((r) => r.join('\t')).join('\n') + '\n';

const own = openapi.components.examples.ownTable.value, biom = JSON.stringify(openapi.components.examples.biom.value), S = Array.from({ length: 8 }, (_, j) => `s${j + 1}`);
const meta = (fields: Record<string, (j: number) => unknown>) => sheet([['sample', ...Object.keys(fields)], ...S.map((s, j) => [s, ...Object.values(fields).map((f) => f(j))])]);

try {
  await start();

  // ---------- files ----------
  // metadata are added to those of a BIOM file, sample by sample, as in the app
  {
    const both = part('name="table"; filename="t.biom"', biom) + part('name="metadata"; filename="m.tsv"', meta({ age: (j) => 30 + j })) + '--x--';
    const { body } = await form(both);
    assert.deepEqual(body.metadataFields, ['group', 'age']);
    assert.deepEqual(body.groups, { healthy: 4, ill: 4 }, 'the groups of the BIOM file are still there');
    assert.equal((await form(both, '/differential?groupField=group&groupA=healthy&groupB=ill')).status, 200);
  }
  // letters that are not UTF-8: two names become one, which the answer has to say
  {
    const latin = Buffer.from('taxon\ts1\ts2\nBl\xe4utia\t5000\t6000\nBl\xf6utia\t7000\t8000\nDorea\t100\t100\n', 'latin1');
    for (const r of [await send('/summary', latin, 'text/plain'), await send('/summary', Buffer.concat([Buffer.from(`--x${CRLF}Content-Disposition: form-data; name="table"; filename="t.tsv"${CRLF}${CRLF}`), latin, Buffer.from(`${CRLF}--x--`)]), 'multipart/form-data; boundary=x')]) {
      assert.equal(r.status, 200);
      assert.ok(r.body.notes.some((n: string) => /letters of the table cannot be read.*UTF-8/.test(n)), JSON.stringify(r.body.notes));
    }
    assert.ok(!(await post('/summary', { table: own.table.replace('Dorea', 'Dörea') })).body.notes.some((n: string) => /cannot be read/.test(n)), 'UTF-8 gets no such note');
  }
  // forms: names without quotation marks, a boundary inside a file, a form that was cut off, an empty file
  {
    const table = part('name="table"; filename="t.tsv"', own.table), metadata = part('name="metadata"; filename="m.tsv"', own.metadata);
    assert.equal((await form(part('name=table; filename=t.tsv', own.table) + '--x--')).body.dataset, 't.tsv');
    assert.equal((await form(part('name="table"; filename="t.tsv"', own.table.replace('Dorea', 'Dorea--x1')) + '--x--')).body.features, 5, 'the boundary counts at the start of a line only');
    for (const text of [table + metadata, table + metadata.slice(0, -40), table]) {
      const r = await form(text);
      assert.equal(r.status, 400, text.slice(-30));
      assert.match(r.body.error, /form is incomplete/);
    }
    assert.match((await form(part('filename="t.tsv"', own.table) + '--x--')).body.error, /part of the form has no name/);
    const empty = await form(table + part('name="metadata"; filename="m.tsv"', '') + '--x--');
    assert.deepEqual([empty.status, empty.body.error], [400, 'm.tsv: This file is empty.']);
    assert.equal((await form(table + part('name="metadata"; filename=""', '') + '--x--')).status, 200, 'the empty field of a web form is no file');
    // the endings that are named are the ones that the API reads
    const ending = await form(part('name="table"; filename="t.dat"', own.table) + '--x--');
    assert.match(ending.body.error, /must end in \.tsv, .*\.json or \.mpa\.$/);
  }
  // what is not a table is called by its name in every form of a request
  for (const [what, bytes, reason] of [['gzip', Buffer.from([0x1f, 0x8b, 8, 0, 10, 13, 10, 9, 1, 2]), /Compressed files/], ['XLSX', Buffer.from('PK\u0003\u0004\n\u0000\u0000\n'), /spreadsheet/], ['UTF-16', Buffer.from(own.table, 'utf16le'), /UTF-16/], ['HTML', Buffer.from('<!doctype html>\n<p>x</p>\n'), /web page/]] as const) {
    for (const r of [await send('/summary', bytes, 'text/plain'), await post('/summary', { table: bytes.toString() })]) { assert.equal(r.status, 400, what); assert.match(r.body.error, reason, what); }
  }
  // the taxonomy file: its confidence can be used, and the note that there is none goes
  {
    const table = sheet([['feature', ...S], ...[1, 2, 3].map((i) => [`asv${i}`, ...S.map((_, j) => 900 + 37 * i * (j + 1))])]);
    const taxonomy = sheet([['Feature ID', 'Taxon', 'Confidence'], ...[['Blautia', .9], ['Roseburia', .5], ['Dorea', .95]].map(([g, c], i) => [`asv${i + 1}`, `d__Bacteria; p__Firmicutes; c__Clostridia; o__Lachnospirales; f__Lachnospiraceae; g__${g}`, c])]);
    const { body } = await post('/composition', { table, taxonomy, settings: { marker: { minConfidence: 0.7 }, minPrevalence: 0 } });
    assert.deepEqual(body.taxa.map((t: any) => t.taxon).sort(), ['Blautia', 'Dorea', 'unclassified Lachnospiraceae'], 'the uncertain genus is cut back to its family');
    assert.ok(body.notes.includes('Taxonomy file matched 3 of 3 features.'));
    assert.ok(!body.notes.some((n: string) => n.startsWith('No taxonomy')), body.notes.join());
    assert.ok(!('copyNumber' in openapi.components.schemas.Settings.properties.marker.properties!), 'no setting is described that the API always refuses');
  }

  // ---------- defaults of a comparison ----------
  {
    assert.deepEqual([['CRC', 'healthy'], ['b', 'a'], [], ['unhealthy', 'x']].map(referenceOf), ['healthy', 'b', '', 'unhealthy']);
    const metadata = meta({ diagnosis: (j) => (j < 4 ? 'CRC' : 'healthy'), sex: (j) => 'MF'[j % 2], age: (j) => 40 + j * j }), ask = (settings: object, path = '/differential') => post(path, { table: own.table, metadata, settings });
    const plain = (await ask({})).body, named = (await ask({ groupField: 'diagnosis' })).body;
    assert.deepEqual(named, plain, 'naming the default field does not turn the comparison round');
    assert.deepEqual([plain.comparison.reference, plain.comparison.compared], ['healthy', 'CRC']);
    assert.equal((await ask({ groupField: 'diagnosis', groupB: 'healthy' })).body.comparison.reference, 'CRC');
    assert.equal((await ask({ groupField: 'diagnosis', groupA: 'CRC' })).body.comparison.compared, 'healthy');
    assert.equal((await ask({ groupA: 'CRC' })).body.comparison.compared, 'healthy', 'also without the field');
    // the variable of a design formula is the field that is compared
    const design = { enabled: true, main: 'sex', covariates: [], block: '', standardise: true };
    const bySex = await ask({ design });
    assert.deepEqual([bySex.status, bySex.body.comparison?.field, bySex.body.comparison?.reference, bySex.body.comparison?.compared], [200, 'sex', 'F', 'M'], JSON.stringify(bySex.body).slice(0, 300));
    assert.equal((await ask({ design, groupA: 'M', groupB: 'F' })).body.comparison.reference, 'M');
    const mixed = await ask({ design, groupField: 'diagnosis' });
    assert.equal(mixed.status, 400);
    assert.match(mixed.body.error, /design compares groups of sex, but groupField is diagnosis/);
    assert.equal((await ask({ design: { ...design, main: 'age' } })).body.comparison.coefficient, 'per SD of age');
    assert.equal((await ask({ design: { ...design, main: 'age' } }, '/summary')).body.settings.groupField, 'diagnosis', 'a number sorts nobody into groups');
  }

  // ---------- numbers and text ----------
  // the share of all other taxa is never below zero, also when every taxon is listed
  {
    const values = [[5, 7, 1, 3, 9, 2, 6, 4], [1, 1, 3, 1, 7, 1, 1, 9], [3, 9, 7, 7, 1, 3, 3, 1], [1, 6, 1, 9, 3, 7, 1, 3], [7, 3, 9, 1, 1, 9, 7, 7]].map((r) => r.map((v) => v * 1111));
    const { body } = await post('/composition', { table: sheet([['taxon', ...S], ...values.map((r, i) => [`t${i}`, ...r])]) });
    assert.deepEqual(body.other, S.map(() => 0));
  }
  // the share of each axis of the PCoA: eigenvalue / sum of all eigenvalues. Bray-Curtis is not Euclidean: a term of the
  // diagonal is negative in this table. The same from vegan 2.7 (eigenvals), ape 5.8 (Relative_eig) and cmdscale of R
  {
    const rows = [[0, 10, 0, 0, 0, 0], [0, 0, 0, 0, 0, 32], [0, 0, 0, 0, 13, 0], [0, 40, 60, 39, 19, 0], [3, 0, 0, 36, 12, 43], [0, 50, 0, 0, 0, 0]];
    const { body } = await post('/beta', { table: sheet([['taxon', ...S.slice(0, 6)], ...rows.map((r, i) => [`t${i}`, ...r])]), settings: { minDepth: 0, minPrevalence: 0 } });
    [0.70297330909, 0.15174896735, 0.08407305608].forEach((v, k) => assert.ok(Math.abs(body.pcoa.explained[k] - v) < 1e-5, `axis ${k + 1}: ${body.pcoa.explained[k]}, vegan ${v}`));
  }
  // very many samples
  {
    const n = 500_000, r = await send('/summary', `taxon${Array.from({ length: n }, (_, j) => `\ts${j}`).join('')}\nA${Array.from({ length: n }, (_, j) => `\t${2000 + (j % 7)}`).join('')}\n`, 'text/plain');
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 200));
    assert.deepEqual([r.body.depth.min, r.body.depth.max], [2000, 2006]);
  }
  // an object where text belongs is a mistake of the request, not of the server
  const odd = { toString: 1 }, file = { name: 'a.tree', content: '(a,b);' }, tree = { apiKey: 'k', projectName: 'p', files: [file] };
  const job = { taxa: ['t1', 't2'], samples: S, counts: [[5, 6, 7, 8, 4, 3, 2, 1], [1, 2, 3, 4, 9, 9, 8, 7]], main: 'g', mainType: 'categorical', reference: 'x', contrast: 'y', methods: ['linda'], metadata: Object.fromEntries(S.map((s, j) => [s, { g: j < 4 ? 'x' : 'y', age: String(20 + 3 * j), sub: `p${j % 4}` }])) };
  for (const [path, body] of [['/summary', { example: true, settings: { distance: odd } }], ['/r/jobs', { ...job, reference: odd }], ['/r/jobs', { ...job, alpha: odd }], ['/r/jobs', { ...job, samples: [odd, ...S.slice(1)] }], ['/r/jobs', { ...job, taxa: [odd, 't2'] }], ['/r/jobs', { ...job, standardise: 'no' }],
    ['/send/itol', { ...tree, apiKey: odd }], ['/send/itol', { ...tree, files: [{ ...file, content: odd }] }], ['/send/itol', { ...tree, files: [file, { ...file, name: odd }] }]] as const) {
    const r = await post(path, body);
    assert.equal(r.status, 400, `${path} ${JSON.stringify(body).slice(0, 200)}: ${JSON.stringify(r.body)}`);
  }

  // ---------- R jobs ----------
  const without = (field: string, value: string) => ({ ...job.metadata, s3: { ...job.metadata.s3, [field]: value } });
  const names = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', 'a', 'b', 'c', 'd'];
  for (const [what, body, reason] of [
    ['NA in a number', { ...job, covariates: ['age'], metadata: without('age', 'NA') }, /^Sample s3 has no value for age/], ['"none" in a number', { ...job, covariates: ['age'], metadata: without('age', 'none') }, /^Sample s3 has no value for age/],
    ['NA in the groups', { ...job, metadata: without('g', 'unknown') }, /^Sample s3 has no value for g/], ['no subject', { ...job, block: 'sub', metadata: without('sub', 'none') }, /^Sample s3 has no value for sub/],
    ['NA in the number of interest', { ...job, main: 'age', mainType: 'numeric', metadata: without('age', 'n/a') }, /^Sample s3 has no value for age/],
    ['names that every object has', { ...job, samples: names, metadata: {}, main: 'name', reference: 'Object', contrast: 'toString' }, /^Sample constructor has no value for name/],
  ] as const) {
    const r = await post('/r/jobs', body);
    assert.equal(r.status, 422, `${what}: ${JSON.stringify(r.body)}`);
    assert.match(r.body.error, reason, what);
  }
  const state = async (id: string) => { const r = await fetch(`${API}/r/jobs/${id}`); return { status: r.status, body: await r.json() as any }; };
  const finished = async (body: object) => { const r = await post('/r/jobs', body); assert.equal(r.status, 202, JSON.stringify(r.body)); let j: any; await until('the job did not end', async () => { j = (await state(r.body.id)).body; return j.status === 'done' || j.status === 'error'; }); return { id: r.body.id, ...j }; };
  // "none" is a group, and the scale of the effects reaches R
  await finished({ ...job, metadata: without('g', 'none') });
  assert.equal(JSON.parse(readFileSync(at('spec.json'), 'utf8')).standardise, true);
  const old = await finished({ ...job, main: 'age', mainType: 'numeric', standardise: false });
  assert.equal(JSON.parse(readFileSync(at('spec.json'), 'utf8')).standardise, false);
  // a finished job is kept for one hour, one that waits or runs for as long as it takes
  const running = (await post('/r/jobs', { ...job, methods: ['aldex2'] })).body.id, waiting = (await post('/r/jobs', job)).body.id;
  writeFileSync(at('later'), '');
  await until('the finished job was not removed', async () => (await state(old.id)).status === 404);
  assert.deepEqual([(await state(running)).body.status, (await state(waiting)).body.status], ['running', 'queued']);

  // ---------- a server that stops takes R and the table with it ----------
  await until('R did not start', () => existsSync(at('pid')) && readFileSync(at('pid'), 'utf8').trim());
  const r = Number(readFileSync(at('pid'), 'utf8')), jobs = at(`tmp/madame-r-${PORT}`), alive = () => { try { process.kill(r, 0); return true; } catch { return false; } };
  assert.ok(alive() && readdirSync(jobs).length === 2);
  await stop();
  await until('R still runs', () => !alive());
  assert.ok(!existsSync(jobs), 'the files of the jobs are gone');
  rmSync(at('later'));
  await start();

  // ---------- sources ----------
  {
    const study = `${ORIGIN}/relay/mgnify/studies/MGYS00000077`, asked = () => (existsSync(at('asked')) ? readFileSync(at('asked'), 'utf8').split('\n').length - 1 : 0);
    writeFileSync(at('answer'), '<html>Maintenance</html>');
    assert.equal((await fetch(study)).status, 502);
    writeFileSync(at('answer'), '{"accession":"MGYS00000077"}');
    assert.deepEqual(await (await fetch(study)).json(), { accession: 'MGYS00000077' }, 'a page about maintenance is not kept');
    assert.equal((await fetch(study)).status, 200);
    assert.equal(asked(), 2, 'a good answer is');
    const long = await fetch(`${ORIGIN}/relay/mgnify/studies/?search=${'a'.repeat(201)}`);
    assert.equal(long.status, 400);
    assert.match((await long.json() as any).error, /too long.*200 letters/);
    assert.equal(asked(), 2, 'MGnify is not asked for all studies instead');
  }

  // ---------- snapshots, files and connections ----------
  {
    const made = await post('/share', openapi.paths['/share'].post.requestBody.content['application/json'].example), { id, deleteToken } = made.body, file = at(`shares/${id}.json`);
    writeFileSync(file, readFileSync(file, 'utf8').replace(/"expiresAt":"\d{4}/, '"expiresAt":"2020'));
    const gone = await fetch(`${API}/share/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${deleteToken}` } });
    assert.equal(gone.status, 410);
    assert.ok(Object.keys(openapi.paths['/share/{id}'].delete.responses).includes('410'), 'the document says so');
    for (const mb of [21, 31]) {
      const r = await send('/share', Buffer.alloc(mb * 1048576, 32));
      assert.deepEqual(r, { status: 413, body: openapi.paths['/share'].post.responses[413].content['application/json'].example }, `${mb} MB`);
    }
    for (const path of ['/.DS_Store', '/%2eDS_Store', '/..%2f.DS_Store']) assert.equal((await fetch(ORIGIN + path)).status, 404, path);
    assert.match(readFileSync('.dockerignore', 'utf8'), /^\*\*\/\.DS_Store$/m);
    // Caddy keeps an idle connection for two minutes: the server must not be the first to close it
    const idle = Number((await fetch(`${API}/health`)).headers.get('keep-alive')?.match(/timeout=(\d+)/)?.[1]);
    assert.ok(idle > 120, `an idle connection is kept for ${idle} s`);
    assert.match(readFileSync('../deploy/README.md', 'utf8'), /outgoing connections[^.]*`www\.ebi\.ac\.uk`[\s\S]*?`itol\.embl\.de` \(443\)/);
  }
  assert.doesNotMatch(log, /Error/, 'nothing unexpected in the log of the server');
  await stop();

  // ---------- R itself: a number as the variable of interest ----------
  const libs = resolve('../validation/Rlib');
  if (['maaslin3', 'MicrobiomeStat', 'jsonlite'].every((p) => { try { execFileSync('Rscript', ['-e', `.libPaths(c("${libs}", .libPaths())); library(${p})`], { stdio: 'ignore' }); return true; } catch { return false; } })) {
    const age = S.concat(S.map((s) => `${s}b`)).map((_, j) => 24 + ((j * 29) % 41)), samples = age.map((_, j) => `n${j}`), m = age.reduce((a, b) => a + b) / age.length, sd = Math.sqrt(age.reduce((s, x) => s + (x - m) ** 2, 0) / (age.length - 1));
    const counts = Array.from({ length: 10 }, (_, i) => age.map((a, j) => (i > 7 && (j * 5 + i) % 4 < 2 ? 0 : Math.round(200 * (i + 1) * 2 ** ((i < 2 ? (a - m) / 15 : 0) + Math.sin(7.3 * i + 2.1 * j))))));
    writeFileSync(at('direct.json'), JSON.stringify({ counts, age, samples }));
    // as the manual of MaAsLin 3 has it: the variable in its own unit, and scaled
    writeFileSync(at('direct.R'), `.libPaths(c("${libs}", .libPaths())); suppressPackageStartupMessages({library(jsonlite); library(maaslin3); library(MicrobiomeStat)})
d <- fromJSON("${at('direct.json')}"); x <- d$counts; dimnames(x) <- list(paste0("F", 1:10), d$samples); out <- list()
for (std in c("true", "false")) { md <- data.frame(V1 = if (std == "true") as.numeric(scale(d$age)) else as.numeric(d$age), row.names = d$samples)
  f <- maaslin3(as.data.frame(t(x)), md, output = file.path("${folder}", std), formula = "~ V1", normalization = "TSS", transform = "LOG", standardize = FALSE, plot_summary_plot = FALSE, plot_associations = FALSE, save_models = FALSE, verbosity = "ERROR", cores = 1)
  l <- linda(x, md, "~ V1", feature.dat.type = "count", prev.filter = 0, mean.abund.filter = 0, verbose = FALSE)$output$V1
  pick <- function(t) t$coef[match(rownames(x), t$feature)]
  out[[std]] <- list(maaslin3 = pick(f$fit_data_abundance$results), maaslin3_prev = pick(f$fit_data_prevalence$results), linda = l$log2FoldChange) }
cat(toJSON(out, digits = NA, na = "null"), file = "${at('direct_out.json')}")`);
    execFileSync('Rscript', ['--vanilla', at('direct.R')], { stdio: 'ignore' });
    const direct = JSON.parse(readFileSync(at('direct_out.json'), 'utf8'));
    await start({ MADAME_RSCRIPT: 'Rscript' });
    for (const standardise of [true, false]) {
      const { results, failed } = await finished({ taxa: counts.map((_, i) => `taxon ${i}`), samples, counts, metadata: Object.fromEntries(samples.map((s, j) => [s, { age: age[j] }])), main: 'age', mainType: 'numeric', methods: ['maaslin3', 'maaslin3_prev', 'linda'], standardise });
      assert.deepEqual(failed, {});
      for (const method of ['maaslin3', 'maaslin3_prev', 'linda']) {
        // LinDA scales numbers itself, so its own answer is per standard deviation in both cases
        const expected: (number | null)[] = direct[String(standardise)][method].map((v: number | null) => (v !== null && method === 'linda' && !standardise ? v / sd : v)), got = results[method].map((x: any) => x.effect);
        assert.ok(expected.filter((v) => v !== null).length >= (method === 'maaslin3_prev' ? 2 : 10), method);
        expected.forEach((v, i) => assert.ok(v === null ? got[i] === null : got[i] !== null && Math.abs(got[i] - v) <= 1e-6 * Math.abs(v), `${method}, standardise ${standardise}, taxon ${i}: ${got[i]}, the package itself ${v}`));
      }
    }
    await stop();
    console.log('R: a number agrees with MaAsLin 3 and LinDA themselves');
  } else console.log('R with maaslin3 and MicrobiomeStat is missing: a job with a number was not compared with them');
  console.log('Server, second hunt: all checks passed');
} finally {
  child!?.kill('SIGKILL');
  rmSync(folder, { recursive: true, force: true });
}
process.exit(0);
