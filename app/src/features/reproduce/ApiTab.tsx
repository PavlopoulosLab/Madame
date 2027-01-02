// Interactive explorer for the MADAME REST API, built from server/openapi.ts: what the document says is what the page shows.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Ctx } from '../../app/context';
import { API_VERSION, PRIVACY, openapi, type Schema } from '../../../server/openapi';
import { buildState, listsOf } from '../../lib/io/share';
import { repositoryOf } from '../../lib/io/provenance';
import { fileMessage, readFile } from '../../lib/core/files';
import { About, Field, FileButton, Lede, Seg } from '../../ui';
import { FILES, LANGUAGES, codeOf, type ApiRequest, type FileField, type Language } from './apiCode';
import './api.css';
import { FormatPreview } from '../data/FormatPreview';
import { bringIntoView } from '../../ui/bringIntoView';

// ---------- what the document says ----------
interface Param { name: string; in: 'query' | 'path'; description: string; schema: Schema; example?: string }
interface Operation {
  id: string; tag: string; method: ApiRequest['method']; path: string; summary: string; description: string; params: Param[];
  /** takes a table and settings */
  analysis: boolean;
  /** takes one JSON document: the name of its file in the code, and a body to start from */
  document?: { file: string; start: string };
  needsToken: boolean;
  responses: { code: string; description: string; schema?: Schema; example?: unknown }[];
}
/** Follows a reference within the document. */
const deref = (x: any): any => (x?.$ref ? deref(x.$ref.slice(2).split('/').reduce((o: any, k: string) => o[k], openapi)) : x);
const SETTINGS: Record<string, Schema> = openapi.components.schemas.Settings.properties;
const IN_FORM = ['measure', 'relativeInput', 'example', ...Object.keys(SETTINGS)];

const OPERATIONS: Operation[] = Object.entries(openapi.paths).flatMap(([path, item]) => Object.entries(item as Record<string, any>).map(([method, op]) => {
  const id: string = op.operationId, analysis = op.tags[0] === 'Analysis', body = deref(op.requestBody);
  return {
    id, tag: op.tags[0], method: method.toUpperCase() as ApiRequest['method'], path, summary: op.summary, description: op.description, analysis, needsToken: !!op.security,
    params: (op.parameters ?? []).map(deref).filter((p: Param) => !IN_FORM.includes(p.name) && !(p.in === 'query' && p.schema.enum?.length === 1)),
    document: body && !analysis ? { file: id === 'createSnapshot' ? 'snapshot.json' : 'job.json', start: id === 'createSnapshot' ? '' : JSON.stringify(body.content['application/json'].example) } : undefined,
    responses: Object.entries(op.responses).map(([code, r]) => { const { description, content } = deref(r), { schema, example } = content['application/json'] ?? {}; return { code, description, schema, example }; }),
  };
}));

/** The fields of an answer, one row each; what is in a list or a record stands below it. */
function rowsOf(schema: Schema, prefix = ''): { name: string; type: string; about: string }[] {
  const s: Schema = deref(schema);
  return Object.entries(s.properties ?? {}).flatMap(([k, x]) => {
    const v: Schema = deref(x), name = prefix + k, inner = v.items ? deref(v.items) : typeof v.additionalProperties === 'object' ? deref(v.additionalProperties) : undefined;
    const row = { name, type: [v.type].flat().join(' or '), about: [v.description, v.enum && `One of ${v.enum.join(', ')}.`, !s.required?.includes(k) && 'Not in every answer.'].filter(Boolean).join(' ') };
    return [row, ...(inner?.properties ? rowsOf(inner, `${name}${v.items ? '[]' : '{}'}.`) : x.$ref ? [] : rowsOf(v, `${name}.`))];
  });
}

