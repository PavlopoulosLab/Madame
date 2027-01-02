// The parts of a session file besides the data and the settings (format version 2): choices made on pages, texts of the user, studies
// of the meta-analysis, results of the R packages. A file may come from anybody, so each part is checked; a part that is not right is
// left out with a sentence for the user, and never stops the rest.
import { processDataset } from '../core/process';
import { subsetDataset } from '../core/subset';
import type { Dataset, Settings } from '../core/types';
import type { MethodDef, MethodResult } from '../methods/da';
import type { Study } from '../methods/meta';
import type { RResults } from '../../app/context';
import type { Workspace } from '../../app/workspace/types';

export const SESSION_VERSION = 2;
/** the program that wrote a file */
export interface Made { version: string; revision: string }
export const MADE: Made = { version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'unknown', revision: typeof __REVISION__ === 'string' ? __REVISION__ : 'unknown' };

export const cleanMade = (x: unknown): Made | undefined => (isObj(x) && isText(x.version, 100) && isText(x.revision, 100) ? { version: x.version, revision: x.revision } : undefined);

export type Obj = Record<string, unknown>;
export const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
export const isText = (x: unknown, max = Infinity): x is string => typeof x === 'string' && x.length <= max;
export const isStrArr = (x: unknown): x is string[] => Array.isArray(x) && x.every((v) => typeof v === 'string');
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------- choices made on pages (app/kept.ts) ----------
const KEPT = { bytes: 20_000, names: 1000, name: 300, depth: 6 };

/** A copy made of plain JSON only. Throws for functions, Sets, numbers that are not finite and deep nesting; "__proto__" is never a key. */
function plain(v: unknown, depth = KEPT.depth): unknown {
  if (v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) return v;
  if (!depth || typeof v !== 'object') throw Error('not plain');
  if (Array.isArray(v)) return Array.from(v, (x) => plain(x, depth - 1));
  if (![Object.prototype, null].includes(Object.getPrototypeOf(v))) throw Error('not plain');
  return Object.fromEntries(Object.entries(v as Obj).filter(([k, x]) => x !== undefined && k !== '__proto__').map(([k, x]) => [k, plain(x, depth - 1)]));
}

/** The choices that can be in a file, and the names of those that cannot. Used when a file is written and when it is read. */
export function sortKept(raw: unknown): { kept: Obj; left: string[] } {
  const kept: [string, unknown][] = [], left: string[] = [];
  for (const [name, value] of Object.entries(isObj(raw) ? raw : {})) {
    if (value === undefined) continue;
    try {
      if (!name || name === '__proto__' || name.length > KEPT.name || kept.length >= KEPT.names) throw Error();
      const v = plain(value);
      if (new TextEncoder().encode(JSON.stringify(v)).length > KEPT.bytes) throw Error();
      kept.push([name, v]);
    } catch { left.push(name.slice(0, 60)); }
  }
  return { kept: Object.fromEntries(kept), left };
}
export const cleanKept = (raw: unknown): Obj => sortKept(raw).kept;

const isSimple = (v: unknown) => v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v));
const isFlat = (v: unknown) => isSimple(v) || (Array.isArray(v) && v.every(isSimple));

/**
 * Whether a value is of the kind that a page starts with: text for text, a list of texts for a list of texts, an object with the same
 * fields. A page that starts with null or with an empty list says less, so only simple values and lists of them pass there.
 * It does not know which words a page understands: a page whose choice is one of a few words checks that itself (see `fitted`).
 */
export function fits<T>(value: unknown, initial: T): value is T {
  if (initial === null || initial === undefined) return value === undefined || isFlat(value);
  if (Array.isArray(initial)) return Array.isArray(value) && value.every((v) => (initial.length ? initial.some((i) => fits(v, i)) : isSimple(v)));
  if (isObj(initial)) return isObj(value) && Object.keys(initial).every((k) => Object.prototype.hasOwnProperty.call(value, k) && fits(value[k], initial[k]))
    && Object.entries(value).every(([k, v]) => k in initial || isFlat(v));
  return typeof value === typeof initial && (typeof value !== 'number' || Number.isFinite(value));
}

/** A value from a file as the page can use it, else what the page starts with. Fields that an older MADAME did not have yet are filled in. */
export function fitted<T>(value: unknown, initial: T, ok: (v: T) => boolean = () => true): T {
  const v = isObj(value) && isObj(initial) && Object.keys(initial).some((k) => !Object.prototype.hasOwnProperty.call(value, k)) ? { ...initial, ...value } : value;
  try { return fits(v, initial) && ok(v) ? v : initial; } catch { return initial; }
}

// ---------- texts of the user ----------
export type Texts = Workspace['texts'];
const TEXT = { draft: 5_000_000, source: 1_000_000, note: 200_000, notes: 500 };
export function cleanTexts(raw: unknown): { texts: Texts; notes: string[] } {
  const texts: Texts = {}, notes: string[] = [], { draft, checklist } = isObj(raw) ? raw : {} as Obj;
  if (raw !== undefined && !isObj(raw)) notes.push('Your texts in the file could not be read.');
  if (isObj(draft) && isText(draft.text, TEXT.draft) && isText(draft.source, TEXT.source)) texts.draft = { text: draft.text, source: draft.source };
  else if (draft !== undefined) notes.push('The edited report text in the file could not be read.');
  if (checklist !== undefined) {
    const all = Object.entries(isObj(checklist) ? checklist : {}), good = all.filter((e): e is [string, string] => /^[\w.-]{1,40}$/.test(e[0]) && e[0] !== '__proto__' && isText(e[1], TEXT.note)).slice(0, TEXT.notes);
    if (good.length) texts.checklist = Object.fromEntries(good);
    if (good.length < all.length || !isObj(checklist)) notes.push('Some notes of the reporting checklist could not be read.');
  }
  return { texts, notes };
}

