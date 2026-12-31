// Interactive, Swagger-style explorer for the MADAME REST API, generated from server/openapi.ts.
import { useEffect, useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { openapi } from '../../../server/openapi';
import { buildState } from '../../lib/io/share';
import { fileMessage, readFile } from '../../lib/core/files';
import { About, Field, FileButton, Seg } from '../../ui';
import { curlFile, lit, sh } from './quote';

// ---------- spec → endpoint list ----------
type Group = 'analysis' | 'example' | 'public' | 'share' | 'meta';
interface Param { name: string; in: 'query' | 'path' | 'header'; enum?: string[]; type: string; description?: string; required?: boolean; default?: string }
interface Endpoint { id: string; method: 'GET' | 'POST' | 'DELETE'; path: string; summary: string; description?: string; group: Group; params: Param[]; body: boolean; jsonBody?: boolean }

const GROUPS: { id: Group; title: string; text: string }[] = [
  { id: 'analysis', title: 'Analysis', text: 'Send a table, or use the example, and get the results back. Nothing is stored.' },
  { id: 'example', title: 'Example data', text: 'The files of the built-in simulated IBD and control dataset.' },
  { id: 'public', title: 'Public data', text: 'Passes your search on to SRAscout and MGnify, which web pages cannot call directly (they send no CORS headers).' },
  { id: 'share', title: 'Shared links', text: 'The only endpoints that store data, and only for a limited time. Links that hold settings alone need no server.' },
  { id: 'meta', title: 'About the API', text: 'Index, status and the machine-readable description of this API.' },
];

const SRASCOUT_PARAMS: Param[] = [
  ['assay_type', 'AMPLICON', 'AMPLICON, WGS, RNA-Seq'], ['tissue', 'feces', 'tissue or body site'], ['organism', '', 'e.g. human gut metagenome'],
  ['disease_state', '', "e.g. Crohn's disease"], ['tag', '', 'tag word (all must match)'], ['accession', '', 'PRJ…, SRP…, ERP…'],
  ['min_experiments', '', 'minimum number of experiments'], ['sort', 'release_desc', 'release_desc, experiments_desc, publications_desc, …'],
  ['limit', '5', '1–100'], ['offset', '0', 'paging offset'],
].map(([name, def, description]) => ({ name, in: 'query', type: 'string', default: def, description }));

// endpoints that take one JSON document instead of files and settings: the name of the file in the code, and a body to start from
const R_JOB = {
  taxa: ['Faecalibacterium', 'Blautia', 'Dorea', 'Roseburia'], samples: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'],
  counts: [[520, 610, 480, 555, 130, 95, 160, 120], [210, 190, 250, 230, 260, 215, 240, 205], [80, 95, 70, 88, 170, 210, 150, 185], [300, 280, 330, 310, 290, 320, 305, 275]],
  metadata: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((i) => [`s${i}`, { group: i < 5 ? 'control' : 'case' }])),
  main: 'group', mainType: 'categorical', reference: 'control', contrast: 'case', methods: ['linda'],
};
const JSON_BODIES: Record<string, { file: string; start: string }> = { '/share': { file: 'snapshot.json', start: '' }, '/r/jobs': { file: 'job.json', start: JSON.stringify(R_JOB) } };

function buildEndpoints(): Endpoint[] {
  const out: Endpoint[] = [];
  for (const [path, item] of Object.entries(openapi.paths as Record<string, any>)) {
    for (const method of ['get', 'post', 'delete'] as const) {
      const op = item[method];
      if (!op) continue;
      const group: Group = path.startsWith('/share') ? 'share' : path.startsWith('/public') ? 'public' : path.startsWith('/example') ? 'example' : method === 'post' ? 'analysis' : 'meta';
      let params: Param[] = (op.parameters || []).map((p: any) => ({ name: p.name, in: p.in, enum: p.schema?.enum, type: p.schema?.type || 'string', description: p.description, required: p.required }));
      if (path === '/public/srascout/projects') params = SRASCOUT_PARAMS;
      if (path === '/public/mgnify/{accession}') params = params.map((p) => ({ ...p, default: 'PRJEB1220', description: 'BioProject, SRA study or MGYS accession' }));
      if (path === '/example/{file}') params = params.map((p) => ({ ...p, default: 'metadata' }));
      if (method === 'delete') params = [...params, { name: 'token', in: 'header', type: 'string', required: true, description: 'Delete token returned when the snapshot was created' }];
      out.push({ id: `${method} ${path}`, method: method.toUpperCase() as Endpoint['method'], path, summary: op.summary, description: op.description, group, params, body: !!op.requestBody && !JSON_BODIES[path], jsonBody: !!JSON_BODIES[path] });
    }
  }
  return out;
}

