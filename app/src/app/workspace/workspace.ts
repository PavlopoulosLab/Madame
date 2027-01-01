// The one way to put something else in place of the open workspace: ask, save, get, check, keep the old one, switch, in this
// order. Until the switch itself nothing is changed, so a failure, a cancel or a newer request leaves everything as it was.
// No React here; App gives the host, and the status is for useSyncExternalStore.
import { defaultSettings } from '../../lib/core/defaults';
import type { DatasetRef, Settings } from '../../lib/core/types';
import type { Tell } from '../../ui';
import type { TabId } from '../navigation';
import { baselineOf, cellsOf, changesOf, same, type Baseline } from './changes';
import { addressOf } from './elsewhere';
import type { Change, Host, Incoming, Outcome, SaveState, Workspace } from './types';

/** Two workspaces stay in memory up to this many cells of their tables together. */
export const MEMORY_CELLS = 30_000_000;

/** What saving came to. 'started': a download began, and the browser does not say whether it ended. A failure throws. */
export type Saved = 'saved' | 'started' | 'cancelled';
/** Writes one workspace to a file. Called straight after the click on "Save and continue", so it may open the save window. */
export type Save = (w: Workspace) => Promise<Saved>;

export interface WorkspaceHost extends Host {
  save: Save;
  /** whileLoading of ui/Loading.tsx; undefined when the user cancelled */
  loading: <T>(text: string, work: (tell: Tell, signal: AbortSignal) => T | Promise<T>) => Promise<T | undefined>;
}

export type WorkspaceRequest = Incoming;

export interface Status {
  state: SaveState;
  changes: readonly Change[];
  /** the workspace that "Restore previous analysis" brings back */
  previous: { name: string; samples: number; features: number } | null;
}

/** What is known about a workspace besides its content */
interface Known { id: number; base: Baseline; ran: readonly string[]; file: 'file' | 'downloading' | null; local: Baseline | null; failed: Baseline | null }
/** A workspace in memory. `unasked`: its unsaved work when it was set aside without a question. */
interface Held extends Known { workspace: Workspace; unasked: readonly Change[] }

const messageOf = (e: unknown) => {
  const text = (e instanceof Error || e instanceof DOMException ? e.message : String(e ?? '')).trim();
  if (e instanceof RangeError || /out of memory|allocation failed|invalid (array|string) length/i.test(text)) return 'There is not enough memory for this. Close other tabs, or use a smaller table.';
  return text ? (/[.!?]$/.test(text) ? text : `${text}.`) : 'The reason is not known.';
};
/** the entries of `own`, then those of `more` that it does not have */
const union = <T extends { id: string }>(own: readonly T[], more: readonly T[]): readonly T[] => { const extra = more.filter((x) => !own.some((o) => o.id === x.id)); return extra.length ? [...own, ...extra] : own; };
/** The result of the work, or an error as soon as the signal says stop, although the work itself goes on. */
const until = <T>(work: Promise<T>, signal: AbortSignal) => new Promise<T>((done, fail) => {
  const stop = () => fail(new DOMException('Cancelled.', 'AbortError'));
  if (signal.aborted) stop();
  signal.addEventListener('abort', stop, { once: true });
  work.then(done, fail).finally(() => signal.removeEventListener('abort', stop));
});
const nameOf = (w: Workspace) => `“${w.dataset.name}”`;
/** everything that stays in memory with a workspace: after a change of the data, the baseline still holds the table from before */
const held = (w: Workspace, k: { base: Baseline }) => [w, k.base.workspace];

