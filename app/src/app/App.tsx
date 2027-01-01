// The application shell: holds the loaded data and settings, derives the analysis every view shares (Ctx), runs the
// differential tests, opens sessions and shared links, and lays out header, path of steps, page and settings.
import { hideNamesInKeys } from '../lib/io/checklistKeys';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { exampleDataset } from '../data/example';
import { groupsOf, processDataset } from '../lib/core/process';
import { dataChecks, inputChecks, studyDesign } from '../lib/core/checks';
import { isMissing } from '../lib/core/missing';
import { checkFields, checkSettings } from '../lib/core/settings';
import { defaultSettings } from '../lib/core/defaults';
import { consensusRows, hitDirection, twoGroupMethods, type MethodResult } from '../lib/methods/da';
import { designMethods } from '../lib/methods/designDA';
import { resolveDesign } from '../lib/core/design';
import { subsetDataset } from '../lib/core/subset';
import type { Dataset, Settings } from '../lib/core/types';
import { announce } from '../lib/announce';
import type { Study } from '../lib/methods/meta';
import { reportStore } from '../lib/io/report';
import { datasetRef, decodeState, deleteSnapshot, getSnapshot, parseShareHash, type ShareState, type SharedList } from '../lib/io/share';
import { buildSession, cleanLists, parseSession, restoreFigurePrefs, sessionFileName, type SavedBranch } from '../lib/io/session';
import { download } from '../lib/io/export';
import { fileMessage, readFile } from '../lib/core/files';
import { Announcer, Experimental, ErrorBoundary, GROUP_COLORS, Logo, OTHER_COLOR, PALETTES, ToolMark, colorStore, FileInput, hideTip, LoadingOverlay, LoadingPage, whileLoading } from '../ui';
import { PublicationContext, type Publication } from '../ui/PublicationContext';
import { daProgress, useProgress } from '../workers/progressStore';
import { stopBackground, useTask } from '../workers/useTask';
import { forgetKept } from './kept';
import { CautionLine } from '../features/compare/Cautions';
import { useWaitingFiles } from '../features/data/uploads';
import Home from '../features/home/Home';
import { ShareBanner, type ShareNotice } from '../features/share/ShareBanner';
import { SettingsLine, type DesignSummary } from './SettingsLine';
import { ICON } from './icons';
import { Quick, openFind } from './Quick';
import type { Ctx, RResults, SettingsSection, TabId } from './context';
import { useHeader } from './hooks/useHeader';
import { useTheme } from './hooks/useTheme';
import { needsDifferential, parentOf, tabFromHash, viewOf, workflowGroup, worksEmpty, STEPS } from './navigation';
import { Folds } from './Folds';
import { SectionSelect, ViewTabs } from './PageNav';
import { VIEW_TOOLS } from './viewTools';
import { DataBadge } from './DataBadge';
import { needOf } from './needs';
import { reveal } from './reveal';
import { stepState } from './steps';
import { useDiversity } from './usePhylo';
import { SettingsDrawer, ShareDialog, VIEW, fetchAhead } from './views';
import { PageRail, StepFooter, StepPath, hasRail } from './StepPath';
import { SessionButtons } from './SessionButtons';
import { useSections } from './useSections';

export type { Ctx, RResults, TabId } from './context';

const LISTS_KEY = 'madame-lists';
const storeLists = (l: SharedList[]) => { try { localStorage.setItem(LISTS_KEY, JSON.stringify(l)); } catch { /* private mode */ } };
/** Adds lists from a session or a shared link next to the user's own ones; never replaces any. */
const mergeLists = (own: SharedList[], incoming: SharedList[]) => {
  const merged = [...own, ...cleanLists(incoming).filter((l) => !own.some((o) => o.id === l.id))];
  storeLists(merged);
  return merged;
};
const SOURCE = { example: 'example data', public: 'published study', mgnify: 'from MGnify', upload: 'your files' } as const;

