// Save the whole analysis as one file and open it again later: the data (as loaded, with every annotation), the
// settings, the selection, taxon lists, palette, and each figure's style and colours. The file stays on the user's
// computer; nothing is uploaded.
import { checkFields, checkSettings } from '../core/settings';
import { MEASURES, type Dataset, type DatasetRef, type Settings } from '../core/types';
import type { SharedList } from './share';

export interface SavedBranch { name: string; settings: Settings; summary: string }
export interface SessionFile {
  snapshots?: SavedBranch[];
  madame: 'session';
  version: 1;
  created: string;
  tab: string;
  dataset: Dataset;
  settings: Settings;
  selected: string[];
  lists: unknown[];
  palette: string;
  figureStyles?: unknown;
  figureColors?: unknown;
}

const read = (k: string) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };

export function buildSession(p: { ds: Dataset; st: Settings; tab: string; selected: Set<string>; lists: unknown[]; palette: string; snapshots?: SavedBranch[] }): SessionFile {
  // a derived table keeps a link to the one it came from (virome → hosts); that copy is not needed in the file
  const { hostOf: _h, ...dataset } = p.ds;
  return {
    madame: 'session', version: 1, created: new Date().toISOString(), tab: p.tab, dataset: dataset as Dataset, settings: p.st,
    selected: [...p.selected], snapshots: p.snapshots, lists: p.lists, palette: p.palette,
    figureStyles: read('madame-figure-style') ?? undefined, figureColors: read('madame-figure-colors') ?? undefined,
  };
}