/** A complete workspace from what came in. What belongs to the browser more than to the data (lists, colours, studies) stays. */
function complete(made: Partial<Workspace>, open: Workspace, tab?: TabId): Workspace {
  const d = made.dataset;
  if (!d || !Array.isArray(d.samples) || !Array.isArray(d.features) || !Array.isArray(d.counts) || d.counts.length !== d.features.length) throw Error('The data are incomplete.');
  if (!d.samples.length || !d.features.length) throw Error('The table has no samples or no features.');
  return {
    dataset: d, settings: made.settings ?? defaultSettings(d), tab: tab ?? made.tab ?? open.tab, selected: made.selected ?? [], branches: made.branches ?? [],
    lists: made.lists ? union(open.lists, made.lists) : open.lists, palette: made.palette || open.palette, scales: made.scales ?? open.scales, kept: made.kept ?? {},
    figureStyles: made.figureStyles ?? open.figureStyles, figureColors: made.figureColors ?? open.figureColors,
    texts: made.texts ?? {}, studies: made.studies ?? open.studies, rResults: made.rResults ?? null,
  };
}

export function createWorkspaces(host: WorkspaceHost) {
  let ids = 0;
  let at: Known | null = null; // about the open workspace; set when it is looked at for the first time
  let prev: Held | null = null;
  let turn: AbortController | null = null; // the request that may still change something
  let saving = 0;
  let unavailable = false;
  // React puts a new state in place a moment after apply(); until then capture() still gives the old one
  let pending: { before: Workspace; next: Workspace } | null = null;
  let status: Status = { state: 'clean', changes: [], previous: null };
  const listeners = new Set<() => void>();
  // studies of the meta-analysis go along to other data, so a switch does not ask about them; but a closed tab still loses them
  const filed = new WeakSet<object>();
  const file = (w: Workspace) => w.studies.forEach((s) => filed.add(s));

  const known = (base: Baseline): Known => ({ id: ++ids, base, ran: [], file: null, local: null, failed: null });
  function look(): { w: Workspace; k: Known } {
    let w = host.capture();
    if (pending && w.dataset === pending.before.dataset && w.settings === pending.before.settings) w = pending.next; else pending = null;
    if (!at) { at = known(baselineOf(w)); file(w); }
    return { w, k: at };
  }
  const changesNow = () => { const { w, k } = look(); return changesOf(w, k.base, k.ran); };

  function update() {
    const { w, k } = look(), changes = changesOf(w, k.base, k.ran), is = (mark: Baseline | null) => !!mark && !changesOf(w, mark, k.ran).length;
    const state: SaveState = saving ? 'saving' : !changes.length && k.file ? k.file : is(k.failed) ? 'failed' : !changes.length ? 'clean' : is(k.local) ? 'local' : unavailable ? 'unavailable' : 'unsaved';
    const d = prev?.workspace.dataset, previous = d ? { name: d.name, samples: d.samples.length, features: d.features.length } : null;
    const next: Status = { state, changes: same(changes, status.changes) ? status.changes : changes, previous: same(previous, status.previous) ? status.previous : previous };
    if (next.state === status.state && next.changes === status.changes && next.previous === status.previous) return;
    status = next;
    listeners.forEach((f) => f());
  }

  // ---------- saving ----------
  /** Changes what is known about a workspace, which may have been set aside while it was being saved. */
  function about(id: number, change: (k: Known) => Partial<Known>) {
    if (at?.id === id) at = { ...at, ...change(at) };
    else if (prev?.id === id) { const k = { ...prev, ...change(prev) }; prev = { ...k, unasked: k.unasked.length ? changesOf(k.workspace, k.base, k.ran) : k.unasked }; }
  }
  const mark = (w: Workspace, k: Known): Baseline => ({ workspace: w, fresh: null, ran: k.ran.length });

  /** Saves the open workspace as it is now, or the one before it. What changes meanwhile stays unsaved. */
  async function write(save: Save, older?: Held): Promise<{ done: 'saved' | 'started' | 'cancelled' } | { problem: string }> {
    const { w, k } = older ? { w: older.workspace, k: older } : look(), now = mark(w, k);
    saving++;
    try {
      const work = save(w); // at once: the save window needs the click
      update();
      const done = await work;
      if (done !== 'cancelled') file(w);
      if (done !== 'cancelled') about(k.id, () => ({ base: now, file: done === 'saved' ? 'file' : 'downloading', failed: null }));
      return { done };
    } catch (e) {
      about(k.id, () => ({ failed: now }));
      return { problem: messageOf(e) };
    } finally { saving--; update(); }
  }

  // ---------- replacing ----------
  interface Job {
    name: string;
    /** nothing is asked before the data are there, and then only if work would be gone */
    quiet: boolean;
    elsewhere?: DatasetRef;
    tab?: TabId;
    make: (signal: AbortSignal) => Promise<{ next: Workspace; back?: Held; about: (open: readonly Change[]) => Known; filed?: boolean } | null>;
    failed: string;
    note?: Incoming['note'];
    onError?: Incoming['onError'];
    onOpened?: Incoming['onOpened'];
  }

  async function run(job: Job): Promise<Outcome> {
    turn?.abort();
    const mine = turn = new AbortController(), { signal } = mine;
    // what the user has decided: everything up to `mark` may go. `kept`: the question said that it stays in memory
    let agreed: { mark: Baseline; kept: boolean; discard: boolean; older: boolean } | null = null;
    let download = false;

    /** Asks until there is an answer that can be carried out. Null: go on. `alone`: only about the older one, and then it is the one that is saved. */
    const settle = async (recoverable: boolean, older: Held | null, alone = false): Promise<Outcome | null> => {
      for (let problem: string | undefined; ;) {
        const { w, k } = look(), d = (alone ? older!.workspace : w).dataset;
        const changes = alone ? [...older!.unasked] : [...changesOf(w, k.base, k.ran), ...(older ? [{ part: 'dataset' as const, text: `${nameOf(older.workspace)}, the analysis before this one` }] : [])];
        const answer = await until(host.ask({
          open: { name: d.name, samples: d.samples.length, features: d.features.length }, incoming: job.name, changes,
          elsewhere: !!addressOf(job.elsewhere, job.tab), recoverable, ...(problem ? { problem } : {}),
        }, signal), signal);
        if (answer === 'elsewhere' && job.elsewhere) {
          if (host.openElsewhere(job.elsewhere, job.tab)) return 'elsewhere';
          host.notify({ kind: 'error', text: `The browser did not open another tab for ${job.name}. Allow pop-up windows for this page and try again. Your open analysis is unchanged.` });
          return 'failed';
        }
        if (answer === 'discard' && alone) { agreed = { mark: mark(w, k), kept: false, discard: false, ...agreed, older: true }; return null; }
        if (answer === 'discard') { const now = look(); agreed = { mark: mark(now.w, now.k), kept: recoverable, discard: true, older: !!older }; return null; }
        if (answer !== 'save') return 'cancelled';
        const saved = await until(write(host.save, alone ? older! : undefined), signal);
        if ('problem' in saved) { problem = saved.problem; continue; }
        if (saved.done === 'cancelled') { problem = 'The save window was closed before a file was written.'; continue; }
        download ||= saved.done === 'started';
        if (!alone) agreed = { mark: look().k.base, kept: false, discard: false, older: false }; // the older one is in no file yet
        return null;
      }
    };
    /** the workspace before the open one, if nobody was asked about its unsaved work */
    const unasked = (back?: Held) => (prev && prev !== back && prev.unasked.length ? prev : null);

    try {
      if (!job.quiet && changesNow().length) { const { w, k } = look(), end = await settle(cellsOf(...held(w, k)) <= MEMORY_CELLS, unasked()); if (end) return end; }
      const made = await until(job.make(signal), signal);
      if (!made) return 'cancelled';
      const { next, back } = made;
      for (;;) {
        const { w, k } = look(), comes = [next, ...(back ? [back.base.workspace] : [])], fits = cellsOf(...held(w, k), ...comes) <= MEMORY_CELLS, all = changesOf(w, k.base, k.ran), older = unasked(back);
        const yes = agreed as { mark: Baseline; kept: boolean; discard: boolean; older: boolean } | null; // set inside settle(), which the compiler does not see
        // the answer does not count when it rested on a place in memory that there is not
        const left = yes && (fits || !yes.kept) ? changesOf(w, yes.mark, k.ran) : all;
        // work that nobody was asked about is not pushed out by an analysis that has nothing to lose
        const keepOlder = !!older && !left.length && !yes?.discard && cellsOf(...held(older.workspace, older), ...comes) <= MEMORY_CELLS;
        const pushedOut = older && !keepOlder && !yes?.older;
        if ((left.length && !fits) || pushedOut) { const end = left.length ? await settle(fits, older) : await settle(false, older, true); if (end) return end; continue; }

        const before = { at, prev, pending };
        prev = keepOlder ? older : fits ? { ...k, workspace: w, unasked: left } : null;
        at = made.about(all);
        if (made.filed) file(next);
        pending = w.dataset === next.dataset && w.settings === next.settings ? null : { before: w, next };
        try { host.apply(next); } catch (e) {
          ({ at, prev, pending } = before);
          try { host.apply(w); } catch { /* the first error is the one to show */ }
          throw e;
        }
        turn = null;
        update();
        const note = job.note?.(), more = [note,
          keepOlder ? `${nameOf(older!.workspace)} is still kept as the previous analysis.` : '',
          prev ? '' : `${nameOf(w)} is too large to be kept in memory beside it.`,
          download ? 'The download of your session file was started; check that it is in your downloads folder.' : '',
        ].filter(Boolean).join(' ');
        if (job.onOpened) job.onOpened(more, !!prev);
        else host.notify({ kind: 'opened', restore: !!prev, ...(note ? { stay: true } : {}), text: `${nameOf(next)} is open${back ? ' again' : ''}.${more && ` ${more}`}` });
        return 'opened';
      }
    } catch (e) {
      if (signal.aborted) return 'cancelled';
      update();
      if (job.onError) job.onError(e); else host.notify({ kind: 'error', text: `${job.failed} ${messageOf(e)} Your open analysis is unchanged.` });
      return 'failed';
    } finally { if (turn === mine) turn = null; }
  }

  /** The previous workspace with what was added to the browser since: lists and studies are never taken away by going back. */
  function bringBack(back: Held, tab?: TabId) {
    const { w } = look(), b = back.base.workspace, old = back.workspace, next: Workspace = { ...old, lists: union(old.lists, w.lists), studies: union(old.studies, w.studies), tab: tab ?? old.tab };
    // what was added is no change of the previous analysis
    const base = { ...back.base, workspace: { ...b, ...(same(b.lists, old.lists) ? { lists: next.lists } : {}), ...(b.studies === old.studies ? { studies: next.studies } : {}) } };
    const { id, ran, file, local, failed } = back;
    return { next, back, about: (): Known => ({ id, ran, file, local, failed, base }) };
  }

  const request = (r: WorkspaceRequest) => run({
    name: r.name, quiet: !!r.derived, elsewhere: r.elsewhere, tab: r.tab, note: r.note, onError: r.onError, onOpened: r.onOpened, failed: `Could not open “${r.name}”:`,
    make: async (signal) => {
      const got = await host.loading(r.loading ?? `Opening ${r.name}`, async (tell, cancel) => {
        // stopped by its Cancel button, or by a newer request
        const both = new AbortController(), stop = () => both.abort(new DOMException('Cancelled.', 'AbortError'));
        for (const s of [signal, cancel]) if (s.aborted) stop(); else s.addEventListener('abort', stop, { once: true });
        const work = (async () => { both.signal.throwIfAborted(); return { made: await r.get((text, done) => { if (!both.signal.aborted) tell(text, done); }, both.signal) }; })();
        return until(work, both.signal);
      });
      if (!got || signal.aborted) return null;
      const { made } = got;
      // "back to the table it was made from": then the settings of that table come back too
      if (r.derived && prev && made?.dataset === prev.workspace.dataset && !made.settings) return bringBack(prev, r.tab);
      const next = complete(made ?? {}, look().w, r.tab);
      return { next, filed: r.stored === 'file', about: (open) => known(baselineOf(next, r.stored === 'file' ? null : r.stored === 'copy' ? 'an analysis that is in no file yet'
        // made from the open data, so it is as safe as they are
        : r.derived ? (open.some((c) => c.part === 'dataset') ? 'a table made from unsaved data' : null) : undefined)) };
    },
  });

  return {
    request: (r: WorkspaceRequest): Promise<Outcome> => request(r),
    previous: () => status.previous,
    /** Swaps the open workspace and the previous one. Asks only when unsaved work would be gone. */
    restorePrevious: async (): Promise<Outcome> => {
      const back = prev;
      return back ? run({ name: back.workspace.dataset.name, quiet: true, failed: `Could not go back to ${nameOf(back.workspace)}:`, make: async () => bringBack(back) }) : 'cancelled';
    },
    /** "Save session": saves the open workspace with the host's way, or with another one, and says what came of it. */
    save: async (save: Save = host.save): Promise<Saved | 'failed'> => {
      const r = await write(save);
      if ('done' in r) return r.done;
      host.notify({ kind: 'error', text: `The analysis was not saved. ${r.problem} It is still open and unchanged, so you can try again.` });
      return 'failed';
    },
    /**
     * For a save that did not go through save(). `w`: the workspace that was written, if it is not the open one as it is now.
     * 'local', 'failed' and 'unavailable' say nothing about a file, so the work still counts as unsaved. 'off': local copies were switched off.
     */
    markSaved(how: 'file' | 'downloading' | 'local' | 'failed' | 'unavailable' | 'off', w?: Workspace) {
      const open = look(), now = mark(w ?? open.w, open.k);
      if (how === 'local' || how === 'off') unavailable = false;
      if (how === 'unavailable') unavailable = true;
      // a copy of other data, made before the switch: it says nothing about the open ones, and the mark would keep its table in memory
      if (how !== 'file' && how !== 'downloading' && w && w.dataset !== open.w.dataset) return update();
      if (how === 'file' || how === 'downloading') file(now.workspace);
      about(open.k.id, () => (how === 'file' || how === 'downloading' ? { base: now, file: how, failed: null } : how === 'local' ? { local: now, failed: null } : how === 'failed' ? { failed: now } : { local: null }));
      update();
    },
    /** App calls it after every change of the workspace, also after apply(). */
    touch: update,
    /** A calculation that the user started has ended. `of`: the data it was made from; a result for other data is not counted. */
    noteResult(name: string, of?: Workspace['dataset']) {
      const { w, k } = look();
      if (of && of !== w.dataset) return;
      at = { ...k, ran: [...k.ran, name] };
      update();
    },
    /** A page chose something by itself, for example the first numeric variable: that is not a change by the user. */
    moveBaseline(patch: Partial<Omit<Workspace, 'dataset' | 'settings'>> & { settings?: Partial<Settings> }) {
      const { k } = look();
      const move = <B extends Baseline | null>(b: B): B => b && { ...b, workspace: { ...b.workspace, ...patch, settings: { ...b.workspace.settings, ...patch.settings }, kept: { ...b.workspace.kept, ...patch.kept } } };
      at = { ...k, base: move(k.base), local: move(k.local), failed: move(k.failed) };
      update();
    },
    /** For beforeunload: work that is gone when the tab closes, of the open analysis, of the one set aside without a question, or a study of the meta-analysis. */
    atRisk: () => changesNow().length > 0 || !!prev?.unasked.length || look().w.studies.some((s) => !filed.has(s)),
    /** The open workspace. After a switch it is the new one at once, also while React still shows the old one. */
    current: () => look().w,
    subscribe: (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; },
    get: () => status,
  };
}
export type Workspaces = ReturnType<typeof createWorkspaces>;
