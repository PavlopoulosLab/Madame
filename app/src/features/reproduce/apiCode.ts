// The request of the API page as code that runs: curl, Python (standard library only), R (httr2) and JavaScript (Node.js or a
// browser). No React here; src/test/bugs_api.ts runs the code against a server.
import { curlFile, lit, sh } from './quote';

export type Language = 'curl' | 'python' | 'r' | 'javascript';
export const LANGUAGES: { value: Language; label: string; needs: string }[] = [
  { value: 'curl', label: 'curl', needs: 'For a terminal on macOS or Linux.' },
  { value: 'python', label: 'Python', needs: 'Python 3, nothing to install.' },
  { value: 'r', label: 'R', needs: 'R 4.1 or later with the packages httr2 and jsonlite.' },
  { value: 'javascript', label: 'JavaScript', needs: 'Node.js 18 or later: save it as request.mjs and run node request.mjs. Without files it also runs in a web page.' },
];
export const FILES = ['table', 'taxonomy', 'metadata'] as const;
export type FileField = (typeof FILES)[number];

export interface ApiRequest {
  method: 'GET' | 'POST' | 'DELETE';
  /** whole address with its query */
  url: string;
  token?: string;
  /** the body, or what goes with the files */
  json?: Record<string, unknown>;
  files?: Partial<Record<FileField, string>>;
  /** name of a file that holds the whole JSON body */
  bodyFile?: string;
  /** the answer is a table, not JSON */
  text?: boolean;
}

interface Style { yes: string; no: string; nothing: string; entry: (k: string, v: string) => string; object: [string, string]; list: [string, string]; emptyObject: string; step: string }
const PYTHON: Style = { yes: 'True', no: 'False', nothing: 'None', entry: (k, v) => `${lit(k)}: ${v}`, object: ['{', '}'], list: ['[', ']'], emptyObject: '{}', step: '    ' };
const JS: Style = { yes: 'true', no: 'false', nothing: 'null', entry: (k, v) => `${/^[a-zA-Z_]\w*$/.test(k) && k !== '__proto__' ? k : lit(k)}: ${v}`, object: ['{ ', ' }'], list: ['[', ']'], emptyObject: '{}', step: '  ' };
const R_WORDS = /^(if|else|repeat|while|function|for|next|break|TRUE|FALSE|NULL|Inf|NaN|NA)$/;
const R: Style = { yes: 'TRUE', no: 'FALSE', nothing: 'NULL', entry: (k, v) => `${/^[a-zA-Z]\w*$/.test(k) && !R_WORDS.test(k) ? k : lit(k)} = ${v}`, object: ['list(', ')'], list: ['list(', ')'], emptyObject: 'setNames(list(), character())', step: '  ' };

/** Code that stands as it is, for the parts of a body that are read from files. */
class Code { constructor(readonly text: string) {} }

/** A JSON value as it is written in a language; on one line when it is short. */
function write(v: unknown, s: Style, indent = ''): string {
  if (v instanceof Code) return v.text;
  if (v === null || v === undefined) return s.nothing;
  if (typeof v === 'boolean') return v ? s.yes : s.no;
  if (typeof v !== 'object') return typeof v === 'number' ? String(v) : lit(v);
  const array = Array.isArray(v), inner = indent + s.step;
  const parts = (pad: string) => (array ? v.map((x) => write(x, s, pad)) : Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => s.entry(k, write(x, s, pad))));
  const [open, close] = array ? s.list : s.object, flat = parts('');
  if (!flat.length) return array ? open.trim() + close.trim() : s.emptyObject;
  const line = open + flat.join(', ') + close;
  return line.length <= 72 && !line.includes('\n') ? line : `${open.trim()}\n${parts(inner).map((x) => inner + x).join(',\n')}\n${indent}${close.trim()}`;
}

const named = (r: ApiRequest) => FILES.filter((k) => r.files?.[k]).map((k) => [k, r.files![k]!] as const);
/** The body with each file as the code that reads it. */
const withFiles = (r: ApiRequest, read: (name: string) => string) =>
  ({ ...Object.fromEntries(named(r).map(([k, name]) => [k, new Code(read(name))])), ...(r.files?.table ? { tableName: r.files.table } : {}), ...r.json });

