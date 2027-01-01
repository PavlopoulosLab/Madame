// One analysis request, from the raw body to the finished reply. Runs inside the analysis worker (see pool.ts), so a
// slow or oversized table never holds up the other requests.
import { checkFile } from '../src/lib/core/files';
import { ApiError, SETTING_NAMES, alpha, associations, beta, buildContext, checks, composition, differential, groupsTest, heatTree, report, summary, toTsvTable, type AnalysisInput, type Context } from './analysis';
import { utf8 } from './limits';

export interface AnalysisRequest { name: string; contentType: string; query: string; body: Uint8Array }
export interface AnalysisReply { type: string; text: string; headers: Record<string, string> }

/** Minimal multipart/form-data parser (text parts and files). */
function parseMultipart(buf: Buffer, contentType: string): Record<string, { value: string; filename?: string }> {
  const m = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!m) throw new ApiError(400, 'multipart body without boundary');
  const boundary = Buffer.from('\r\n--' + (m[1] || m[2]).trim()), first = boundary.subarray(2);
  const out: Record<string, { value: string; filename?: string }> = Object.create(null);
  let pos = buf.subarray(0, first.length).equals(first) ? -2 : buf.indexOf(boundary);
  if (pos === -1) throw new ApiError(400, 'The form does not hold the boundary that its content type names.');
  for (;;) {
    const start = pos + boundary.length;
    if (buf.slice(start, start + 2).toString() === '--') break;
    // without its end, the last file could be cut short or missing
    const next = buf.indexOf(boundary, start);
    if (next === -1) throw new ApiError(400, 'The form is incomplete: its closing boundary is missing. Send it again.');
    const part = buf.slice(start + 2, next); // skip CRLF after the boundary
    const sep = part.indexOf('\r\n\r\n');
    if (sep !== -1) {
      const head = part.slice(0, sep).toString('utf8');
      // some programs leave out the quotation marks
      const value = (key: string) => { const x = head.match(new RegExp(`[;\\s]${key}=(?:"([^"]*)"|([^\\s;"]+))`, 'i')); return x?.[1] ?? x?.[2]; };
      const name = value('name'), filename = value('filename');
      if (!name) throw new ApiError(400, 'A part of the form has no name. Every part needs one, such as Content-Disposition: form-data; name="table".');
      if (out[name]) throw new ApiError(400, `${name} occurs more than once in the form.`);
      out[name] = { value: utf8(part.slice(sep + 4)), filename };
    }
    pos = next;
  }
  return out;
}

const FILES = ['table', 'taxonomy', 'metadata'] as const;
const INPUTS = [...FILES, 'tableName', 'measure', 'relativeInput', 'example', 'settings'];

/** A name that is not known must not pass unseen: the answer would be that of another question. */
function checkNames(names: Iterable<string>, allowed: string[], where: string) {
  for (const k of names) if (!allowed.includes(k))
    throw new ApiError(400, `There is no "${k}" ${where}. ${SETTING_NAMES.includes(k) ? 'It is a setting: put it into "settings".' : `Allowed: ${allowed.join(', ')}.`}`);
}
function flag(name: string, v: unknown): boolean {
  if (v === true || v === 'true') return true;
  if (v === false || v === 'false') return false;
  throw new ApiError(400, `${name} must be true or false.`);
}
const given = (query: URLSearchParams, k: string) => query.get(k) ?? undefined;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The same rule as in the app. Text that comes without a file name ("-" when curl reads a pipe) is judged by its contents alone. */
function checkContents(k: (typeof FILES)[number], text: string, name?: string) {
  const problem = checkFile(name && name !== '-' ? name : `${k}${/^\s*\{/.test(text) ? '.json' : '.tsv'}`, text, k);
  if (problem) throw new ApiError(400, `${name || k}: ${problem.text.replace(/, (\S+) or \.zip\./, ' or $1.')}`); // the app unpacks archives, the API does not
}