// ---------- settings ----------
const EXAMPLE_FIELDS = ['diagnosis', 'subtype', 'sex', 'antibiotics_6m', 'country'];
const MORE = ['filters', 'excluded', 'removedFeatures', 'design', 'marker', 'absolute', 'minCount', 'minCountPrev', 'varFilter', 'varDrop', 'minBreadth', 'lengthNorm', 'tree'];
/** settings that only some operations use; all others concern every analysis */
const ONLY: Record<string, string[]> = {
  distance: ['beta', 'associations', 'groups', 'report'], permutations: ['beta', 'associations', 'groups', 'report'], topN: ['composition'], normalisation: ['composition'], absolute: ['composition'],
  groupField: ['summary', 'checks', 'composition', 'alpha', 'beta', 'differential', 'groups', 'heatTree', 'report'],
  groupA: ['summary', 'checks', 'alpha', 'beta', 'differential', 'heatTree', 'report'], groupB: ['summary', 'checks', 'alpha', 'beta', 'differential', 'heatTree', 'report'],
  alpha: ['differential', 'groups', 'report'], design: ['checks', 'differential', 'report'],
};
const isNumber = (k: string) => ['number', 'integer'].includes(SETTINGS[k].type as string);
const filled = (v: unknown) => !(v === undefined || v === null || v === '' || v === false || v === 0 || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Object.keys(v as object).length));

/** The settings of the app as the API names them, for the form and for the field with more settings. */
function current(ctx: Ctx, keys: string[], id: string): { form: Record<string, string>; more: Record<string, unknown> } {
  const st = ctx.st as unknown as Record<string, unknown>, has = (k: string) => !ONLY[k] || ONLY[k].includes(id);
  const named = (k: string) => (k === 'distance' ? String(st[k] ?? '').toLowerCase().replace(/[^a-z]/g, '') : String(st[k] ?? '')); // 'Bray–Curtis' is braycurtis there
  const form = Object.fromEntries(keys.map((k) => [k, named(k)]).filter(([k, v]) => v !== '' && SETTINGS[k].enum?.includes(v) !== false));
  const more = Object.fromEntries(MORE.filter((k) => has(k) && filled(st[k]) && !(k === 'design' && !ctx.st.design?.enabled) && !(k === 'varFilter' && !filled(st.varDrop)) && !(k === 'minCountPrev' && !filled(st.minCount)) && SETTINGS[k].enum?.includes(String(st[k])) !== false).map((k) => [k, st[k]]));
  return { form, more };
}

// ---------- helpers ----------
const MAX_MB = 25;
const prettyBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
const apiOrigin = () => (typeof location === 'undefined' || ['5178', '5179'].includes(location.port) ? 'http://localhost:8787' : location.origin);
const linkTo = (id: string) => `${location.origin}${location.pathname}#api/${id}`;
const OFFLINE = 'The MADAME API server is not reachable.';

function download(name: string, text: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState('');
  return <button className="btn small" onClick={() => (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => { setDone('Copied'); setTimeout(() => setDone(''), 1200); }, () => setDone('Copy failed'))}>{done || label}</button>;
}