function curl(r: ApiRequest): string {
  const parts = [`curl ${r.method === 'GET' ? '' : `-X ${r.method} `}${sh(r.url)}`];
  if (r.token !== undefined) parts.push(`-H ${sh(`Authorization: Bearer ${r.token}`)}`);
  if (r.files) parts.push(...named(r).map(([k, name]) => curlFile(k, name)), ...Object.entries(r.json ?? {}).map(([k, v]) => `--form-string ${sh(`${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)}`));
  else if (r.bodyFile || r.json) parts.push('-H "Content-Type: application/json"', r.bodyFile ? `--data-binary @${r.bodyFile}` : `-d ${sh(JSON.stringify(r.json))}`);
  return parts.join(' \\\n  ');
}

function python(r: ApiRequest): string {
  const body = r.bodyFile ? `with open(${lit(r.bodyFile)}, "rb") as file:\n    body = file.read()\n`
    : r.json || r.files ? `body = json.dumps(${write(withFiles(r, (name) => `open(${lit(name)}, encoding="utf-8-sig").read()`), PYTHON)}).encode()\n` : '';
  const headers = r.token !== undefined ? `{"Authorization": ${lit(`Bearer ${r.token}`)}}` : body ? '{"Content-Type": "application/json"}' : '';
  const options = [body && 'data=body', headers && `headers=${headers}`, r.method !== 'GET' && `method="${r.method}"`].filter(Boolean);
  return `import json
import sys
import urllib.error
import urllib.request

url = ${lit(r.url)}
${body}request = urllib.request.Request(url${options.map((o) => `, ${o}`).join('')})
try:
    with urllib.request.urlopen(request) as answer:
        result = ${r.text ? 'answer.read().decode()' : 'json.load(answer)'}
except urllib.error.HTTPError as error:
    sys.exit(error.read().decode())  # says what is wrong
print(result)`;
}

function rCode(r: ApiRequest): string {
  const steps = [`request(${lit(r.url)})`];
  if (r.method === 'DELETE') steps.push('req_method("DELETE")');
  if (r.token !== undefined) steps.push(`req_auth_bearer_token(${lit(r.token)})`);
  if (r.bodyFile) steps.push(`req_body_file(${lit(r.bodyFile)}, type = "application/json")`);
  else if (r.files) {
    const more = Object.entries(r.json ?? {}).map(([k, v]) => `${k} = ${typeof v === 'string' ? lit(v) : `as.character(jsonlite::toJSON(${write(v, R, '    ')}, auto_unbox = TRUE, null = "null"))`}`);
    steps.push(`req_body_multipart(\n    ${[...named(r).map(([k, name]) => `${k} = curl::form_file(${lit(name)})`), ...more].join(',\n    ')}\n  )`);
  } else if (r.json) steps.push(`req_body_json(${write(r.json, R, '  ')})`);
  steps.push('req_error(body = \\(resp) resp_body_json(resp)$error)', 'req_perform()', r.text ? 'resp_body_string()' : 'resp_body_json()');
  return `library(httr2)\n\nresult <- ${steps.join(' |>\n  ')}\n${r.text ? 'result <- read.delim(text = result, quote = "", check.names = FALSE)\nhead(result)' : 'str(result, max.level = 2)'}`;
}

function javascript(r: ApiRequest): string {
  const headers = r.token !== undefined ? { Authorization: `Bearer ${r.token}` } : r.method === 'POST' ? { 'Content-Type': 'application/json' } : undefined;
  const body = r.bodyFile ? `await readFile(${lit(r.bodyFile)})` : r.json || r.files ? `JSON.stringify(${write(withFiles(r, (name) => `await readFile(${lit(name)}, "utf8")`), JS, '  ')})` : '';
  const options = [r.method !== 'GET' && `method: "${r.method}"`, headers && `headers: ${write(headers, JS)}`, body && `body: ${body}`].filter(Boolean);
  return `${body.includes('await readFile(') ? 'import { readFile } from "node:fs/promises";\n\n' : ''}const response = await fetch(${lit(r.url)}${options.length ? `, {\n${options.map((o) => `  ${o},\n`).join('')}}` : ''});
${r.text ? `if (!response.ok) throw new Error((await response.json()).error);
const result = await response.text();` : `const result = await response.json();
if (!response.ok) throw new Error(result.error);`}
console.log(result);`;
}

export const codeOf = (language: Language, r: ApiRequest): string => ({ curl, python, r: rCode, javascript })[language](r);
