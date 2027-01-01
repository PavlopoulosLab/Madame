// Changes made by hand to the open data: one entry per cell, with the value before, so that every change can be listed, undone and
// reported. Nothing here changes its inputs.
import { MEASURES, measureOf, RANKS, type Dataset } from './types';

export type Edit =
  | { kind: 'value'; row: string; column: string; from: number; to: number; /** the value before the batch correction that was in use, when it is not `from` */ uncorrected?: number }
  | { kind: 'metadata' | 'taxonomy'; row: string; column: string; from: string; to: string }
  /** a new metadata field, empty in every sample */ | { kind: 'field'; column: string };
export type CellEdit = Exclude<Edit, { kind: 'field' }>;

/** The value as typed, or what is wrong with it. */
export function readValue(ds: Dataset, text: string): { value: number } | { error: string } {
  const t = text.trim(), v = Number(t);
  if (!/^\d*\.?\d+(e[-+]?\d+)?$/i.test(t) || !Number.isFinite(v)) return { error: t ? `“${t.slice(0, 20)}” is not a number of 0 or more. Use a point for decimals.` : 'A value cannot be empty. Use 0 when nothing was found.' };
  if (measureOf(ds) === 'counts' && !Number.isInteger(v) && ds.counts.every((r) => r.every(Number.isInteger))) return { error: `These are ${MEASURES.counts.plural}, so a value must be a whole number.` };
  return { value: v };
}
export const readText = (text: string) => text.replace(/[\t\r\n]+/g, ' ').trim();

export function fieldError(ds: Dataset, edits: Edit[], name: string): string {
  const n = readText(name);
  if (!n) return 'Give the new field a name.';
  if (n.length > 63 || n in {}) return 'Choose another name of up to 63 characters.';
  return ds.metaFields.includes(n) || edits.some((e) => e.kind === 'field' && e.column === n) ? 'This name is already used. Choose another one.' : '';
}

const owns = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const same = (a: Edit, b: Edit) => a.kind === b.kind && a.column === b.column && a.kind !== 'field' && b.kind !== 'field' && a.row === b.row;
/** Adds a change; a second change of a cell replaces the first, and going back to the old value removes it. */
export function withEdit(edits: Edit[], e: CellEdit): Edit[] {
  const old = edits.find((x) => same(x, e)) as CellEdit | undefined, from = old ? old.from : e.from, rest = edits.filter((x) => x !== old);
  return from === e.to ? rest : [...rest, { ...e, from } as Edit];
}

/** The dataset with the changes made; only the rows that change are copied. */
export function applyEdits(ds: Dataset, edits: Edit[]): Dataset {
  const d: Dataset = { ...ds, counts: [...ds.counts], metadata: { ...ds.metadata }, taxonomy: { ...ds.taxonomy }, metaFields: [...ds.metaFields] };
  const features = new Map(ds.features.map((f, i) => [f, i])), samples = new Map(ds.samples.map((s, j) => [s, j])), copied = new Set<number>();
  // a sample may be called like a part of every object, for example "constructor"
  const put = <T,>(o: Record<string, T>, k: string, v: T) => { Object.defineProperty(o, k, { value: v, enumerable: true, configurable: true, writable: true }); };
  for (const e of edits) {
    if (e.kind === 'field') { if (!d.metaFields.includes(e.column)) d.metaFields.push(e.column); } else if (e.kind === 'value') {
      const i = features.get(e.row)!, j = samples.get(e.column)!;
      if (!copied.has(i)) { d.counts[i] = [...d.counts[i]]; copied.add(i); }
      d.counts[i][j] = e.to;
    } else if (e.kind === 'metadata') put(d.metadata, e.row, { ...(owns(d.metadata, e.row) ? d.metadata[e.row] : {}), [e.column]: e.to });
    else { const k = RANKS.indexOf(e.column as (typeof RANKS)[number]), old = owns(d.taxonomy, e.row) ? d.taxonomy[e.row] : []; put(d.taxonomy, e.row, RANKS.map((_, r) => (r === k ? e.to : old[r] ?? ''))); }
  }
  return d;
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
/** "3 abundance values and 1 metadata entry" */
export function describeEdits(edits: Edit[]): string {
  const n = (k: Edit['kind']) => edits.filter((e) => e.kind === k).length;
  const parts = [n('value') && plural(n('value'), 'abundance value', 'abundance values'), n('metadata') && plural(n('metadata'), 'metadata entry', 'metadata entries'), n('taxonomy') && plural(n('taxonomy'), 'taxon name', 'taxon names'), n('field') && plural(n('field'), 'new metadata field', 'new metadata fields')].filter(Boolean) as string[];
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] ?? '';
}
export const EDIT_HEAD = ['table', 'row', 'column', 'before', 'after'];
export const editRows = (edits: Edit[]): (string | number)[][] => edits.map((e) => (e.kind === 'field' ? ['metadata', '(all samples)', e.column, '(no such field)', '(new field)'] : [e.kind === 'value' ? 'abundance' : e.kind, e.row, e.column, e.from, e.to]));

