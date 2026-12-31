// Figures added to the ZIP from any view (vector SVG with colours inlined). Kept until other data are loaded or the page
// is reloaded.
import type { Settings } from '../core/types';

export interface ReportItem { id: string; name: string; title: string; caption: string; svg: string; view: string; added: string; methods?: string; settings?: Settings }

// Keep potentially sensitive figure contents in memory for the current dataset.
let items: ReportItem[] = [];
const listeners = new Set<() => void>();
const save = () => listeners.forEach(l => l());

export const reportStore = {
  get: () => items,
  add(it: Omit<ReportItem, 'id' | 'added'>) { const id = Math.random().toString(36).slice(2, 10); items = [...items, { ...it, id, added: new Date().toISOString() }]; save(); return id; },
  /** the methods text comes a moment later; nothing happens if the figure is gone by then */
  describe(id: string, methods: string) { items = items.map((i) => (i.id === id ? { ...i, methods } : i)); save(); },
  remove(id: string) { items = items.filter((i) => i.id !== id); save(); },
  move(id: string, d: -1 | 1) { const i = items.findIndex((x) => x.id === id); const j = i + d; if (i < 0 || j < 0 || j >= items.length) return; const c = [...items]; [c[i], c[j]] = [c[j], c[i]]; items = c; save(); },
  clear() { items = []; save(); },
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
};