/** Thin strip at the edge of the header while the differential tests run; reads its progress outside React state. */
function TestsStrip() {
  const f = Math.round(useProgress(daProgress) * 100);
  return <div className="busy-strip" role="progressbar" aria-label="Computing differential abundance" aria-valuemin={0} aria-valuemax={100} aria-valuenow={f} title={`Computing differential abundance… ${f}%`}><i style={{ width: `${f}%` }} /></div>;
}

let procCounter = 0;

/** Saved settings over the defaults of their data. A load that was taken off stays off, although an example may start with one. */
const settingsOver = ({ absolute: _, ...defaults }: Settings, saved: Partial<Settings>): Settings => ({ ...defaults, ...saved });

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
    const on = () => { if (!parseShareHash(location.hash)) setTab(tabFromHash(location.hash)); };
    window.addEventListener('hashchange', on);
    on(); // the address may have changed before this began to listen
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const goto = (t: TabId, topic?: string) => { location.hash = topic ? `${t}/${topic}` : t; setTab(t); window.scrollTo({ top: 0 }); };
  const activeTab = useRef(tab);
  activeTab.current = tab;
  const source = datasetRef(dsAll).kind;
  const sessionInput = useRef<HTMLInputElement>(null);
  const shownTab = useRef(tab);
  useEffect(() => {
    document.title = viewOf(tab).label + ', MADAME';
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
  const loadDataset = (d: Dataset) => { stopBackground(); forgetKept(); setDs(d); setStRaw(defaultSettings(d)); setSelected(new Set()); };
  const patchDataset = (d: Dataset) => setDs({ ...d, edited: true });
  // other data can replace the button that loaded them; the keyboard then goes on at the top of the page
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const id = requestAnimationFrame(() => { if (document.activeElement === document.body) document.getElementById('main')?.focus({ preventScroll: true }); });
    return () => cancelAnimationFrame(id);
  }, [dsAll]);
  const [branches, setBranches] = useState<{dataset: Dataset; items: SavedBranch[]} | null>(null);
  const snapshots = branches?.dataset === dsAll ? branches.items : [];

  /** Puts a checked, restored analysis in place. Callers validate first, so a bad file never disturbs the current work. */
  const restore = (r: { dataset?: Dataset | null; settings: Settings; selected?: string[]; lists?: SharedList[]; palette?: string; tab: TabId }) => {
    stopBackground(); forgetKept();
    setOpened((n) => n + 1);
    if (r.dataset) setDs(r.dataset);
    setStRaw(r.settings);
    setSelected(new Set(r.selected ?? []));
    if (r.lists?.length) setListsRaw((own) => mergeLists(own, r.lists!));
    if (r.palette) choosePalette(r.palette);
    history.replaceState(null, '', `#${r.tab}`);
    setTab(r.tab);
  };
  const knownTab = (id: string | undefined, fallback: TabId): TabId => { const t = tabFromHash(id ?? ''); return t === 'home' && id !== 'home' ? fallback : t; };

  useEffect(fetchAhead, []);
  useEffect(() => hideNamesInKeys(), []);

  // ---------- session files ----------
  // the browser asks before a reload or a closed tab throws away data that are not in a file yet
  const saved = useRef<{ ds: Dataset; st: Settings } | null>(null);
  useEffect(() => {
    if (source !== 'upload' && !dsAll.edited) return;
    const ask = (e: BeforeUnloadEvent) => { if (saved.current?.ds !== dsAll || saved.current.st !== st) e.preventDefault(); };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [source, dsAll, st]);
  const saveSession = () => {
    saved.current = { ds: dsAll, st };
    const s = buildSession({ ds: dsAll, st, tab, selected, lists, palette, snapshots });
    download(sessionFileName(dsAll), JSON.stringify(s), 'application/json');
  };
  const openSession = async (f: File) => {
    try {
      const j = parseSession(await readFile(f, 'session'));
      const defaults = defaultSettings(j.dataset);
      const st0 = settingsOver(defaults, j.settings); // before setDs, so a failure leaves the current analysis
      checkSettings(st0, j.dataset);
      const items = (j.snapshots ?? []).map(branch => {
        const settings = settingsOver(defaults, branch.settings);
        checkSettings(settings, j.dataset);
        return { ...branch, settings };
      });
      setBranches({ dataset: j.dataset, items });
      restore({ dataset: j.dataset, settings: st0, selected: j.selected, lists: Array.isArray(j.lists) ? (j.lists as SharedList[]) : [], palette: j.palette, tab: knownTab(j.tab, 'data') });
      restoreFigurePrefs(j);
      saved.current = { ds: j.dataset, st: st0 };
      setNotice({ kind: 'opened', text: `Opened the session${Number.isNaN(Date.parse(j.created)) ? '' : ` saved on ${new Date(j.created).toLocaleString('en-GB')}`}: ${j.dataset.name}, with its settings and figure styles.` });
    } catch (e) { setNotice({ kind: 'error', text: `Could not open the session ${fileMessage(f, e)}` }); }
  };

  // ---------- shared links ----------
  const [shareOpen, setShareOpen] = useState(false);
  const [notice, setNotice] = useState<ShareNotice | null>(null);
  const [pendingShare, setPendingShare] = useState<ShareState | null>(null);
  const applyShared = (state: ShareState, data: Dataset | null) => {
    const base = data ?? dsAll;
    const merged = settingsOver(defaultSettings(base), state.settings);
    checkSettings(merged, base);
    checkFields(base, merged);
    if (state.dataset.samples !== base.samples.length || state.dataset.features !== base.features.length)
      throw Error('Sample or feature counts differ from the shared dataset. Load the original files before applying these settings.');
    restore({ dataset: data, settings: merged, selected: Array.isArray(state.selected) ? state.selected.filter((t) => typeof t === 'string') : [], lists: state.lists, palette: state.palette, tab: knownTab(state.tab, 'differential') });
  };
  useEffect(() => {
    let revision = 0;
    const openLink = () => (parseShareHash(location.hash) ? whileLoading('Opening the shared analysis…', openShared) : openShared());
    const openShared = async () => {
      const current = ++revision;
      const link = parseShareHash(location.hash);
      if (!link) { setNotice(old => old?.kind === 'loading' ? null : old); return; }
      setPendingShare(null);
      const when = (iso: string) => Number.isNaN(Date.parse(iso)) ? 'on an unknown date' : new Date(iso).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
      setNotice({ kind: 'loading', text: 'Opening shared analysis…' });
      try {
        if (link.kind === 'settings') {
          const state = await decodeState(link.token);
          if (current !== revision) return;
          const d = state.dataset;
          if (d.kind === 'example') {
            const { tutorialDataset } = await import('../features/data/tutorials');
            if (current !== revision) return;
            const example = tutorialDataset(d.example ?? 'ibd');
            if (d.name !== example.name) throw Error('This link refers to a different tutorial version. Open the saved session instead.');
            applyShared(state, example);
            setNotice({ kind: 'opened', text: `Opened from a shared link (created ${when(state.created)}): the built-in example with the sender's settings, selection and view.` });
          } else if (d.kind === 'public') {
            setNotice({ kind: 'loading', text: 'Opening shared analysis: loading the public example…' });
            const { loadPublicExample } = await import('../lib/io/publicExamples');
            if (current !== revision) return;
            const dataset = await loadPublicExample(d.id);
            if (current !== revision) return;
            applyShared(state, dataset);
            setNotice({ kind: 'opened', text: `Opened from a shared link (created ${when(state.created)}): a public example dataset with the sender's settings.` });
          } else if (d.kind === 'mgnify') {
            setNotice({ kind: 'loading', text: `Opening shared analysis: downloading ${d.mgys} from MGnify…` });
            const { importMgnify } = await import('../lib/io/remote');
            if (current !== revision) return;
            const dataset = await importMgnify(d.accession, d.mgys, d.studyName, d.tableUrl, d.label);
            if (current !== revision) return;
            applyShared(state, dataset);
            setNotice({ kind: 'opened', text: `Opened from a shared link (created ${when(state.created)}): MGnify ${d.mgys}, re-downloaded from MGnify, with the sender's settings.` });
          } else {
            setPendingShare(state);
            history.replaceState(null, '', '#data');
            setTab('data');
            setNotice({ kind: 'settings-only', text: `This link carries settings only, not data. Load the same files (“${d.name}”, ${d.samples} samples × ${d.features} features) on this page, then apply the shared settings to reproduce the analysis.` });
          }
        } else {
          const snap = await getSnapshot(link.id);
          if (current !== revision) return;
          const checked = parseSession(JSON.stringify({ madame: 'session', version: 1, dataset: snap.dataset, settings: snap.state.settings }));
          applyShared(snap.state, { ...checked.dataset, notes: [`Opened from a shared snapshot (stored until ${when(snap.expiresAt)}).`, ...checked.dataset.notes] });
          if (link.del) setNotice({ kind: 'delete-offer', text: `You opened the delete link of this snapshot (stored until ${when(snap.expiresAt)}). Delete it from the server?`, snapshot: { id: link.id, token: link.del } });
          else setNotice({ kind: 'opened', text: `Opened from a shared snapshot (created ${when(snap.createdAt)}, available until ${when(snap.expiresAt)}).` });
        }
      } catch (e) {
        if (current === revision) {
          history.replaceState(null, '', '#' + activeTab.current);
          setNotice({ kind: 'error', text: `Could not open the shared link: ${(e as Error).message}` });
        }
      }
    };
    openLink();
    window.addEventListener('hashchange', openLink);
    return () => { ++revision; window.removeEventListener('hashchange', openLink); };
  }, []);

  // sample subset (metadata rules + manual exclusions) applied before any processing
  const ds = useMemo(() => subsetDataset(dsAll, st), [dsAll, st.filters, st.excluded, st.removedFeatures, st.viralFilter, st.minBreadth, st.lengthNorm, st.magQuality, st.marker, st.absolute]);
  const proc = useMemo(() => processDataset(ds, st), [ds, st.rank, st.minPrevalence, st.minRelAbundance, st.minDepth, st.normalisation, st.absolute, st.minCount, st.minCountPrev, st.varFilter, st.varDrop]);
  const groups = useMemo(() => (st.groupField ? groupsOf(ds, proc.samples, st.groupField) : new Map([['All', proc.samples.map((_, j) => j)]])), [ds, proc, st.groupField]);
  const levels = useMemo(() => [...groups.keys()].sort((a, b) => (a === st.groupA ? -1 : b === st.groupA ? 1 : a === st.groupB ? -1 : b === st.groupB ? 1 : Number(isMissing(a)) - Number(isMissing(b)) || a.localeCompare(b))), [groups, st.groupA, st.groupB]);
  const idxA = st.groupA ? groups.get(st.groupA) ?? [] : [];
  const idxB = st.groupB ? groups.get(st.groupB) ?? [] : [];
  const designInfo = useMemo(() => resolveDesign(ds, proc, st), [st.design, st.groupField, st.groupA, st.groupB, proc, ds]);
  const [rResults, setRResults] = useState<RResults | null>(null);
  const [studies, setStudies] = useState<Study[]>([]);
  // Object identity distinguishes uploads with identical sample names and dimensions.
  useEffect(() => { reportStore.clear(); }, [dsAll]);
  const procId = useMemo(() => ++procCounter, [proc]);
  const analysisKey = JSON.stringify([procId, st.alpha, st.groupField, st.groupA, st.groupB, st.design]);
  const daKey = analysisKey;
  const settingsHistory = useRef<{dataset: Dataset; changes: {at: string; settings: Settings}[]}>({dataset: dsAll, changes: []});
  useEffect(() => {
    if (settingsHistory.current.dataset !== dsAll) settingsHistory.current = {dataset: dsAll, changes: []};
    const changes = settingsHistory.current.changes;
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
    const now = [`${proc.samples.length} of ${dsAll.samples.length} samples and ${proc.taxa.length} taxa are analysed.`, comparable ? `Comparing ${contrast.title}.` : '',
      facts.hits === null ? '' : `${facts.hits} taxa listed.`, selected.size ? `${selected.size} selected.` : 'Nothing selected.'];
    const id = window.setTimeout(() => {
      const fresh = said.current.length ? now.filter((s) => s && !said.current.includes(s)) : [];
      said.current = now;
      if (fresh.length) announce(fresh.join(' '));
    }, 500);
    return () => clearTimeout(id);
  }, [proc, contrast.title, comparable, selected, facts.hits, daTask.busy]);
  const states = Object.fromEntries(STEPS.map((g) => [g.id, stepState(g.id, facts)]));

  const ctx: Ctx = {
    methods, snapshots, saveSnapshot: (x) => setBranches({ dataset: dsAll, items: [x, ...snapshots].slice(0, 20) }), restore: setStRaw,
    focused: focus, focus: (k, x, here) => setFocus((f) => (here && f[k] === x ? f : { ...f, [k]: x, revision: here ? f.revision : f.revision + 1 })),
    div, patchDataset, history: () => settingsHistory.current.changes, daStatus: { cancel: daTask.cancel, run: daTask.run, busy: daTask.busy, error: daTask.error },
    ds, dsAll, st, proc, groups, levels, idxA, idxB, da, selected, setSelected,
    toggle: (t) => {
      setSelected((old) => { const s = new Set(old); if (!s.delete(t)) s.add(t); return s; });
      if (!selected.has(t)) setFocus((f) => ({ ...f, taxa: t })); // the next page opens at it
    },
    groupColor: (l) => colorMap.get(l) ?? OTHER_COLOR,
    sampleGroup: (j) => sampleGroupArr[j],
    loadDataset, setSt, goto, need, review, saveSession, lists,
    open: ({ tab: to, ...place }) => { goto(to); reveal(() => (activeTab.current === to ? pageRef.current : null), place); },
    setLists, palette, contrast, rResults, setRResults, analysisKey, studies, setStudies,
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
          {tab !== 'home' && <DataBadge ctx={ctx} source={SOURCE[source]} />}
          <Quick ctx={ctx} />
          <SessionButtons onOpen={() => sessionInput.current?.click()} onSave={saveSession} />
          <FileInput inputRef={sessionInput} kind="session" hidden onFiles={([f]) => whileLoading('Opening the session…', () => openSession(f))} />
          <button className="bar-btn" title="Share this analysis as a link" aria-label="Share this analysis" onClick={() => setShareOpen(true)}>{ICON.share}<span className="label">Share</span></button>
          <button className="bar-btn" title="Help on this page" aria-label="Help" aria-current={tab === 'help' ? 'page' : undefined} onClick={() => (tab === 'home' || tab === 'help' || tab === 'about' ? goto('help') : goto('help', parentOf(tab)))}>{ICON.help}<span className="label">Help</span></button>
          <button className="bar-btn" title="About MADAME: last update and how to cite" aria-label="About" aria-current={tab === 'about' ? 'page' : undefined} onClick={() => goto('about')}>{ICON.about}<span className="label">About</span></button>
          <button className="bar-btn" aria-label={`Theme: ${theme}`} title={`Theme: ${theme}. Click for light, dark or automatic (as your system)`} onClick={nextTheme}>{ICON[theme]}</button>
        </div>
        {tab !== 'home' && <StepPath tab={tab} goto={goto} states={states} need={need} find={openFind} />}
        {daTask.busy && <TestsStrip />}
      </header>
      <LoadingOverlay />
      {notice && (
        <ShareBanner notice={notice} onClose={() => { setNotice(null); setPendingShare(null); }}
          onApply={pendingShare ? () => {
            try {
              applyShared(pendingShare, null);
              setPendingShare(null);
              setNotice({ kind: 'opened', text: 'Shared settings applied. Verify that the input files match the original study.' });
            } catch (e) { setNotice({ kind: 'settings-only', text: (e as Error).message }); }
          } : undefined}
          onDelete={notice.snapshot ? async () => {
            try { await deleteSnapshot(notice.snapshot!.id, notice.snapshot!.token); setNotice({ kind: 'deleted', text: 'Snapshot deleted from the server. The data stay open in this tab until you leave.' }); }
            catch (e) { setNotice({ kind: 'error', text: `Could not delete: ${(e as Error).message}` }); }
          } : undefined} />
      )}
      {shareOpen && <ErrorBoundary onSave={saveSession}><Suspense><ShareDialog saveSession={saveSession} input={{ ds: dsAll, st, tab, selected, lists, palette }} onClose={() => setShareOpen(false)} /></Suspense></ErrorBoundary>}

      {tab === 'home' ? <main id="main" tabIndex={-1}><Home ctx={ctx} /></main> : (
      <div className={hasRail(tab) ? 'workspace with-rail' : 'workspace'}>
        {hasRail(tab) && <PageRail tab={tab} goto={goto} need={need} sections={sections} />}
        <main className="main" id="main" tabIndex={-1}>
          {tab !== 'help' && <>
            <div className="page-head">
              <div><h1>{viewOf(parentOf(tab)).label}</h1>{viewOf(tab).experimental && <Experimental>{viewOf(tab).experimental!}</Experimental>}<p>{viewOf(tab).blurb}</p></div>
              {VIEW_TOOLS[tab] && <span className="page-aside"><span className="tool-marks-label">Works with</span>{VIEW_TOOLS[tab].map((t) => <ToolMark key={t} id={t} h={20} link />)}</span>}
            </div>
            <SettingsLine tab={tab} ctx={ctx} design={design} open={settings} />
            {!proc.samples.length && <div className="note" role="alert">No samples remain. <button className="link-btn" onClick={() => openSettings('data')}>Change the filters</button> or <button className="link-btn" onClick={() => { setStRaw(defaultSettings(dsAll)); document.getElementById('main')?.focus(); }}>restore the settings these data started with</button>.</div>}
          </>}
          <ViewTabs tab={tab} goto={goto} />
          <CautionLine ctx={ctx} tab={tab} />
          {!hasRail(tab) && <SectionSelect sections={sections} />}
          {tab !== 'help' && tab !== 'about' && sections.cards.length > 1 && <Folds cards={sections.cards} tab={tab} />}
          <div className="page" ref={pageRef}>
            <PublicationContext.Provider value={publication}>
              <ErrorBoundary key={opened} resetKey={`${tab}|${dsAll.name}`} onSave={saveSession}>
                <Suspense fallback={<LoadingPage text="Opening the page…" />}>
                  {!proc.samples.length && !worksEmpty(tab)
                    ? <div className="card"><h2>Nothing to analyse yet</h2><p>The filters leave no sample. Change them to see results.</p>
                      <button className="btn" onClick={() => goto('check')}>Open the data check</button></div>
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
      <footer className="footer">MADAME, Pavlopoulos lab. Your data are analysed in this browser. They leave it only when you share them or use an online service. <a href="#about" aria-current={tab === 'about' ? 'page' : undefined} onClick={(e) => { e.preventDefault(); goto('about'); }}>About MADAME</a></footer>
    </>
  );
}
