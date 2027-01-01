// Connects the parts of this folder with the app: the store that asks before something is replaced, the file, the local
// copies and their dialogs. App gives the open workspace (`capture`) and puts another one in place (`put`).
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { announce } from '../../lib/announce';
import { readNotes } from '../../lib/io/checklistKeys';
import { datasetChecksums, compareProvenance, day } from '../../lib/io/provenance';
import { fileMessage, readFile } from '../../lib/core/files';
import { askedBefore, localSetting, SETTING } from '../../lib/io/localSetting';
import { saveText } from '../../lib/io/saveText';
import { hasResults, sessionFileName, sessionOf, sessionText } from '../../lib/io/session';
import { onUserRun } from '../../workers/useTask';
import type { TaskName } from '../../workers/tasks';
import { exampleDataset } from '../../data/example';
import { whileLoading } from '../../ui';
import type { ShareNotice } from '../../features/share/ShareBanner';
import { onKept } from '../kept';
import type { TabId } from '../navigation';
import { openInNewTab } from './elsewhere';
import type { LocalCopies, LocalLink, LocalNow } from './LocalCopies';
import { RestoreNote, type Note } from './RestoreNote';
import { SessionMenu } from './SessionMenu';
import { Modal, SwitchDialog } from './SwitchDialog';
import type { Answer, Incoming, Outcome, Question, Workspace } from './types';
import { createWorkspaces, type Saved } from './workspace';

export interface Shell {
  /** the newest state, with the same objects that `put` received */
  capture: () => Workspace;
  /** every part in one step; throws before the first change or not at all */
  put: (w: Workspace) => void;
  knownTab: (id: string | undefined, fallback: TabId) => TabId;
  /** the line at the top, which opened sessions and links already have */
  notice: (n: ShareNotice | null) => void;
}

/** calculations that are started with a button, in words for the question */
const WORDS: Partial<Record<TaskName, string>> = {
  crossValidate: 'prediction', mlCompare: 'comparison of models', mlCrossStudy: 'models across studies', mlMetadata: 'models with metadata',
  stability: 'stability of the network', crossStudyTests: 'tests across studies', crisprMatch: 'spacer matches', feast: 'source tracking', sparccPermutation: 'network correlations',
};
const EVENTS = ['madame-figure-style', 'madame-figure-colors', 'madame-checklist'];
/** Studies of a meta-analysis are collected over several files: one that holds none leaves those that are there. */
const keepStudies = (w: Workspace): Partial<Workspace> & Pick<Workspace, 'dataset'> => ({ ...w, studies: w.studies.length ? w.studies : undefined });
const fileOf = (w: Workspace, results: boolean) => sessionText(sessionOf(w, results));
const clicked = (act: () => unknown) => () => { void act(); };