// ---------- to which data results belong ----------
/** Two running 32-bit sums. Enough to notice that data are others; not meant to withstand someone who wants to deceive. */
function hash() {
  let a = 0x811c9dc5, b = 0x1b873593;
  const int = (n: number) => { a = Math.imul(a ^ n, 0x01000193); a ^= a >>> 15; b = Math.imul(b ^ n, 0x5bd1e995); b ^= b >>> 13; };
  const text = (s: string) => { int(s.length); for (let i = 0; i < s.length; i++) int(s.charCodeAt(i)); };
  return { int, text, end: () => [a, b].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('') };
}

/** One short text for the contents that analyses read: table, taxonomy, metadata, kind of values. The name and the notes do not count. */
export function fingerprint(ds: Dataset): string {
  const h = hash(), row = new Float64Array(ds.samples.length), words = new Uint32Array(row.buffer);
  h.text(`${ds.kind ?? 'taxa'} ${ds.measure ?? ''} ${ds.isRelative}`);
  for (const list of [ds.samples, ds.features, ds.metaFields]) { h.int(list.length); list.forEach(h.text); }
  for (const r of ds.counts) { for (let j = 0; j < row.length; j++) row[j] = r[j] + 0; /* -0 is 0 in a file */ for (let k = 0; k < words.length; k++) h.int(words[k]); }
  for (const f of ds.features) (ds.taxonomy[f] ?? []).forEach(h.text);
  for (const s of ds.samples) for (const f of ds.metaFields) h.text(ds.metadata[s]?.[f] ?? '');
  return h.end();
}

/** The rows and columns that an analysis with these settings has, as this MADAME makes them. */
export function analysed(ds: Dataset, st: Settings) {
  const p = processDataset(subsetDataset(ds, st), st), h = hash();
  for (const list of [p.taxa, p.samples]) { h.int(list.length); list.forEach(h.text); }
  return { rows: h.end(), taxa: p.taxa.length };
}

/** The same settings in any order of the fields; a field without a value is no field. */
export const same = (a: unknown, b: unknown): boolean => a === b || (Array.isArray(a) ? Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]))
  : isObj(a) && isObj(b) && [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => same(a[k], b[k])));

// ---------- results of the R packages ----------
export type Column = (number | null)[];
/** Results with what is needed to know later whether they still belong to the analysis. null stands for "not a number". */
export interface SavedResults {
  made: Made; dataset: string; settings: Settings; rows: string;
  r: { defs: MethodDef[]; res: Record<string, { effect: Column; p: Column; q: Column }>; include: boolean; ran: string };
}
/** `RResults.key` after opening. The analysis gets a new key each time, so App puts the present one in its place (see RESTORED in App.tsx). */
export const RESTORED = 'restored';

/** Only for results of the analysis that is open now (`r.key === ctx.analysisKey`). */
export function packResults(ds: Dataset, st: Settings, r: RResults): SavedResults {
  const column = (rows: MethodResult[], k: 'effect' | 'p' | 'q'): Column => Array.from(rows, (x) => (Number.isFinite(x[k]) ? x[k] : null));
  return {
    made: MADE, dataset: fingerprint(ds), settings: st, rows: analysed(ds, st).rows,
    r: { defs: r.defs, include: r.include, ran: r.ran, res: Object.fromEntries(Object.entries(r.res).map(([id, rows]) => [id, { effect: column(rows, 'effect'), p: column(rows, 'p'), q: column(rows, 'q') }])) },
  };
}

/** A study in a file. One that is the open dataset itself is not written twice. */
export type SavedStudy = Omit<Study, 'ds'> & { ds: Dataset | 'open' };
export const packStudies = (studies: readonly Study[], open: Dataset): SavedStudy[] => studies.map((s) => {
  const { hostOf: _, ...ds } = s.ds;
  return { id: s.id, name: s.name, field: s.field, a: s.a, b: s.b, ...(s.split && { split: s.split }), ds: s.ds === open ? 'open' : ds };
});

/** What a file without results leaves out, for the user when it is saved and when it is opened. */
export const leftOutWords = (studies: number, r: boolean) => [...(studies ? [`${count(studies, 'study', 'studies')} of the meta-analysis`] : []), ...(r ? ['results of the R packages'] : [])];
export const cleanWords = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => isText(v, 400) && !!v.trim()).slice(0, 20) : []);

/** Scales of the heatmaps, by name; App offers them to the colour store, which knows the names. */
export const cleanScales = (x: unknown): { seq: string; div: string } | undefined =>
  (isObj(x) && [x.seq, x.div].every((v) => isText(v) && /^[a-z]{1,20}$/.test(v) && !(v in {})) ? { seq: x.seq as string, div: x.div as string } : undefined);

// ---------- older files ----------
/** Version 1 had none of these parts. Everything it had is where it was, so only the number changes and stray parts are not read. */
export function migrate(j: Obj): Obj {
  if (j.version !== 1) return j;
  const { kept: _k, texts: _t, studies: _s, results: _r, leftOut: _l, scales: _c, made: _m, ...v1 } = j;
  return { ...v1, version: SESSION_VERSION };
}
