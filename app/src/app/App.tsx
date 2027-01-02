// The application shell: holds the loaded data and settings, derives the analysis every view shares (Ctx), runs the
// differential tests, opens sessions and shared links, and lays out header, path of steps, page and settings.
import { hideNamesInKeys } from '../lib/io/checklistKeys';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { exampleDataset } from '../data/example';
import { groupsOf, processDataset } from '../lib/core/process';
import { dataChecks, inputChecks, studyDesign } from '../lib/core/checks';
import { isMissing } from '../lib/core/missing';
import { checkFields, checkSettings } from '../lib/core/settings';
import { defaultSettings, groupsAmong, levelsOf, sortLevels } from '../lib/core/defaults';
import { consensusRows, hitDirection, twoGroupMethods, type MethodResult } from '../lib/methods/da';
import { designMethods } from '../lib/methods/designDA';
import { resolveDesign } from '../lib/core/design';
import { renamedFilters, subsetDataset } from '../lib/core/subset';
import type { Dataset, Settings } from '../lib/core/types';
import { announce } from '../lib/announce';
import type { Study } from '../lib/methods/meta';
import { reportStore } from '../lib/io/report';
import { compareWithSender, contactOf, datasetRef, decodeState, deleteSnapshot, getSnapshot, parseShareHash, type ShareState, type SharedList } from '../lib/io/share';
import { day } from '../lib/io/provenance';
import { cleanColors, cleanLists, cleanStyles, restoreFigurePrefs, settingsOver, type SavedBranch } from '../lib/io/session';
import { RESTORED } from '../lib/io/sessionParts';
import { readNotes, writeNotes } from '../lib/io/checklistKeys';
import { renewCopyNumbers } from '../lib/core/marker';
import { openedCopyNumbers } from '../lib/io/referenceCopyNumbers';
import { readPrefs } from '../lib/io/tabPrefs';
import { Announcer, Experimental, ErrorBoundary, GROUP_COLORS, Logo, OTHER_COLOR, PALETTES, ToolMark, colorStore, FileInput, hideTip, keepDropsOut, LoadingOverlay, LoadingPage, whileLoading } from '../ui';
import { PublicationContext, type Publication } from '../ui/PublicationContext';
import { daProgress, useProgress } from '../workers/progressStore';
import { idOf, sameId } from '../workers/results';
import { stopBackground, useTask } from '../workers/useTask';
import { dropGiven, keptNow, setKept } from './kept';
import { CautionLine } from '../features/compare/Cautions';
import { useWaitingFiles } from '../features/data/uploads';
import Home from '../features/home/Home';
import { ShareBanner, type ShareNotice } from '../features/share/ShareBanner';
import { fetchShared } from '../features/share/openShared';
import { SettingsLine, type DesignSummary } from './SettingsLine';
import { ICON } from './icons';
import { Quick, openFind } from './Quick';
import type { Ctx, RResults, SettingsSection, TabId } from './context';
import { useHeader } from './hooks/useHeader';
import { useTheme } from './hooks/useTheme';
import { needsDifferential, parentOf, tabFromHash, titleOf, viewOf, workflowGroup, worksEmpty, STEPS } from './navigation';
import { Folds } from './Folds';
import { SectionSelect, ViewTabs } from './PageNav';
import { toolsOf } from './viewTools';
import { DataBadge } from './DataBadge';
import { needOf } from './needs';
import { reveal } from './reveal';
import { WayBack } from './wayBack';
import { stepState } from './steps';
import { useDiversity } from './usePhylo';
import { SettingsDrawer, ShareDialog, VIEW, fetchAhead } from './views';
import { PageRail, StepFooter, StepPath, hasRail } from './StepPath';
import { same } from './workspace/changes';
import { parseOpenHash, takeMark } from './workspace/elsewhere';
import type { Back, Workspace } from './workspace/types';
import { useSession } from './workspace/useSession';
import { useSections } from './useSections';

export type { Ctx, RResults, TabId } from './context';

const LISTS_KEY = 'madame-lists';
const storeLists = (l: SharedList[]) => { try { localStorage.setItem(LISTS_KEY, JSON.stringify(l)); } catch { /* private mode */ } };
/** What figures keep in this tab, checked as in a session file. The same choices give the same object, so that comparing is cheap. */
const stored = (key: string, clean: (x: unknown) => unknown) => {
  let from: unknown, value: unknown;
  const get = () => { const now = readPrefs(key); if (now !== from) { from = now; value = clean(now); } return value; };
  get(); // at the start, before another tab can change the storage
  return get;
};
hideNamesInKeys(); // before the first page asks for notes
const figureStyles = stored('madame-figure-style', cleanStyles), figureColors = stored('madame-figure-colors', cleanColors);
const SOURCE = { example: 'example data', public: 'published study', mgnify: 'from MGnify', curated: 'from curatedMetagenomicData', upload: 'your files' } as const;

/** Thin strip at the edge of the header while the differential tests run; reads its progress outside React state. */
function TestsStrip() {
  const f = Math.round(useProgress(daProgress) * 100);
  return <div className="busy-strip" role="progressbar" aria-label="Computing differential abundance" aria-valuemin={0} aria-valuemax={100} aria-valuenow={f} title={`Computing differential abundance… ${f}%`}><i style={{ width: `${f}%` }} /></div>;
}

