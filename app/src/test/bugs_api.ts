// The REST API against its own description: every example of the OpenAPI document is sent to a running server and the answer
// compared with the document; the analyses are compared with the functions of the web app; the code of the API page is run.
// node node_modules/.cache/tests/bugs_api.mjs --write writes the example answers again (server/examples.json), with the R of this machine.
import { strict as assert } from 'node:assert';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request as rawRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { openapi, type Schema } from '../../server/openapi';
import { exampleDataset, makeExample } from '../data/example';
import { codeOf, type ApiRequest, type Language } from '../features/reproduce/apiCode';
import { dataChecks, openPoints, inputChecks, studyDesign } from '../lib/core/checks';
import { defaultSettings } from '../lib/core/defaults';
import { groupsOf, processDataset } from '../lib/core/process';
import { multiGroup, pairwisePermanova } from '../lib/methods/multigroup';
import { distanceMatrix } from '../lib/stats/diversity';
import { permdisp } from '../lib/stats/permdisp';
import { TASKS } from '../workers/tasks';

const WRITE = process.argv.includes('--write'), EXAMPLES = 'server/examples.json';
const folder = mkdtempSync(join(tmpdir(), 'madame-api-'));
// a port of its own for every run, so that two test runs at the same time do not meet
const PORT = Number(process.env.MADAME_TEST_PORT) || 20_000 + (process.pid % 5_000) * 2, ORIGIN = `http://127.0.0.1:${PORT}`, API = `${ORIGIN}/api/v1`;

// a stand-in for R, so that the test does not depend on the packages of this machine
const script = join(folder, 'Rscript');
writeFileSync(script, `#!/bin/sh
if [ "$1" = "-e" ]; then echo "R version 4"; for p in ANCOMBC maaslin3 MicrobiomeStat ALDEx2 jsonlite phyloseq; do echo "$p 1.0"; done; exit 0; fi
mkdir -p "$3/results"; printf 'feature\\teffect\\tse\\tp\\tq\\textra\\nF1\\t-1\\t0.5\\t0.01\\t0.05\\t\\n' > "$3/results/linda.tsv"
`);
chmodSync(script, 0o700);
const program = join(folder, 'api.mjs');
execFileSync('node_modules/.bin/esbuild', ['server/index.ts', '--bundle', '--platform=node', '--format=esm', '--target=node20', '--log-level=warning', `--outfile=${program}`]);
let log = '';
const start = (env: Record<string, string>) => {
  const child = spawn(process.execPath, [program], { env: { ...process.env, MADAME_HOST: '127.0.0.1', MADAME_STATIC: folder, MADAME_SHARE_DIR: join(folder, 'shares'), MADAME_R: 'on', ...(WRITE ? {} : { MADAME_RSCRIPT: script }), ...env } });
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { log += d; });
  return child;
};
const ready = async (origin: string) => { for (let i = 0; ; i++) { try { if ((await fetch(`${origin}/api/v1/health`)).ok) return; } catch (e) { if (i > 100) throw Error(`the server did not start: ${log || e}`); } await new Promise((r) => setTimeout(r, 50)); } };
const servers = [start({ PORT: String(PORT), MADAME_API_PER_MIN: '10000' })];

