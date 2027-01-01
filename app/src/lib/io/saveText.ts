// Puts a text in a file of the user's choice, and says only what the browser confirms.
import { download } from './export';

/** 'saved': written and closed. 'started': handed to the browser as a download, which does not tell whether it ended. */
export type Saved = 'saved' | 'started' | 'cancelled';
interface Writable { write: (data: string | Blob) => Promise<void>; close: () => Promise<void>; abort?: () => Promise<void> }
interface Handle { createWritable: () => Promise<Writable>; getFile?: () => Promise<{ size: number }>; remove?: () => Promise<void> }
type Picker = (o: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<Handle>;

const nameOf = (e: unknown) => (e instanceof Error || (typeof DOMException !== 'undefined' && e instanceof DOMException) ? e.name : '');
const unsaved = (e: unknown, step: 'make' | 'write') => new Error(
  nameOf(e) === 'RangeError' ? 'The analysis is too large to be written as one file.'
  : nameOf(e) === 'NotAllowedError' ? 'The browser was not allowed to write to this file.'
  : nameOf(e) === 'QuotaExceededError' ? 'There is not enough space on the disk.'
  : `${step === 'make' ? 'The file could not be prepared' : 'The file could not be written'}${(e as Error)?.message ? `: ${(e as Error).message}` : '.'}`);

/**
 * Saves the text that `makeText` gives. Call it in the click itself: the browser opens its window for files only then, so the window comes
 * first and the text after it. Throws a readable error when nothing was saved.
 */
export async function saveText(name: string, makeText: () => string | Blob | Promise<string | Blob>, type = 'application/json'): Promise<Saved> {
  const pick = (globalThis as { showSaveFilePicker?: Picker }).showSaveFilePicker;
  let file: Handle | null = null;
  if (typeof pick === 'function') {
    try {
      file = await pick.call(globalThis, { suggestedName: name, types: [{ description: 'MADAME session', accept: { [type]: ['.json'] } }] });
    } catch (e) {
      if (nameOf(e) === 'AbortError') return 'cancelled';
      if (nameOf(e) !== 'SecurityError') throw unsaved(e, 'write'); // SecurityError: no window for files here (a frame, or the click is too long ago)
    }
  }
  let text: string | Blob;
  try { text = await makeText(); } catch (e) { await discard(file); throw unsaved(e, 'make'); }
  if (!file) { download(name, text, type); return 'started'; }
  let out: Writable | undefined;
  try {
    out = await file.createWritable();
    await out.write(text);
    await out.close();
  } catch (e) {
    await out?.abort?.().catch(() => {});
    await discard(file);
    throw unsaved(e, 'write');
  }
  return 'saved';
}

/** The window for files has already made an empty file; it must not stay there looking like a session. A file with content stays. */
async function discard(file: Handle | null) {
  try { if (file?.remove && (await file.getFile?.())?.size === 0) await file.remove(); } catch { /* it stays, empty */ }
}

const two = (n: number) => String(n).padStart(2, '0');
/** MADAME_<name>_<YYYY-MM-DD>_<HHMM>.madame.json in local time. Letters of any alphabet are kept; everything else becomes one underscore. */
export function sessionName(name: string, at = new Date()): string {
  const words = name.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '_').replace(/_+/g, '_');
  // 40 characters: a file name may have 255 bytes, and a letter up to four
  const base = [...words].slice(0, 40).join('').replace(/^[_-]+|[_-]+$/g, '') || 'analysis';
  return `MADAME_${base}_${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}_${two(at.getHours())}${two(at.getMinutes())}.madame.json`;
}