/** One input with its explanation below it, as text: a tooltip is out of reach on a phone. */
function Input({ name, schema, hint, value, onChange, list, required }: { name: string; schema: Schema; hint?: string; value: string; onChange: (v: string) => void; list?: string; required?: boolean }) {
  const id = useId(), choices = schema.type === 'boolean' ? ['false', 'true'] : schema.enum, more = { id, 'aria-describedby': hint ? `${id}-hint` : undefined, value };
  return (
    <div className="field">
      <label htmlFor={id}>{name}</label>
      {choices ? <select {...more} onChange={(e) => onChange(e.target.value)}>{!required && <option value="">default</option>}{choices.map((o) => <option key={o}>{o}</option>)}</select>
        : <input {...more} type={['number', 'integer'].includes(schema.type as string) ? 'number' : 'text'} step="any" list={list} onChange={(e) => onChange(e.target.value)} />}
      {hint && <span id={`${id}-hint`} className="small muted">{hint}</span>}
    </div>
  );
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

// ---------- one operation ----------
interface Resp { status: number; statusText: string; ms: number; size: number; headers: [string, string][]; text: string; json?: unknown; tsv?: string[][]; contentType: string }
/** what earlier answers returned: the id of a job or snapshot, for the operations that ask for it */
type Made = Record<string, string>;
interface CardProps { op: Operation; ctx: Ctx; online: boolean | null; days?: number; open: boolean; onToggle: () => void; language: Language; setLanguage: (l: Language) => void; made: Made; setMade: (m: Made) => void }

function OperationCard({ op, ctx, online, days, open, onToggle, language, setLanguage, made, setMade }: CardProps) {
  const share = op.id === 'createSnapshot', keys = useMemo(() => Object.keys(SETTINGS).filter((k) => !MORE.includes(k) && (!ONLY[k] || ONLY[k].includes(op.id))), [op]);
  const [useExample, setUseExample] = useState(true);
  const [files, setFiles] = useState<Partial<Record<FileField, File>>>({});
  const [refused, setRefused] = useState(''); // why the last chosen file cannot be sent
  const [measure, setMeasure] = useState('');
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [moreText, setMoreText] = useState('');
  const [params, setParams] = useState<Record<string, string>>({});
  const [jsonText, setJsonText] = useState(op.document?.start ?? '');
  const [agree, setAgree] = useState(false);
  const [resp, setResp] = useState<Resp | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'pretty' | 'raw' | 'headers'>('pretty');
  const asked = useRef<AbortController | null>(null);
  useEffect(() => () => asked.current?.abort(), []);

  const choose = async (k: FileField, file: File) => {
    try {
      const read = await readFile(file, k);
      if (typeof read !== 'string' || /\.(zip|qza|qzv)$/i.test(file.name)) throw new Error('The API takes text files: TSV, CSV or BIOM 1.0. Unpack or convert this file first.');
      if (file.size > MAX_MB * 1048576) throw new Error(`This file is ${prettyBytes(file.size)}. The API takes up to ${MAX_MB} MB in one request.`);
      setFiles((f) => ({ ...f, [k]: file })); setRefused('');
    } catch (e) { setRefused(fileMessage(file, e)); }
  };

  let more: Record<string, unknown> = {}, badMore = '';
  if (moreText.trim()) try {
    more = JSON.parse(moreText);
    if (!more || typeof more !== 'object' || Array.isArray(more)) throw new Error();
    const unknown = Object.keys(more).find((k) => !(k in SETTINGS));
    if (unknown) badMore = `There is no setting “${unknown}”.`;
  } catch { badMore = 'This is not a JSON object. Write for example {"excluded": ["s1"]}.'; }
  const chosen = { ...Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== '').map(([k, v]) => [k, isNumber(k) ? Number(v) : v])), ...(badMore ? {} : more) };

  const value = (p: Param) => params[p.name] ?? (p.in === 'path' ? made[`${op.tag} ${p.name}`] ?? (p.schema.enum ? p.example! : '') : '');
  const path = op.params.filter((p) => p.in === 'path').reduce((s, p) => s.replace(`{${p.name}}`, value(p) ? encodeURIComponent(value(p)) : `{${p.name}}`), op.path);
  const query = new URLSearchParams(op.params.filter((p) => p.in === 'query' && value(p)).map((p) => [p.name, value(p)])).toString();
  const address = `/api/v1${path === '/' ? '' : path}${query ? `?${query}` : ''}`, token = op.needsToken ? (params.token ?? made['Shared links token'] ?? '').trim() : undefined;
  const own = op.analysis && !useExample;
  const rest = { ...(own && measure ? { measure } : {}), ...(Object.keys(chosen).length ? { settings: chosen } : {}) };
  const request: ApiRequest = {
    method: op.method, url: apiOrigin() + address, token: token === '' ? 'the-delete-token' : token, text: value({ name: 'format', in: 'query' } as Param) === 'tsv' || op.id === 'exampleFile', bodyFile: op.document?.file,
    ...(own ? { files: files.table ? Object.fromEntries(FILES.filter((k) => files[k]).map((k) => [k, files[k]!.name])) : { table: 'feature-table.tsv', metadata: 'metadata.tsv' }, json: rest } : op.analysis ? { json: { example: true, ...rest } } : {}),
  };
  const code = codeOf(language, request);

  const repository = share ? repositoryOf(ctx.ds) : undefined;
  const missing = own && !files.table ? 'Choose a table, or use the example dataset.' : badMore ? 'Correct the field with more settings first.' : op.document && !jsonText.trim() ? 'Fill in the JSON body first.'
    : path.includes('{') ? 'Fill in the id first.' : token === '' ? 'Fill in the delete token first.' : share && !agree ? 'Tick the box above first.' : '';

  const send = async () => {
    const init: RequestInit = { method: op.method, signal: (asked.current = new AbortController()).signal };
    if (token !== undefined) init.headers = { Authorization: `Bearer ${token}` };
    if (own) {
      const form = new FormData();
      for (const k of FILES) if (files[k]) form.append(k, files[k]!, files[k]!.name);
      for (const [k, v] of Object.entries(rest)) form.append(k, typeof v === 'string' ? v : JSON.stringify(v));
      init.body = form;
    } else if (op.method === 'POST') {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = op.document ? jsonText : JSON.stringify(request.json);
    }
    setErr(''); setResp(null);
    if (share) try {
      const from = repositoryOf(JSON.parse(jsonText).dataset);
      if (from) return setErr(`These data come from ${from}. MADAME does not store data of public repositories or published studies. Share a settings link instead.`);
    } catch { return setErr('The body is not valid JSON, or has no dataset. Use the button above to fill it in.'); }
    setBusy(true);
    const start = performance.now();
    try {
      const r = await fetch(address, init), text = await r.text(), contentType = r.headers.get('content-type') || '';
      if ((contentType.includes('text/html') && /<!doctype html/i.test(text)) || (r.status >= 500 && !contentType.includes('json'))) throw new Error(OFFLINE);
      let json: any;
      if (contentType.includes('json')) try { json = JSON.parse(text); } catch { /* shown as it is */ }
      if (r.ok && op.document && json?.id) setMade({ ...made, [`${op.tag} id`]: json.id, ...(json.deleteToken ? { [`${op.tag} token`]: json.deleteToken } : {}) });
      setResp({ status: r.status, statusText: r.statusText, ms: performance.now() - start, size: new Blob([text]).size, headers: [...r.headers.entries()], text, json, tsv: contentType.includes('tab-separated') ? text.split('\n').slice(0, 101).map((l) => l.split('\t')) : undefined, contentType });
      setView('pretty');
    } catch (e) {
      setErr((e as Error).name === 'AbortError' ? 'You cancelled the request.' : e instanceof TypeError ? OFFLINE : (e as Error).message);
    }
    setBusy(false);
  };

  const answer = op.responses.find((r) => r.code[0] === '2')!, rows = answer.schema ? rowsOf(answer.schema) : [];
  const failure = resp && resp.status >= 400 && (resp.json as { error?: string } | undefined)?.error;
  const ext = resp?.contentType.includes('json') ? 'json' : resp?.contentType.includes('tab-separated') ? 'tsv' : 'txt';

  return (
    <div className={'api-ep' + (open ? ' open' : '')} id={`api-${op.id}`}>
      <button className="api-ep-head" onClick={onToggle} aria-expanded={open}>
        <span className={`api-method ${op.method.toLowerCase()}`}>{op.method}</span>
        <code className="api-path">{op.path}</code>
        <span className="api-summary">{op.summary}</span>
        <span className="api-chev" aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="api-ep-body">
          <p className="lede">{op.description}</p>
          <div className="row small"><a href={`#api/${op.id}`}>Link to this operation</a><CopyButton text={linkTo(op.id)} label="Copy link" /></div>
          <div className="api-cols">
            <div className="api-inputs">
              {op.document && (
                <fieldset className="api-fs">
                  <legend>JSON body</legend>
                  {share && (repository
                    ? <p className="note" role="status">The open data come from {repository}. MADAME does not store data of public repositories or published studies, so they cannot be filled in here. Share a settings link instead: it loads them again from their source.</p>
                    : <>
                      <p className="note">This uploads the data and stores them on this server{days ? ` for ${days === 1 ? '1 day' : `${days} days`}` : ' for a limited time'}. Anyone with the link can see them.</p>
                      <button className="btn small" onClick={() => setJsonText(JSON.stringify({ dataset: { ...ctx.ds, hostOf: undefined } /* as in a shared link */, state: buildState({ ds: ctx.ds, st: ctx.st, tab: 'differential', selected: ctx.selected, lists: listsOf(ctx.ds, ctx.lists).here, palette: ctx.palette }) }))}>Fill in the current data and settings</button>
                    </>)}
                  <textarea className="input api-body" rows={6} value={jsonText.length > 20000 ? jsonText.slice(0, 20000) + '…' : jsonText} readOnly={jsonText.length > 20000}
                    aria-label="JSON body" placeholder='{"dataset": {…}, "state": {…}}' onChange={(e) => setJsonText(e.target.value)} />
                  {jsonText.length > 20000 && <p className="small muted">Only the first part is shown. All of it is sent.</p>}
                  {jsonText && <div className="row"><button className="btn small" onClick={() => download(op.document!.file, jsonText, 'application/json')}>Save as {op.document.file}</button><span className="small muted">{prettyBytes(new Blob([jsonText]).size)}. The code reads this file.</span></div>}
                  {share && <label className="api-agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I am allowed to share these data and want to upload them.</label>}
                </fieldset>
              )}
              {op.analysis && (
                <fieldset className="api-fs">
                  <legend>Data</legend>
                  <label className="api-toggle"><input type="checkbox" checked={useExample} onChange={(e) => setUseExample(e.target.checked)} /> Use the example dataset</label>
                  {!useExample && (
                    <div className="api-files">
                      {FILES.map((k) => (
                        <div key={k} className="row">
                          <FileButton kind={k} hint={<FormatPreview place={k === 'metadata' ? 'meta' : k} />} className="btn small" onFiles={([file]) => choose(k, file)}>Choose {k}</FileButton>
                          <span className="small muted">{files[k] ? `${files[k]!.name} (${prettyBytes(files[k]!.size)})` : k === 'table' ? 'Required' : 'Optional'}</span>
                          {files[k] && <button className="link-btn" aria-label={`Remove ${k}`} onClick={() => setFiles({ ...files, [k]: undefined })}>Remove</button>}
                        </div>
                      ))}
                      {refused && <p className="note" role="alert">{refused}</p>}
                      <span className="small muted">The files are sent to this MADAME server, analysed in memory and not stored. One request can hold up to {MAX_MB} MB.</span>
                      <Input name="measure" schema={deref(openapi.components.parameters.measure).schema} hint="What the values are. The server finds out when you leave this at default." value={measure} onChange={setMeasure} />
                    </div>
                  )}
                </fieldset>
              )}
              {op.analysis && (
                <fieldset className="api-fs">
                  <legend>Settings</legend>
                  <p className="small muted api-first">An empty field takes the default of the server.</p>
                  <div className="api-grid">
                    {keys.map((k) => <Input key={k} name={k} schema={SETTINGS[k]} hint={SETTINGS[k].description} value={settings[k] ?? ''} list={k === 'groupField' && useExample ? 'api-example-fields' : undefined} onChange={(v) => setSettings({ ...settings, [k]: v })} />)}
                  </div>
                  <Field label="More settings (JSON)"><textarea className="input api-body" rows={moreText ? 4 : 2} spellCheck={false} value={moreText} placeholder='{"excluded": ["s1"], "minCount": 5}' onChange={(e) => setMoreText(e.target.value)} /></Field>
                  {badMore && <p className="note" role="alert">{badMore}</p>}
                  <details className="about"><summary>Which other settings there are</summary><dl className="api-more">{MORE.filter((k) => !ONLY[k] || ONLY[k].includes(op.id)).map((k) => <div key={k}><dt><code>{k}</code></dt><dd>{SETTINGS[k].description}</dd></div>)}</dl><p>They are added to the fields above and win over them.</p></details>
                  <div className="row">
                    <button className="btn small" onClick={() => { const now = current(ctx, keys, op.id); setSettings(now.form); setMoreText(Object.keys(now.more).length ? JSON.stringify(now.more) : ''); }}>Use the current settings</button>
                    <button className="btn small" onClick={() => { setSettings({}); setMoreText(''); }}>Reset</button>
                  </div>
                </fieldset>
              )}
              {(op.params.length > 0 || op.needsToken) && (
                <fieldset className="api-fs">
                  <legend>Parameters</legend>
                  <div className="api-grid">
                    {op.params.map((p) => <Input key={p.name} name={p.name} schema={p.schema} hint={p.description} required={p.in === 'path'} value={value(p)} onChange={(v) => setParams({ ...params, [p.name]: v })} />)}
                    {op.needsToken && <Input name="token" schema={{ type: 'string' }} hint="The delete token that came with the snapshot." value={token ?? ''} onChange={(v) => setParams({ ...params, token: v })} />}
                  </div>
                </fieldset>
              )}
              <div className="row api-send">
                <button className="btn primary" disabled={busy || !!missing} onClick={send}>{busy ? 'Sending' : 'Send request'}</button>
                {busy && <button className="btn" onClick={() => asked.current?.abort()}>Cancel</button>}
                <code className="api-url" title={apiOrigin() + address}>{op.method} {address}</code>
              </div>
              {busy && <div role="status" className="small muted api-wait"><progress aria-label="Waiting for the answer" /> Waiting for the answer</div>}
              {missing && <p className="small muted">{missing}</p>}
              {online === false && !err && !resp && <p className="small muted">The API is not running. The note at the top of the page says how to start it.</p>}
            </div>

            <div className="api-code">
              <div className="row">
                <Seg value={language} options={LANGUAGES} onChange={setLanguage} />
                <CopyButton text={code} label="Copy code" />
              </div>
              <pre className="api-pre" tabIndex={0} aria-label="Code of this request">{code}</pre>
              <p className="small muted">{LANGUAGES.find((l) => l.value === language)!.needs}</p>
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
                <span role="status" className={`api-status s${String(resp.status)[0]}`}>{resp.status} {resp.statusText}</span>
                <span className="small muted">{prettyBytes(resp.size)} in {resp.ms.toFixed(0)} ms, {resp.contentType.split(';')[0]}</span>
                <Seg value={view} options={[{ value: 'pretty', label: resp.tsv ? 'Table' : 'Tree' }, { value: 'raw', label: 'Raw' }, { value: 'headers', label: 'Headers' }]} onChange={setView} />
                <CopyButton text={resp.text} label="Copy answer" />
                <button className="btn small" onClick={() => download(`madame_${op.id}.${ext}`, resp.text, resp.contentType)}>Download</button>
              </div>
              {failure && <p className="note" role="alert">{failure}</p>}
              <div className="api-resp-body" tabIndex={0} role="group" aria-label="Answer">
                {view === 'headers' ? (
                  <table className="data" data-nosort><tbody>{resp.headers.map(([k, v]) => <tr key={k}><th scope="row"><code>{k}</code></th><td className="api-wrap">{v}</td></tr>)}</tbody></table>
                ) : view === 'raw' || (!resp.json && !resp.tsv) ? (
                  <pre className={'api-pre' + (resp.json ? ' api-wrap' : '')}>{resp.text.length > 200000 ? resp.text.slice(0, 200000) + '\n… (shortened, download it for the rest)' : resp.text}</pre>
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

          {rows.length > 0 && <About title="Fields of the answer" inline><div className="scroll" tabIndex={0} role="group" aria-label="Fields of the answer"><table className="data api-fields" data-nosort>
            <thead><tr><th>Field</th><th>Type</th><th>Meaning</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.name}><td><code>{r.name}</code></td><td>{r.type}</td><td>{r.about}</td></tr>)}</tbody>
          </table></div>{answer.example !== undefined && <><p>A real answer, with shortened lists:</p><pre className="api-pre" tabIndex={0} aria-label="Example of an answer">{JSON.stringify(answer.example, null, 2)}</pre></>}</About>}
          <About title="Status codes" inline><dl className="api-more">{op.responses.map((r) => <div key={r.code}><dt><code>{r.code}</code></dt><dd>{r.description}</dd></div>)}</dl></About>
        </div>
      )}
    </div>
  );
}