// settings form, from the JSON schema in the spec
const SETTINGS_SCHEMA: Record<string, { type: string; enum?: string[]; description?: string }> =
  (openapi.paths['/differential'] as any).post.requestBody.content['application/json'].schema.properties.settings.properties;
const EXAMPLE_FIELDS = ['diagnosis', 'subtype', 'sex', 'antibiotics_6m', 'country'];
const SETTING_ORDER = ['rank', 'groupField', 'groupA', 'groupB', 'alpha', 'minPrevalence', 'minRelAbundance', 'minDepth', 'normalisation', 'topN', 'distance', 'permutations'];
const RELEVANT: Record<string, string[]> = { '/beta': ['distance', 'permutations'], '/composition': ['topN'], '/report': ['distance', 'permutations'] };
const NUMERIC = (k: string) => ['number', 'integer'].includes(SETTINGS_SCHEMA[k]?.type);

// ---------- helpers ----------
const prettyBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
const apiOrigin = () => (typeof location === 'undefined' || ['5178', '5179'].includes(location.port) ? 'http://localhost:8787' : location.origin);
const OFFLINE = 'The MADAME API server is not reachable.';

function download(name: string, text: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function copy(text: string, set?: (s: string) => void) {
  navigator.clipboard?.writeText(text).then(() => { set?.('Copied'); setTimeout(() => set?.(''), 1200); }, () => set?.('Copy failed'));
}

// ---------- JSON tree ----------
function JsonNode({ k, v, depth }: { k?: string; v: unknown; depth: number }) {
  const key = k !== undefined ? <span className="api-json-key">{k}: </span> : null;
  if (v === null || typeof v !== 'object') {
    const cls = v === null ? 'null' : typeof v;
    return <div className="api-json-row">{key}<span className={`api-json-${cls}`}>{typeof v === 'string' ? JSON.stringify(v) : String(v)}</span></div>;
  }
  const arr = Array.isArray(v);
  const entries = arr ? (v as unknown[]).map((x, i) => [String(i), x] as const) : Object.entries(v as Record<string, unknown>);
  const shown = entries.slice(0, 200);
  const preview = arr ? `[${entries.length}]` : `{${entries.length}}`;
  return (
    <details className="api-json-node" open={depth < 2}>
      <summary>{key}<span className="api-json-brace">{preview}</span></summary>
      <div className="api-json-children">
        {shown.map(([ck, cv]) => <JsonNode key={ck} k={ck} v={cv} depth={depth + 1} />)}
        {entries.length > shown.length && <div className="api-json-more">… {entries.length - shown.length} more</div>}
      </div>
    </details>
  );
}

// ---------- one endpoint ----------
interface Resp { status: number; statusText: string; ms: number; size: number; headers: [string, string][]; text: string; json?: unknown; tsv?: string[][]; contentType: string; url: string }

function EndpointCard({ ep, ctx, online, defaultOpen }: { ep: Endpoint; ctx: Ctx; online: boolean | null; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  const [useExample, setUseExample] = useState(true);
  const [files, setFiles] = useState<Record<'table' | 'taxonomy' | 'metadata', File | null>>({ table: null, taxonomy: null, metadata: null });
  const [refused, setRefused] = useState(''); // why the last chosen file cannot be sent
  const choose = async (k: 'table' | 'taxonomy' | 'metadata', file: File) => {
    try { await readFile(file, k); setFiles((f) => ({ ...f, [k]: file })); setRefused(''); } catch (e) { setRefused(fileMessage(file, e)); }
  };
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [params, setParams] = useState<Record<string, string>>(() => Object.fromEntries(ep.params.map((p) => [p.name, p.default ?? (p.enum && p.required ? p.enum[0] : '')])));
  const share = ep.path === '/share', bodyFile = JSON_BODIES[ep.path]?.file;
  const [jsonText, setJsonText] = useState(JSON_BODIES[ep.path]?.start ?? '');
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent).detail as { id: string; token: string }; setParams((p) => ({ ...p, ...('id' in p ? { id: d.id } : {}), ...('token' in p ? { token: d.token } : {}) })); };
    window.addEventListener('madame-share-created', on);
    return () => window.removeEventListener('madame-share-created', on);
  }, []);
  const [resp, setResp] = useState<Resp | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [lang, setLang] = useState<'curl' | 'python' | 'r'>('curl');
  const [view, setView] = useState<'pretty' | 'raw' | 'headers'>('pretty');
  const [flash, setFlash] = useState('');

  const pathParams = ep.params.filter((p) => p.in === 'path');
  const queryParams = ep.params.filter((p) => p.in === 'query');
  const settingKeys = SETTING_ORDER.filter((k) => SETTINGS_SCHEMA[k] && (!['distance', 'permutations', 'topN'].includes(k) || RELEVANT[ep.path]?.includes(k)));
  const cleanSettings = Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== '').map(([k, v]) => [k, NUMERIC(k) ? Number(v) : v]));

  // the settings of the app that this form has and the API can use on its own (absolute abundances need the loads as well)
  const current = () => Object.fromEntries(settingKeys.map((k) => [k, k === 'distance' ? (ctx.st.distance ?? '').toLowerCase().replace(/[^a-z]/g, '') : String(ctx.st[k as keyof typeof ctx.st] ?? '')]) // 'Bray–Curtis' is braycurtis there
    .filter(([k, v]) => v !== '' && !(k === 'normalisation' && v === 'absolute') && SETTINGS_SCHEMA[k].enum?.includes(v) !== false));

  const path = pathParams.reduce((p, x) => p.replace(`{${x.name}}`, encodeURIComponent(params[x.name] || '')), ep.path);
  const qs = new URLSearchParams(queryParams.filter((p) => params[p.name] && params[p.name] !== 'false' && !(p.name === 'format' && params[p.name] === 'json')).map((p) => [p.name, params[p.name]])).toString();
  const relUrl = `/api/v1${path === '/' ? '' : path}${qs ? '?' + qs : ''}`;
  const absUrl = apiOrigin() + relUrl;
  const token = ep.params.some((p) => p.in === 'header') ? params.token || '' : null;
  const multipart = ep.body && !useExample;
  const missingTable = (ep.body && !useExample && !files.table) || (!!ep.jsonBody && !jsonText.trim());

  const snippet = useMemo(() => {
    if (lang === 'curl') {
      if (ep.method === 'GET') return `curl ${sh(absUrl)}`;
      if (ep.method === 'DELETE') return `curl -X DELETE ${sh(absUrl)} \\\n  -H ${sh(`Authorization: Bearer ${token || '<deleteToken>'}`)}`;
      if (ep.jsonBody) return `curl -X POST ${sh(absUrl)} \\\n  -H "Content-Type: application/json" \\\n  -d @${bodyFile}`;
      if (!multipart) return `curl -X POST ${sh(absUrl)} \\\n  -H "Content-Type: application/json" \\\n  -d ${sh(JSON.stringify({ example: true, ...(Object.keys(cleanSettings).length ? { settings: cleanSettings } : {}) }))}`;
      const parts = (['table', 'taxonomy', 'metadata'] as const).filter((k) => files[k]).map((k) => curlFile(k, files[k]!.name));
      const sets = Object.entries(cleanSettings).map(([k, v]) => `--form-string ${sh(`${k}=${v}`)}`);
      return `curl -X POST ${sh(absUrl)} \\\n  ${[...parts, ...sets].join(' \\\n  ') || '-F table=@feature-table.tsv'}`;
    }
    const q = Object.fromEntries(new URLSearchParams(qs));
    if (lang === 'python') {
      const base = `import requests\n\nurl = ${lit(`${apiOrigin()}/api/v1${path === '/' ? '' : path}`)}\n`;
      const pq = Object.keys(q).length ? `params = ${JSON.stringify(q)}\n` : '';
      const pqArg = Object.keys(q).length ? ', params=params' : '';
      const out = params.format === 'tsv' || ep.path.startsWith('/example') ? 'print(r.text)' : 'print(r.json())';
      if (ep.method === 'GET') return `${base}${pq}r = requests.get(url${pqArg})\nr.raise_for_status()\n${out}`;
      if (ep.method === 'DELETE') return `${base}${pq}r = requests.delete(url${pqArg}, headers={"Authorization": ${lit(`Bearer ${token || '<deleteToken>'}`)}})\nr.raise_for_status()\nprint(r.json())`;
      if (ep.jsonBody) return `import json\n${base}with open("${bodyFile}") as f:\n    body = json.load(f)${share ? '  # {"dataset": {...}, "state": {...}}' : ''}\nr = requests.post(url, json=body)\nr.raise_for_status()\nprint(r.json())${share ? '  # keep deleteToken safe' : ''}`;
      if (!multipart) return `${base}${pq}body = ${JSON.stringify({ example: true, settings: cleanSettings }, null, 4).replace('true', 'True')}\nr = requests.post(url, json=body${pqArg})\nr.raise_for_status()\n${out}`;
      const f = (['table', 'taxonomy', 'metadata'] as const).filter((k) => files[k]).map((k) => `    "${k}": open(${lit(files[k]!.name)}, "rb"),`).join('\n') || '    "table": open("feature-table.tsv", "rb"),';
      return `${base}${pq}files = {\n${f}\n}\ndata = ${JSON.stringify(Object.fromEntries(Object.entries(cleanSettings).map(([k, v]) => [k, String(v)])))}\nr = requests.post(url, files=files, data=data${pqArg})\nr.raise_for_status()\n${out}`;
    }
    const rq = Object.entries(q).map(([k, v]) => `${k} = ${lit(v)}`).join(', ');
    const base = `library(httr2)\n\nreq <- request(${lit(`${apiOrigin()}/api/v1${path === '/' ? '' : path}`)})${rq ? ` |>\n  req_url_query(${rq})` : ''}`;
    const tail = params.format === 'tsv' || ep.path.startsWith('/example') ? 'resp_body_string()' : 'resp_body_json()';
    if (ep.method === 'GET') return `${base}\nres <- req |> req_perform() |> ${tail}`;
    if (ep.method === 'DELETE') return `${base}\nres <- req |> req_method("DELETE") |> req_auth_bearer_token(${lit(token || '<deleteToken>')}) |> req_perform() |> resp_body_json()`;
    if (ep.jsonBody) return `${base}\nres <- req |>\n  req_body_file("${bodyFile}", type = "application/json") |>\n  req_perform() |> resp_body_json()`;
    if (!multipart) {
      const s = Object.entries(cleanSettings).map(([k, v]) => `${k} = ${typeof v === 'number' ? v : lit(v)}`).join(', ');
      return `${base}\nres <- req |>\n  req_body_json(list(example = TRUE${s ? `, settings = list(${s})` : ''})) |>\n  req_perform() |> ${tail}`;
    }
    const f = (['table', 'taxonomy', 'metadata'] as const).filter((k) => files[k]).map((k) => `${k} = curl::form_file(${lit(files[k]!.name)})`);
    const s = Object.entries(cleanSettings).map(([k, v]) => `${k} = ${lit(v)}`);
    return `${base}\nres <- req |>\n  req_body_multipart(${[...(f.length ? f : ['table = curl::form_file("feature-table.tsv")']), ...s].join(',\n                     ')}) |>\n  req_perform() |> ${tail}`;
  }, [lang, absUrl, multipart, files, JSON.stringify(cleanSettings), qs, path, token]);

  const send = async () => {
    setBusy(true); setErr(''); setResp(null);
    const init: RequestInit = { method: ep.method };
    if (token !== null) init.headers = { Authorization: `Bearer ${token.trim()}` };
    if (ep.jsonBody) {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = jsonText;
    } else if (ep.method === 'POST') {
      if (multipart) {
        const fd = new FormData();
        (['table', 'taxonomy', 'metadata'] as const).forEach((k) => files[k] && fd.append(k, files[k]!, files[k]!.name));
        Object.entries(cleanSettings).forEach(([k, v]) => fd.append(k, String(v)));
        init.body = fd;
      } else {
        init.headers = { 'Content-Type': 'application/json' };
        init.body = JSON.stringify({ example: true, settings: cleanSettings });
      }
    }
    const t0 = performance.now();
    try {
      const r = await fetch(relUrl, init);
      const text = await r.text();
      const ms = performance.now() - t0;
      const contentType = r.headers.get('content-type') || '';
      if (contentType.includes('text/html') && /<!doctype html/i.test(text)) throw new Error(OFFLINE);
      if (r.status >= 500 && !contentType.includes('json')) throw new Error(OFFLINE);
      let json: unknown, tsv: string[][] | undefined;
      if (contentType.includes('json')) { try { json = JSON.parse(text); } catch { /* raw */ } }
      else if (contentType.includes('tab-separated')) tsv = text.split('\n').slice(0, 101).map((l) => l.split('\t'));
      if (share && r.ok && json && typeof json === 'object' && 'id' in json) window.dispatchEvent(new CustomEvent('madame-share-created', { detail: { id: (json as any).id, token: (json as any).deleteToken } }));
      setResp({ status: r.status, statusText: r.statusText, ms, size: new Blob([text]).size, headers: [...r.headers.entries()], text, json, tsv, contentType, url: relUrl });
      setView('pretty');
    } catch (e) {
      setErr((e as Error).message === 'Failed to fetch' ? OFFLINE : (e as Error).message);
    }
    setBusy(false);
  };

  const ext = resp?.contentType.includes('json') ? 'json' : resp?.contentType.includes('tab-separated') ? 'tsv' : 'txt';
  const fileName = `madame_${(ep.path.replace(/[{}]/g, '').split('/').filter(Boolean).join('_') || 'index')}.${ext}`;

  return (
    <div className={'api-ep' + (open ? ' open' : '')}>
      <button className="api-ep-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={`api-method ${ep.method.toLowerCase()}`}>{ep.method}</span>
        <code className="api-path">{ep.path}</code>
        <span className="api-summary">{ep.summary}</span>
        <span className="api-chev">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="api-ep-body">
          {ep.description && <p className="lede">{ep.description}</p>}
          <div className="api-cols">
            <div className="api-inputs">
              {ep.jsonBody && (
                <fieldset className="api-fs">
                  <legend>JSON body</legend>
                  {share && <><p className="note">This endpoint stores the dataset on the server for 30 days by default. Only send data you are allowed to share.</p>
                  <div className="row">
                    <button className="btn small" onClick={() => setJsonText(JSON.stringify({ dataset: { ...ctx.ds, hostOf: undefined } /* as in a shared link */, state: buildState({ ds: ctx.ds, st: ctx.st, tab: 'differential', selected: ctx.selected, lists: ctx.lists, palette: ctx.palette }) }))}>Fill in the current data and settings</button>
                    {jsonText && <span className="small muted">{prettyBytes(new Blob([jsonText]).size)}</span>}
                  </div></>}
                  <textarea className="input api-body" style={{ marginTop: 8 }} rows={6} value={jsonText.length > 20000 ? jsonText.slice(0, 20000) + '…' : jsonText} readOnly={jsonText.length > 20000}
                    aria-label="JSON body" placeholder={share ? '{"dataset": {...}, "state": {...}}' : '{"taxa": [...], "samples": [...], "counts": [[...]], ...}'} onChange={(e) => setJsonText(e.target.value)} />
                  {jsonText.length > 20000 && <div className="small muted">Only the first part is shown. The full JSON is sent.</div>}
                </fieldset>
              )}
              {ep.body && (
                <fieldset className="api-fs">
                  <legend>Data</legend>
                  <label className="api-toggle"><input type="checkbox" checked={useExample} onChange={(e) => setUseExample(e.target.checked)} /> Use the example dataset</label>
                  {!useExample && (
                    <div className="api-files">
                      {(['table', 'taxonomy', 'metadata'] as const).map((k) => (
                        <div key={k} className="row">
                          <FileButton kind={k} className="btn small" onFiles={([file]) => choose(k, file)}>Choose {k}</FileButton>
                          <span className="small muted">{files[k] ? `${files[k]!.name} (${prettyBytes(files[k]!.size)})` : k === 'table' ? 'Required' : 'Optional'}</span>
                        </div>
                      ))}
                      {refused && <p className="note" role="alert">{refused}</p>}
                      <span className="small muted">The files are sent to this MADAME server, analysed in memory and not stored. The limit is 25 MB per request.</span>
                    </div>
                  )}
                </fieldset>
              )}
              {ep.body && (
                <fieldset className="api-fs">
                  <legend>Settings</legend>
                  <p className="small muted" style={{ marginTop: 0 }}>Leave a field empty to use the default of the server.</p>
                  <div className="api-grid">
                    {settingKeys.map((k) => {
                      const sch = SETTINGS_SCHEMA[k];
                      return (
                        <label key={k} className="field" title={sch.description}>
                          <span className="lbl">{k}</span>
                          {sch.enum ? (
                            <select value={settings[k] ?? ''} onChange={(e) => setSettings({ ...settings, [k]: e.target.value })}>
                              <option value="">default</option>
                              {sch.enum.map((o) => <option key={o} value={o}>{o}</option>)}
                            </select>
                          ) : (
                            <input type={NUMERIC(k) ? 'number' : 'text'} step="any" value={settings[k] ?? ''} placeholder={sch.description?.match(/default ([^)]+)\)/)?.[1] ?? ''}
                              list={k === 'groupField' && useExample ? 'api-example-fields' : undefined}
                              onChange={(e) => setSettings({ ...settings, [k]: e.target.value })} />
                          )}
                        </label>
                      );
                    })}
                  </div>
                  <div className="row">
                    <button className="btn small" onClick={() => setSettings(current())}>Use the current settings</button>
                    <button className="btn small" onClick={() => setSettings({})}>Reset</button>
                  </div>
                </fieldset>
              )}
              {ep.params.length > 0 && (
                <fieldset className="api-fs">
                  <legend>{ep.path.includes('srascout') ? 'SRAscout filters' : 'Parameters'}</legend>
                  <div className="api-grid">
                    {ep.params.map((p) => (
                      <label key={p.name} className="field" title={p.description}>
                        <span className="lbl">{p.name}{p.in === 'path' ? ' (path)' : ''}</span>
                        {p.type === 'boolean' ? (
                          <select value={params[p.name] || 'false'} onChange={(e) => setParams({ ...params, [p.name]: e.target.value })}><option>false</option><option>true</option></select>
                        ) : p.enum ? (
                          <select value={params[p.name] || ''} onChange={(e) => setParams({ ...params, [p.name]: e.target.value })}>
                            {!p.required && <option value="">{p.name === 'format' ? 'json' : 'default'}</option>}
                            {p.enum.filter((o) => !(p.name === 'format' && o === 'json')).map((o) => <option key={o} value={o}>{o}</option>)}
                          </select>
                        ) : (
                          <input type="text" value={params[p.name] || ''} placeholder={p.description} onChange={(e) => setParams({ ...params, [p.name]: e.target.value })} />
                        )}
                      </label>
                    ))}
                  </div>
                  {ep.path.includes('srascout') && <div className="small muted">SRAscout allows 1 request every 5 s; the relay queues and caches calls for 10 minutes.</div>}
                </fieldset>
              )}
              <div className="row api-send">
                <button className="btn primary" disabled={busy || missingTable} onClick={send}>{busy ? 'Sending' : 'Send request'}</button>
                <code className="api-url" title={absUrl}>{ep.method} {relUrl}</code>
              </div>
              {missingTable && <div className="small muted">{ep.jsonBody ? 'Fill in the JSON body first.' : 'Choose a table, or use the example dataset.'}</div>}
              {online === false && !err && !resp && <div className="small muted">The API is not running. The note at the top of the page says how to start it.</div>}
            </div>

            <div className="api-code">
              <div className="row">
                <Seg value={lang} options={[{ value: 'curl', label: 'curl' }, { value: 'python', label: 'Python' }, { value: 'r', label: 'R' }]} onChange={setLang} />
                <button className="btn small" onClick={() => copy(snippet, setFlash)}>{flash || 'Copy'}</button>
              </div>
              <pre className="api-pre">{snippet}</pre>
            </div>
          </div>

          {err && (
            <div className="note" role="alert">
              {err === OFFLINE ? <>{OFFLINE} Start it in <code>app/</code> with <code>npm run api</code> (next to <code>npm run dev</code>), or <code>npm run build && npm start</code> to serve the app and API together on port 8787.</> : err}
            </div>
          )}

          {resp && (
            <div className="api-resp">
              <div className="api-resp-head">
                <span className={`api-status s${String(resp.status)[0]}`}>{resp.status} {resp.statusText}</span>
                <span className="small muted">{prettyBytes(resp.size)} in {resp.ms.toFixed(0)} ms, {resp.contentType.split(';')[0]}</span>
                <Seg value={view} options={[{ value: 'pretty', label: resp.tsv ? 'Table' : 'Tree' }, { value: 'raw', label: 'Raw' }, { value: 'headers', label: 'Headers' }]} onChange={setView} />
                <button className="btn small" onClick={() => copy(resp.text, setFlash)}>{flash || 'Copy'}</button>
                <button className="btn small" onClick={() => download(fileName, resp.text, resp.contentType)}>Download</button>
              </div>
              <div className="api-resp-body">
                {view === 'headers' ? (
                  <table className="data"><tbody>{resp.headers.map(([k, v]) => <tr key={k}><td><code>{k}</code></td><td style={{ whiteSpace: 'normal' }}>{v}</td></tr>)}</tbody></table>
                ) : view === 'raw' || (!resp.json && !resp.tsv) ? (
                  <pre className="api-pre" style={resp.json ? { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } : undefined}>{resp.text.length > 200000 ? resp.text.slice(0, 200000) + '\n… (shortened, download it for the rest)' : resp.text}</pre>
                ) : resp.tsv ? (
                  <div className="scroll"><table className="data">
                    <thead><tr>{resp.tsv[0].map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
                    <tbody>{resp.tsv.slice(1).filter((r) => r.length > 1).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c.length > 40 ? c.slice(0, 39) + '…' : c}</td>)}</tr>)}</tbody>
                  </table>{resp.text.split('\n').length > 101 && <p className="small muted">The first 100 rows are shown. Download the file for all of them.</p>}</div>
                ) : (
                  <div className="api-json"><JsonNode v={resp.json} depth={0} /></div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- page ----------
export default function ApiTab({ ctx }: { ctx: Ctx }) {
  const endpoints = useMemo(buildEndpoints, []);
  const [online, setOnline] = useState<boolean | null>(null);
  const [version, setVersion] = useState('');
  const [filter, setFilter] = useState('');

  const check = async () => {
    setOnline(null);
    try {
      const r = await fetch('/api/v1/health');
      const j = await r.json();
      setOnline(j.status === 'ok');
      setVersion(j.version || '');
    } catch { setOnline(false); }
  };
  useEffect(() => { check(); }, []);

  const shown = endpoints.filter((e) => !filter || `${e.method} ${e.path} ${e.summary} ${e.description || ''}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <>
      <section className="card">
        <h2>Choose an endpoint</h2>
        <p className="lede">Open one, set its inputs, send the request and copy the code for your script. The API runs the same code as this app, so the numbers match.</p>
        <div className="row">
          <span role="status" className={'api-online ' + (online === null ? 'wait' : online ? 'up' : 'down')}>{online === null ? 'Checking the API' : online ? `The API is running${version ? ` (version ${version})` : ''}` : 'The API is not running'}</span>
          <button className="link-btn" onClick={check}>Check again</button>
        </div>
        {online === false && (
          <p className="note">
            Start the server in <code>app/</code> with <code>npm run api</code> (port 8787, <code>npm run dev</code> forwards <code>/api</code> to it),
            or run <code>npm run build && npm start</code> to serve the web app and the API together. Then check again.
          </p>
        )}
        <div className="fields"><Field label="Filter endpoints"><input className="input" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} /></Field></div>
        {!shown.length && <p className="small muted">No endpoint matches.</p>}
        <About title="Address, limits and formats">
          <p>The base URL is <code>{apiOrigin()}/api/v1</code>. Analysis data are never stored, and a request can hold up to 25 MB. Add <code>?format=tsv</code> for flat tables.</p>
          <p><a href="/api/v1/openapi.json" target="_blank" rel="noreferrer">Open the OpenAPI description (openapi.json)</a></p>
        </About>
      </section>

      <datalist id="api-example-fields">{EXAMPLE_FIELDS.map((f) => <option key={f} value={f} />)}</datalist>

      {GROUPS.map((g) => {
        const eps = shown.filter((e) => e.group === g.id);
        if (!eps.length) return null;
        return (
          <section key={g.id} className="card">
            <h2>{g.title}</h2>
            <p className="lede">{g.text}</p>
            {eps.map((ep) => <EndpointCard key={ep.id} ep={ep} ctx={ctx} online={online} defaultOpen={ep.path === '/differential'} />)}
          </section>
        );
      })}
    </>
  );
}
