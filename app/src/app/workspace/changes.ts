// What is not in a file yet. The open workspace is compared with a baseline: parts by reference first, then by value, and the
// table of the data only ever by reference. So it is cheap enough to ask after every change, whatever the size of the data.
import { datasetRef } from '../../lib/io/share';
import type { Dataset } from '../../lib/core/types';
import type { Change, Workspace } from './types';

/** The state that counts as "nothing to lose": as it was opened, or as it was written to a file. */
export interface Baseline {
  workspace: Workspace;
  /** in words, when the data themselves are in no file yet although nothing was changed: own files, studies from a repository */
  fresh: string | null;
  /** how many of the calculations that the user ran had ended by then */
  ran: number;
}

/** Data that count as work as soon as they are open. Guided examples and featured studies open again with one click. */
export function freshWork(ds: Dataset): string | null {
  const { kind } = datasetRef(ds);
  if (ds.edited) return 'data that were changed in MADAME';
  if (kind === 'example' || kind === 'public') return null;
  const from = ds.provenance?.repository ?? { mgnify: 'MGnify', curated: 'curatedMetagenomicData', upload: '' }[kind];
  return from ? `data from ${from}` : 'data from your files';
}
export const baselineOf = (workspace: Workspace, fresh = freshWork(workspace.dataset), ran = 0): Baseline => ({ workspace, fresh, ran });

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
/** Same value. A missing field is the same as an undefined one. Gives up on something huge, which then counts as different. */
export function same(a: unknown, b: unknown, budget = { left: 200_000 }, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (!isObject(a) || !isObject(b) || --budget.left < 0 || depth > 60) return false;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i], budget, depth + 1));
  if (a instanceof Set || b instanceof Set) return a instanceof Set && b instanceof Set && a.size === b.size && [...a].every((x) => b.has(x));
  if (a instanceof Map || b instanceof Map) return a instanceof Map && b instanceof Map && a.size === b.size && [...a].every(([k, x]) => b.has(k) && same(x, b.get(k), budget, depth + 1));
  return Object.keys({ ...a, ...b }).every((k) => same(a[k], b[k], budget, depth + 1));
}
/** names of the entries that differ between two records; null and undefined are empty records */
const differing = (a: unknown, b: unknown) => {
  const x = isObject(a) ? a : {}, y = isObject(b) ? b : {};
  return x === y ? [] : Object.keys({ ...x, ...y }).filter((k) => !same(x[k], y[k]));
};
const sameNames = (a: readonly string[], b: readonly string[]) => { if (a === b) return true; const x = new Set(a), y = new Set(b); return x.size === y.size && [...x].every((t) => y.has(t)); };
/** how many entries of `now` are new or changed, and whether any is gone */
const against = <T,>(now: readonly T[], old: readonly T[]) => {
  if (now === old) return { more: 0, gone: false };
  const more = now.filter((x) => !old.includes(x) && !old.some((y) => same(x, y))).length;
  return { more, gone: now.length - more < old.length };
};
const n = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString('en')} ${count === 1 ? one : many}`;

/** Choices that only change how a page is looked at: open parts, sort orders, searches. They are kept, but they are not work. */
export const isView = (name: string) => /^view | (sort|order|view|search)$/.test(name);

// parts of the data in the words of the pages that change them; what is not listed is an annotation
const PARTS: Partial<Record<keyof Dataset, string>> = {
  counts: 'table', samples: 'table', features: 'table', isRelative: 'kind of values', measure: 'kind of values', name: 'name', metadata: 'metadata', metaFields: 'metadata',
  taxonomy: 'taxonomy', rankNames: 'taxonomy', newick: 'tree', omics: 'second table', edits: 'edited values', batchCorrection: 'batch correction', copyNumbers: 'copy numbers', copyNumberTable: 'copy numbers',
};
// they follow from the other parts
const FOLLOWS = new Set<string>(['edited', 'notes', 'source', 'ref', 'provenance', 'hostOf']);
function dataChanges(now: Dataset, old: Dataset): string[] {
  if (now === old) return [];
  const keys = (Object.keys({ ...now, ...old }) as (keyof Dataset)[]).filter((k) => !FOLLOWS.has(k) && !Object.is(now[k], old[k]));
  return [...new Set(keys.map((k) => PARTS[k] ?? 'annotations'))];
}

/** What would be lost with the open workspace, compared with the baseline. `ran`: names of the calculations that the user ran, '' for one whose result is not kept any more. */
export function changesOf(now: Workspace, base: Baseline, ran: readonly string[] = []): Change[] {
  const old = base.workspace, out: Change[] = [], say = (part: Change['part'], text: string) => { out.push({ part, text }); };
  if (base.fresh) say('dataset', base.fresh);
  const data = dataChanges(now.dataset, old.dataset);
  if (data.length) say('dataset', `changes to the data (${data.join(', ')})`);
  const settings = differing(now.settings, old.settings).length;
  if (settings) say('settings', n(settings, 'setting'));
  const branches = against(now.branches, old.branches);
  if (branches.more) say('branches', n(branches.more, 'branch', 'branches')); else if (branches.gone) say('branches', 'removed branches');
  if (!sameNames(now.selected, old.selected)) say('selected', now.selected.length ? n(now.selected.length, 'selected taxon', 'selected taxa') : 'the cleared selection');
  const lists = against(now.lists, old.lists);
  if (lists.more) say('lists', n(lists.more, 'taxon list')); else if (lists.gone) say('lists', 'removed taxon lists');
  const kept = differing(now.kept, old.kept).filter((k) => !isView(k)).length;
  if (kept) say('kept', n(kept, 'choice on a page', 'choices on pages'));
  if (now.palette !== old.palette) say('palette', 'the colour palette');
  if (now.scales && old.scales && !same(now.scales, old.scales)) say('scales', 'the colours of the heatmaps');
  const styles = differing(now.figureStyles, old.figureStyles).length, colours = differing(now.figureColors, old.figureColors).length;
  if (styles) say('figureStyles', `styles of ${n(styles, 'figure')}`);
  if (colours) say('figureColors', `colours of ${n(colours, 'figure')}`);
  // a draft that is still the text MADAME wrote is no work
  const draft = (w: Workspace) => (w.texts.draft && w.texts.draft.text !== w.texts.draft.source ? w.texts.draft.text : undefined);
  if (draft(now) !== draft(old)) say('texts', 'edited report text');
  const a = now.texts.checklist ?? {}, b = old.texts.checklist ?? {}, notes = differing(a, b).filter((k) => a[k] || b[k]).length;
  if (notes) say('texts', n(notes, 'note in the reporting checklist', 'notes in the reporting checklist'));
  // studies hold tables of their own: never by value
  const added = now.studies === old.studies ? 0 : now.studies.filter((s) => !old.studies.some((o) => o === s || (o.ds === s.ds && o.name === s.name && o.field === s.field && o.a === s.a && o.b === s.b))).length;
  if (added) say('studies', n(added, 'study of the meta-analysis', 'studies of the meta-analysis'));
  else if (now.studies.length < old.studies.length) say('studies', 'removed studies of the meta-analysis');
  if (now.rResults && now.rResults.res !== old.rResults?.res) say('rResults', 'results of R packages');
  const figures = now.figures?.filter((id) => !old.figures?.includes(id)).length;
  if (figures) say('figures', `${n(figures, 'figure')} collected for the ZIP`);
  const fresh = ran.slice(base.ran).filter(Boolean), names = [...new Set(fresh)];
  if (fresh.length) say('results', `${n(fresh.length, 'finished calculation')} (${names.slice(0, 3).join(', ')}${names.length > 3 ? ' and others' : ''})`);
  return out;
}

/** Cells that workspaces hold in memory together; a table that they share counts once. */
export function cellsOf(...all: Workspace[]): number {
  const seen = new Set<unknown>();
  let cells = 0;
  const table = (rows: readonly (readonly number[])[] | undefined, columns: number) => { if (rows && !seen.has(rows)) { seen.add(rows); cells += rows.length * columns; } };
  const data = (d: Dataset | undefined) => {
    if (!d || seen.has(d)) return;
    seen.add(d);
    table(d.counts, d.samples.length); table(d.batchCorrection?.original, d.samples.length);
    d.omics?.forEach((l) => table(l.values, l.samples.length));
    data(d.hostOf);
  };
  for (const w of all) { data(w.dataset); w.studies.forEach((s) => data(s.ds)); }
  return cells;
}
