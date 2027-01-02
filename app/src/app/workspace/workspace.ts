// The one way to put something else in place of the open workspace: ask, save, get, check, keep the old one, switch, in this
// order. Until the switch itself nothing is changed, so a failure, a cancel or a newer request leaves everything as it was.
// The analyses that were open before stay in a list, and one click brings each of them back as it was left.
// No React here; App gives the host, and the status is for useSyncExternalStore.
import { defaultSettings } from '../../lib/core/defaults';
import type { DatasetRef, Settings } from '../../lib/core/types';
import type { Tell } from '../../ui';
import { idOf } from '../../workers/results';
import type { TabId } from '../navigation';
import { baselineOf, cellsOf, changesOf, same, type Baseline } from './changes';
import { addressOf } from './elsewhere';
import type { Back, Change, Host, Incoming, OpenAnalysis, Outcome, Question, SaveState, Workspace } from './types';

/** The open analyses stay in memory up to this many cells of their tables together, */
export const MEMORY_CELLS = 30_000_000;
/** and up to this number. */
export const MAX_OPEN = 6;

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
  /** the open one, then the others in memory, the one that was open last first */
  analyses: readonly OpenAnalysis[];
}

/** What is known about a workspace besides its content. `opened`: when, in milliseconds. `ran`: the finished calculations of the user, each with the id of its data; `of` is 0 when its result was given up. */
interface Known { id: number; opened: number; base: Baseline; ran: readonly { name: string; of: number }[]; file: 'file' | 'downloading' | null; local: Baseline | null; failed: Baseline | null }
/** A workspace in memory that is not the open one. `work`: what is unsaved in it. `seen`: the lists and studies that there were when it was set aside. */
interface Held extends Known { workspace: Workspace; work: readonly Change[]; seen: ReadonlySet<string> }
/** A request. `reading`: the name of what it reads now. */
type Turn = AbortController & { reading?: string };
/** why an analysis cannot stay in memory */
type Why = 'limit' | 'memory';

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
/** everything that stays in memory with a workspace: after a change of the data, the baseline still holds the table from before */
const tablesOf = (h: Held) => [h.workspace, h.base.workspace];
/** what is new since `base`. A result for the data from before an edit cannot be shown, so it is no work */
const workOf = (w: Workspace, base: Baseline, { ran }: Pick<Known, 'ran'>) => changesOf(w, base, ran.map((r) => (r.of === idOf(w.dataset) ? r.name : '')));
const hold = (h: Omit<Held, 'work'>): Held => ({ ...h, work: workOf(h.workspace, h.base, h) });
/** lists and studies by name and number, to know later which ones are new */
const belongings = (w: Workspace) => [...w.lists.map((l) => `list ${l.id}`), ...w.studies.map((s) => `study ${s.id}`)];
const quoted = (names: string[]) => names.map((n) => `“${n}”`).join(names.length > 2 ? ', ' : ' and ');
/** What tells analyses with the same name apart: the samples, or else when they were opened. */
function marks(all: readonly { id: number; name: string; samples: number; opened: number }[]) {
  const time = (t: number, second?: '2-digit') => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second });
  return new Map(all.map((x) => {
    const alike = all.filter((o) => o.name === x.name), differ = (f: (o: typeof x) => unknown) => new Set(alike.map(f)).size === alike.length;
    return [x.id, alike.length < 2 ? '' : differ((o) => o.samples) ? `${x.samples.toLocaleString('en')} samples` : `opened ${differ((o) => time(o.opened)) ? time(x.opened) : time(x.opened, '2-digit')}`];
  }));
}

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
  let ids = 0, clock = 0;
  let at: Known | null = null; // about the open workspace; set when it is looked at for the first time
  let others: readonly Held[] = []; // the one that was open last first
  let turn: Turn | null = null; // the request that may still change something
  let closing: AbortController | null = null; // the question before an analysis of the list is closed
  let saving: readonly number[] = [];
  let unavailable = false;
  // React puts a new state in place a moment after apply(); until then capture() still gives the old one
  let pending: { before: Workspace; next: Workspace } | null = null;
  let status: Status = { state: 'clean', changes: [], analyses: [] };
  const listeners = new Set<() => void>();
  // studies of the meta-analysis go along to other data, so a switch does not ask about them; but a closed tab still loses them
  const filed = new WeakSet<object>();
  const file = (w: Workspace) => w.studies.forEach((s) => filed.add(s));

  // never the same second twice, because the time can be all that tells two analyses apart
  const known = (base: Baseline): Known => ({ id: ++ids, opened: clock = Math.max(Date.now(), clock + 1000), base, ran: [], file: null, local: null, failed: null });
  function look(): { w: Workspace; k: Known } {
    let w = host.capture();
    if (pending && w.dataset === pending.before.dataset && w.settings === pending.before.settings) w = pending.next; else pending = null;
    if (!at) { at = known(baselineOf(w)); file(w); }
    return { w, k: at };
  }
  const changesNow = () => { const { w, k } = look(); return workOf(w, k.base, k); };
  /** the open workspace as it would stay in the list */
  const setAside = (): Held => { const { w, k } = look(); return hold({ ...k, workspace: w, seen: new Set([w, ...others.map((h) => h.workspace)].flatMap(belongings)) }); };
  /** an analysis of the list as it is now */
  const find = (id: number): Held | undefined => (id === look().k.id ? setAside() : others.find((h) => h.id === id));
  /** What is gone with it: its unsaved work, or studies that are in no file and in none of `rest`. */
  function lostWith(h: Held, rest: readonly Workspace[]): readonly Change[] {
    if (h.work.length) return h.work;
    const n = h.workspace.studies.filter((s) => !filed.has(s) && !rest.some((w) => w.studies.some((o) => o.id === s.id))).length;
    return n ? [{ part: 'studies', text: `${n} ${n === 1 ? 'study' : 'studies'} of the meta-analysis` }] : [];
  }
  const beside = (h: Held) => [look().w, ...others.filter((o) => o.id !== h.id).map((o) => o.workspace)];

  function update() {
    const { w, k } = look(), changes = workOf(w, k.base, k), is = (mark: Baseline | null) => !!mark && !workOf(w, mark, k).length;
    const state: SaveState = saving.includes(k.id) ? 'saving' : !changes.length && k.file ? k.file : is(k.failed) ? 'failed' : !changes.length ? 'clean' : is(k.local) ? 'local' : unavailable ? 'unavailable' : 'unsaved';
    const all = [{ id: k.id, opened: k.opened, w, state }, ...others.map((h) => ({ id: h.id, opened: h.opened, w: h.workspace, state: (saving.includes(h.id) ? 'saving' : lostWith(h, beside(h)).length ? 'unsaved' : h.file ?? 'clean') as SaveState }))]
      .map(({ w: { dataset: d }, ...x }) => ({ ...x, name: d.name, samples: d.samples.length, features: d.features.length })), mark = marks(all);
    const analyses = all.map(({ opened: _, ...x }): OpenAnalysis => ({ ...x, mark: mark.get(x.id)! }));
    const next: Status = { state, changes: same(changes, status.changes) ? status.changes : changes, analyses: same(analyses, status.analyses) ? status.analyses : analyses };
    if (next.state === status.state && next.changes === status.changes && next.analyses === status.analyses) return;
    status = next;
    listeners.forEach((f) => f());
  }
  /** the name of an analysis of the list, with what tells it apart */
  const called = (id: number, all = status.analyses) => { const a = all.find((x) => x.id === id); return a ? (a.mark ? `${a.name} (${a.mark})` : a.name) : ''; };

  // ---------- saving ----------
  /** Changes what is known about a workspace, which may have been set aside while it was being saved. */
  function about(id: number, change: (k: Known) => Partial<Known>) {
    if (at?.id === id) at = { ...at, ...change(at) };
    else others = others.map((h) => (h.id === id ? hold({ ...h, ...change(h) }) : h));
  }
  /** `figures`: ids of the figures collected for the ZIP that are safe or given up as well. A file and a local copy hold none. */
  const mark = (w: Workspace, k: Known, figures?: Workspace['figures']): Baseline => ({ workspace: { ...w, figures }, fresh: null, ran: k.ran.length });

  /** Saves an analysis of the list as it is now, usually the open one. What changes meanwhile stays unsaved. */
  async function write(save: Save, which?: Held): Promise<{ done: 'saved' | 'started' | 'cancelled' } | { problem: string }> {
    const { w, k } = which ? { w: which.workspace, k: which } : look(), now = mark(w, k);
    saving = [...saving, k.id];
    try {
      const work = save(w); // at once: the save window needs the click
      update();
      const done = await work;
      if (done !== 'cancelled') file(w);
      if (done !== 'cancelled') about(k.id, () => ({ base: now, file: done === 'saved' ? 'file' : 'downloading', failed: null }));
      return { done };
    } catch (e) {
      about(k.id, () => ({ failed: mark(w, k, w.figures) }));
      return { problem: messageOf(e) };
    } finally { const i = saving.indexOf(k.id); saving = saving.filter((_, j) => j !== i); update(); }
  }

  /** Asks about one analysis until there is an answer that can be carried out: 'saved', 'started' (a download), or what else the user chose. */
  async function askAbout(id: number, more: Omit<Question, 'open' | 'problem'>, signal: AbortSignal): Promise<'saved' | 'started' | 'elsewhere' | 'discard' | 'cancel'> {
    for (let problem: string | undefined; ;) {
      const h = find(id);
      if (!h) return 'discard'; // it was closed meanwhile
      const d = h.workspace.dataset;
      const answer = await until(host.ask({ open: { id, name: called(id) || d.name, samples: d.samples.length, features: d.features.length }, ...more, ...(problem ? { problem } : {}) }, signal), signal);
      if (answer !== 'save') return answer;
      const saved = await until(write(host.save, id === look().k.id ? undefined : find(id)), signal);
      if ('problem' in saved) problem = saved.problem;
      else if (saved.done === 'cancelled') problem = 'The save window was closed before a file was written.';
      else return saved.done;
    }
  }

  // ---------- replacing ----------
  /** What takes the place of the open workspace. `tables`: what it needs in memory. */
  interface Coming { next: Workspace; tables: Workspace[]; about: (open: readonly Change[]) => Known; filed?: boolean }
  interface Job {
    name: string;
    /** nothing is asked before the data are there, and then only if work would be gone */
    quiet: boolean;
    elsewhere?: DatasetRef;
    tab?: TabId;
    /** new data, or the number of an analysis of the list */
    make: (signal: AbortSignal) => Promise<Coming | { back: number } | null>;
    failed: string;
    /** the name of what `make` reads, when that can take a while */
    reads?: string;
    note?: Incoming['note'];
    onError?: Incoming['onError'];
    onOpened?: Incoming['onOpened'];
  }

  /** Who stays in memory beside what comes: analyses with unsaved work first, then those that were open last. */
  function room(coming: Coming | null, back?: number) {
    const { w } = look(), all = [setAside(), ...others.filter((h) => h.id !== back)].map((h) => ({ h, work: lostWith(h, [coming?.next ?? w]) }));
    const stay = new Set<number>(), tables = [...(coming?.tables ?? [])];
    for (const first of [true, false]) for (const { h, work } of all) if (!!work.length === first && stay.size < MAX_OPEN - 1 && cellsOf(...tables, ...tablesOf(h)) <= MEMORY_CELLS) { stay.add(h.id); tables.push(...tablesOf(h)); }
    const why: Why = stay.size >= MAX_OPEN - 1 ? 'limit' : 'memory';
    return { stay: all.filter((x) => stay.has(x.h.id)).map((x) => x.h), leave: all.filter((x) => !stay.has(x.h.id)).map((x) => ({ ...x, why })) };
  }

  async function run(job: Job): Promise<Outcome> {
    let lost = turn?.reading && `“${turn.reading}” was still being read, so it was not opened.`;
    turn?.abort(); closing?.abort();
    const mine: Turn = turn = new AbortController(), { signal } = mine;
    // analyses that the user was told would leave the memory: as they were when that was accepted
    const agreed = new Map<number, Baseline>(), told = new Set<number>();
    let download = false;

    /** The question about one analysis. Null: go on. `why`: it cannot stay in memory. */
    const settle = async (id: number, work: readonly Change[], why?: Why): Promise<Outcome | null> => {
      closing?.abort();
      const answer = await askAbout(id, { incoming: job.name, changes: work, elsewhere: !!addressOf(job.elsewhere, job.tab), recoverable: !why, ...(why && id !== look().k.id ? { about: why } : {}) }, signal);
      if (answer === 'elsewhere' && job.elsewhere) {
        if (host.openElsewhere(job.elsewhere, job.tab)) return 'elsewhere';
        host.notify({ kind: 'error', text: `The browser did not open another tab for ${job.name}. Allow pop-up windows for this page and try again. Your open analysis is unchanged.` });
        return 'failed';
      }
      if (answer === 'elsewhere' || answer === 'cancel') return 'cancelled';
      download ||= answer === 'started';
      const now = find(id);
      if (why) told.add(id);
      // after saving, only what is newer than the file is asked about again: the question said that figures are not in it
      if (why && now) agreed.set(id, answer === 'discard' ? mark(now.workspace, now, now.workspace.figures) : { ...now.base, workspace: { ...now.base.workspace, figures: now.workspace.figures } });
      return null;
    };
    /** the first analysis that has to leave with work that nobody was asked about */
    const pushedOut = (leave: ReturnType<typeof room>['leave']) => leave.find(({ h, work }) => work.length && !(agreed.has(h.id) && !workOf(h.workspace, agreed.get(h.id)!, h).length));

    try {
      if (!job.quiet) {
        const { k } = look(), work = changesNow();
        if (work.length) { const end = await settle(k.id, work, room(null).leave.find((x) => x.h.id === k.id)?.why); if (end) return end; }
        for (let x; (x = pushedOut(room(null).leave));) { const end = await settle(x.h.id, x.work, x.why); if (end) return end; } // not only after a long download
      }
      mine.reading = job.reads;
      const made = await until(job.make(signal), signal);
      mine.reading = undefined;
      if (!made) return 'cancelled';
      const back = 'back' in made ? made.back : undefined;
      for (;;) {
        const coming = 'back' in made ? bringBack(made.back, job.tab) : made;
        if (!coming) return 'cancelled'; // closed meanwhile
        const { next } = coming, { stay, leave } = room(coming, back), x = pushedOut(leave);
        if (x) { const end = await settle(x.h.id, x.work, x.why); if (end) return end; continue; }

        closing?.abort();
        const { w, k } = look(), before = { at, others, pending }, were = status.analyses;
        others = stay;
        at = coming.about(workOf(w, k.base, k));
        if (coming.filed) file(next);
        pending = w.dataset === next.dataset && w.settings === next.settings ? null : { before: w, next };
        let stopped: boolean | void;
        try { stopped = host.apply(next); } catch (e) {
          ({ at, others, pending } = before);
          try { host.apply(w); } catch { /* the first error is the one to show */ }
          throw e;
        }
        turn = null;
        update();
        const now = status.analyses, last = now.find((a) => a.id === k.id), gone = leave.filter((l) => !told.has(l.h.id));
        const note = job.note?.(), more = [note,
          gone.length ? `${quoted(gone.map((l) => called(l.h.id, were)))} had no unsaved work and left the open analyses: ${gone[0].why === 'limit' ? `there is room for ${MAX_OPEN}` : 'the tables are too large to be kept in memory together'}.` : '',
          download ? 'The download of your session file was started; check that it is in your downloads folder.' : '',
          stopped ? 'The calculation that was still running was stopped.' : '',
          lost].filter(Boolean).join(' ');
        lost = '';
        const restore: Back | null = last ? { id: last.id, name: last.name, mark: last.mark } : null;
        if (job.onOpened) job.onOpened(more, restore);
        else host.notify({ kind: 'opened', restore, ...(note ? { stay: true } : {}), text: `${back ? `Switched to “${called(back)}”` : `“${called(at.id)}” is open`}.${more && ` ${more}`}` });
        return 'opened';
      }
    } catch (e) {
      if (signal.aborted) return 'cancelled';
      update();
      if (job.onError) job.onError(e); else { host.notify({ kind: 'error', text: [`${job.failed} ${messageOf(e)} Your open analysis is unchanged.`, lost].filter(Boolean).join(' ') }); lost = ''; }
      return 'failed';
    } finally { if (turn === mine) turn = null; if (lost && !signal.aborted) host.notify({ kind: 'opened', text: lost }); }
  }

  /** An analysis of the list as it was left, with the lists and studies that were added to the browser since. Those that it did without before do not come back. */
  function bringBack(id: number, tab?: TabId): Coming | null {
    const back = others.find((h) => h.id === id);
    if (!back) return null;
    const { w } = look(), { workspace: old, work: _, seen, ...k } = back;
    const lists = w.lists.filter((l) => !seen.has(`list ${l.id}`)), studies = w.studies.filter((s) => !seen.has(`study ${s.id}`));
    const plus = (o: Workspace): Workspace => ({ ...o, lists: union(o.lists, lists), studies: union(o.studies, studies) });
    // what was added is no change of this analysis
    return { next: { ...plus(old), tab: tab ?? old.tab }, tables: tablesOf(back), about: () => ({ ...k, base: { ...k.base, workspace: plus(k.base.workspace) } }) };
  }
  async function switchTo(id: number | undefined, tab?: TabId): Promise<Outcome> {
    const back = others.find((h) => h.id === id);
    return back ? run({ name: back.workspace.dataset.name, quiet: true, tab, failed: `Could not switch to “${called(back.id)}”:`, make: async () => ({ back: back.id }) }) : 'cancelled';
  }

  const request = (r: WorkspaceRequest) => run({
    name: r.name, reads: r.name, quiet: !!r.derived, elsewhere: r.elsewhere, tab: r.tab, note: r.note, onError: r.onError, onOpened: r.onOpened, failed: `Could not open “${r.name}”:`,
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
      const back = r.derived && made?.dataset && !made.settings && others.find((h) => h.workspace.dataset === made.dataset);
      if (back) return { back: back.id };
      let next = complete(made ?? {}, look().w, r.tab);
      // every analysis has a data object of its own: much is kept by it, and the same study can be open twice
      if ([look().w, ...others.map((h) => h.workspace)].some((w) => w.dataset === next.dataset)) next = { ...next, dataset: { ...next.dataset } };
      return { next, tables: [next], filed: r.stored === 'file', about: (open) => known(baselineOf(next, r.stored === 'file' ? null : r.stored === 'copy' ? 'an analysis that is in no file yet'
        // made from the open data, so it is as safe as they are
        : r.derived ? (open.some((c) => c.part === 'dataset') ? 'a table made from unsaved data' : null) : undefined)) };
    },
  });

  return {
    request: (r: WorkspaceRequest): Promise<Outcome> => request(r),
    /** Puts an analysis of the list in place of the open one. Asks only when unsaved work would be gone. */
    switchTo,
    /** to the one that was open last */
    restorePrevious: () => switchTo(others[0]?.id),
    /** Takes an analysis out of the list, not the open one. Asks first when unsaved work would be gone with it. 'started': closed, after a download was started. */
    close: async (id: number): Promise<'closed' | 'started' | 'cancelled'> => {
      closing?.abort();
      const mine = closing = new AbortController();
      try {
        const h = others.find((o) => o.id === id), work = h ? lostWith(h, beside(h)) : [];
        if (!h) return 'cancelled';
        const answer = work.length ? await askAbout(id, { incoming: '', changes: work, elsewhere: false, recoverable: false, about: 'close' }, mine.signal) : 'discard';
        if (answer === 'cancel' || answer === 'elsewhere' || !others.some((o) => o.id === id)) return 'cancelled';
        others = others.filter((o) => o.id !== id);
        update();
        return answer === 'started' ? 'started' : 'closed';
      } catch (e) { if (mine.signal.aborted) return 'cancelled'; throw e; } finally { if (closing === mine) closing = null; }
    },
    /** the analyses with unsaved work that are in the list, but not open */
    unsavedAside: (): Workspace[] => others.filter((h) => h.work.length).map((h) => h.workspace),
    /** the data of every open analysis, the open one first */
    datasets: () => [look().w, ...others.map((h) => h.workspace)].map((w) => w.dataset),
    /** the number of the open analysis with these data */
    holding: (is: (d: Workspace['dataset']) => boolean): number | undefined => { const { w, k } = look(); return is(w.dataset) ? k.id : others.find((h) => is(h.workspace.dataset))?.id; },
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
      if (how === 'off') others = others.map((h) => ({ ...h, local: null })); // nobody keeps their copies up to date any more, or they are deleted
      about(open.k.id, () => (how === 'file' || how === 'downloading' ? { base: now, file: how, failed: null } : how === 'local' ? { local: now, failed: null } : how === 'failed' ? { failed: mark(now.workspace, open.k, open.w.figures) } : { local: null }));
      update();
    },
    /** App calls it after every change of the workspace, also after apply(). */
    touch: update,
    /** A calculation that the user started has ended. `of`: the data it was made from; a result for other data is not counted. Call what it gives back when the result is no longer kept. */
    noteResult(name: string, of?: Workspace['dataset']): () => void {
      const { w, k } = look(), i = k.ran.length;
      if (of && of !== w.dataset) return () => {};
      at = { ...k, ran: [...k.ran, { name, of: idOf(w.dataset) }] };
      update();
      return () => { about(k.id, ({ ran }) => ({ ran: ran.map((r, j) => (j === i ? { ...r, of: 0 } : r)) })); update(); };
    },
    /** A page chose something by itself, for example the first numeric variable: that is not a change by the user. */
    moveBaseline(patch: Partial<Omit<Workspace, 'dataset' | 'settings'>> & { settings?: Partial<Settings> }) {
      const { k } = look();
      const move = <B extends Baseline | null>(b: B): B => b && { ...b, workspace: { ...b.workspace, ...patch, settings: { ...b.workspace.settings, ...patch.settings }, kept: { ...b.workspace.kept, ...patch.kept } } };
      at = { ...k, base: move(k.base), local: move(k.local), failed: move(k.failed) };
      update();
    },
    /** For beforeunload: work that is gone when the tab closes, of any analysis in the list, or a study of the meta-analysis. */
    atRisk: () => [setAside(), ...others].some((h) => h.work.length > 0 || h.workspace.studies.some((s) => !filed.has(s))),
    /** The open workspace. After a switch it is the new one at once, also while React still shows the old one. */
    current: () => look().w,
    subscribe: (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; },
    get: () => status,
  };
}
export type Workspaces = ReturnType<typeof createWorkspaces>;
