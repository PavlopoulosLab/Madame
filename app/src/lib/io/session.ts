// Save the whole analysis as one file and open it again later: the data (as loaded, with every annotation), the
// settings, the selection, taxon lists, palette, and each figure's style and colours. The file stays on the user's
// computer; nothing is uploaded.
import type { Dataset, Settings } from '../core/types';

export interface SessionFile {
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

export function buildSession(p: { ds: Dataset; st: Settings; tab: string; selected: Set<string>; lists: unknown[]; palette: string }): SessionFile {
  // a derived table keeps a link to the one it came from (virome → hosts); that copy is not needed in the file
  const { hostOf: _h, ...dataset } = p.ds;
  return {
    madame: 'session', version: 1, created: new Date().toISOString(), tab: p.tab, dataset: dataset as Dataset, settings: p.st,
    selected: [...p.selected], lists: p.lists, palette: p.palette,
    figureStyles: read('madame-figure-style') ?? undefined, figureColors: read('madame-figure-colors') ?? undefined,
  };
}

export function sessionFileName(ds: Dataset) {
  const base = ds.name.replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').slice(0, 60) || 'analysis';
  return `${base}_${new Date().toISOString().slice(0, 10)}.madame.json`;
}

/** Parse and check a session file (throws a readable error). */
export function parseSession(text: string): SessionFile {
  let j: SessionFile;
  try { j = JSON.parse(text); } catch { throw new Error('This is not a MADAME session file (not JSON).'); }
  if (j?.madame !== 'session') throw new Error('This JSON file is not a MADAME session (saved with “Save session”).');
  if (j.version !== 1) throw new Error(`Session format version ${j.version} is not supported by this MADAME.`);
  const d = j.dataset;
  if (!d || !Array.isArray(d.samples) || !Array.isArray(d.features) || !Array.isArray(d.counts) || d.counts.length !== d.features.length) throw new Error('The session file is damaged: the data table is incomplete.');
  if (!d.counts.every((r) => Array.isArray(r) && r.length === d.samples.length)) throw new Error('The session file is damaged: rows have the wrong number of samples.');
  if (!j.settings || typeof j.settings !== 'object') throw new Error('The session file is damaged: settings are missing.');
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
