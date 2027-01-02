// Keeps a local copy of the open workspace up to date, while the user has that switched on. While it is off, this file touches
// no storage at all.
//
// Which copy: every page load has an id of its own, so two tabs, also a duplicated one, never write the same copy. Another analysis
// in the same tab has another copy (`moved`): written over, the copy of the one before would be gone although nobody was asked.
// The copies of all analyses that are open in this tab stay marked as in use (`only`), so no other tab goes on with one of them.
// After a reload the copy from before stays as it is until the user opens it; then `adopt` lets this tab go on with it.
// The browser's sessionStorage only remembers which copy was the one of this tab.
import { expire, holdLocal, LocalError, localSetting, localSupport, newLocalId, onLocalNews, put, type LocalNews } from '../../lib/io/localAnalyses';
import type { Dataset } from '../../lib/core/types';
import { same } from './changes';
import type { SaveState, Workspace } from './types';

const TAB = 'madame-local-tab';
/** milliseconds: after the last change; while changes go on, and between two copies; from a failure to the next try */
const TIMES = { rest: 2000, most: 15_000, retry: 60_000 };

export interface AutosaveStatus {
  /** 'off': not switched on. 'unsaved': on, and the newest state is not in a copy (yet). */
  state: 'off' | Extract<SaveState, 'unsaved' | 'saving' | 'local' | 'failed' | 'unavailable'>;
  /** for 'local': when */
  saved?: number;
  /** for 'failed' and 'unavailable': why, in words for the user */
  problem?: string;
  /** the workspace that was written, or could not be: for `markSaved` of the workspace store */
  workspace?: Workspace;
}

/** the same work: data by reference only, so this is cheap whatever their size */
const sameWork = (a: Workspace, b: Workspace) => a === b || (a.dataset === b.dataset && a.rResults === b.rResults
  && a.studies.length === b.studies.length && a.studies.every((s, i) => { const o = b.studies[i], { ds, ...x } = s, { ds: d, ...y } = o; return s === o || (ds === d && same(x, y)); })
  && (Object.keys({ ...a, ...b }) as (keyof Workspace)[]).every((k) => k === 'dataset' || k === 'rResults' || k === 'studies' || same(a[k], b[k])));

/** `start` returns `stop`. `get` gives null when nothing is worth a copy, for example an example that nobody changed.
 *  `subscribe` has to call its listener after every change of the workspace; `touch` does the same by hand. */