export function sessionFileName(ds: Dataset) {
  const base = ds.name.replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').slice(0, 60) || 'analysis';
  return `${base}_${new Date().toISOString().slice(0, 10)}.madame.json`;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const isStrArr = (x: unknown): x is string[] => Array.isArray(x) && x.every((v) => typeof v === 'string');

const isText = (x: unknown): x is string => typeof x === 'string';

/** Taxon lists { id, name, taxa, source } of a session, a link or the browser's storage; malformed ones are dropped. */
export const cleanLists = (lists: unknown): SharedList[] => (Array.isArray(lists) ? lists : [])
  .filter((l): l is Record<string, unknown> => isObj(l) && isText(l.id) && Array.isArray(l.taxa))
  .map((l) => ({ id: l.id as string, name: isText(l.name) ? l.name : (l.id as string), taxa: (l.taxa as unknown[]).filter(isText), source: isText(l.source) ? l.source : '', ...(isText(l.group) ? { group: l.group } : {}) }));

/** Where the data come from, if every part of it is as expected; anything else counts as the user's own file. */
function cleanRef(r: unknown): DatasetRef | undefined {
  if (r === undefined) return undefined; // older files are recognised by their source
  if (isObj(r)) {
    if (r.kind === 'example' && (r.example === undefined || isText(r.example))) return r as DatasetRef;
    if (r.kind === 'public' && isText(r.id)) return r as DatasetRef;
    if (r.kind === 'mgnify' && [r.accession, r.studyName, r.tableUrl, r.label].every(isText) && isText(r.mgys) && /^MGYS\d+$/.test(r.mgys)) return r as DatasetRef;
  }
  return { kind: 'upload' };
}

// what the controls of a figure can set (ui/FigureStyle.tsx)
const STYLE_RANGES: Record<string, [number, number]> = { text: [0.6, 2.2], axis: [0.6, 2], legend: [0.7, 2], points: [0.4, 3], lines: [0.3, 4], opacity: [0.1, 1], width: [40, 100] };
const STYLE_CHOICES: Record<string, unknown[]> = { font: ['default', 'arial', 'helvetica', 'times', 'mono'], legendPos: ['bottom', 'top', 'hidden'], bold: [true, false], grid: [true, false] };
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
type Prefs = Record<string, Record<string, unknown>>;
const cleanPrefs = (all: unknown, clean: (one: Record<string, unknown>) => Record<string, unknown>): Prefs =>
  Object.fromEntries(Object.entries(isObj(all) ? all : {}).filter((e): e is [string, Record<string, unknown>] => isObj(e[1])).map(([name, one]): [string, Record<string, unknown>] => [name, clean(one)]).filter(([, one]) => Object.keys(one).length));
export const cleanStyles = (all: unknown) => cleanPrefs(all, (one) => Object.fromEntries(Object.entries(one).filter(([k, v]) =>
  has(STYLE_RANGES, k) ? typeof v === 'number' && v >= STYLE_RANGES[k][0] && v <= STYLE_RANGES[k][1] : has(STYLE_CHOICES, k) && STYLE_CHOICES[k].includes(v))));
const HEX = /^#[0-9a-f]{6}$/i;
export const cleanColors = (all: unknown) => cleanPrefs(all, (one) => {
  const custom = Object.fromEntries(Object.entries(isObj(one.custom) ? one.custom : {}).filter(([k, v]) => HEX.test(k) && isText(v) && HEX.test(v)));
  return { ...(isText(one.palette) ? { palette: one.palette } : {}), ...(Object.keys(custom).length ? { custom } : {}) };
});

// optional parts that whole pages are built on, by field: what it holds and the shape its page needs
const isTable = (x: unknown, rows: number) => Array.isArray(x) && x.length === rows && x.every(Array.isArray);
const eachObj = (x: unknown) => isObj(x) && Object.values(x).every(isObj);
const PARTS: [keyof Dataset, string, (x: any, d: Dataset) => boolean][] = [
  ['rankNames', 'names of the levels', isStrArr],
  ['omics', 'second table', (x) => Array.isArray(x) && x.every((l) => isObj(l) && isStrArr(l.features) && isStrArr(l.samples) && isTable(l.values, l.features.length))],
  ['growth', 'growth rates', (x) => isObj(x) && isStrArr(x.samples) && isObj(x.values)],
  ['mags', 'genome quality', eachObj],
  ['magFunctions', 'functions of the genomes', (x) => isObj(x) && isStrArr(x.names) && isObj(x.values)],
  ['assembly', 'assembly statistics', eachObj],
  ['copyNumbers', 'copy numbers', eachObj],
  ['resistome', 'resistance genes', (x) => isObj(x) && Array.isArray(x.hits)],
  ['strains', 'strain comparisons', (x) => isObj(x) && isObj(x.species)],
  ['batchCorrection', 'batch correction', (x, d) => isObj(x) && isText(x.field) && isStrArr(x.covariates) && isTable(x.original, d.features.length)],
];

/** Parse and check a session file (throws a readable error). Checks every dataset field the app reads before anything
 *  is loaded, fills safe defaults for missing optional parts, and drops malformed taxon lists. */
export function parseSession(text: string): SessionFile {
  let j: SessionFile;
  try { j = JSON.parse(text); } catch { throw new Error('This is not a MADAME session file (not JSON).'); }
  if (j?.madame !== 'session') throw new Error('This JSON file is not a MADAME session (saved with “Save session”).');
  if (j.version !== 1) throw new Error(`Session format version ${j.version} is not supported by this MADAME.`);
  const d = j.dataset as Dataset & Record<string, unknown>;
  const damaged = (what: string) => new Error(`The session file is damaged: ${what}.`);
  if (!isObj(d) || !isStrArr(d.samples) || !isStrArr(d.features) || !Array.isArray(d.counts) || d.counts.length !== d.features.length) throw damaged('the data table is incomplete');
  if (!d.counts.every((r) => Array.isArray(r) && r.length === d.samples.length)) throw damaged('rows have the wrong number of samples');
  if (!d.counts.every((r) => r.every((v) => Number.isFinite(v)))) throw damaged('the data table holds values that are not numbers');
  if (new Set(d.samples).size !== d.samples.length || d.samples.some(s=>!s.trim())) throw damaged('sample names must be distinct and nonempty');
  if (d.isRelative !== undefined && typeof d.isRelative !== 'boolean') throw damaged('invalid measurement type');
  if (d.measure !== undefined && !(Object.keys(MEASURES).includes(d.measure) && (d.measure === 'counts') === !d.isRelative)) throw damaged('invalid measurement type');
  if (d.counts.some(r=>r.some(v=>v<0))) throw damaged('negative abundances');
  const fractional = d.counts.some(r=>r.some(v=>!Number.isInteger(v)));
  if (d.isRelative === false && fractional) throw damaged('fractional values cannot be restored as raw counts');
  if (d.taxonomy !== undefined && !isObj(d.taxonomy)) throw damaged('the taxonomy is not a table');
  if (d.metadata !== undefined && !isObj(d.metadata)) throw damaged('the sample metadata is not a table');
  if (d.metaFields !== undefined && !isStrArr(d.metaFields)) throw damaged('the metadata variables are not a list of names');
  if (d.notes !== undefined && !isStrArr(d.notes)) throw damaged('the notes are not a list of text');
  for (const [field, name, ok] of PARTS) if (d[field] != null && !ok(d[field], d)) throw damaged(`the part with the ${name} is incomplete`);
  // keep only well-formed lineages and metadata rows (processDataset and the metadata views index them directly)
  const taxonomy: Record<string, string[]> = Object.create(null);
  for (const [k, v] of Object.entries(d.taxonomy ?? {})) if (isStrArr(v)) taxonomy[k] = v;
  const metadata: Record<string, Record<string, string>> = Object.create(null);
  for (const [k, v] of Object.entries(d.metadata ?? {})) if (isObj(v)) metadata[k] = Object.fromEntries(Object.entries(v).map(([f, x]) => [f, x == null ? '' : String(x)]));
  const metaFields = d.metaFields ?? [...new Set(Object.values(metadata).flatMap((r) => Object.keys(r)))];
  j.dataset = {
    ...d, name: typeof d.name === 'string' && d.name ? d.name : 'Session', source: typeof d.source === 'string' ? d.source : '',
    taxonomy, metadata, metaFields, notes: d.notes ?? [], isRelative: d.isRelative ?? fractional, ref: cleanRef(d.ref),
  };
  delete j.dataset.hostOf; // never part of a saved file (see buildSession)
  checkSettings(j.settings, j.dataset);
  checkFields(j.dataset, j.settings);
  if (j.snapshots !== undefined) {
    if (!Array.isArray(j.snapshots) || j.snapshots.length > 20) throw damaged('invalid branch list');
    const names = new Set<string>();
    for (const branch of j.snapshots) {
      if (!branch || typeof branch.name !== 'string' || !branch.name.trim() ||
          names.has(branch.name.trim()) || typeof branch.summary !== 'string') throw damaged('invalid branch');
      names.add(branch.name.trim());
      checkSettings(branch.settings, j.dataset);
      checkFields(j.dataset, branch.settings);
    }
  }
  j.selected = isStrArr(j.selected) ? j.selected : [];
  j.lists = cleanLists(j.lists);
  if (typeof j.palette !== 'string') j.palette = '';
  if (typeof j.tab !== 'string') j.tab = 'data';
  return j;
}

/** Put the saved figure styles and colours back (figures pick them up when they are drawn). */
export function restoreFigurePrefs(j: SessionFile) {
  try {
    if (j.figureStyles) localStorage.setItem('madame-figure-style', JSON.stringify(cleanStyles(j.figureStyles)));
    if (j.figureColors) localStorage.setItem('madame-figure-colors', JSON.stringify(cleanColors(j.figureColors)));
  } catch { /* private mode */ }
  window.dispatchEvent(new Event('madame-figure-style'));
  window.dispatchEvent(new Event('madame-figure-colors'));
}