// ---------- page ----------
const operationFromHash = () => location.hash.match(/^#api\/(.+)/)?.[1] ?? '';

export default function ApiTab({ ctx }: { ctx: Ctx }) {
  const [online, setOnline] = useState<boolean | null>(null);
  const [health, setHealth] = useState<{ version?: string; snapshots?: { days: number } }>({});
  const [filter, setFilter] = useState('');
  const [language, setLanguage] = useState<Language>('curl');
  const [made, setMade] = useState<Made>({});
  const [target, setTarget] = useState(operationFromHash);
  const known = OPERATIONS.some((o) => o.id === target);
  const [open, setOpen] = useState<Set<string>>(() => new Set(known ? [target] : []));

  const check = async () => {
    setOnline(null);
    try {
      const j = await (await fetch('/api/v1/health')).json();
      setOnline(j.status === 'ok'); setHealth(j);
    } catch { setOnline(false); }
  };
  useEffect(() => { check(); }, []);
  useEffect(() => {
    const on = () => setTarget(operationFromHash());
    window.addEventListener('hashchange', on);
    on(); // the address may have changed since this page was drawn
    return () => window.removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    if (!known) return;
    setFilter(''); setOpen((o) => new Set([...o, target]));
    // once the page around it is laid out
    const frame = requestAnimationFrame(() => {
      const card = document.getElementById(`api-${target}`);
      bringIntoView(card); card?.querySelector('button')?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [target, known]);

  const toggle = (id: string) => setOpen((o) => { const next = new Set(o); if (!next.delete(id)) next.add(id); return next; });
  const shown = OPERATIONS.filter((o) => !filter || `${o.method} ${o.path} ${o.id} ${o.summary} ${o.description}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <>
      <section className="card">
        <h2>Choose an operation</h2>
        <Lede title="About the API" more={<>
          <p>The API runs the same code as this app, so the numbers match. It does the main analyses. Networks, prediction, meta-analysis, taxon sets and the specialised profiles are in the web app only. It passes on no public data: ask the repositories themselves, and send the table that you get.</p>
          <p>{PRIVACY}</p>
          <p>One request can hold up to {MAX_MB} MB and 5 million table cells. No key is needed; each address can send a limited number of requests per minute.</p>
          <p>openapi.json is the description of the API for programs such as Postman.</p>
        </>}>Open one, set its inputs, send the request and copy the code for your script.</Lede>
        <div className="row">
          <span role="status" className={'api-online ' + (online === null ? 'wait' : online ? 'up' : 'down')}>{online === null ? 'Checking the API' : online ? `The API is running (version ${API_VERSION}${health.version ? `, app ${health.version}` : ''})` : 'The API is not running'}</span>
          <button className="link-btn" onClick={check}>Check again</button>
        </div>
        {online === false && (
          <p className="note">
            Start the server in <code>app/</code> with <code>npm run api</code> (port 8787, <code>npm run dev</code> forwards <code>/api</code> to it),
            or run <code>npm run build && npm start</code> to serve the web app and the API together. Then check again.
          </p>
        )}
        {target && !known && <p className="note" role="status">There is no operation called “{target}”. Choose one below.</p>}
        <p className="small">What you send goes to the MADAME server. It is not stored, except for snapshots and R jobs, which are kept for a limited time.</p>
        <div className="fields"><Field label="Filter operations"><input className="input" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} /></Field></div>
        {!shown.length && <p className="small muted">No operation matches.</p>}
        <div className="row">
          <button className="btn" onClick={() => download('madame-openapi.json', JSON.stringify({ ...openapi, servers: [{ url: `${apiOrigin()}/api/v1` }] }, null, 2), 'application/json')}>Download openapi.json</button>
          <span className="small muted">Address: <code>{apiOrigin()}/api/v1</code></span>
        </div>
      </section>

      <datalist id="api-example-fields">{EXAMPLE_FIELDS.map((f) => <option key={f} value={f} />)}</datalist>

      {openapi.tags.map((g) => {
        const some = shown.filter((o) => o.tag === g.name);
        return some.length > 0 && (
          <section key={g.name} className="card">
            <h2>{g.name}</h2>
            <p className="lede">{g.description}</p>
            {some.map((op) => <OperationCard key={op.id} op={op} ctx={ctx} online={online} days={health.snapshots?.days} open={open.has(op.id)} onToggle={() => toggle(op.id)} language={language} setLanguage={setLanguage} made={made} setMade={setMade} />)}
          </section>
        );
      })}
    </>
  );
}