/** The tools and databases whose files the open page reads. A repository shows its own mark beside its search. */
function WorksWith({ tab }: { tab: TabId }) {
  const ids = toolsOf(tab);
  return ids.length ? <span className="page-aside"><span className="tool-marks-label">Works with</span>{ids.map((t) => <ToolMark key={t} id={t} h={20} link />)}</span> : null;
}

/** data that were changed here, and the same data as they were loaded */
const asLoaded = new WeakMap<Dataset, Dataset>();
const sameData = (a: Dataset, b: Dataset) => same({ ...a, edited: undefined, edits: a.edits?.length ? a.edits : undefined }, { ...b, edited: undefined });
const NO_BRANCHES: SavedBranch[] = [];

export default function App() {
  const [dsAll, setDs] = useState<Dataset>(() => exampleDataset());
  const [st, setStRaw] = useState<Settings>(() => defaultSettings(dsAll));
  const [tab, setTab] = useState<TabId>(() => tabFromHash(location.hash));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [lists, setListsRaw] = useState<SharedList[]>(() => { try { return cleanLists(JSON.parse(localStorage.getItem(LISTS_KEY) || '[]')); } catch { return []; } });
  const setLists = (l: SharedList[]) => { setListsRaw(l); storeLists(l); };
  useEffect(() => { // lists saved in another tab
    const take = (e: StorageEvent) => { if (e.key === LISTS_KEY) try { setListsRaw(cleanLists(JSON.parse(e.newValue || '[]'))); } catch { /* not lists */ } };
    addEventListener('storage', take);
    return () => removeEventListener('storage', take);
  }, []);
  // palette and heatmap scales live in a store shared with every figure's colour panel; the app re-renders on change
  const { palette, version: colorVersion } = useSyncExternalStore(colorStore.subscribe, colorStore.get);
  const choosePalette = (raw: string) => colorStore.set({ palette: Object.prototype.hasOwnProperty.call(PALETTES, raw) ? raw : 'madame' });
  const { theme, next: nextTheme } = useTheme();

  useEffect(() => {
    // A share token is a pending import. Keep the active view until validation succeeds.
    const on = () => { if (!parseShareHash(location.hash) && !parseOpenHash(location.hash)) setTab(tabFromHash(location.hash)); };
    window.addEventListener('hashchange', on);
    on(); // the address may have changed before this began to listen
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const goto = (t: TabId, topic?: string) => { location.hash = topic ? `${t}/${topic}` : t; setTab(t); window.scrollTo({ top: 0 }); };
  const activeTab = useRef(tab);
  activeTab.current = tab;
  const source = datasetRef(dsAll).kind;
  // files that the user downloaded at a repository are named after it
  const sourceName = source === 'upload' && dsAll.provenance ? `from ${dsAll.provenance.repository}` : SOURCE[source];
  const sessionInput = useRef<HTMLInputElement>(null);
  const shownTab = useRef(tab);
  useEffect(() => {
    document.title = titleOf(tab) + ', MADAME';
    // after a change of view the keyboard continues in the new page; on first load it starts at the top
    if (shownTab.current === tab) return;
    shownTab.current = tab;
    if (!document.activeElement?.closest('[role=tablist]')) document.getElementById('main')?.focus({ preventScroll: true });
  }, [tab]);
  useEffect(hideTip, [tab, dsAll]); // the mark under the pointer is gone, and with it the event that hides its tooltip
  // the open part of the settings, and what opened it, so that the keyboard goes back there
  const [settings, setSettings] = useState<SettingsSection | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const openSettings = (section: SettingsSection) => {
    const from = document.activeElement as HTMLElement | null, drawer = document.getElementById('settings');
    if (!drawer?.contains(from)) opener.current = from;
    setSettings(section);
    drawer?.focus({ preventScroll: true }); // when it opens it takes the focus by itself
  };
  const closeSettings = useCallback(() => { setSettings(null); (opener.current?.isConnected ? opener.current : document.querySelector<HTMLElement>('.settings-line .link-btn'))?.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (tab === 'home' || !matchMedia('(min-width: 1240px)').matches) setSettings(null); }, [tab]);
  // raised when a session or link is opened, so that no page keeps choices made for the previous data
  const [opened, setOpened] = useState(0);
  const pageRef = useRef<HTMLDivElement>(null);
  const sections = useSections(pageRef, tab);
  const headerRef = useHeader();

  const setSt = (patch: Partial<Settings>) => setStRaw((s) => ({ ...s, ...patch }));
  const [branches, setBranches] = useState<{dataset: Dataset; items: SavedBranch[]} | null>(null);
  const snapshots = branches?.dataset === dsAll ? branches.items : NO_BRANCHES;
  /** Other parts for the same data: the settings, the branches and the draft stay. */
  const patchDataset = (changed: Dataset) => {
    const d = renewCopyNumbers(dsAll, changed, openedCopyNumbers());
    const first = asLoaded.get(dsAll) ?? dsAll, next = !first.edited && sameData(d, first) ? first : { ...d, edited: true }; // put back to the original values: not changed any more
    asLoaded.set(next, first);
    setBranches((old) => (old?.dataset === dsAll ? { ...old, dataset: next } : old)); setDs(next); reportStore.changed(next);
    if (changed.copyNumbers && !d.copyNumbers) {
      if (st.marker?.copyNumber) setSt({ marker: { ...st.marker, copyNumber: false } });
      if (!pendingShare) setNotice({ kind: 'changed', text: 'The taxonomy has changed, so the 16S copy numbers that belonged to the earlier one were removed. To correct for them, open the table of rrnDB again on Check data › Marker genes.' });
    }
    // names that were changed are followed by the filters, and then by the groups of the comparison
    const filters = renamedFilters(st.filters ?? [], dsAll, next);
    if (filters !== st.filters && filters.length) setSt({ filters });
    const levels = levelsOf(next, st.groupField), gone = (g: string) => !!g && !levels.includes(g) && dsAll.samples.some((s) => dsAll.metadata[s]?.[st.groupField] === g);
    if (!levels.length || !(gone(st.groupA) || gone(st.groupB))) return;
    const groups = groupsAmong(levels, st);
    setSt(groups);
    if (!pendingShare) setNotice({ kind: 'changed', text: `The groups of the comparison have other names now.${groups.groupA && groups.groupB ? ` MADAME compares ${groups.groupB} with ${groups.groupA}.` : ''}` });
  };
  // other data can replace the button that loaded them; the keyboard then goes on at the top of the page
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const id = requestAnimationFrame(() => { if (document.activeElement === document.body) document.getElementById('main')?.focus({ preventScroll: true }); });
    return () => cancelAnimationFrame(id);
  }, [dsAll]);
  const knownTab = (id: string | undefined, fallback: TabId): TabId => { const t = tabFromHash(id ?? ''); return t === 'home' && id !== 'home' ? fallback : t; };

  useEffect(fetchAhead, []);
  useEffect(keepDropsOut, []);

  // ---------- the open workspace, as one thing ----------
  const [draft, setDraft] = useState<Workspace['texts']['draft']>();
  const [rResults, setRResults] = useState<RResults | null>(null);
  const [studies, setStudies] = useState<Study[]>([]);
  const chosen = useMemo(() => [...selected], [selected]);
  const live = useRef<() => Workspace>(null!); // filled below, where the analysis is known
  const session = useSession({
    capture: () => live.current(), knownTab, notice: (n) => setNotice(n),
    put: (w) => {
      setKept(w.kept);
      // Back leads to the page where the data were chosen, but never to a link that would open them again
      if (location.hash !== `#${w.tab}`) history[parseShareHash(location.hash) || parseOpenHash(location.hash) ? 'replaceState' : 'pushState'](null, '', `#${w.tab}`);
      // one step, and drawn at once: who asked for it may put the focus into the new page
      flushSync(() => {
        setOpened((n) => n + 1);
        setDs(w.dataset); setStRaw(w.settings); setSelected(new Set(w.selected)); setBranches({ dataset: w.dataset, items: [...w.branches] });
        setLists([...w.lists]); setDraft(w.texts.draft); setStudies([...w.studies]);
        setRResults(w.rResults && { ...w.rResults, key: RESTORED });
        colorStore.set({ palette: Object.prototype.hasOwnProperty.call(PALETTES, w.palette) ? w.palette : 'madame', ...w.scales });
        setTab(w.tab);
      });
      const stopped = stopBackground(); // a page that was left just now put its calculation there; its result belongs to the analysis before
      restoreFigurePrefs(w);
      // notes that another open analysis of the same study got meanwhile are empty here
      if (w.texts.checklist) writeNotes(w.dataset, { ...Object.fromEntries(Object.keys(readNotes(w.dataset)).map((k) => [k, ''])), ...w.texts.checklist });
      window.dispatchEvent(new HashChangeEvent('hashchange')); // parts of a page that read the address
      window.scrollTo({ top: 0 });
      return stopped;
    },
  }, [dsAll, st, tab, selected, branches, lists, palette, colorVersion, draft, studies, rResults]);
  const { request, saveSession } = session;

  // ---------- shared links ----------
  const [shareOpen, setShareOpen] = useState(false);
  const [notice, setNotice] = useState<ShareNotice | null>(null);
  const [pendingShare, setPendingShare] = useState<ShareState | null>(null);
  const hadWork = useRef(false);
  /** The workspace of a link, with these data. Throws when its settings do not fit them. */
  const withShared = (state: ShareState, base: Dataset): Partial<Workspace> & { dataset: Dataset } => {
    if (state.dataset.samples !== base.samples.length || state.dataset.features !== base.features.length)
      throw Error('Sample or feature counts differ from the shared dataset. Load the original files before applying these settings.');
    const merged = settingsOver(defaultSettings(base), state.settings);
    checkSettings(merged, base);
    checkFields(base, merged);
    return { dataset: base, settings: merged, selected: Array.isArray(state.selected) ? state.selected.filter((t) => typeof t === 'string') : [], lists: cleanLists(state.lists), palette: state.palette, tab: knownTab(state.tab, 'differential') };
  };
  /** The way back in the line of a link. Not for the example that every tab starts with; the Session menu has it in any case. */
  const goBack = (restore: Back | null): Pick<ShareNotice, 'action'> => (restore && hadWork.current ? { action: session.restoreAction(restore) } : {});
  const when = (iso: string) => Number.isNaN(Date.parse(iso)) ? 'on an unknown date' : new Date(iso).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
  const revision = useRef(0); // raised by every link, so that an earlier one that is still loading is dropped
  /** Takes a link that was not opened out of the address, so that a reload does not ask again. */
  const leaveLink = () => { if (parseShareHash(location.hash)) history.replaceState(null, '', '#' + activeTab.current); };

  /** Loads the public data of a link, compares them with those of the sender and applies the settings. */
  const loadShared = (state: ShareState) => {
    const from = contactOf(state.dataset)?.what ?? 'data that come with MADAME', simulated = state.dataset.kind === 'example';
    let verdict: ReturnType<typeof compareWithSender> | null = null, other: { data: Dataset; text: string } | null = null;
    hadWork.current = session.ws.get().state !== 'clean';
    return request({
      name: state.dataset.name || 'The shared analysis', loading: 'Opening the shared analysis…',
      get: async (tell, signal) => {
        const data = await fetchShared(state.dataset, tell, signal);
        if (!data) throw Error('The link holds no data.');
        verdict = simulated ? null : compareWithSender(state.dataset, data);
        // kept with the data, so that the warning reaches the session and the reporting checklist
        const opened: Dataset = verdict?.kind === 'changed' ? { ...data, notes: [`Opened from a shared link on ${day(new Date().toISOString())}. ${verdict.text}`, ...data.notes] } : data;
        if (verdict?.size) { other = { data: opened, text: verdict.text }; throw Error(verdict.text); }
        try { return withShared(state, opened); } catch (e) { if (verdict) other = { data: opened, text: `${verdict.text} The settings in the link do not fit: ${(e as Error).message}` }; throw e; }
      },
      onOpened: (more, restore) => setNotice({ kind: verdict?.kind === 'changed' ? 'changed' : 'opened', ...goBack(restore), text: [`Opened from a shared link (created ${when(state.created)}): ${simulated ? 'the built-in example' : from}, with the sender’s settings.`, verdict?.text, more].filter(Boolean).join(' ') }),
      onError: (e) => {
        leaveLink();
        if (other) { const { data, text } = other; setNotice({ kind: 'changed', text: `${text} The sender’s settings were not applied, and your open data are still there.`, action: { label: 'Open the data with default settings', run: () => { void request({ name: data.name, tab: 'check', get: () => ({ dataset: data }), onOpened: (more, restore) => setNotice({ kind: 'changed', text: `${text} The data are open with default settings. ${more}`.trim(), ...goBack(restore) }) }); } } }); }
        else setNotice({ kind: 'error', text: `Could not open the shared link: ${(e as Error).message}`, action: contactOf(state.dataset) ? { label: 'Try again', run: () => { void loadShared(state); } } : undefined });
      },
    }).then((end) => { if (end === 'cancelled' && !contactOf(state.dataset)) leaveLink(); });
  };

  /** An address that another tab made for a study: opened at once after a click in MADAME, and only after a question for a link from elsewhere. */
  const openAddress = (asked: NonNullable<ReturnType<typeof parseOpenHash>>) => {
    const ours = takeMark(location.hash);
    history.replaceState(null, '', `#${'tab' in asked ? asked.tab : 'data'}`);
    if ('problem' in asked) { setTab('data'); setNotice({ kind: 'error', text: asked.problem }); return; }
    const { ref, tab: page } = asked, contact = contactOf(ref);
    const open = () => request({ name: contact?.what ?? 'The study of this link', tab: page, loading: 'Opening the study…',
      get: async (tell, signal) => { const d = await fetchShared(ref, tell, signal); if (!d) throw Error('The link holds no data.'); return { dataset: d }; },
      onOpened: () => setNotice(null), onError: (e) => { history.replaceState(null, '', '#data'); setTab('data'); setNotice({ kind: 'error', text: `Could not open the study: ${(e as Error).message}`, action: { label: 'Try again', run: () => { void open(); } } }); } });
    if (ours || !contact) void open();
    else setNotice({ kind: 'ask', text: `This link loads ${contact.what}. Nothing was asked there yet. If you open it, ${contact.seen}; nothing about your own data is sent.`, action: { label: 'Open', run: () => { void open(); } } });
  };

  useEffect(() => {
    const openLink = () => {
      const address = parseOpenHash(location.hash);
      if (address) return openAddress(address);
      const link = parseShareHash(location.hash);
      if (link) return whileLoading('Opening the shared analysis…', () => openShared(link));
      ++revision.current; // the user has gone elsewhere
    };
    const openShared = async (link: NonNullable<ReturnType<typeof parseShareHash>>) => {
      const current = ++revision.current;
      setPendingShare(null);
      setNotice(null);
      try {
        if (link.kind === 'settings') {
          const state = await decodeState(link.token), d = state.dataset, contact = contactOf(d);
          if (current !== revision.current) return;
          if (d.kind === 'upload') {
            setPendingShare(state);
            history.replaceState(null, '', '#data');
            setTab('data');
            setNotice({ kind: 'settings-only', text: `This link carries settings only, not data. Load the same files (“${d.name}”, ${d.samples} samples × ${d.features} features) under Load data, then apply the shared settings to reproduce the analysis.` });
          } else if (contact) {
            setNotice({ kind: 'ask', text: `This link loads ${contact.what}. Nothing was asked there yet. If you open it, ${contact.seen}; nothing about your own data is sent.`, action: { label: 'Open', run: () => { void loadShared(state); } } });
          } else void loadShared(state);
        } else {
          const snap = await getSnapshot(link.id);
          if (current !== revision.current) return;
          const checked = (await import('../lib/io/readSession')).parseSession(JSON.stringify({ madame: 'session', version: 1, dataset: snap.dataset, settings: snap.state.settings }));
          const data = { ...checked.dataset, notes: [`Opened from a shared snapshot (stored until ${when(snap.expiresAt)}).`, ...checked.dataset.notes] };
          hadWork.current = session.ws.get().state !== 'clean';
          void request({ name: data.name, loading: 'Opening the shared analysis…', get: () => withShared(snap.state, data),
            onError: (e) => { leaveLink(); setNotice({ kind: 'error', text: `Could not open the shared link: ${(e as Error).message}` }); },
            onOpened: (more, restore) => {
          if (link.del) setNotice({ kind: 'delete-offer', text: `You opened the delete link of this snapshot (stored until ${when(snap.expiresAt)}). Delete it from the server?`, snapshot: { id: link.id, token: link.del } });
          else setNotice({ kind: 'opened', text: `Opened from a shared snapshot (created ${when(snap.createdAt)}, available until ${when(snap.expiresAt)}). ${more}`.trim(), ...goBack(restore) });
            } }).then((end) => { if (end === 'cancelled') leaveLink(); });
        }
      } catch (e) {
        if (current === revision.current) {
          leaveLink();
          setNotice({ kind: 'error', text: `Could not open the shared link: ${(e as Error).message}` });
        }
      }
    };
    void openLink();
    window.addEventListener('hashchange', openLink);
    return () => { ++revision.current; window.removeEventListener('hashchange', openLink); };
  }, []);

  // sample subset (metadata rules + manual exclusions) applied before any processing
  const cut = [st.filters, st.excluded, st.removedFeatures, st.viralFilter, st.minBreadth, st.lengthNorm, st.magQuality, st.marker, st.absolute], rest = [st.rank, st.minPrevalence, st.minRelAbundance, st.minDepth, st.normalisation, st.absolute, st.minCount, st.minCountPrev, st.varFilter, st.varDrop];
  // the same data with the same settings, also after another analysis was open: then finished results are found again
  const ds = useMemo(() => sameId(subsetDataset(dsAll, st), idOf(dsAll), cut), [dsAll, ...cut]);
  const proc = useMemo(() => sameId(processDataset(ds, st), idOf(ds), rest), [ds, ...rest]);
  const groups = useMemo(() => (st.groupField ? groupsOf(ds, proc.samples, st.groupField) : new Map([['All', proc.samples.map((_, j) => j)]])), [ds, proc, st.groupField]);
  const levels = useMemo(() => { const order = sortLevels([...groups.keys()].filter((l) => !isMissing(l))); return [...groups.keys()].sort((a, b) => (a === st.groupA ? -1 : b === st.groupA ? 1 : a === st.groupB ? -1 : b === st.groupB ? 1 : Number(isMissing(a)) - Number(isMissing(b)) || order.indexOf(a) - order.indexOf(b))); }, [groups, st.groupA, st.groupB]);
  const idxA = st.groupA ? groups.get(st.groupA) ?? [] : [];
  const idxB = st.groupB ? groups.get(st.groupB) ?? [] : [];
  const designInfo = useMemo(() => resolveDesign(ds, proc, st), [st.design, st.groupField, st.groupA, st.groupB, proc, ds]);
  // Object identity distinguishes uploads with identical sample names and dimensions.
  useEffect(() => { reportStore.open(dsAll); }, [dsAll]);
  const analysisKey = JSON.stringify([idOf(proc), st.alpha, st.groupField, st.groupA, st.groupB, st.design]);
  live.current = () => { const { seq, div } = colorStore.get(); return {
    dataset: dsAll, settings: st, tab, selected: chosen, branches: snapshots, lists, palette, scales: { seq, div }, kept: keptNow(), figureStyles: figureStyles(), figureColors: figureColors(),
    texts: { draft, checklist: readNotes(dsAll) }, figures: reportStore.waiting(dsAll), studies, rResults: rResults?.key === analysisKey || rResults?.key === RESTORED ? rResults : null }; };
  // R results from a file or from the previous analysis belong to the analysis that was put in place together with them
  useEffect(() => { if (rResults?.key === RESTORED) setRResults({ ...rResults, key: analysisKey }); }, [rResults, analysisKey]);
  const daKey = analysisKey;
  const histories = useRef(new WeakMap<Dataset, {at: string; settings: Settings}[]>()).current; // each open analysis has its own
  useEffect(() => {
    const changes = histories.get(dsAll) ?? [];
    histories.set(dsAll, changes);
    if (changes[changes.length-1]?.settings !== st) {
      changes.push({at: new Date().toISOString(), settings: st});
      if (changes.length > 100) changes.shift();
    }
  }, [st, dsAll]);
  const daTask = useTask('differential', () => {
    if (designInfo?.ok) return { proc, alpha: st.alpha, design: { d: designInfo.d, col: designInfo.col } };
    if (designInfo) return null;
    return st.groupField && st.groupA !== st.groupB && idxA.length >= 2 && idxB.length >= 2 && proc.taxa.length > 1 ? { proc, alpha: st.alpha, idxA, idxB } : null;
  }, daKey, { auto: needsDifferential(tab), retain: true, progress: daProgress });
  const daBase = daTask.data;
  // merge R-package results (same taxa, same contrast) into the consensus as extra methods
  const baseDefs = useMemo(() => designInfo?.ok ? designMethods(proc.isRelative,designInfo.d.terms.some(t=>t.type==='block')) : twoGroupMethods(proc.isRelative), [designInfo, proc.isRelative]);
  const includeR = !proc.isRelative && rResults?.include && rResults.key === analysisKey;
  const methods = includeR ? [...baseDefs, ...rResults.defs] : baseDefs;
  const da = useMemo(() => {
    if (!daBase || !includeR) return daBase;
    const res: Record<string, MethodResult[]> = {};
    for (const m of baseDefs) { res[m.id] = new Array(proc.taxa.length); daBase.forEach((r) => (res[m.id][r.index] = r.methods[m.id])); }
    Object.assign(res, rResults.res);

    const meanA = new Array(proc.taxa.length), meanB = new Array(proc.taxa.length);
    daBase.forEach((r) => { meanA[r.index] = r.meanA; meanB[r.index] = r.meanB; });
    return consensusRows(proc, methods, res, st.alpha, meanA, meanB);
  }, [daBase, rResults, analysisKey, designInfo]);
  const contrast = designInfo?.ok && designInfo.numeric
    ? { a: `low ${designInfo.main}`, b: `high ${designInfo.main}`, title: `${designInfo.label}`, numeric: true }
    : designInfo?.ok && st.design?.mainAsFactor
      ? { a: `${designInfo.main} ${st.groupA}`, b: `${designInfo.main} ${st.groupB}`, title: `${designInfo.main} ${st.groupB} vs ${designInfo.main} ${st.groupA}`, numeric: false }
      : { a: st.groupA, b: st.groupB, title: `${st.groupB} vs ${st.groupA}`, numeric: false };

  const colorMap = useMemo(() => {
    const m = new Map<string, string>();
    levels.filter((l) => !isMissing(l)).forEach((l, i) => m.set(l, GROUP_COLORS[i % GROUP_COLORS.length])); // samples without a value stay grey
    return m;
  }, [levels, palette, colorVersion]);
  const sampleGroupArr = useMemo(() => {
    const arr: string[] = new Array(proc.samples.length).fill('');
    groups.forEach((idx, g) => idx.forEach((j) => (arr[j] = g)));
    return arr;
  }, [groups, proc]);

  const div = useDiversity(ds, proc, st);
  const [focus, setFocus] = useState({ samples: '', taxa: '', revision: 0 });
  useEffect(() => { setBranches((old) => (old?.dataset === dsAll ? old : null)); setFocus({ samples: '', taxa: '', revision: 0 }); }, [dsAll]);

  // ---------- the guided path ----------
  // steps opened for these data; loading other data starts the path again
  const [seen, setSeen] = useState<{ name: string; steps: ReadonlySet<string> }>({ name: '', steps: new Set() });
  const dataName = `${dsAll.name}|${dsAll.samples.length}`; // edits of the same data keep the progress
  useEffect(() => {
    const id = workflowGroup(tab);
    setSeen((old) => { const steps = old.name === dataName ? old.steps : new Set<string>(); return old.name === dataName && steps.has(id) ? old : { name: dataName, steps: new Set([...steps, id]) }; });
  }, [tab, dataName]);
  const comparable = designInfo ? designInfo.ok : !!st.groupField && st.groupA !== st.groupB && idxA.length >= 2 && idxB.length >= 2;
  const fitted = useMemo(() => (designInfo?.ok ? { d: designInfo.d, col: designInfo.col, label: designInfo.label } : null), [designInfo]);
  const review = useMemo(() => {
    const checks = dataChecks({ dsAll, ds, proc, st, idxA, idxB });
    return { input: inputChecks(checks), design: studyDesign({ proc, ds, st, idxA, idxB, design: fitted }, checks, comparable) };
  }, [dsAll, ds, proc, st, idxA, idxB, fitted, comparable]);
  const need = (t: TabId) => needOf(t, { dsAll, ds, st, twoGroups: comparable && !contrast.numeric, studies: studies.length });
  const waiting = useWaitingFiles(dsAll).length;
  const facts = { waiting, example: source === 'example', samples: proc.samples.length, visited: seen.steps, ...review,
    contrast: comparable ? contrast.title : '', hits: da ? da.filter((r) => hitDirection(r, methods, st.alpha) !== 'ns').length : null };
  // what a change of the settings did, for screen readers: only the sentences that are new
  const said = useRef<string[]>([]);
  useEffect(() => {
    if (daTask.busy) return;
    const now = [`${proc.samples.length} of ${dsAll.samples.length} samples and ${proc.taxa.length} ${proc.taxa.length === 1 ? 'taxon' : 'taxa'} are analysed.`, comparable ? `Comparing ${contrast.title}.` : '',
      facts.hits === null ? '' : `${facts.hits} ${facts.hits === 1 ? 'taxon' : 'taxa'} listed.`, selected.size ? `${selected.size} selected.` : 'Nothing selected.'];
    const id = window.setTimeout(() => {
      const fresh = said.current.length ? now.filter((s) => s && !said.current.includes(s)) : [];
      said.current = now;
      if (fresh.length) announce(fresh.join(' '));
    }, 500);
    return () => clearTimeout(id);
  }, [proc, contrast.title, comparable, selected, facts.hits, daTask.busy]);
  const states = Object.fromEntries(STEPS.map((g) => [g.id, stepState(g.id, facts)]));

  // What a page that was left still wants to change, for example with a file that it was reading, belongs to the analysis before: dropped.
  const openedNow = useRef(opened);
  openedNow.current = opened;
  const own = <A extends unknown[]>(f: (...a: A) => void, reads?: true) => (...a: A) => { if (openedNow.current === opened) f(...a); else if (reads) session.dropped(); };
  const set = useMemo(() => ({ selected: own(setSelected), rResults: own(setRResults, true), studies: own(setStudies, true), draft: own(setDraft), settings: own(setStRaw) }), [opened]);
  const ctx: Ctx = {
    methods, snapshots, saveSnapshot: own((x) => setBranches({ dataset: dsAll, items: [x, ...snapshots].slice(0, 20) })), restore: set.settings,
    focused: focus, focus: (k, x, here) => setFocus((f) => (here && f[k] === x ? f : { ...f, [k]: x, revision: here ? f.revision : f.revision + 1 })),
    div, patchDataset: own(patchDataset, true), history: () => histories.get(dsAll) ?? [], daStatus: { cancel: daTask.cancel, run: daTask.run, busy: daTask.busy, error: daTask.error },
    ds, dsAll, st, proc, groups, levels, idxA, idxB, da, selected, setSelected: set.selected,
    toggle: (t) => {
      setSelected((old) => { const s = new Set(old); if (!s.delete(t)) s.add(t); return s; });
      if (!selected.has(t)) setFocus((f) => ({ ...f, taxa: t })); // the next page opens at it
    },
    groupColor: (l) => colorMap.get(l) ?? OTHER_COLOR,
    sampleGroup: (j) => sampleGroupArr[j],
    requestWorkspace: request, draft, setDraft: set.draft, setSt: own(setSt), goto, need, review, saveSession, share: () => setShareOpen(true), lists,
    open: ({ tab: to, topic, ...place }) => { goto(to, topic); reveal(() => (activeTab.current === to ? pageRef.current : null), place); },
    setLists: own(setLists), palette, contrast, rResults, setRResults: set.rResults, analysisKey, studies, setStudies: set.studies,
    openSettings,
    design: fitted,
  };

  // figures ask for the methods text when they are exported; a stable function keeps them from re-rendering with ctx
  const latest = useRef({ ctx, tab });
  latest.current = { ctx, tab };
  const publication = useRef<Publication>({
    methods: async (figure) => { const { ctx: c, tab: t } = latest.current; return (await import('../features/reproduce/manuscript')).manuscript(c, t === 'differential', [figure], false).text; },
    settings: () => latest.current.ctx.st }).current;
  const design: DesignSummary | null = !designInfo ? null : designInfo.ok
    ? { formula: designInfo.d.formula, n: designInfo.d.samples.length, dropped: designInfo.d.dropped, label: designInfo.label }
    : { formula: '', n: 0, dropped: 0, label: '', error: designInfo.error };

  return (
    <>
      <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus({ preventScroll: true }); window.scrollTo({ top: 0 }); }}>Skip to content</a>
      <Announcer />
      <header className={tab === 'home' ? 'topbar plain' : 'topbar'} ref={headerRef}>
        <div className="bar">
          <a className="brand" href="#home" onClick={(e) => { e.preventDefault(); goto('home'); }}><Logo /></a>
          {tab !== 'home' && <DataBadge ctx={ctx} source={sourceName} others={session.analyses.length - 1} showAnalyses={session.showAnalyses} />}
          <Quick ctx={ctx} />
          {session.menu(() => sessionInput.current?.click())}
          <FileInput inputRef={sessionInput} kind="session" hidden onFiles={([f]) => { void session.openSession(f); }} />
          <button className="bar-btn" title="Share this analysis as a link" aria-label="Share this analysis" onClick={() => setShareOpen(true)}>{ICON.share}<span className="label">Share</span></button>
          <button className="bar-btn" title="Help on this page" aria-label="Help" aria-current={tab === 'help' ? 'page' : undefined} onClick={() => (tab === 'home' || tab === 'help' || tab === 'about' || tab === 'licences' ? goto('help') : goto('help', tab))}>{ICON.help}<span className="label">Help</span></button>
          <button className="bar-btn" title="About MADAME: last update and how to cite" aria-label="About" aria-current={tab === 'about' ? 'page' : undefined} onClick={() => goto('about')}>{ICON.about}<span className="label">About</span></button>
          <button className="bar-btn" aria-label={`Theme: ${theme}`} title={`Theme: ${theme}. Click for light, dark or automatic (as your system)`} onClick={nextTheme}>{ICON[theme]}</button>
        </div>
        {tab !== 'home' && <StepPath tab={tab} goto={goto} states={states} need={need} find={openFind} />}
        {daTask.busy && <TestsStrip />}
      </header>
      <LoadingOverlay />
      {session.faces}
      {notice && (
        <ShareBanner notice={notice} onClose={() => { leaveLink(); setNotice(null); setPendingShare(null); }}
          onApply={pendingShare ? () => { // shown with the line of this link only
            const verdict = pendingShare.dataset.check && dsAll.provenance ? compareWithSender(pendingShare.dataset, dsAll) : null;
            try {
              // other settings for the open data, so nothing is replaced: the branches, the draft and the studies stay
              const w = withShared(pendingShare, dsAll);
              setStRaw(w.settings!); setSelected(new Set(w.selected)); setLists([...lists, ...w.lists!.filter((l) => !lists.some((o) => o.id === l.id))]);
              if (w.palette) choosePalette(w.palette);
              setPendingShare(null); goto(w.tab!);
              setNotice({ kind: verdict?.kind === 'changed' ? 'changed' : 'opened', text: `Shared settings applied. ${verdict?.text ?? 'Verify that the input files match the original study.'}` });
            } catch (e) { setNotice({ kind: 'settings-only', text: (e as Error).message }); }
          } : undefined}
          onDelete={notice.snapshot ? async () => {
            try { await deleteSnapshot(notice.snapshot!.id, notice.snapshot!.token); setNotice({ kind: 'deleted', text: 'Snapshot deleted from the server. The data stay open in this tab until you leave.' }); }
            catch (e) { setNotice({ kind: 'error', text: `Could not delete: ${(e as Error).message}` }); }
          } : undefined} />
      )}
      {shareOpen && <ErrorBoundary onSave={saveSession}><Suspense><ShareDialog saveSession={saveSession} input={{ ds: dsAll, st, tab, selected, lists, palette }} onClose={() => setShareOpen(false)} /></Suspense></ErrorBoundary>}

      {tab === 'home' ? <main id="main" tabIndex={-1}><Home ctx={ctx} recovery={session.recovery} /></main> : (
      <div className={hasRail(tab) ? 'workspace with-rail' : 'workspace'}>
        {hasRail(tab) && <PageRail tab={tab} goto={goto} need={need} sections={sections} />}
        <main className="main" id="main" tabIndex={-1}>
          {tab !== 'help' && <>
            <div className="page-head">
              <div><h1>{titleOf(parentOf(tab))}</h1>{viewOf(tab).experimental && <Experimental>{viewOf(tab).experimental!}</Experimental>}<p>{viewOf(tab).blurb}</p></div>
              <WorksWith tab={tab} />
            </div>
            <SettingsLine tab={tab} ctx={ctx} design={design} open={settings} />
            {!proc.samples.length && <div className="note" role="alert">No samples remain. <button className="link-btn" onClick={() => openSettings('data')}>Change the filters</button> or <button className="link-btn" onClick={() => { setStRaw(defaultSettings(dsAll)); document.getElementById('main')?.focus(); }}>restore the settings these data started with</button>.</div>}
          </>}
          <WayBack ctx={ctx} tab={tab} />
          <ViewTabs tab={tab} goto={goto} />
          <CautionLine ctx={ctx} tab={tab} />
          {!hasRail(tab) && <SectionSelect sections={sections} />}
          {tab !== 'help' && tab !== 'about' && tab !== 'licences' && sections.cards.length > 1 && <Folds cards={sections.cards} tab={tab} />}
          <div className="page" ref={pageRef}>
            <PublicationContext.Provider value={publication}>
              <ErrorBoundary key={opened} resetKey={`${tab}|${dsAll.name}`} onSave={saveSession} onBroken={dropGiven}>
                <Suspense fallback={<LoadingPage text="Opening the page…" />}>
                  {!proc.samples.length && !worksEmpty(tab)
                    ? <div className="card"><h2>Nothing to analyse yet</h2>
                      <button className="btn" onClick={() => goto('check')}>See which samples are left out</button></div>
                    : VIEW[tab](ctx)}
                </Suspense>
              </ErrorBoundary>
            </PublicationContext.Provider>
          </div>
          <StepFooter tab={tab} goto={goto} />
        </main>
      </div>
      )}
      {settings && <ErrorBoundary onSave={saveSession}><Suspense><SettingsDrawer ctx={ctx} design={design} section={settings} show={setSettings} close={closeSettings} choosePalette={choosePalette} /></Suspense></ErrorBoundary>}
      <footer className="footer">MADAME, Pavlopoulos lab. Your data are analysed in this browser. They leave it only when you share them or use an online service. <a href="#about" aria-current={tab === 'about' ? 'page' : undefined} onClick={(e) => { e.preventDefault(); goto('about'); }}>About MADAME</a> <a href="#licences" aria-current={tab === 'licences' ? 'page' : undefined} onClick={(e) => { e.preventDefault(); goto('licences'); }}>Data sources &amp; licences</a></footer>
    </>
  );
}
