// Save the whole analysis as one file and open it again later: the data (as loaded, with every annotation), the
// settings, the selection, taxon lists, palette, and each figure's style and colours. The file stays on the user's
// computer; nothing is uploaded.
import { checkFields, checkSettings } from '../core/settings';
import type { Dataset, Settings } from '../core/types';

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
  if (!d.counts.every((r) => r.every((v) => v === null || Number.isFinite(v)))) throw damaged('the data table holds values that are not numbers');
  if (new Set(d.samples).size !== d.samples.length || d.samples.some(s=>!s.trim())) throw damaged('sample names must be distinct and nonempty');
  if (d.isRelative !== undefined && typeof d.isRelative !== 'boolean') throw damaged('invalid measurement type');
  if (d.counts.some(r=>r.some(v=>v<0))) throw damaged('negative abundances');
  // JSON writes NaN as null: read such cells as 0
  if (d.counts.some((r) => r.some((v) => !Number.isFinite(v)))) d.counts = d.counts.map((r) => r.map((v) => (Number.isFinite(v) ? v : 0)));
  if (d.taxonomy !== undefined && !isObj(d.taxonomy)) throw damaged('the taxonomy is not a table');
  if (d.metadata !== undefined && !isObj(d.metadata)) throw damaged('the sample metadata is not a table');
  if (d.metaFields !== undefined && !isStrArr(d.metaFields)) throw damaged('the metadata variables are not a list of names');
  if (d.notes !== undefined && !isStrArr(d.notes)) throw damaged('the notes are not a list of text');
  // keep only well-formed lineages and metadata rows (processDataset and the metadata views index them directly)
  const taxonomy: Record<string, string[]> = Object.create(null);
  for (const [k, v] of Object.entries(d.taxonomy ?? {})) if (isStrArr(v)) taxonomy[k] = v;
  const metadata: Record<string, Record<string, string>> = Object.create(null);
  for (const [k, v] of Object.entries(d.metadata ?? {})) if (isObj(v)) metadata[k] = Object.fromEntries(Object.entries(v).map(([f, x]) => [f, x == null ? '' : String(x)]));
  const metaFields = d.metaFields ?? [...new Set(Object.values(metadata).flatMap((r) => Object.keys(r)))];
  j.dataset = {
    ...d, name: typeof d.name === 'string' && d.name ? d.name : 'Session', source: typeof d.source === 'string' ? d.source : '',
    taxonomy, metadata, metaFields, notes: d.notes ?? [], isRelative: typeof d.isRelative === 'boolean' ? d.isRelative : d.counts.some(r=>r.some(v=>!Number.isInteger(v))),
  };
  checkSettings(j.settings, j.dataset.isRelative);
  checkFields(j.dataset, j.settings);
  if (j.snapshots !== undefined) {
    if (!Array.isArray(j.snapshots) || j.snapshots.length > 20) throw damaged('invalid branch list');
    const names = new Set<string>();
    for (const branch of j.snapshots) {
      if (!branch || typeof branch.name !== 'string' || !branch.name.trim() ||
          names.has(branch.name.trim()) || typeof branch.summary !== 'string') throw damaged('invalid branch');
      names.add(branch.name.trim());
      checkSettings(branch.settings, j.dataset.isRelative);
      checkFields(j.dataset, branch.settings);
    }
  }
  j.selected = isStrArr(j.selected) ? j.selected : [];
  // taxon lists: { id, name, taxa, source } (features/lists/Lists.tsx); malformed entries are dropped
  j.lists = (Array.isArray(j.lists) ? j.lists : []).filter((l): l is Record<string, unknown> => isObj(l) && typeof l.id === 'string' && Array.isArray(l.taxa))
    .map((l) => ({ id: l.id as string, name: typeof l.name === 'string' ? l.name : (l.id as string), taxa: (l.taxa as unknown[]).filter((t): t is string => typeof t === 'string'), source: typeof l.source === 'string' ? l.source : '' }));
  if (typeof j.palette !== 'string') j.palette = '';
  if (typeof j.tab !== 'string') j.tab = 'data';
  return j;
}

/** Put the saved figure styles and colours back (figures pick them up when they are drawn). */
export function restoreFigurePrefs(j: SessionFile) {
  try {
    if (j.figureStyles) localStorage.setItem('madame-figure-style', JSON.stringify(j.figureStyles));
    if (j.figureColors) localStorage.setItem('madame-figure-colors', JSON.stringify(j.figureColors));
  } catch { /* private mode */ }
  window.dispatchEvent(new Event('madame-figure-style'));
  window.dispatchEvent(new Event('madame-figure-colors'));
}