// ---------- the document ----------
const at = (path: string): any => path.slice(2).split('/').reduce((o: any, k) => o[k.replace(/~1/g, '/')], openapi);
const deref = <T extends { $ref?: string }>(x: T): T => (x?.$ref ? at(x.$ref) : x);
/** Where a value does not fit its schema, and what the schema does not mention. */
function problems(v: unknown, schema: Schema, where: string, whole = true): string[] {
  const s = deref(schema);
  if (s.oneOf) return s.oneOf.some((x) => !problems(v, x, where).length) ? [] : [`${where}: fits none of the forms`];
  const type = v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v, types = [s.type ?? type].flat();
  if (!types.includes(type) && !(type === 'integer' && types.includes('number'))) return [`${where}: ${type}, not ${types.join(' or ')}`];
  if (s.enum && !s.enum.includes(v as string)) return [`${where}: ${v} is not listed`];
  if (Array.isArray(v)) return s.items ? v.slice(0, 200).flatMap((x, i) => problems(x, s.items!, `${where}[${i}]`, whole)) : [];
  if (v === null || typeof v !== 'object') return [];
  const extra = s.additionalProperties === true ? {} : s.additionalProperties || undefined;
  return [
    ...(whole ? (s.required ?? []).filter((k) => !Object.keys(v).includes(k)).map((k) => `${where}.${k}: missing`) : []),
    ...Object.entries(v).flatMap(([k, x]) => (s.properties && Object.keys(s.properties).includes(k) ? problems(x, s.properties[k], `${where}.${k}`, whole) : extra ? problems(x, extra, `${where}.${k}`, whole) : s.properties ? [`${where}.${k}: not in the document`] : [])),
  ];
}
/** An example is the answer with its lists cut short. */
function differs(example: any, real: any, where: string): string[] {
  if (typeof example === 'number' && typeof real === 'number') return Math.abs(example - real) <= 1e-4 * Math.max(1e-6, Math.abs(example)) ? [] : [`${where}: ${example}, now ${real}`];
  if (example === null || typeof example !== 'object') return example === real ? [] : [`${where}: ${JSON.stringify(example)}, now ${JSON.stringify(real)?.slice(0, 100)}`];
  if (!real || typeof real !== 'object') return [`${where}: gone`];
  return Object.entries(example).flatMap(([k, x]) => differs(x, real[k], `${where}.${k}`));
}
const shorten = (v: any): any => (Array.isArray(v) ? v.slice(0, v[0] && typeof v[0] === 'object' && !Array.isArray(v[0]) ? 1 : 3).map(shorten)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shorten(x)])) : v);
const shortTable = (t: string) => t.split('\n').slice(0, 3).map((l) => l.split('\t').slice(0, 9).join('\t')).join('\n');

interface Op { id: string; method: string; path: string; op: any }
const ops: Op[] = Object.entries(openapi.paths).flatMap(([path, item]) => Object.entries(item).map(([method, op]) => ({ id: (op as any).operationId, method: method.toUpperCase(), path, op })));
// these hold ids, dates and the state of a server: only their form is compared
const CHANGING = ['rStatus', 'submitRJob', 'getRJob', 'createSnapshot', 'getSnapshot', 'deleteSnapshot', 'index', 'health', 'openapiDocument'];
const written: Record<string, { json?: unknown; tsv?: string }> = {};
const seen: Record<string, any> = {};

async function compare({ id, path, op }: Op, what: string, r: Response, main: boolean) {
  const name = `${id} (${what})`, text = await r.text(), code = Object.keys(op.responses).find((c) => c[0] === '2')!;
  assert.equal(String(r.status), code, `${name}: ${text.slice(0, 300)}`);
  const type = r.headers.get('content-type')!.split(';')[0], documented = op.responses[code].content[type];
  assert.ok(documented, `${name}: ${type} is not documented for ${path}`);
  for (const h of Object.keys(op.responses[code].headers ?? {})) if (h === 'X-Compute-Ms') assert.ok(r.headers.get(h), `${name}: ${h}`);
  if (type !== 'application/json') {
    if (main) (written[id] ??= {}).tsv = shortTable(text);
    if (!WRITE && main) { const real = text.split('\n'); documented.example.split('\n').forEach((l: string, i: number) => assert.ok(real[i].startsWith(l), `${name}, line ${i + 1}: ${real[i].slice(0, 200)}`)); }
    return text;
  }
  const body = JSON.parse(text);
  assert.deepEqual(problems(body, documented.schema, id).slice(0, 10), [], name);
  if (main) (written[id] ??= {}).json = id === 'openapiDocument' ? { openapi: body.openapi, info: { title: body.info.title, version: body.info.version }, servers: body.servers, tags: shorten(body.tags), paths: {}, components: {} }
    : id === 'index' ? { ...body, endpoints: Object.fromEntries(Object.entries(body.endpoints).slice(0, 3)) } : shorten(body);
  if (main && !WRITE) {
    assert.deepEqual(problems(documented.example, documented.schema, id, false), [], `example of ${name}`);
    assert.deepEqual(Object.keys(documented.example).sort(), Object.keys(body).sort(), `fields of the example of ${name}`);
    if (!CHANGING.includes(id)) assert.deepEqual(differs(documented.example, body, id).slice(0, 5), [], `the example of ${name} is out of date`);
  }
  return body;
}