/** `options`: what the address may hold besides settings */
function readInput(buf: Buffer, ct: string, query: URLSearchParams, options: string[]): AnalysisInput {
  let input: AnalysisInput & { settings: Record<string, unknown> } = { settings: {} };
  if (/multipart\/form-data/i.test(ct) && buf.length) {
    const f = parseMultipart(buf, ct), text = (k: string) => f[k]?.value;
    checkNames(Object.keys(f), [...INPUTS, ...SETTING_NAMES], 'in the form');
    for (const k of FILES) if (f[k]?.value || f[k]?.filename) checkContents(k, f[k].value, f[k].filename); // an empty file is a mistake, a field left empty is not
    input = { table: text('table'), tableName: text('tableName') || f.table?.filename, taxonomy: text('taxonomy'), metadata: text('metadata'), measure: text('measure') as AnalysisInput['measure'], settings: {},
      relativeInput: f.relativeInput && flag('relativeInput', text('relativeInput')), example: f.example && flag('example', text('example')) };
    if (text('settings')) {
      let j: unknown;
      try { j = JSON.parse(text('settings')!); } catch { /* reported below */ }
      if (!object(j)) throw new ApiError(400, 'settings must be a JSON object.');
      input.settings = { ...j };
    }
    for (const k of SETTING_NAMES) if (f[k]) input.settings[k] = f[k].value;
  } else if (buf.length) {
    const text = utf8(buf);
    if (/json/i.test(ct) || /^\s*\{/.test(text)) {
      let j: any;
      try { j = JSON.parse(text); } catch { throw new ApiError(400, 'Body is not valid JSON'); }
      if (!object(j)) throw new ApiError(400, 'Expected an analysis object.');
      // a raw BIOM 1.0 JSON body is also accepted as the table itself
      if (j.rows && j.columns && j.data) input = { table: text, tableName: 'table.biom', settings: {} };
      else {
        checkNames(Object.keys(j), INPUTS, 'in the request');
        if (j.settings !== undefined && !object(j.settings)) throw new ApiError(400, 'Settings must be an object.');
        for (const k of [...FILES, 'tableName']) if (j[k] != null && typeof j[k] !== 'string') throw new ApiError(400, `${k} must be text.`);
        for (const k of FILES) if (j[k]) checkContents(k, j[k] as string);
        for (const k of ['relativeInput', 'example']) if (j[k] !== undefined && typeof j[k] !== 'boolean') throw new ApiError(400, `${k} must be true or false.`);
        input = { ...j, settings: { ...(j.settings as object) } };
      }
    } else {
      if (!/[\r\n]/.test(text.trim())) throw new ApiError(400, 'The body is a single line, so it is no table. curl -d removes line breaks: send the file with --data-binary @table.tsv, or with -F table=@table.tsv.');
      checkContents('table', text);
      input = { table: text, tableName: 'table.tsv', settings: {} }; // raw TSV/CSV body
    }
  }
  // query-string settings override body settings
  checkNames(query.keys(), [...options, 'measure', 'relativeInput', 'example', ...SETTING_NAMES], 'in the address');
  for (const k of new Set(query.keys())) if (query.getAll(k).length > 1) throw new ApiError(400, `${k} occurs more than once in the address.`);
  for (const k of SETTING_NAMES) if (query.has(k)) input.settings[k] = query.get(k);
  if (query.has('relativeInput')) input.relativeInput = flag('relativeInput', query.get('relativeInput'));
  if (query.has('example')) input.example = flag('example', query.get('example'));
  input.measure = given(query, 'measure') as AnalysisInput['measure'] ?? input.measure;
  // the example has its own files and read counts; an answer about it must not look like one about the table that was sent
  if (input.example) {
    const own = [...FILES.filter((k) => input[k]), ...(input.relativeInput ? ['relativeInput'] : []), ...(input.measure && input.measure !== 'counts' ? ['measure'] : [])];
    if (own.length) throw new ApiError(400, `"example": true uses the built-in dataset and cannot be combined with ${own.join(', ')}. Leave out one of them.`);
  }
  return input;
}

interface Analysis { run: (c: Context, query: URLSearchParams) => unknown; /** has a flat table */ tsv?: boolean; /** knows no design formula */ unadjusted?: boolean; options?: string[] }
const ANALYSES: Record<string, Analysis> = {
  summary: { run: summary },
  checks: { run: checks, tsv: true },
  composition: { run: (c, query) => composition(c, flag('all', query.get('all') ?? false)), tsv: true, options: ['all'] },
  alpha: { run: alpha, tsv: true, unadjusted: true },
  beta: { run: beta, tsv: true, unadjusted: true },
  associations: { run: associations, tsv: true, unadjusted: true },
  differential: { run: differential, tsv: true },
  groups: { run: groupsTest, tsv: true, unadjusted: true },
  'heat-tree': { run: heatTree, tsv: true, unadjusted: true },
  report: { run: report },
};

export const analysisNames = Object.keys(ANALYSES);

/** Small replies are indented so they read well in a terminal; large ones are not, because indentation puts every
 * number on its own line and multiplies the size. */
export function toJson(body: unknown): string {
  const text = JSON.stringify(body);
  return text.length < 100_000 ? JSON.stringify(body, null, 2) : text;
}

export function runAnalysis({ name, contentType, query: search, body }: AnalysisRequest): AnalysisReply {
  const query = new URLSearchParams(search), { run, tsv, unadjusted, options = [] } = ANALYSES[name], format = query.get('format') ?? 'json';
  if (!['json', 'tsv'].includes(format)) throw new ApiError(400, 'format must be json or tsv.');
  if (format === 'tsv' && !tsv) throw new ApiError(400, `${name} has no TSV form; use JSON.`);
  const input = readInput(Buffer.from(body.buffer, body.byteOffset, body.byteLength), contentType, query, ['format', ...options]);
  const t0 = performance.now();
  const ctx = buildContext(input);
  if (ctx.st.design?.enabled && unadjusted)
    throw new ApiError(400, 'This endpoint only supports unadjusted tests. Use differential for design models.');
  const data = run(ctx, query) as any;
  const headers: Record<string, string> = {};
  // Keep the TSV schema stable and expose a machine-readable warning for scripts.
  if (data.designChecks?.confounding || data.differential?.designChecks?.confounding) headers['X-Madame-Design-Warning'] = 'potential-confounding';
  const text = format === 'tsv' ? toTsvTable(name, data)! : toJson({ ...data, notes: ctx.ds.notes });
  headers['X-Compute-Ms'] = String(Math.round(performance.now() - t0));
  return { type: format === 'tsv' ? 'text/tab-separated-values; charset=utf-8' : 'application/json; charset=utf-8', text, headers };
}
