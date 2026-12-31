// One analysis request, from the raw body to the finished reply. Runs inside the analysis worker (see pool.ts), so a
// slow or oversized table never holds up the other requests.
import { checkFile } from '../src/lib/core/files';
import { ApiError, alpha, beta, buildContext, composition, differential, heatTree, report, summary, toTsvTable, type AnalysisInput, type Context } from './analysis';
import { utf8 } from './limits';

export interface AnalysisRequest { name: string; contentType: string; query: string; body: Uint8Array }
export interface AnalysisReply { type: string; text: string; headers: Record<string, string> }

/** Minimal multipart/form-data parser (text parts and files). */
function parseMultipart(buf: Buffer, contentType: string): Record<string, { value: string; filename?: string }> {
  const m = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!m) throw new ApiError(400, 'multipart body without boundary');
  const boundary = Buffer.from('--' + (m[1] || m[2]).trim());
  const out: Record<string, { value: string; filename?: string }> = {};
  let pos = buf.indexOf(boundary);
  while (pos !== -1) {
    const start = pos + boundary.length;
    if (buf.slice(start, start + 2).toString() === '--') break;
    const next = buf.indexOf(boundary, start);
    if (next === -1) break;
    const part = buf.slice(start + 2, next - 2); // skip CRLF after boundary and before the next one
    const sep = part.indexOf('\r\n\r\n');
    if (sep !== -1) {
      const head = part.slice(0, sep).toString('utf8');
      const name = head.match(/[;\s]name="([^"]*)"/i)?.[1];
      const filename = head.match(/filename="([^"]*)"/i)?.[1];
      if (name) out[name] = { value: utf8(part.slice(sep + 4)), filename };
    }
    pos = next;
  }
  return out;
}

const SETTING_KEYS = ['minCount','minCountPrev','varFilter','varDrop','removedFeatures','absolute','design','marker','lengthNorm','minBreadth','tree','magQuality','viralFilter','rank', 'minPrevalence', 'minRelAbundance', 'minDepth', 'normalisation', 'groupField', 'groupA', 'groupB', 'alpha', 'topN', 'distance', 'permutations', 'filters', 'excluded'];

