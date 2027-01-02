// Figures added to the ZIP from any view (vector SVG with colours inlined). Each analysis of this tab has its own, until the analysis
// is closed or the page is reloaded. They are unsaved work (app/workspace) until an analysis ZIP with them was downloaded.
import type { Settings } from '../core/types';

export interface ReportItem { id: string; name: string; title: string; caption: string; svg: string; view: string; added: string; methods?: string; settings?: Settings; /** the data were changed after it was added */ dataChanged?: true }

// Keep potentially sensitive figure contents in memory only, and no longer than their dataset.
const aside = new WeakMap<object, ReportItem[]>();
const zipped = new Set<string>();
const late = new Map<string, string>(); // methods texts that came when the figures of other data were in place
let items: ReportItem[] = [], of: object | null = null;
const listeners = new Set<() => void>();
const save = () => listeners.forEach(l => l());

export const reportStore = {
  get: () => items,
  add(it: Omit<ReportItem, 'id' | 'added'>) { const id = Math.random().toString(36).slice(2, 10); items = [...items, { ...it, id, added: new Date().toISOString() }]; save(); return id; },
  /** the methods text comes a moment later; nothing happens if the figure is gone by then */
  describe(id: string, methods: string) { if (!items.some((i) => i.id === id)) { late.set(id, methods); return; } items = items.map((i) => (i.id === id ? { ...i, methods } : i)); save(); },
  remove(id: string) { items = items.filter((i) => i.id !== id); save(); },
  move(id: string, d: -1 | 1) { const i = items.findIndex((x) => x.id === id); const j = i + d; if (i < 0 || j < 0 || j >= items.length) return; const c = [...items]; [c[i], c[j]] = [c[j], c[i]]; items = c; save(); },
  /** puts the figures of these data in place; those of the others wait until their data are open again */
  open(data: object) {
    if (data === of) return;
    if (of) aside.set(of, items);
    of = data;
    items = (aside.get(data) ?? []).map((i) => { const methods = late.get(i.id); late.delete(i.id); return methods === undefined ? i : { ...i, methods }; });
    save();
  },
  /** the open data were changed: the figures stay, and say that they show the data from before */
  changed(data: object) { of = data; items = items.map((i) => ({ ...i, dataChanged: true })); save(); },
  /** ids of the figures of these data that are in no downloaded ZIP */
  waiting: (data: object) => (data === of ? items : aside.get(data) ?? []).flatMap((i) => (zipped.has(i.id) ? [] : i.id)),
  inZip(figures: ReportItem[]) { figures.forEach((i) => zipped.add(i.id)); save(); },
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
};
