// Save the whole analysis as one file and open it again later: the data (as loaded, with every annotation), the
// settings, the selection, taxon lists, palette, and each figure's style and colours, the choices made on pages and the
// texts of the user (sessionParts.ts). The file stays on the user's computer; nothing is uploaded.
import type { RResults } from '../../app/context';
import type { Workspace } from '../../app/workspace/types';
import { MAX_MB } from '../core/files';
import { checkFields, checkSettings } from '../core/settings';
import type { Dataset, DatasetRef, Settings } from '../core/types';
import type { Study } from '../methods/meta';
import { sessionName } from './saveText';
import { cleanTexts, isObj, leftOutWords, MADE, packResults, packStudies, SESSION_VERSION, sortKept, type Made, type SavedResults, type SavedStudy, type Texts } from './sessionParts';
import type { SharedList } from './share';
import { changePrefs, readPrefs } from './tabPrefs';

export interface SavedBranch { name: string; settings: Settings; summary: string }
export interface SessionFile {
  snapshots?: SavedBranch[];
  madame: 'session';
  version: 2;
  created: string;
  tab: string;
  dataset: Dataset;
  settings: Settings;
  selected: string[];
  lists: unknown[];
  palette: string;
  figureStyles?: unknown;
  figureColors?: unknown;
  // since version 2; in a file that was opened all of them are checked
  made?: Made;
  kept?: Record<string, unknown>;
  texts?: Texts;
  scales?: { seq: string; div: string };
  studies?: SavedStudy[];
  results?: SavedResults;
  /** what was there and is not in this file, in words */
  leftOut?: string[];
}
const readWord = (k: string) => { try { return localStorage.getItem(k) ?? 'madame'; } catch { return 'madame'; } };

export interface SessionInput {
  ds: Dataset; st: Settings; tab: string; selected: Iterable<string>; lists: readonly unknown[]; palette: string; snapshots?: readonly SavedBranch[];
  kept?: Readonly<Record<string, unknown>>; texts?: Texts;
  /** these three are read from the browser's storage when they are not given */
  figureStyles?: unknown; figureColors?: unknown; scales?: { seq: string; div: string };
  /** R results of the analysis that is open now, not of an earlier one */
  studies?: readonly Study[]; rResults?: RResults | null;
  /** false (default): studies and R results are only named as left out */
  withResults?: boolean;
}
/** Whether "Save data, settings and computed results" would save more than "Save data and settings". */
export const hasResults = (w: Pick<Workspace, 'studies' | 'rResults'>) => w.studies.length > 0 || !!w.rResults;

/** Why these settings could not be opened again with these data, for example a range that ends before it starts. Null: they can. */
const refused = (st: Settings, ds: Dataset): string | null => { try { checkSettings(st, ds); checkFields(ds, st); return null; } catch (e) { return (e as Error).message; } };

export function buildSession(p: SessionInput): SessionFile {
  const { kept, left } = sortKept(p.kept), { texts, notes } = cleanTexts(p.texts), studies = p.studies ?? [], scales = p.scales ?? { seq: readWord('madame-seq-scale'), div: readWord('madame-div-scale') };
  const branches = p.snapshots?.filter((b) => !refused(b.settings, p.ds)), lost = p.snapshots?.filter((b) => !branches!.includes(b)) ?? []; // one of them would close the whole file
  const leftOut = [...lost.map((b) => `the branch “${b.name}”, whose settings are not valid`), ...(p.withResults ? [] : leftOutWords(studies.length, !!p.rResults)), ...left.map((k) => `the choice “${k}”`), ...(notes.length ? ['texts that are too long'] : [])];
  // a derived table keeps a link to the one it came from (virome → hosts); that copy is not needed in the file
  const { hostOf: _h, ...dataset } = p.ds;
  return {
    madame: 'session', version: SESSION_VERSION, made: MADE, created: new Date().toISOString(), tab: p.tab, dataset: dataset as Dataset, settings: p.st,
    selected: [...p.selected], snapshots: branches, lists: [...p.lists], palette: p.palette,
    figureStyles: p.figureStyles ?? readPrefs('madame-figure-style'), figureColors: p.figureColors ?? readPrefs('madame-figure-colors'), scales,
    ...(Object.keys(kept).length ? { kept } : {}), ...(Object.keys(texts).length ? { texts } : {}),
    ...(p.withResults && studies.length ? { studies: packStudies(studies, p.ds) } : {}),
    ...(p.withResults && p.rResults ? { results: packResults(p.ds, p.st, p.rResults) } : {}),
    ...(leftOut.length ? { leftOut } : {}),
  };
}