function readInput(buf: Buffer, ct: string, query: URLSearchParams): AnalysisInput {
  const measurement = (value: string) => {
    if (value !== 'true' && value !== 'false') throw new ApiError(400, 'relativeInput must be true or false.');
    return value === 'true';
  };
  let input: AnalysisInput = {};
  if (/multipart\/form-data/i.test(ct)) {
    const f = parseMultipart(buf, ct);
    // the same rule as in the app; text sent without a file name ("-" when curl reads a pipe) is judged by its contents alone
    for (const k of ['table', 'taxonomy', 'metadata'] as const) {
      if (!f[k]?.value) continue;
      const name = f[k].filename, problem = checkFile(name && name !== '-' ? name : `${k}${/^\s*\{/.test(f[k].value) ? '.json' : '.tsv'}`, f[k].value, k);
      if (problem) throw new ApiError(400, `${name || k}: ${problem.text}`);
    }
    input = { table: f.table?.value, tableName: f.table?.filename, taxonomy: f.taxonomy?.value, metadata: f.metadata?.value, relativeInput: f.relativeInput ? measurement(f.relativeInput.value) : false, measure: f.measure?.value as AnalysisInput['measure'], example: f.example?.value === 'true' };
    const settings: Record<string, unknown> = {};
    if (f.settings?.value) { try { const value=JSON.parse(f.settings.value); if(!value || typeof value!=='object' || Array.isArray(value)) throw Error(); Object.assign(settings,value); } catch { throw new ApiError(400, 'settings must be JSON'); } }
    for (const k of SETTING_KEYS) if (f[k]) settings[k] = f[k].value;
    input.settings = settings;
  } else if (buf.length) {
    const text = utf8(buf);
    if (/json/i.test(ct) || /^\s*\{/.test(text)) {
      let j: any;
      try { j = JSON.parse(text); } catch { throw new ApiError(400, 'Body is not valid JSON'); }
      if (!j || typeof j!=='object' || Array.isArray(j)) throw new ApiError(400,'Expected an analysis object.');
      if (j.settings!==undefined && (!j.settings || typeof j.settings!=='object' || Array.isArray(j.settings))) throw new ApiError(400,'Settings must be an object.');
      if (j.relativeInput!==undefined && typeof j.relativeInput!=='boolean') throw new ApiError(400,'relativeInput must be true or false.');
      for (const k of ['table', 'tableName', 'taxonomy', 'metadata']) if (j[k] != null && typeof j[k] !== 'string') throw new ApiError(400, `${k} must be text.`);
      // a raw BIOM 1.0 JSON body is also accepted as the table itself
      if (j.rows && j.columns && j.data) input = { table: text, tableName: 'table.biom' };
      else input = { table: j.table, relativeInput: j.relativeInput === true, measure: j.measure, tableName: j.tableName, taxonomy: j.taxonomy, metadata: j.metadata, example: !!j.example, settings: j.settings || {} };
    } else {
      input = { table: text, tableName: 'table.tsv' }; // raw TSV/CSV body
    }
  }
  // query-string settings override body settings
  input.settings = { ...(input.settings || {}) };
  for (const k of SETTING_KEYS) { const v = query.get(k); if (v !== null) (input.settings as Record<string, unknown>)[k] = v; }
  const relative = query.get('relativeInput');
  if (relative !== null) input.relativeInput = measurement(relative);
  const measure = query.get('measure');
  if (measure !== null) input.measure = measure as AnalysisInput['measure'];
  if (query.get('example') === 'true') input.example = true;
  return input;
}

const ANALYSES: Record<string, (c: Context, query: URLSearchParams) => unknown> = {
  summary: (c) => summary(c),
  composition: (c, query) => composition(c, query.get('all') === 'true'),
  alpha: (c) => alpha(c),
  beta: (c) => beta(c),
  differential: (c) => differential(c),
  'heat-tree': (c) => heatTree(c),
  report: (c) => report(c),
};

export const isAnalysis = (name: string) => Object.hasOwn(ANALYSES, name);
export const analysisNames = Object.keys(ANALYSES);

/** Small replies are indented so they read well in a terminal; large ones are not, because indentation puts every
 * number on its own line and multiplies the size. */
export function toJson(body: unknown): string {
  const text = JSON.stringify(body);
  return text.length < 100_000 ? JSON.stringify(body, null, 2) : text;
}

export function runAnalysis({ name, contentType, query: search, body }: AnalysisRequest): AnalysisReply {
  const query = new URLSearchParams(search);
  const input = readInput(Buffer.from(body.buffer, body.byteOffset, body.byteLength), contentType, query);
  const t0 = performance.now();
  const ctx = buildContext(input);
  if (ctx.st.design?.enabled && ['alpha','beta','heat-tree'].includes(name))
    throw new ApiError(400, 'This endpoint only supports unadjusted tests. Use differential for design models.');
  const data = ANALYSES[name](ctx, query) as any;
  const headers: Record<string, string> = {};
  // Keep the TSV schema stable and expose a machine-readable warning for scripts.
  if (data.designChecks?.confounding || data.differential?.designChecks?.confounding) {
    headers['X-Madame-Design-Warning'] = 'potential-confounding';
    headers['Access-Control-Expose-Headers'] = 'X-Madame-Design-Warning';
  }
  if (query.get('format') === 'tsv') {
    const text = toTsvTable(name, data);
    if (text === null) throw new ApiError(400, `${name} has no TSV form; use JSON.`);
    return { type: 'text/tab-separated-values; charset=utf-8', text, headers };
  }
  headers['X-Compute-Ms'] = String(Math.round(performance.now() - t0));
  return { type: 'application/json; charset=utf-8', text: toJson(data), headers };
}
