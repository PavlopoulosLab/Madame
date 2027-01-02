// The local copies of analyses, joined to the app. This file and all it needs arrive only when the user keeps copies or asks for
// the list or the settings of them.
import { useEffect, useState, type ReactNode } from 'react';
import { announce } from '../../lib/announce';
import { saveText } from '../../lib/io/saveText';
import { get as getCopy, list, localSetting, onLocalNews, remove, removeAll, rename, setLocalSetting } from '../../lib/io/localAnalyses';
import { sessionFileName, sessionOf, sessionText } from '../../lib/io/session';
import type { TabId } from '../navigation';
import { autosave } from './autosave';
import { ContinueHere } from './ContinueHere';
import { LocalSettings } from './LocalSettings';
import { RecentAnalyses } from './RecentAnalyses';
import type { Incoming, LocalEntry, Outcome, Retention, Workspace } from './types';
import type { Saved, Workspaces } from './workspace';

/** what the rest of the app needs to hear of the copies */
export interface LocalNow { on: boolean; days: Retention; count: number; /** the way back to the last analysis, for the first page */ recovery: ReactNode }
export interface LocalLink { moved: (to: Workspace) => void; touch: () => void }
interface Props {
  ws: Workspaces; capture: () => Workspace; knownTab: (id: string | undefined, fallback: TabId) => TabId; request: (r: Incoming) => Promise<Outcome>; switchTo: (id: number) => Promise<void>;
  dialog: 'recent' | 'settings' | null; open: (d: 'recent' | 'settings' | null) => void; said: (r: Saved | 'failed') => void;
  /** filled while this is there */ link: { current: LocalLink | null }; onNow: (now: LocalNow) => void;
}

export function LocalCopies({ ws, capture, knownTab, request, switchTo, dialog, open, said, link, onNow }: Props) {
  const [entries, setEntries] = useState<LocalEntry[] | null>(null), [problem, setProblem] = useState(''), [setting, setSetting] = useState(localSetting);
  const readCopy = (id: string) => getCopy(id, (t) => knownTab(t, 'data'));
  const resume = async (id: string) => {
    const entry = (entries ?? []).find((e) => e.id === id);
    if (!entry) return;
    open(null); // before the question: two dialogs would lie on each other
    // the copy of an analysis that is open in this tab: opened a second time, two analyses would write to one copy
    if (id === autosave.open()) return announce(`“${entry.name}” is already open.`);
    const here = ws.holding((d) => autosave.copyOf(d) === id);
    if (here !== undefined) return switchTo(here);
    let notes: string[] = [], copy: Workspace | undefined;
    const end = await request({ name: entry.name, stored: 'copy', loading: 'Opening the local copy…', note: () => notes.join(' ') || undefined,
      get: async () => { const c = await readCopy(id); notes = c.notes; copy = c.workspace; return copy.studies.length ? copy : { ...copy, studies: undefined }; } }); // as with a file: without studies of its own, those that are there stay
    if (end === 'opened' && entry.kind === 'auto') { await autosave.adopt(id, copy); await refresh(); }
  };
  const refresh = async (failed = '') => {
    const now = localSetting();
    let all: LocalEntry[] = [], why = failed;
    try { all = await list(); } catch (e) { if (now.on) why ||= (e as Error).message; }
    setSetting(now); setEntries(all); setProblem(why);
  };
  const tried = async (work: () => Promise<unknown>) => { try { await work(); await refresh(); } catch (e) { await refresh((e as Error).message); } };
  const download = (id: string) => tried(async () => {
    const name = entries?.find((e) => e.id === id)?.name ?? 'analysis';
    said(await saveText(sessionFileName({ name }), async () => { const { workspace: w } = await readCopy(id); try { return sessionText(sessionOf(w, true)); } catch { return sessionText(sessionOf(w, false)); } }));
  });
  const choose = (on: boolean, days: Retention, deleteCopies?: boolean) => tried(async () => {
    // off first, so that no tab writes a copy again
    if (!setLocalSetting({ on, days })) throw Error('This browser keeps no settings for this page, so it cannot keep local copies.');
    setSetting(localSetting()); // at once; the list follows
    if (!on && deleteCopies) await removeAll();
  });

  useEffect(() => {
    let before = autosave.status().state as string;
    const heard = () => {
      const s = autosave.status();
      if (before === 'off' && s.state !== 'off') autosave.add(ws.unsavedAside());
      if (s.state === 'off') ws.markSaved('off');
      else if (s.state === 'local' || s.state === 'failed' || s.state === 'unavailable') ws.markSaved(s.state, s.workspace);
      if (s.problem && s.state !== before) { announce(s.problem); setProblem(s.problem); }
      if (s.state === 'local') setProblem('');
      before = s.state;
    };
    const ends = [autosave.subscribe(heard), autosave.start(() => (ws.get().state === 'clean' ? null : capture()), () => () => {}), onLocalNews(() => void refresh()), ws.subscribe(() => autosave.only(ws.datasets()))];
    link.current = { moved: (to) => { autosave.moved(to); void refresh(); }, touch: autosave.touch };
    void refresh();
    return () => { link.current = null; ends.forEach((f) => f()); };
  }, []);

  const all = entries ?? [], own = autosave.current();
  // an analysis that is open in another tab is not one to go on with here, and with one open in this tab there is none to go back to
  const latest = setting.on && !all.some((e) => e.id === autosave.open()) ? all.find((e) => e.id === own && !e.inUse) ?? all.find((e) => !e.inUse) ?? null : null;
  useEffect(() => onNow({ ...setting, count: all.length, recovery: <ContinueHere entry={latest} onResume={(id) => void resume(id)} onRecent={() => open('recent')} /> }), [setting, entries]);
  return <>
    {dialog === 'recent' && <RecentAnalyses entries={entries} on={setting.on} problem={problem || undefined} onOpen={(id) => void resume(id)} onDownload={(id) => void download(id)}
      onRename={(id, name) => void tried(() => rename(id, name))} onDelete={(id) => void tried(() => remove(id))} onDeleteAll={() => void tried(removeAll)} onSettings={() => open('settings')} onClose={() => open(null)} />}
    {dialog === 'settings' && <LocalSettings on={setting.on} days={setting.days} count={all.length} bytes={all.reduce((n, e) => n + e.bytes, 0)} problem={problem || undefined}
      onSwitch={(on, del) => void choose(on, setting.days, del)} onDays={(days) => void choose(setting.on, days)} onManage={() => open('recent')} onDeleteAll={() => void tried(removeAll)} onClose={() => open(null)} />}
  </>;
}