const NOTE = 'Edited by hand in MADAME:';
const withNote = (notes: string[], all: Edit[]) => [...notes.filter((n) => !n.startsWith(NOTE)), ...(all.length ? [`${NOTE} ${describeEdits(all)}.`] : [])];

/** The same changes in the table that a batch correction can be undone to. Each change remembers the value that this table had before. */
function editUncorrected(ds: Dataset, edits: Edit[], all: Edit[]): { original: number[][]; all: Edit[] } {
  const key = (e: Edit) => (e.kind === 'value' ? JSON.stringify([e.row, e.column]) : ''), cells = (list: Edit[]) => new Map(list.flatMap((e) => (e.kind === 'value' ? [[key(e), e] as const] : [])));
  const features = new Map(ds.features.map((f, i) => [f, i])), samples = new Map(ds.samples.map((s, j) => [s, j]));
  const original = [...ds.batchCorrection!.original], old = cells(ds.edits ?? []), now = cells(all), before = new Map<string, number>();
  for (const [k, e] of cells(edits)) {
    const i = features.get(e.row)!, j = samples.get(e.column)!, was = old.get(k), value = was ? was.uncorrected ?? was.from : original[i][j];
    before.set(k, value);
    original[i] = [...original[i]];
    original[i][j] = now.get(k)?.to ?? value;
  }
  return { original, all: all.map((e) => (e.kind === 'value' && before.has(key(e)) && before.get(key(e)) !== e.from ? { ...e, uncorrected: before.get(key(e)) } : e)) };
}

/** The changed data, which say so in their notes and keep the whole list. Edits made at different times add up. */
export function saveEdits(ds: Dataset, edits: Edit[]): Dataset {
  const list = edits.reduce<Edit[]>((l, e) => (e.kind === 'field' ? [...l, e] : withEdit(l, e)), ds.edits ?? []);
  const { original, all } = ds.batchCorrection ? editUncorrected(ds, edits, list) : { original: undefined, all: list };
  return { ...applyEdits(ds, edits), ...(original ? { batchCorrection: { ...ds.batchCorrection!, original } } : {}), edited: true, edits: all, notes: withNote(ds.notes, all) };
}
/** The data without the batch correction. Changes by hand stay, and their list gives the uncorrected value as the one before. */
export function undoBatch(ds: Dataset): Dataset {
  const { batchCorrection, edits, ...rest } = ds;
  if (!batchCorrection) return ds;
  const own = edits?.map((e): Edit => (e.kind === 'value' ? { kind: e.kind, row: e.row, column: e.column, from: e.uncorrected ?? e.from, to: e.to } : e)).filter((e) => e.kind === 'field' || e.from !== e.to);
  return { ...rest, counts: batchCorrection.original, ...(own ? { edits: own } : {}), notes: withNote(ds.notes.filter((n) => !n.startsWith('Batch correction')), own ?? []) };
}
/** The data as they were before all changes by hand. New fields stay, because settings may use them. */
export const undoEdits = (ds: Dataset): Edit[] => (ds.edits ?? []).flatMap((e): Edit[] => (e.kind === 'field' ? [] : [{ ...e, from: e.to, to: e.from } as Edit]));
