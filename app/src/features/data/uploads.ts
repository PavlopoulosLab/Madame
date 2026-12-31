// Files chosen under "Your files" that are not loaded yet. They live outside React, so they are still there after a look
// at another page, and a large parsed table does not re-render the whole app.
import { useSyncExternalStore } from 'react';
import type { Dataset } from '../../lib/core/types';
import { mergeAnnotations } from '../../lib/core/virome';
import { announce } from '../../lib/announce';
import type { Issue } from '../../lib/core/validate';
import type { Slot } from './FormatPreview';
import { unpackCounts, type Packed } from './packCounts';
import type { Orientation, ReadResult } from './readUpload';

export interface ChosenFile extends ReadResult {
  file: File;
  /** where the samples of an abundance table were looked for */
  orientation: Orientation;
  /** files that were chosen together have the same number */
  batch: number;
}
export interface Uploads {
  /** the data that were open when the files were chosen; loading other data in the meantime drops the files */
  base: Dataset | null;
  files: Partial<Record<Slot, ChosenFile>>;
  /** names of files being read now */
  reading: Partial<Record<Slot, string>>;
}

const EMPTY: Uploads = { base: null, files: {}, reading: {} };
let state = EMPTY;
const listeners = new Set<() => void>();
const update = (change: (s: Uploads) => Uploads) => { state = change(state); listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

// a read whose turn has passed (another file chosen, removed, loaded) is dropped when it finishes
const turn: Record<Slot, number> = { table: 0, meta: 0, taxonomy: 0, tree: 0, viral: 0 };
// names of the files that are being read now; several viral tables are read at the same time
const waiting: Record<Slot, string[]> = { table: [], meta: [], taxonomy: [], tree: [], viral: [] };
const batch: Record<Slot, number> = { table: 0, meta: 0, taxonomy: 0, tree: 0, viral: 0 };
const without = <T,>(o: Partial<Record<Slot, T>>, slot: Slot) => { const n = { ...o }; delete n[slot]; return n; };

function readInWorker(slot: Slot, file: File, orientation: Orientation): Promise<ReadResult> {
  return new Promise((resolve) => {
    const w = new Worker(new URL('./read.worker.ts', import.meta.url), { type: 'module', name: 'madame-read' });
    const done = (r: ReadResult) => { w.terminate(); resolve(r); };
    w.onmessage = (e: MessageEvent<Packed>) => done(unpackCounts(e.data));
    w.onerror = (e) => done({ read: null, label: file.name, issues: [{ severity: 'error', file: file.name, text: `Could not read this file: ${e.message || 'the browser ran out of memory'}` }] });
    w.postMessage({ slot, file, orientation });
  });
}

// a file that cannot be used does not stop the correct ones beside it
const leftOut = (f: ChosenFile): Issue[] => f.issues.map((i) => ({ ...i, severity: 'warning', text: `${f.file.name} was left out. ${i.text}` }));

/** Adds one more viral annotation table to those already read; other slots hold one file. */
function merged(old: ChosenFile | undefined, next: ChosenFile): ChosenFile {
  // a wrong file that was chosen alone makes room for the right one
  if (old && !old.read && old.batch === next.batch) return next.read ? { ...next, issues: [...leftOut(old), ...next.issues] } : { ...next, label: `${old.label} + ${next.label}`, issues: [...old.issues, ...next.issues] };
  if (old?.read?.slot !== 'viral') return next;
  if (next.read?.slot !== 'viral') return { ...old, batch: next.batch, issues: [...old.issues, ...leftOut(next)] };
  return { ...next, label: `${old.label} + ${next.label}`, issues: [...old.issues, ...next.issues], read: { slot: 'viral', records: mergeAnnotations(old.read.records, next.read.records) } };
}

export async function chooseFile(slot: Slot, file: File, base: Dataset, orientation: Orientation = 'auto') {
  if (slot !== 'viral') { turn[slot]++; waiting[slot] = []; } // viral tables add up, so earlier ones still count
  const mine = turn[slot];
  if (!waiting[slot].length) batch[slot]++;
  waiting[slot].push(file.name);
  const own = batch[slot];
  update((old) => {
    const s = old.base === base ? old : EMPTY; // files chosen before other data were opened
    return { base, files: s.files, reading: { ...s.reading, [slot]: file.name } };
  });
  const result = await readInWorker(slot, file, orientation);
  if (turn[slot] !== mine) return;
  waiting[slot].splice(waiting[slot].indexOf(file.name), 1);
  if (state.base !== base) return; // other data were opened while it was read
  const left = waiting[slot][0], chosen: ChosenFile = { ...result, file, orientation, batch: own };
  update((s) => ({
    ...s, files: { ...s.files, [slot]: slot === 'viral' ? merged(s.files[slot], chosen) : chosen },
    reading: left === undefined ? without(s.reading, slot) : { ...s.reading, [slot]: left },
  }));
  const problem = result.issues.find((i) => i.severity === 'error');
  announce(problem ? `${file.name}: ${problem.text}` : `${file.name} was read`);
}

export function removeFile(slot: Slot) {
  turn[slot]++;
  waiting[slot] = [];
  update((s) => ({ ...s, files: without(s.files, slot), reading: without(s.reading, slot) }));
}

export function clearUploads() {
  for (const slot of Object.keys(turn) as Slot[]) { turn[slot]++; waiting[slot] = []; }
  if (state !== EMPTY) update(() => EMPTY);
}

/** The waiting files, or none when they were chosen before other data were opened. */
export function useUploads(current: Dataset): Uploads {
  const s = useSyncExternalStore(subscribe, () => state);
  return s.base && s.base !== current ? EMPTY : s;
}

/** Names of the files that are chosen but not loaded yet, for a reminder on other pages. */
export function useWaitingFiles(current: Dataset): string[] {
  const { files } = useUploads(current);
  return (Object.keys(turn) as Slot[]).flatMap((slot) => files[slot]?.file.name ?? []);
}