/** The text of the file. Throws when MADAME could not open it again, so that nobody keeps a file that is of no use. */
export function sessionText(s: SessionFile, max = MAX_MB): string {
  const text = JSON.stringify(s), mb = new Blob([text]).size / 1048576;
  if (mb > max) throw new Error(`the file would have ${Math.ceil(mb)} MB, and MADAME opens files of up to ${max} MB.${s.studies || s.results ? ' Save it without the computed results.' : ''}`);
  return text;
}

/** The file of a workspace. `rResults` must be those of the open analysis. Throws when MADAME would refuse to open it again. */
export function sessionOf(w: Workspace, withResults = false): SessionFile {
  const why = refused(w.settings, w.dataset);
  if (why) throw new Error(`MADAME could not open it again. ${why}`);
  return buildSession({
    ds: w.dataset, st: w.settings, tab: w.tab, selected: w.selected, lists: w.lists, palette: w.palette, snapshots: w.branches,
    kept: w.kept, texts: w.texts, figureStyles: w.figureStyles ?? {}, figureColors: w.figureColors ?? {}, scales: w.scales, studies: w.studies, rResults: w.rResults, withResults });
}

/** Saved settings over the defaults of their data. A load that was taken off stays off, although an example may start with one. */
export const settingsOver = ({ absolute: _, ...defaults }: Settings, saved: Partial<Settings>): Settings => ({ ...defaults, ...saved });

export const sessionFileName = (ds: Pick<Dataset, 'name'>, at?: Date) => sessionName(ds.name, at);

const isText = (x: unknown): x is string => typeof x === 'string'; // without the limit of sessionParts.ts, as `filter` gives the index as a second argument

/** Taxon lists { id, name, taxa, source } of a session, a link or the browser's storage; malformed ones are dropped. */
export const cleanLists = (lists: unknown): SharedList[] => (Array.isArray(lists) ? lists : [])
  .filter((l): l is Record<string, unknown> => isObj(l) && isText(l.id) && Array.isArray(l.taxa))
  .map((l) => ({ id: l.id as string, name: isText(l.name) ? l.name : (l.id as string), taxa: (l.taxa as unknown[]).filter(isText), source: isText(l.source) ? l.source : '', ...(isText(l.group) ? { group: l.group } : {}) }));

/** Where the data come from, if every part of it is as expected; anything else counts as the user's own file. */
export function cleanRef(r: unknown): DatasetRef | undefined {
  if (r === undefined) return undefined; // older files are recognised by their source
  if (isObj(r)) {
    if (r.kind === 'example' && (r.example === undefined || isText(r.example))) return r as DatasetRef;
    if (r.kind === 'public' && isText(r.id)) return r as DatasetRef;
    if (r.kind === 'mgnify' && [r.accession, r.studyName, r.tableUrl, r.label].every(isText) && isText(r.mgys) && /^MGYS\d+$/.test(r.mgys)) return r as DatasetRef;
    if (r.kind === 'curated' && isText(r.site) && /^[a-z_]{0,40}$/.test(r.site) && Array.isArray(r.studies) && r.studies.length > 0 && r.studies.length <= 100 && r.studies.every((x) => isText(x) && /^[\w-]{1,60}$/.test(x))) return r as DatasetRef;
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

/** Put the saved figure styles and colours back (figures pick them up when they are drawn). */
export function restoreFigurePrefs(j: Pick<SessionFile, 'figureStyles' | 'figureColors'>) {
  const { figureStyles: s, figureColors: c } = j;
  if (s) changePrefs('madame-figure-style', () => cleanStyles(s));
  if (c) changePrefs('madame-figure-colors', () => cleanColors(c));
  window.dispatchEvent(new Event('madame-figure-style'));
  window.dispatchEvent(new Event('madame-figure-colors'));
}

export { parseSession, readDataset, workspaceOf, type OpenedSession } from './readSession'; // the app imports that file only when something is opened