export function useSession(shell: Shell, changed: readonly unknown[]) {
  const app = useRef(shell);
  app.current = shell;
  const [asked, setAsked] = useState<{ q: Question; answer: (a: Answer) => void } | null>(null), [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [dialog, setDialog] = useState<'recent' | 'settings' | 'save' | null>(null);
  const [local, setLocal] = useState<LocalNow>(() => ({ ...localSetting(), count: 0, recovery: null }));
  const [Local, setPart] = useState<typeof LocalCopies | null>(null), link = useRef<LocalLink | null>(null), arriving = useRef(false);
  const without = useRef(false); // the file of a switch had to do without the results

  const [ws] = useState(() => {
    const close = () => { setAsked(null); setBusy(false); };
    return createWorkspaces({
      capture: () => app.current.capture(),
      apply: (w) => { close(); link.current?.moved(w); app.current.put(w); },
      ask: (q, signal) => new Promise<Answer>((done) => {
        const end = () => setAsked((x) => (x?.q === q ? null : x));
        signal.addEventListener('abort', end, { once: true });
        setBusy(false);
        // the dialog stays while the file is written: its button has the focus, and a failure is shown in it
        setAsked({ q, answer: (a) => { if (a === 'save') setBusy(true); else end(); done(a); } });
      }),
      // straight from the click, so the browser opens its window for files
      save: (w) => { without.current = false; return saveText(sessionFileName(w.dataset), () => {
        if (!hasResults(w)) return fileOf(w, false);
        try { return fileOf(w, true); } catch { const text = fileOf(w, false); without.current = true; return text; }
      }); },
      loading: (text, work) => { close(); return whileLoading(text, work); }, // a modal dialog would cover the Cancel button
      openElsewhere: openInNewTab,
      notify: (n) => { setNote(n); if (n.kind === 'error') announce(n.text); },
    });
  });
  const status = useSyncExternalStore(ws.subscribe, ws.get);

  /** The one way to open something else. Notes of the checklist that this browser holds for the study stay with it. */
  const request = async (r: Incoming): Promise<Outcome> => { setNote(null); without.current = false; const end = await ws.request({
    ...r, get: async (tell, signal) => {
      const made = await r.get(tell, signal), notes = { ...readNotes(made.dataset), ...made.texts?.checklist };
      return Object.keys(notes).length ? { ...made, texts: { ...made.texts, checklist: notes } } : made;
    },
    note: () => [r.note?.(), without.current && 'The analysis was too large to be saved with its computed results, so the file holds the data and the settings.'].filter(Boolean).join(' ') || undefined,
  });
  // the page is another one, and the button that was used is gone with it
  if (end === 'opened') requestAnimationFrame(() => { if (!document.activeElement || document.activeElement === document.body) document.getElementById('main')?.focus({ preventScroll: true }); });
  return end; };

  const restorePrevious = async () => { const o = await ws.restorePrevious(); if (o === 'opened') document.getElementById('main')?.focus({ preventScroll: true }); };

  // ---------- files ----------
  const said = (r: Saved | 'failed') => { if (r === 'saved') announce('The session file was saved.'); if (r === 'started') announce('The download of the session file was started.'); };
  const save = (results: boolean) => ws.save((w) => saveText(sessionFileName(w.dataset), () => fileOf(w, results))).then(said);
  const saveSession = () => { if (hasResults(app.current.capture())) setDialog('save'); else void save(false); };
  const openSession = (f: File) => {
    let text = '', damaged = false;
    return request({
      name: f.name, stored: 'file', loading: 'Opening the session…',
      get: async () => {
        const { parseSession, workspaceOf } = await import('../../lib/io/readSession'); // only saving has to work without a network
        const j = parseSession(await readFile(f, 'session')), from = j.dataset.edited ? undefined : j.dataset.provenance;
        // what was retrieved and not changed still has its checksum
        damaged = !!from && ['table', 'metadata'].includes(compareProvenance(from, { sha256: await datasetChecksums(j.dataset) }));
        text = [`Opened the session${Number.isNaN(Date.parse(j.created)) ? '' : ` saved on ${new Date(j.created).toLocaleString('en-GB')}`}: ${j.dataset.name}, with its settings and figure styles.`,
          damaged && `Its data are not those that were retrieved from ${from!.repository} on ${day(from!.retrieved)}, although the file does not say that they were changed. Load them again from the source to be sure.`,
          j.leftOut?.length && `Not in the file: ${j.leftOut.join(', ')}.`, ...j.notes].filter(Boolean).join(' ');
        return keepStudies(workspaceOf(j, (t) => app.current.knownTab(t, 'data')));
      },
      onOpened: (more, restore) => app.current.notice({ kind: damaged ? 'changed' : 'opened', text: more ? `${text} ${more}` : text, ...(restore ? { action: { label: 'Restore previous analysis', run: clicked(restorePrevious) } } : {}) }),
      onError: (e) => app.current.notice({ kind: 'error', text: `Could not open the session ${fileMessage(f, e)}` }),
    });
  };
  const newAnalysis = () => request({ name: 'The built-in example', tab: 'data', loading: 'Starting a new analysis…', get: () => ({ dataset: exampleDataset() }) });

  // ---------- local copies: the code for them arrives when they are wanted ----------
  const needLocal = () => {
    if (Local || arriving.current) return;
    arriving.current = true;
    import('./LocalCopies').then((m) => setPart(() => m.LocalCopies), () => {
      arriving.current = false; setDialog(null);
      setNote({ kind: 'error', text: 'The part of MADAME for local copies could not be loaded, so no local copy is kept now. Your open analysis is still here. Save it as a file, or reload the page when you are online.' });
      ws.markSaved('unavailable');
    });
  };
  useEffect(() => { if (local.on || askedBefore() || dialog === 'recent' || dialog === 'settings') needLocal(); }, [dialog, local.on]);

  // ---------- what the parts hear of each other ----------
  const touch = () => { ws.touch(); link.current?.touch(); };
  useEffect(touch, changed);
  useEffect(() => {
    const elsewhere = (e: StorageEvent) => { if (e.key === SETTING) setLocal((l) => ({ ...l, ...localSetting() })); }; // switched on in another tab
    window.addEventListener('storage', elsewhere);
    const ends = [
      onKept(touch), onUserRun((name) => { const of = app.current.capture().dataset; return () => ws.noteResult(WORDS[name] ?? 'a calculation', of); }),
    ];
    EVENTS.forEach((e) => window.addEventListener(e, touch));
    const leave = (e: BeforeUnloadEvent) => { if (ws.atRisk()) e.preventDefault(); };
    window.addEventListener('beforeunload', leave);
    return () => { ends.forEach((f) => f()); window.removeEventListener('storage', elsewhere); EVENTS.forEach((e) => window.removeEventListener(e, touch)); window.removeEventListener('beforeunload', leave); };
  }, []);

  const menu = (open: () => void) => <SessionMenu state={status.state} previous={status.previous?.name ?? null} local={{ on: local.on, days: local.days, count: local.count }}
    onSave={saveSession} onOpen={open} onRestore={clicked(restorePrevious)} onRecent={() => setDialog('recent')} onSettings={() => setDialog('settings')} onNew={clicked(newAnalysis)} />;
  const faces = <>
    <RestoreNote note={note} onRestore={clicked(restorePrevious)} onClose={() => setNote(null)} />
    {asked && <SwitchDialog question={asked.q} busy={busy} onAnswer={asked.answer} />}
    {dialog === 'save' && <Modal title="What should the file hold?" onDismiss={() => setDialog(null)}>
      <p>This analysis has results that take time or other files to get back: studies of the meta-analysis, or results of R packages.</p>
      <div className="ws-foot"><button data-first type="button" className="btn primary" onClick={() => { setDialog(null); void save(true); }}>Save data, settings and computed results</button>
        <button type="button" className="btn" onClick={() => { setDialog(null); void save(false); }}>Save data and settings</button>
        <button type="button" className="btn" onClick={() => setDialog(null)}>Cancel</button></div></Modal>}
    {Local && <Local ws={ws} capture={() => app.current.capture()} knownTab={(id, or) => app.current.knownTab(id, or)} request={request} dialog={dialog === 'save' ? null : dialog} open={setDialog} said={said} link={link} onNow={setLocal} />}
  </>;
  return { ws, request, restorePrevious, saveSession, openSession, menu, faces, recovery: local.recovery };
}