export function createAutosave(times = TIMES) {
  let get: (() => Workspace | null) | null = null, ends: (() => void)[] = [];
  let on = false, id = '', release: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let first = 0, last = 0; // of the changes that are not written yet; 0: none
  let tried = -Infinity, failed = false;
  let job: { stop: AbortController; workspace: Workspace; atOnce: boolean; over: Promise<void> } | null = null;
  let done: Workspace | null = null, at = 0, removed = false; // what the copy holds, since when, and whether the user deleted it
  const copies = new WeakMap<Dataset, string>(); // of the analyses that were open here before
  const aside = new Set<string>(), locks = new Map<string, () => void>(); // those copies and their marks, while the analyses are still in the list of this tab
  const parting = new Map<string, AbortController>(); // the last writing of a copy whose analysis was set aside
  let left: Dataset | null = null; // the data that are leaving: `get` still gives them until the page is drawn again
  let status: AutosaveStatus = { state: 'off' };
  const listeners = new Set<() => void>();
  const say = (next: AutosaveStatus) => { status = next; for (const f of [...listeners]) f(); };

  function plan() {
    clearTimeout(timer);
    if (!on || job || !last) return;
    const due = Math.max(Math.min(last + times.rest, first + times.most), tried + (failed ? times.retry : times.most));
    timer = setTimeout(() => void save(), Math.max(0, due - Date.now()));
  }
  function touch() {
    if (!on) return;
    last = Date.now(); first ||= last;
    changed();
    plan();
  }
  function changed() { if (status.state !== 'local') return; const w = get?.(); if (!w || !done || !sameWork(w, done)) say({ state: 'unsaved' }); }

  /** `atOnce`: the page may be closing. Then a copy that is being prepared piece by piece is given up for one that is written now. */
  function save(atOnce = false): Promise<void> {
    if (!on || !get || (job && !atOnce)) return job?.over ?? Promise.resolve();
    const w = get();
    if (job?.atOnce && w && sameWork(w, job.workspace)) return job.over; // hidden and then closed: the same twice
    clearTimeout(timer);
    first = last = 0;
    job?.stop.abort();
    job = null;
    // written once more after `moved`, before the page was drawn again: that was still the copy of the one that left
    if (w && left && w.dataset !== left) { if (id && id === copies.get(left)) { park(id); done = null; } left = null; }
    if (!w) { if (status.state !== 'unavailable') say({ state: 'unsaved' }); return Promise.resolve(); }
    if (done && sameWork(w, done)) { if (status.state !== 'local' && !removed) say({ state: 'local', saved: at, workspace: w }); return Promise.resolve(); }
    tried = Date.now();
    if (!id) {
      id = copies.get(w.dataset) ?? newLocalId(); remember();
      parting.get(id)?.abort(); // this writing has the newer state
      aside.delete(id);
      release = locks.get(id) ?? null;
      if (!locks.delete(id)) void own(id);
    }
    const mine = job = { stop: new AbortController(), workspace: w, atOnce, over: Promise.resolve() };
    return mine.over = write(mine);
  }
  async function write(mine: NonNullable<typeof job>) {
    const { workspace, atOnce, stop } = mine;
    try {
      const copy = put(id, workspace, { atOnce, signal: stop.signal }); // before anything else, for a page that is closing
      say({ state: 'saving', workspace });
      const entry = await copy;
      if (job !== mine) return;
      done = workspace; at = entry.saved; failed = removed = false;
      say({ state: 'local', saved: at, workspace });
      if (last) changed();
    } catch (e) {
      if (job !== mine) return;
      const p = e instanceof LocalError ? e : null;
      if (p?.kind === 'off') return setting();
      failed = true; // the next change tries again
      say({ state: p?.kind === 'unavailable' || p?.kind === 'newer' ? 'unavailable' : 'failed', problem: p?.message ?? String((e as Error)?.message ?? e), workspace });
    } finally { if (job === mine) { job = null; plan(); } }
  }

  const remember = () => { try { sessionStorage.setItem(TAB, id); } catch { /* only the place in the list is lost */ } };
  async function own(which: string) {
    const free = await holdLocal(which);
    if (id === which && on) { release?.(); release = free; } else if (free && on && aside.has(which)) locks.set(which, free); else free?.();
  }
  /** The copy of this tab stays marked as in use, but is not the one that is written. */
  function park(copy: string) { aside.add(copy); if (release) locks.set(copy, release); release = null; id = ''; }
  /** the newest state of an analysis that is set aside, for its copy */
  function part(w: Workspace) {
    const copy = copies.get(w.dataset) ?? newLocalId(), stop = new AbortController();
    copies.set(w.dataset, copy); parting.set(copy, stop);
    aside.add(copy);
    if (!locks.has(copy)) void own(copy);
    void put(copy, w, { signal: stop.signal }).catch(() => { /* the copy from before is still there */ }).finally(() => { if (parting.get(copy) === stop) parting.delete(copy); });
  }

  // Safari gives up what is asked for in pagehide; in beforeunload, where it comes at all, there is still a moment
  const hidden = () => { if (document.visibilityState === 'hidden') void save(true); }, leaving = () => void save(true);
  function begin() {
    on = true;
    if (id) void own(id);
    if (typeof document !== 'undefined') { document.addEventListener('visibilitychange', hidden); window.addEventListener('pagehide', leaving); window.addEventListener('beforeunload', leaving); }
    say({ state: 'unsaved' });
    void expire().catch(() => { /* the save says it */ });
    void localSupport().then((s) => { if (on && !s.ok && status.state === 'unsaved') say({ state: 'unavailable', problem: s.text }); });
    touch();
  }
  /** `goOn`: the page stops, not the user's wish, so the tab keeps its copy */
  function end(goOn = false) {
    on = false;
    clearTimeout(timer);
    if (typeof document !== 'undefined') { document.removeEventListener('visibilitychange', hidden); window.removeEventListener('pagehide', leaving); window.removeEventListener('beforeunload', leaving); }
    job?.stop.abort();
    job = done = null; first = last = 0; tried = -Infinity; failed = removed = false;
    release?.(); release = null;
    locks.forEach((free) => free()); locks.clear(); aside.clear();
    if (!goOn) { id = ''; try { sessionStorage.removeItem(TAB); } catch { /* storage is switched off */ } }
    say({ state: 'off' });
  }
  function setting() { const now = localSetting().on; if (now === on) return; if (now) begin(); else end(); }
  function news(n: LocalNews) {
    if (n.what === 'setting') return setting();
    if (n.what !== 'removed' || !on) return;
    if (failed) { tried = -Infinity; touch(); } // there may be room now
    // a deleted copy does not come back by itself: it is written again after the next change (`done` stays)
    if (id && (n.ids === 'all' || n.ids.includes(id)) && done) { removed = true; if (status.state === 'local') say({ state: 'unsaved' }); }
  }

  function stop() {
    if (!get) return;
    get = null;
    for (const f of ends.splice(0)) f();
    if (on) end(true);
  }
  return {
    start(getWorkspace: () => Workspace | null, subscribe: (changed: () => void) => () => void): () => void {
      stop();
      get = getWorkspace;
      ends = [subscribe(touch), onLocalNews(news)];
      setting();
      return stop;
    },
    stop, touch,
    /** App calls it just before another workspace takes the place of the open one. The copy of the one that leaves gets its newest state
     *  and then stays as it is; the one that comes gets a copy of its own, and the same one again when it comes back. */
    moved(to: Workspace) {
      const w = on && get ? get() : null;
      if (left === to.dataset) left = null; // it comes back, or the switch did not work
      if (!on || w?.dataset === to.dataset) return;
      left = w?.dataset ?? null;
      const written = done;
      clearTimeout(timer);
      job?.stop.abort(); job = null;
      if (w) copies.set(w.dataset, id || copies.get(w.dataset) || newLocalId());
      if (w && id) park(id); else { release?.(); release = null; id = ''; }
      // a copy that the user deleted comes back only with something new in it
      if (w && !(written && sameWork(w, written))) part(w);
      done = null; first = last = 0; tried = -Infinity; failed = removed = false;
      say({ state: 'unsaved' });
    },
    /** The data of all analyses that are open in this tab: the copies of others are free for every tab. */
    only(open: readonly Dataset[]) {
      const here = new Set(open.map((d) => copies.get(d)));
      for (const copy of aside) if (!here.has(copy)) { aside.delete(copy); locks.get(copy)?.(); locks.delete(copy); }
    },
    /** Analyses of the list that were set aside while no copies were kept get theirs. */
    add(those: readonly Workspace[]) { if (on) those.forEach(part); },
    /** the copy of an analysis that was set aside in this tab */
    copyOf: (d: Dataset): string | undefined => copies.get(d),
    /** Writes now what is not written yet; resolves when it is done or has failed (see `status`). */
    flush: () => save(true),
    status: () => status,
    subscribe: (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; },
    /** The copy of this tab, or the one it had before it was reloaded; for "Continue your analysis". */
    current: (): string | null => { if (id) return id; if (!localSetting().on) return null; try { return sessionStorage.getItem(TAB); } catch { return null; } },
    /** The copy of the analysis that is open in this tab now; null after a reload, until it was opened again. */
    open: (): string | null => id || null,
    /** After an automatic copy was opened here (`opened`: the workspace that it gave): go on with this copy. False when another tab has it
     *  or the browser cannot tell; then this tab makes one of its own. */
    async adopt(which: string, opened?: Workspace): Promise<boolean> {
      if (!on) return false;
      if (which === id) return true;
      const free = await holdLocal(which);
      if (!free || !on) { free?.(); return false; }
      job?.stop.abort(); job = null;
      release?.(); release = free;
      id = which; remember();
      done = opened ?? null; at = Date.now(); removed = false;
      if (opened) { first = last = 0; clearTimeout(timer); say({ state: 'local', saved: at, workspace: opened }); } else touch();
      return true;
    },
  };
}
export type Autosave = ReturnType<typeof createAutosave>;
/** the one of this page */
export const autosave = createAutosave();