const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const post = async (path: string, body: unknown) => { const r = await fetch(API + path, json(body)); return { status: r.status, headers: r.headers, body: await r.json() as any }; };
const hasR = () => { try { return execFileSync('Rscript', ['-e', 'cat(requireNamespace("httr2", quietly = TRUE) && requireNamespace("jsonlite", quietly = TRUE))'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString() === 'TRUE'; } catch { return false; } };

work: try {
  await ready(ORIGIN);
  const served = await (await fetch(`${API}/openapi.json`)).json();
  assert.deepEqual(served, JSON.parse(JSON.stringify(openapi)), 'the server serves the document that was tested');

  // ---------- every operation is described completely ----------
  assert.equal(new Set(ops.map((o) => o.id)).size, ops.length);
  const tags = openapi.tags.map((t) => t.name);
  for (const { id, path, op } of ops) {
    assert.match(id, /^[a-zA-Z]+$/);
    assert.ok(op.summary && op.description && op.tags.length === 1 && tags.includes(op.tags[0]), id);
    const params = (op.parameters ?? []).map(deref) as any[];
    for (const p of params) assert.ok(p.description && (p.schema || p.content), `${id}: ${p.name}`);
    assert.deepEqual([...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]), params.filter((p) => p.in === 'path').map((p) => p.name), id);
    for (const [code, r] of Object.entries(op.responses)) {
      const { description, content } = deref(r as any) as any;
      assert.ok(description && content, `${id} ${code}`);
      for (const c of Object.values(content) as any[]) assert.ok(c.schema && (WRITE || c.example !== undefined), `${id} ${code}: example`);
      if (code[0] !== '2') assert.equal(content['application/json'].example.status, Number(code), `${id} ${code}`);
    }
  }
  const walk = (x: any): void => { if (x && typeof x === 'object') { if (typeof x.$ref === 'string') assert.ok(at(x.$ref), x.$ref); Object.values(x).forEach(walk); } };
  walk(openapi);
  assert.ok(!ops.some((o) => /relay|send|public/.test(o.path)), 'internal addresses are not listed');

  // ---------- every example ----------
  for (const o of ops) {
    const { id, path, method, op } = o, body = op.requestBody?.content;
    if (path.includes('{id}')) continue; // below, with an id that exists
    if (method === 'GET') {
      const file = op.parameters?.[0];
      seen[id] = await compare(o, 'GET', await fetch(API + (path === '/' ? '' : path.replace('{file}', file?.example))), true);
      for (const f of file?.schema.enum ?? []) assert.equal((await fetch(API + path.replace('{file}', f))).status, 200);
      continue;
    }
    for (const [type, media] of Object.entries(body) as [string, any][]) for (const [name, x] of Object.entries(media.examples ?? { example: { value: media.example } }) as [string, any][]) {
      const { value } = deref(x), main = type === 'application/json' && name === 'example';
      assert.deepEqual(type.startsWith('text/') ? [] : problems(value, media.schema, id), [], `request ${name} of ${id}`);
      const init = type === 'application/json' ? json(value) : type === 'multipart/form-data' ? (() => {
        const form = new FormData();
        for (const [k, v] of Object.entries(value as Record<string, string>)) k === 'table' || k === 'metadata' ? form.append(k, new Blob([v]), `${k}.tsv`) : form.append(k, v);
        return { method: 'POST', body: form };
      })() : { method: 'POST', headers: { 'Content-Type': type }, body: value };
      seen[`${id} ${name}`] = await compare(o, `${type} ${name}`, await fetch(API + path, init), main);
      if (Object.keys(op.responses[200]?.content ?? {}).includes('text/tab-separated-values')) await compare(o, `${type} ${name} as TSV`, await fetch(`${API}${path}?format=tsv`, init), main);
    }
  }
  const byId = (id: string) => ops.find((o) => o.id === id)!;
  for (const id of ['getRJob']) for (let i = 0; ; i++) {
    const r = await fetch(`${API}/r/jobs/${seen['submitRJob example'].id}`), { status } = await r.clone().json() as any;
    if (status === 'queued' || status === 'running') { assert.ok(i < 600); await compare(byId(id), status, r, false); await new Promise((go) => setTimeout(go, 100)); continue; }
    assert.equal((await compare(byId(id), status, r, true)).status, 'done');
    break;
  }
  const snapshot = `${API}/share/${seen['createSnapshot example'].id}`;
  await compare(byId('getSnapshot'), 'GET', await fetch(snapshot), true);
  assert.equal((await fetch(snapshot, { method: 'DELETE' })).status, 401);
  assert.equal((await fetch(snapshot, { method: 'DELETE', headers: { Authorization: 'Bearer x' } })).status, 403);
  await compare(byId('deleteSnapshot'), 'DELETE', await fetch(snapshot, { method: 'DELETE', headers: { Authorization: `Bearer ${seen['createSnapshot example'].deleteToken}` } }), true);
  assert.equal((await fetch(snapshot)).status, 404);
  if (WRITE) {
    const { index, health, createSnapshot } = written as Record<string, { json: any }>;
    index.json.example = index.json.example.replace(ORIGIN, 'http://localhost:8787');
    health.json.limits.requestsPerMinute = 120; // raised for this test
    createSnapshot.json.deleteToken = 'the-token-of-this-snapshot';
    writeFileSync(EXAMPLES, JSON.stringify(written, null, 1) + '\n');
    console.log(`${EXAMPLES} written`);
    break work;
  }
  // the same data in any form give the same answer
  const biom = openapi.components.examples.biom.value, query = new URLSearchParams(Object.entries(openapi.components.examples.ownTable.value.settings).map(([k, v]) => [k, String(v)]));
  for (const id of ['summary', 'alpha', 'beta', 'differential', 'groups']) {
    const { notes: _, dataset: _name, source: _source, metadataFields: _fields, groupingFields: _grouping, ...own } = seen[`${id} ownTable`];
    for (const [what, other] of [['form', seen[`${id} form`]], ['BIOM and settings in the address', (await post(`/${id}?${query}`, biom)).body]]) for (const k of Object.keys(own)) assert.deepEqual(other[k], own[k], `${id}, ${what}: ${k}`);
  }

  // ---------- what is not understood is refused, with the names that are allowed ----------
  const { table, metadata, taxonomy } = makeExample(), own = openapi.components.examples.ownTable.value;
  for (const [what, path, body, status, reason] of [
    ['example and table', '/summary', { example: true, table }, 400, /cannot be combined with table/],
    ['example and metadata', '/summary', { example: true, metadata }, 400, /combined with metadata/],
    ['example and another measure', '/summary', { example: true, measure: 'proportions' }, 400, /combined with measure/],
    ['example in the address and a table', '/summary?example=true', { table }, 400, /combined with table/],
    ['example as text', '/summary', { example: 'false' }, 400, /example must be true or false/],
    ['example as a number', '/summary', { example: 1, table }, 400, /example must be true or false/],
    ['example null', '/summary', { example: null }, 400, /example must be true or false/],
    ['example in the address', '/summary?example=yes', {}, 400, /example must be true or false/],
    ['example false and no table', '/summary', { example: false }, 400, /Send an abundance table/],
    ['a name that does not exist', '/alpha', { example: true, setings: {} }, 400, /no "setings" in the request\. Allowed: table, taxonomy/],
    ['a setting outside settings', '/alpha', { example: true, rank: 'Family' }, 400, /put it into "settings"/],
    ['a name in the address', '/alpha?rnk=Family', { example: true }, 400, /no "rnk" in the address\. Allowed: format.*rank/],
    ['all where it means nothing', '/alpha?all=true', { example: true }, 400, /no "all"/],
    ['all', '/composition?all=yes', { example: true }, 400, /all must be true or false/],
    ['a name given twice', '/alpha?rank=Family&rank=Genus', { example: true }, 400, /more than once/],
    ['format', '/alpha?format=csv', { example: true }, 400, /format must be json or tsv/],
    ['no TSV', '/summary?format=tsv', { example: true }, 400, /no TSV form/],
    ['a setting that does not exist', '/alpha', { example: true, settings: { rnk: 'Family' } }, 400, /no setting "rnk"\. Settings: rank, groupField/],
    ['a name that every object has', '/alpha', { example: true, settings: { constructor: 1 } }, 400, /no setting "constructor"/],
    ['a rank', '/alpha', { example: true, settings: { rank: 'genus' } }, 400, /rank must be one of Phylum, Class/],
    ['alpha', '/alpha?alpha=2', { example: true }, 400, /alpha must be a number above 0 and below 1/],
    ['topN', '/composition?topN=1.5', { example: true }, 400, /topN must be a whole number of at least 1/],
    ['minPrevalence', '/alpha', { example: true, settings: { minPrevalence: 5 } }, 400, /minPrevalence must be a number from 0 to 1/],
    ['permutations', '/beta?permutations=5', { example: true }, 400, /whole number from 9 to 9999/],
    ['a distance', '/beta?distance=unifrac', { example: true }, 400, /one of braycurtis, jaccard, aitchison/],
    ['filters', '/beta', { example: true, settings: { filters: [{ kind: 'in' }] } }, 400, /filters is not valid.*"kind": "in"/],
    ['a field', '/alpha?groupField=diagnose', { example: true }, 400, /no field "diagnose"\. Fields: diagnosis/],
    ['a group', '/alpha?groupField=diagnosis&groupA=CD', { example: true }, 400, /groupA "CD" is not a value of diagnosis\. Values: Control, IBD/],
    ['a group without metadata', '/alpha?groupA=CD', { table }, 400, /groupA needs metadata/],
    ['a group that the filters remove', '/alpha', { example: true, settings: { groupField: 'diagnosis', groupB: 'IBD', filters: [{ kind: 'in', field: 'diagnosis', values: ['Control'] }] } }, 400, /filters leave no sample/],
    ['metadata of other samples', '/alpha', { table, metadata: 'id\tgroup\nx1\ta\nx2\tb' }, 422, /No sample name.*The table has "\w+", the metadata have "x1"/],
    ['MAG quality', '/alpha', { example: true, settings: { magQuality: 'high' } }, 400, /web app only/],
    ['groups without metadata', '/groups', { table }, 422, /groupField/],
    ['associations without metadata', '/associations', { table }, 422, /metadata/],
    ['two groups without metadata', '/differential', { table }, 422, /Send metadata/],
    ['one sample', '/beta', { table: 'taxon\ts1\na\t5000\nb\t6000' }, 422, /at least two samples/],
    ['an R job', '/r/jobs', { ...deref(byId('submitRJob').op.requestBody).content['application/json'].example, covariate: ['age'] }, 400, /no "covariate" in an R job/],
    ['an R method', '/r/jobs', { ...byId('submitRJob').op.requestBody.content['application/json'].example, methods: ['linda', 'limma'] }, 400, /one or more of ancombc2/],
  ] as [string, string, unknown, number, RegExp][]) {
    const r = await post(path, body);
    assert.deepEqual(problems(r.body, { $ref: '#/components/schemas/Error' }, what), [], what);
    assert.equal(r.status, status, `${what}: ${JSON.stringify(r.body).slice(0, 300)}`);
    assert.match(r.body.error, reason, what);
  }
  const form = async (f: Record<string, string>) => { const d = new FormData(); for (const [k, v] of Object.entries(f)) d.append(k, v); const r = await fetch(`${API}/summary`, { method: 'POST', body: d }); return { status: r.status, body: await r.json() as any }; };
  assert.match((await form({ table, tabel: 'x' })).body.error, /no "tabel" in the form/);
  assert.match((await form({ example: 'yes' })).body.error, /example must be true or false/);
  assert.match((await form({ table, example: 'true' })).body.error, /combined with table/);
  assert.equal((await form({ table, example: 'false', rank: 'Family' })).body.taxa.rank, 'Family');
  // curl -d sends a file without its line breaks
  const flat = await fetch(`${API}/summary`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: table.replace(/\n/g, '') });
  assert.equal(flat.status, 400);
  assert.match(((await flat.json()) as any).error, /--data-binary @table\.tsv/);

  // every JSON answer carries the notes about the files
  for (const o of ops.filter((x) => x.op.tags[0] === 'Analysis')) assert.ok((await post(o.path, { table, taxonomy, metadata, settings: { permutations: 9 } })).body.notes.some((x: string) => /Taxonomy file matched 61 of 61/.test(x)), o.id);

  // ---------- headers ----------
  for (const [method, path, allow] of [['GET', '/alpha', 'POST'], ['POST', '/health', 'GET, HEAD'], ['DELETE', '/share', 'POST'], ['POST', `/share/${'a'.repeat(24)}`, 'GET, DELETE'], ['PUT', '/r/jobs', 'POST']]) {
    const r = await fetch(API + path, { method });
    assert.deepEqual([r.status, r.headers.get('allow')], [405, `${allow}, OPTIONS`], path);
  }
  const page = await fetch(ORIGIN, { method: 'POST' });
  assert.deepEqual([page.status, page.headers.get('allow')], [405, 'GET, HEAD']);
  for (const [method, path] of [['GET', '/nothing'], ['DELETE', '/nothing'], ['POST', '/constructor'], ['POST', '/send/arena3d'], ['POST', '/send/norma']]) assert.equal((await fetch(API + path, { method })).status, 404, path);
  for (const method of ['GET', 'POST']) assert.equal((await fetch(`${API}/public/mgnify/PRJEB1220`, { method })).status, 410);
  const first = await fetch(API), exposed = first.headers.get('access-control-expose-headers')!;
  for (const h of ['Retry-After', 'Allow', 'X-Compute-Ms', 'X-Madame-Design-Warning']) assert.ok(exposed.includes(h), h);
  assert.equal(((await first.json()) as any).example.match(/curl -X POST (\S+)/)[1], `${API}/differential`);
  const busy = start({ PORT: String(PORT + 1), MADAME_API_PER_MIN: '1', MADAME_R: 'off', MADAME_RELAY_PER_MIN: '1' });
  servers.push(busy);
  const other = `http://127.0.0.1:${PORT + 1}`;
  await ready(other);
  assert.equal((await fetch(`${other}/api/v1/summary`, json({ example: true }))).status, 200);
  const late = await fetch(`${other}/api/v1/summary`, json({ example: true })), wait = Number(late.headers.get('retry-after'));
  assert.equal(late.status, 429);
  assert.ok(Number.isInteger(wait) && wait >= 1 && wait <= 60, `Retry-After: ${wait}`);
  assert.deepEqual(problems(await (await fetch(`${other}/api/v1/r/status`)).json(), openapi.paths['/r/status'].get.responses[200 as never]['content' as never]['application/json' as never]['schema' as never], 'R is off'), []);

  // ---------- addresses for MADAME's own pages are closed to other websites ----------
  // fetch may not set these headers, as in a browser
  const ask = (path: string, headers: Record<string, string>, method = 'GET') => new Promise<{ status: number; headers: Record<string, unknown>; text: string }>((ok, fail) => rawRequest(ORIGIN + path, { method, headers }, (r) => { let text = ''; r.on('data', (d) => { text += d; }).on('end', () => ok({ status: r.statusCode!, headers: r.headers, text })); }).on('error', fail).end());
  for (const path of ['/relay/mgnify/studies/', '/relay/curated/x', '/relay/qiita?q=gut', '/relay/constructor/x', '/api/v1/send/itol', '/api/send/itol']) {
    for (const headers of [{ 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' }, { Origin: 'https://example.org' }, { Origin: 'null' }] as Record<string, string>[]) for (const method of ['GET', 'POST', 'OPTIONS']) {
      const r = await ask(path, headers, method), what = `${method} ${path} ${JSON.stringify(headers)}`;
      assert.equal(r.status, 403, what);
      assert.equal(r.headers['access-control-allow-origin'], undefined, what);
    }
  }
  for (const headers of [{ 'Sec-Fetch-Site': 'same-origin' }, { Origin: ORIGIN }, {}] as Record<string, string>[]) for (const name of ['nothing', 'constructor', '__proto__']) {
    const r = await ask(`/relay/${name}/x`, headers);
    assert.deepEqual([r.status, r.headers['access-control-allow-origin']], [404, undefined], name);
  }
  assert.equal((await ask('/relay/mgnify/studies/', {}, 'DELETE')).headers.allow, 'GET');
  // the API itself is open to them
  assert.equal((await ask('/api/v1/health', { Origin: 'https://example.org', 'Sec-Fetch-Site': 'cross-site' })).headers['access-control-allow-origin'], '*');

  // ---------- the same numbers as the web app ----------
  const near = (a: number | null, b: number, what: string) => (Number.isFinite(b) ? assert.ok(a !== null && Math.abs(a - b) <= 1e-5 * Math.max(1e-9, Math.abs(b)), `${what}: ${a}, web app ${b}`) : assert.equal(a, null, what));
  const ds = exampleDataset(), st = { ...defaultSettings(ds), groupField: 'subtype', groupA: 'Control', groupB: 'UC' }, proc = processDataset(ds, st), groups = groupsOf(ds, proc.samples, 'subtype');
  const labels = proc.samples.map((s) => ds.metadata[s].subtype), settings = { groupField: 'subtype', groupA: 'Control', groupB: 'UC' };
  {
    const D = distanceMatrix(proc, 'Jaccard'), web = await TASKS.permdisp({ D, labels, groups: [...groups.keys()], perms: 999 });
    const { permdisp: r, dispersion } = (await post('/beta', { example: true, settings: { ...settings, distance: 'jaccard' } })).body;
    assert.deepEqual(permdisp(D, labels, 999, 1, { groups: web.groups }), web);
    near(r.F, web.F, 'F'); near(r.p, web.pPerm, 'p'); near(r.pParametric, web.pParam, 'parametric p');
    assert.equal(r.pairs.length, 3);
    web.groups.forEach((g, k) => { near(dispersion[g], web.groupMean[k], g); near(r.groups.find((x: any) => x.group === g).medianDistance, web.groupMedian[k], g); });
    for (const x of web.pairwise) near(r.pairs.find((y: any) => [y.a, y.b].sort().join() === [x.a, x.b].sort().join()).p, x.pPerm, `${x.a} ${x.b}`);
  }
  {
    const { body } = await post('/groups', { example: true, settings }), web = multiGroup(proc.clr, proc.rel, Object.fromEntries(groups)), D = distanceMatrix(proc, 'Bray–Curtis'), whole = pairwisePermanova(D, labels, 999);
    assert.equal(body.results.length, proc.taxa.length);
    assert.equal(body.significant, web.qGlobal.filter((q) => q < 0.05).length);
    for (const r of body.results) {
      const i = proc.taxa.indexOf(r.taxon);
      near(r.p, web.pGlobal[i], r.taxon); near(r.q, web.qGlobal[i], r.taxon);
      web.levels.forEach((l, k) => near(r.means[l], web.means[i][k], `${r.taxon} ${l}`));
      web.pairs.forEach((x, k) => { assert.deepEqual([r.pairs[k].a, r.pairs[k].b], [x.a, x.b]); near(r.pairs[k].log2FC, x.fc[i], r.taxon); near(r.pairs[k].q, x.q[i], r.taxon); });
    }
    near(body.permanova.pseudoF, whole.global.F, 'F'); near(body.permanova.p, whole.global.p, 'p');
    whole.pairs.forEach((x, k) => { near(body.permanova.pairs[k].R2, x.R2, x.a + x.b); near(body.permanova.pairs[k].p, x.p, x.a + x.b); near(body.permanova.pairs[k].q, x.q, x.a + x.b); });
  }
  {
    const { body } = await post('/associations', { example: true }), web = TASKS.varianceExplained({ D: distanceMatrix(proc, 'Bray–Curtis'), samples: proc.samples, metadata: ds.metadata, fields: ds.metaFields, perms: 499 });
    assert.equal(body.permutations, 499);
    assert.deepEqual(body.results.map((r: any) => [r.field, r.type, r.samples, r.df]), web.map((r) => [r.field, r.type, r.n, r.df]));
    web.forEach((r, k) => { near(body.results[k].R2, r.r2, r.field); near(body.results[k].p, r.p, r.field); });
    assert.equal(body.results.length + body.notTested.length, ds.metaFields.length);
  }
  for (const s of [settings, { ...settings, minDepth: 15000 }, { groupField: 'diagnosis' }, { ...settings, design: { enabled: true, main: 'diagnosis', covariates: ['sex'], block: '', standardise: true }, groupA: 'Control', groupB: 'IBD', groupField: 'diagnosis' }]) {
    const { body } = await post('/checks', { example: true, settings: s }), full = { ...defaultSettings(ds), groupA: 'Control', groupB: 'IBD', ...s }, q = processDataset(ds, full), g = groupsOf(ds, q.samples, full.groupField);
    const c = { ds, proc: q, st: full, idxA: g.get(full.groupA)!, idxB: g.get(full.groupB)! }, web = dataChecks({ dsAll: ds, ...c });
    assert.deepEqual(body.checks.filter((x: any) => x.about === 'input').map((x: any) => x.title + x.detail), inputChecks(web).map((x) => x.title + x.detail));
    if (!('design' in s)) assert.equal(body.openPoints, openPoints({ input: inputChecks(web), design: studyDesign({ ...c, design: null }, web, true) }).length);
  }

  // ---------- the code of the API page runs ----------
  const names = { table: 'my "best" table.tsv', metadata: "patients' data.tsv" };
  writeFileSync(join(folder, names.table), `\ufeff${own.table}`); // as some Windows programs save it
  writeFileSync(join(folder, names.metadata), own.metadata);
  writeFileSync(join(folder, 'job.json'), JSON.stringify(byId('submitRJob').op.requestBody.content['application/json'].example));
  const nested = { permutations: 99, groupField: 'group', filters: [{ kind: 'range', field: 'age', min: 20, max: null }], excluded: ['s8'], design: { enabled: false, main: 'group', covariates: [], block: '', standardise: true } };
  const post_: Omit<ApiRequest, 'url'> = { method: 'POST' };
  const cases: [string, ApiRequest, RegExp][] = [
    ['GET', { method: 'GET', url: `${API}/health` }, /uptime/],
    ['an example with settings', { ...post_, url: `${API}/differential`, json: { example: true, settings: { ...settings, groupB: 'CD', rank: 'Family' } } }, /designChecks/],
    ['a table as TSV', { ...post_, url: `${API}/beta?format=tsv`, json: { example: true, settings: { permutations: 9 } }, text: true }, /PCo1/],
    ['files with nested settings', { ...post_, url: `${API}/groups`, files: names, json: { measure: 'counts', settings: nested } }, /permanova/],
    ['a JSON file', { ...post_, url: `${API}/r/jobs`, bodyFile: 'job.json' }, /queued|running/],
    ['a mistake', { ...post_, url: `${API}/alpha`, json: { example: true, settings: { rank: 'genus' } } }, /rank must be one of Phylum/],
  ];
  const tools: [Language, string, string[]][] = [['curl', '/bin/sh', ['-c']], ['javascript', process.execPath, []], ['python', 'python3', ['-I', '-c']], ['r', 'Rscript', []]];
  const run = promisify(execFile);
  for (const [language, command, args] of tools) {
    if (language === 'python') try { execFileSync(command, ['--version'], { stdio: 'ignore' }); } catch { console.log('Python is missing: its code was not run'); continue; }
    if (language === 'r' && !hasR()) { console.log('R with httr2 and jsonlite is missing: its code was not run'); continue; }
    for (const [k, [what, request, expected]] of cases.entries()) {
      const code = codeOf(language, request), file = join(folder, `code${k}.${language === 'javascript' ? 'mjs' : 'txt'}`);
      if (!args.length) writeFileSync(file, code);
      const { stdout, stderr } = await run(command, args.length ? [...args, code] : [file], { cwd: folder }).catch((e) => { if (what !== 'a mistake') throw Error(`${language}, ${what}: ${e.stderr || e}\n${code}`); return e as { stdout: string; stderr: string }; });
      assert.match(stdout + stderr, expected, `${language}, ${what}:\n${code}\n${stdout}${stderr}`);
    }
    // a token goes into the header
    const made = (await post('/share', byId('createSnapshot').op.requestBody.content['application/json'].example)).body, remove = codeOf(language, { method: 'DELETE', url: `${API}/share/${made.id}`, token: made.deleteToken });
    if (!args.length) writeFileSync(join(folder, 'delete.mjs'), remove);
    assert.match((await run(command, args.length ? [...args, remove] : [join(folder, 'delete.mjs')], { cwd: folder })).stdout, /deleted/);
    console.log(`${language}: ${cases.length + 1} pieces of code run`);
  }
  assert.doesNotMatch(log, /Error/, 'nothing unexpected in the log of the server');
  console.log(`API: ${ops.length} operations agree with their description`);
} finally {
  for (const s of servers) s.kill();
  for (const f of [folder, ...[PORT, PORT + 1].map((p) => join(tmpdir(), `madame-r-${p}`))]) rmSync(f, { recursive: true, force: true });
}
process.exit(0);
