import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { exampleDataset } from '../data/example';
const Contamination = lazy(() => import('../features/qc/Contamination'));
import { groupsOf, processDataset } from '../lib/core/process';
import { checkFields, checkSettings } from '../lib/core/settings';
import { defaultSettings } from '../lib/core/defaults';
import { consensusRows, twoGroupMethods, type MethodResult } from '../lib/methods/da';
import { designMethods } from '../lib/methods/designDA';
import { buildDesign, type Design } from '../lib/stats/lm';
import { fieldTypes } from '../features/setup/DesignPanel';
import { subsetDataset } from '../lib/core/subset';
import type { Dataset, Settings } from '../lib/core/types';
import { ErrorBoundary, GROUP_COLORS, Logo, PALETTES, ToolMark, colorStore } from '../ui';
import type { TaxonList } from '../features/lists/Lists';
import type { Ctx, RResults, TabId } from './context';
import { needsDifferential, parentOf, workspaceOf, sectionOf, tabFromHash, TABS } from './navigation';
import WorkspaceNav from './WorkspaceNav';

import PageNav from './PageNav';
import { SECTION_ACCENT, SECTION_ICON, VIEW_TOOLS } from './sectionStyle';
import ContextBar from './ContextBar';
import { reportStore } from '../lib/io/report';
import { idOf, useTask } from '../workers/useTask';
const Functions = lazy(() => import('../features/explore/Functions'));
const Virome = lazy(() => import('../features/virome/Virome'));
const Crispr = lazy(() => import('../features/crispr/Crispr'));
const Resistome = lazy(() => import('../features/resistome/Resistome'));
const Absolute = lazy(() => import('../features/qc/Absolute'));
const Strains = lazy(() => import('../features/strains/Strains'));
const Power = lazy(() => import('../features/compare/Power'));
const Storms = lazy(() => import('../features/reproduce/Storms'));
const Groups = lazy(() => import('../features/compare/Groups'));
const MAGs = lazy(() => import('../features/mags/MAGs'));
const MappingQC = lazy(() => import('../features/qc/MappingQC'));
const MarkerGenes = lazy(() => import('../features/qc/MarkerGenes'));
const BatchCorrection = lazy(() => import('../features/qc/BatchCorrection'));
const CommunityTypes = lazy(() => import('../features/types/CommunityTypes'));
const SourceTracking = lazy(() => import('../features/types/SourceTracking'));
const Integration = lazy(() => import('../features/integrate/Integration'));
import { useDiversity } from './usePhylo';
const Enrichment = lazy(() => import('../features/compare/Enrichment'));
const Longitudinal = lazy(() => import('../features/studies/Longitudinal'));
const Meta = lazy(() => import('../features/studies/Meta'));
const ML = lazy(() => import('../features/compare/ML'));
import type { Study } from '../lib/methods/meta';
const Network = lazy(() => import('../features/network/Network'));
const Lists = lazy(() => import('../features/lists/Lists'));
const DataTab = lazy(() => import('../features/data/DataTab'));
import Home from '../features/home/Home';
const Composition = lazy(() => import('../features/explore/Composition'));
const Krona = lazy(() => import('../features/explore/Krona'));
const Core = lazy(() => import('../features/explore/Core'));
const NeutralModel = lazy(() => import('../features/explore/NeutralModel'));
const Patterns = lazy(() => import('../features/network/Patterns'));
const Diversity = lazy(() => import('../features/explore/Diversity'));
const Robustness = lazy(() => import('../features/review/Explorers').then(m=>({default:m.Robustness})));
import {Metadata,Workflow,Quick,type Snapshot} from '../features/review/Review';
const SampleReport = lazy(() => import('../features/review/SampleReport'));
const Taxon = lazy(() => import('../features/review/Profiles').then(m=>({default:m.Taxon})));
const Differential = lazy(() => import('../features/compare/Differential'));
const HeatTree = lazy(() => import('../features/explore/HeatTree'));
const CodeTab = lazy(() => import('../features/reproduce/CodeTab'));
const ApiTab = lazy(() => import('../features/reproduce/ApiTab'));
const Help = lazy(() => import('../features/help/Help'));
import { ShareBanner, ShareDialog, type ShareNotice } from '../features/share/Share';
import { datasetRef, decodeState, deleteSnapshot, getSnapshot, parseShareHash, type ShareState } from '../lib/io/share';
import { buildSession, parseSession, restoreFigurePrefs, sessionFileName } from '../lib/io/session';
import { download } from '../lib/io/export';

export type { Ctx, RResults, TabId } from './context';

let procCounter = 0;

export default function App() {
  const [dsAll, setDs] = useState<Dataset>(() => exampleDataset());
  const [st, setStRaw] = useState<Settings>(() => defaultSettings(dsAll));
  const [tab, setTab] = useState<TabId>(() => tabFromHash(location.hash));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [lists, setListsRaw] = useState<TaxonList[]>(() => { try { return JSON.parse(localStorage.getItem('madame-lists') || '[]'); } catch { return []; } });
  const setLists = (l: TaxonList[]) => { setListsRaw(l); try { localStorage.setItem('madame-lists', JSON.stringify(l)); } catch { /* private mode */ } };
  // palette and heatmap scales live in a store shared with every figure's colour panel; the app re-renders on change
  const { palette, version: colorVersion } = useSyncExternalStore(colorStore.subscribe, colorStore.get);
  const choosePalette = (raw: string) => colorStore.set({ palette: Object.prototype.hasOwnProperty.call(PALETTES, raw) ? raw : 'madame' });
  const [theme, setTheme] = useState<'auto' | 'light' | 'dark'>(() => {
    // light by default; 'auto' (follow the OS) and 'dark' are opt-in via the theme button
    try { return (localStorage.getItem('madame-theme-choice') as 'auto' | 'light' | 'dark') || 'light'; } catch { return 'light'; }
  });

  useEffect(() => {
    if (theme === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('madame-theme-choice', theme); } catch { /* private mode */ }
  }, [theme]);
  useEffect(() => {
    // A share token is a pending import. Keep the active view until validation succeeds.
    const on = () => { if (!parseShareHash(location.hash)) setTab(tabFromHash(location.hash)); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const goto = (t: TabId, topic?: string) => { location.hash = topic ? `${t}/${topic}` : t; setTab(t); window.scrollTo({ top: 0 }); };
  const activeTab = useRef(tab);
  activeTab.current = tab;
  const section = sectionOf(tab);
  const workflowSection = workspaceOf(tab);
  const source = datasetRef(dsAll).kind;
  const sourceLabel = source === 'example' ? 'Simulated' : source === 'public' ? 'Published' : source === 'mgnify' ? 'MGnify' : 'Local';
  const sessionInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    document.title = (TABS.find(t => t.id === tab)?.label ?? 'Home') + ' · MADAME';
    if (!document.activeElement?.closest('[role=tablist]')) document.getElementById('main')?.focus({ preventScroll: true });
  }, [tab]);

  const [navigation, setNavigation] = useState(() => matchMedia('(min-width: 1000px)').matches);
  const [settings, setSettings] = useState(() => matchMedia('(min-width: 1330px)').matches);
  useEffect(() => {
    const wide = matchMedia('(min-width: 1330px)');
    const desktop = matchMedia('(min-width: 1000px)');
    const resize = () => { setNavigation(desktop.matches); setSettings(wide.matches); };
    wide.addEventListener('change', resize);
    desktop.addEventListener('change', resize);
    return () => { wide.removeEventListener('change', resize); desktop.removeEventListener('change', resize); };
  }, []);
  useEffect(() => {
    if (window.innerWidth < 1000) { setNavigation(false); setSettings(false); }
  }, [tab]);
  const togglePanel = (side: 'left' | 'right') => {
    const left = side === 'left';
    const opening = left ? !navigation : !settings;
    (left ? setNavigation : setSettings)(opening);
    if (opening && window.innerWidth < 1330) (left ? setSettings : setNavigation)(false);
    if (opening && window.innerWidth < 1000) window.scrollTo({ top: 0 });
  };

  const pageRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const h = headerRef.current;
    if (!h) return;
    const root = document.documentElement;
    let hidden = false, lastY = window.scrollY;
    const apply = () => root.style.setProperty('--hdr-vis', hidden ? '0px' : `${h.offsetHeight}px`);
    const ro = new ResizeObserver(() => { root.style.setProperty('--hdr', `${h.offsetHeight}px`); apply(); });
    ro.observe(h);
    // phones: the header slides away while scrolling down and comes back on the way up, so figures get the screen
    const small = window.matchMedia('(max-width: 760px)');
    const onScroll = () => {
      const y = window.scrollY, dy = y - lastY;
      lastY = y;
      const next = small.matches && y > 140 && dy > 0 ? true : dy < -4 || y <= 140 || !small.matches ? false : hidden;
      if (next !== hidden) { hidden = next; h.classList.toggle('hdr-hidden', hidden); apply(); }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { ro.disconnect(); window.removeEventListener('scroll', onScroll); };
  }, []);
  const setSt = (patch: Partial<Settings>) => setStRaw((s) => ({ ...s, ...patch }));
  const loadDataset = (d: Dataset) => { setDs(d); setStRaw(defaultSettings(d)); setSelected(new Set()); };
  const patchDataset = (d: Dataset) => setDs({ ...d, edited: true });
  const [branches, setBranches] = useState<{dataset: Dataset; items: Snapshot[]} | null>(null);
  const snapshots = branches?.dataset === dsAll ? branches.items : [];

  // ---------- session files ----------
  const saveSession = () => {
    const s = buildSession({ ds: dsAll, st, tab, selected, lists, palette, snapshots });
    download(sessionFileName(dsAll), JSON.stringify(s), 'application/json');
  };
  const openSession = async (f: File) => {
    try {
      if (f.size > 200 * 1024 * 1024) throw Error('Session exceeds 200 MiB.');
      const j = parseSession(await f.text());
      const defaults = defaultSettings(j.dataset);
      const st0 = { ...defaults, ...j.settings }; // before setDs, so a failure leaves the current analysis
      checkSettings(st0, j.dataset.isRelative);
      const items = (j.snapshots ?? []).map(branch => {
        const settings = { ...defaults, ...branch.settings };
        checkSettings(settings, j.dataset.isRelative);
        return { ...branch, settings };
      });
      setBranches({ dataset: j.dataset, items });
      setDs(j.dataset);
      setStRaw(st0);
      setSelected(new Set(j.selected ?? []));
      if (Array.isArray(j.lists) && j.lists.length) {
        setListsRaw((own) => { const merged = [...own, ...(j.lists as TaxonList[]).filter((l) => !own.some((o) => o.id === l.id))]; try { localStorage.setItem('madame-lists', JSON.stringify(merged)); } catch { /* private mode */ } return merged; });
      }
      if (j.palette) choosePalette(j.palette);
      restoreFigurePrefs(j);
      const t = TABS.find((x) => x.id === j.tab)?.id ?? 'data';
      history.replaceState(null, '', `#${t}`); setTab(t as TabId);
      setNotice({ kind: 'opened', text: `Opened the session saved on ${new Date(j.created).toLocaleString()}: ${j.dataset.name}, with its settings and figure styles.` });
    } catch (e) { setNotice({ kind: 'error', text: `Could not open the session: ${(e as Error).message}` }); }
  };

  // ---------- shared links ----------
  const [shareOpen, setShareOpen] = useState(false);
  const [notice, setNotice] = useState<ShareNotice | null>(null);
  const [pendingShare, setPendingShare] = useState<ShareState | null>(null);
  const applyShared = (state: ShareState, data: Dataset | null) => {
    const base = data ?? dsAll;
    const merged = { ...defaultSettings(base), ...state.settings };
    checkSettings(merged, base.isRelative);
    checkFields(base, merged);
    if (state.dataset.samples !== base.samples.length || state.dataset.features !== base.features.length)
      throw Error('Sample or feature counts differ from the shared dataset. Load the original files before applying these settings.');
    if (data) setDs(data);
    setStRaw(merged);
    setSelected(new Set(state.selected || []));
    if (state.lists?.length) {
      // add shared lists next to the recipient's own ones, never replace them
      setListsRaw((own) => {
        const merged = [...own, ...state.lists.filter((l) => !own.some((o) => o.id === l.id))];
        try { localStorage.setItem('madame-lists', JSON.stringify(merged)); } catch { /* private mode */ }
        return merged;
      });
    }
    if (state.palette) choosePalette(state.palette);
    const t = TABS.find((x) => x.id === state.tab)?.id ?? 'differential';
    history.replaceState(null, '', `#${t}`);
    setTab(t as TabId);
  };
  useEffect(() => {
    let revision = 0;
    const openLink = async () => {
      const current = ++revision;
      const link = parseShareHash(location.hash);
      if (!link) { setNotice(old => old?.kind === 'loading' ? null : old); return; }
      setPendingShare(null);
      const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
      setNotice({ kind: 'loading', text: 'Opening shared analysis…' });
      try {
        if (link.kind === 'settings') {
          const state = await decodeState(link.token);
          if (current !== revision) return;
          const d = state.dataset;
          if (d.kind === 'example') {
            const { tutorialDataset } = await import('../features/data/DataTab');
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
  const levels = useMemo(() => [...groups.keys()].sort((a, b) => (a === st.groupA ? -1 : b === st.groupA ? 1 : a === st.groupB ? -1 : b === st.groupB ? 1 : a.localeCompare(b))), [groups, st.groupA, st.groupB]);
  const idxA = st.groupA ? groups.get(st.groupA) ?? [] : [];
  const idxB = st.groupB ? groups.get(st.groupB) ?? [] : [];
  const types = useMemo(() => fieldTypes(ds), [ds]);
  // design-formula mode: build the model matrix for the variable of interest + covariates (+ block)
  type DesignInfo = { ok: true; d: Design; col: number; label: string; numeric: boolean; main: string } | { ok: false; error: string } | null;
  const designInfo = useMemo((): DesignInfo => {
    const dz = st.design;
    if (!dz?.enabled) return null;
    const main = dz.main || st.groupField;
    if (!main) return { ok: false, error: 'Choose a variable of interest.' };
    const numeric = types[main] === 'numeric' && !dz.mainAsFactor;
    try {
      const d = buildDesign(proc.samples, ds.metadata, {
        main: numeric ? { name: main, type: 'numeric' } : { name: main, type: 'categorical', reference: st.groupA },
        covariates: dz.covariates.filter((c) => c !== main && c !== dz.block).map((c) => ({ name: c, type: types[c] ?? 'categorical' })),
        block: dz.block || undefined, standardise: dz.standardise,
      });
      const mc = numeric ? d.mainCols[0] : d.mainCols.find((m) => m.label.startsWith(`${st.groupB} vs`));
      if (!mc) return { ok: false, error: `Level "${st.groupB}" has no samples with complete covariates.` };
      if (d.X.length - d.X[0].length < 2) return { ok: false, error: 'Too few samples for this many model terms.' };
      return { ok: true, d, col: mc.col, label: mc.label, numeric, main };
    } catch (e) { return { ok: false, error: (e as Error).message }; }
  }, [st.design, st.groupField, st.groupA, st.groupB, proc, ds, types]);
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
  }, daKey, { auto: needsDifferential(tab), retain: true });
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
    levels.forEach((l, i) => m.set(l, GROUP_COLORS[i % GROUP_COLORS.length]));
    return m;
  }, [levels, palette, colorVersion]);
  const sampleGroupArr = useMemo(() => {
    const arr: string[] = new Array(proc.samples.length).fill('');
    groups.forEach((idx, g) => idx.forEach((j) => (arr[j] = g)));
    return arr;
  }, [groups, proc]);

  const div = useDiversity(ds, proc, st);
  const [focus,setFocus]=useState({samples:'',taxa:'',revision:0});
  useEffect(()=>{setBranches(old => old?.dataset === dsAll ? old : null);setFocus({samples:'',taxa:'',revision:0})},[dsAll]);
  const ctx: Ctx = {
    methods, snapshots,saveSnapshot:x=>setBranches({dataset:dsAll,items:[x,...snapshots].slice(0,20)}),restore:setStRaw,
    focused:focus,focus:(k,x)=>setFocus(f=>({...f,[k]:x,revision:f.revision+1})),
    div, patchDataset, history: () => settingsHistory.current.changes, daStatus: { cancel: daTask.cancel, run: daTask.run, busy: daTask.busy, progress: daTask.progress, error: daTask.error },
    ds, dsAll, st, proc, groups, levels, idxA, idxB, da, selected, setSelected,
    toggle: (t) => { const s = new Set(selected); s.has(t) ? s.delete(t) : s.add(t); setSelected(s); },
    groupColor: (l) => colorMap.get(l) ?? '#64748B',
    sampleGroup: (j) => sampleGroupArr[j],
    loadDataset, setSt, goto, lists, setLists, palette, contrast, rResults, setRResults, analysisKey, studies, setStudies,
    design: designInfo?.ok ? { d: designInfo.d, col: designInfo.col, label: designInfo.label } : null,
  };


  return (
    <>
      <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
      <header className="topbar" ref={headerRef}>
        <div className={tab === 'home' ? 'topbar-inner' : 'topbar-inner work-head'}>
          <a className="brand" href="#home" onClick={(e) => { e.preventDefault(); goto('home'); }} style={{ color: 'var(--ink)' }}>
            <Logo />
          </a>
          {tab === 'home' ? <nav className="tabs" aria-label="Sections">
            <button className="tab" onClick={() => goto('data')}>Workspace</button>
            <button className="tab" onClick={() => goto('help')}>Documentation</button>
          </nav> : <>
            <button className="work-toggle" aria-expanded={navigation} onClick={() => togglePanel('left')}>☰ Analyses</button>
            <Quick ctx={ctx}/><div className="work-status" title={dsAll.name}><b>{sourceLabel}</b> <span>{dsAll.name}</span> <small>{proc.samples.length} of {dsAll.samples.length} samples · {proc.taxa.length} features</small></div>
            <button className="work-toggle" aria-expanded={settings} onClick={() => togglePanel('right')}>Settings</button>
          </>}
          <button className="icon-btn" title="Save the whole analysis (data, settings, figure styles) as a file on your computer" aria-label="Save session" onClick={saveSession}>⤓<span className="share-label"> Save</span></button>
          <button className="icon-btn" title="Open a saved MADAME session file" aria-label="Open session" onClick={() => sessionInput.current?.click()}>⤒<span className="share-label"> Open</span></button>
          <input ref={sessionInput} type="file" accept=".json,.madame.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) openSession(f); e.target.value = ''; }} />
          <button className="icon-btn share-btn" title="Share this analysis as a link" onClick={() => setShareOpen(true)} aria-label="Share this analysis">⤴<span className="share-label"> Share</span></button>
          <button className="icon-btn" aria-label={`Theme: ${theme}`} title="Theme: light → dark → auto (follow the system)" onClick={() => setTheme(theme === 'light' ? 'dark' : theme === 'dark' ? 'auto' : 'light')}>
            {theme === 'auto' ? '◐' : theme === 'light' ? '☀' : '☾'}<span className="share-label"> {theme}</span>
          </button>
        </div>
      </header>
      {daTask.busy && <div className="busy-strip" role="progressbar" aria-label="Computing differential abundance" aria-valuenow={Math.round(daTask.progress * 100)} title={`Computing differential abundance… ${Math.round(daTask.progress * 100)}%`}><i style={{ width: `${daTask.progress * 100}%` }} /></div>}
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
      {shareOpen && <ShareDialog saveSession={saveSession} input={{ ds: dsAll, st, tab, selected, lists, palette }} onClose={() => setShareOpen(false)} />}

      {tab === 'home' ? <main id="main" tabIndex={-1} style={{ outline: 'none' }}><Home ctx={ctx} /></main> : (
      <div className={'layout workspace' + (navigation ? ' with-nav' : '') + (settings ? ' with-settings' : '')} style={{ ['--accent' as string]: SECTION_ACCENT[section.id] ?? 'var(--teal)' }}>
        {navigation && <WorkspaceNav tab={tab} ctx={ctx} close={() => setNavigation(false)} />}
        {settings && <ContextBar tab={tab} ctx={ctx} choosePalette={choosePalette} design={designInfo ? (designInfo.ok ? { formula: designInfo.d.formula, n: designInfo.d.samples.length, dropped: designInfo.d.dropped, label: designInfo.label } : { formula: '', n: 0, dropped: 0, label: '', error: designInfo.error }) : null} />}
        <main className="main" id="main" tabIndex={-1}>
          {tab !== 'help' && (
            <div className="masthead">
              <span className="masthead-icon" aria-hidden><svg viewBox="0 0 24 24" width="20" height="20">{SECTION_ICON[workflowSection?.icon ?? section.id]}</svg></span>
              <div className="masthead-text">
                <div className="masthead-crumb">{workflowSection?.label} <span> · {workflowSection?.question}</span></div>
                <h1 className="masthead-title">{TABS.find((t) => t.id === parentOf(tab))?.label}<span className="masthead-blurb">{TABS.find((t) => t.id === tab)?.blurb}</span></h1>
              </div>
              {VIEW_TOOLS[tab] && <span className="masthead-tools"><span className="tool-marks-label">Works with</span>{VIEW_TOOLS[tab].map((t) => <ToolMark key={t} id={t} h={18} link />)}</span>}
              <a className="masthead-help" href={`#help/${parentOf(tab)}`} title="Help on this view">? Help</a>
            </div>
          )}
          {tab !== 'help' && !proc.samples.length && <div className="note" role="alert">No samples remain. Review the filters in Settings or <button className="link-btn" onClick={() => setStRaw(defaultSettings(dsAll))}>restore dataset defaults</button>.</div>}
          <PageNav tab={tab} goto={goto} body={pageRef} />
          <div className="page" ref={pageRef}>
          <Suspense fallback={<p role="status">Loading analysis…</p>}>
          <ErrorBoundary resetKey={`${tab}|${dsAll.name}`}>
          {!proc.samples.length && !['data','public','metadata','workflow','help','api','lists','mapping','marker','mags','integration','meta'].includes(tab)
            ? <div className="card"><h2>Analysis paused</h2><p>Adjust the sample or feature filters to see results.</p>
              <button className="btn" onClick={() => goto('data')}>Review data</button></div>
            : <>
          {(tab === 'data' || tab === 'public') && <DataTab ctx={ctx} publicView={tab === 'public'} />}
          {tab === 'composition' && <Composition ctx={ctx} />}
          {tab === 'krona' && <Krona ctx={ctx} />}
          {tab === 'core' && <><Core ctx={ctx} /><NeutralModel ctx={ctx} /></>}
          {tab === 'patterns' && <Patterns ctx={ctx} />}
          {tab === 'diversity' && <Diversity ctx={ctx} />}
          {tab === 'metadata' && <Metadata key={idOf(dsAll)} ctx={ctx}/>}
          {tab === 'workflow' && <Workflow ctx={ctx}/>}
          {tab === 'samples' && <SampleReport key={focus.revision} ctx={ctx} />}
          {tab === 'taxon' && <Taxon key={focus.revision} ctx={ctx} />}
          {tab === 'robustness' && <Robustness ctx={ctx} />}
          {tab === 'differential' && <Differential ctx={ctx} />}
          {tab === 'network' && <Network ctx={ctx} />}
          {tab === 'enrichment' && <Enrichment ctx={ctx} />}
          {tab === 'qc' && <Contamination ctx={ctx} />}
          {tab === 'longitudinal' && <Longitudinal ctx={ctx} />}
          {tab === 'meta' && <Meta ctx={ctx} />}
          {tab === 'ml' && <ML key={analysisKey} ctx={ctx} />}
          {tab === 'functions' && <Functions ctx={ctx} />}
          {tab === 'virome' && <Virome ctx={ctx} />}
          {tab === 'crispr' && <Crispr ctx={ctx} />}
          {tab === 'resistome' && <Resistome ctx={ctx} />}
          {tab === 'absolute' && <Absolute ctx={ctx} />}
          {tab === 'strains' && <Strains ctx={ctx} />}
          {tab === 'power' && <Power ctx={ctx} />}
          {tab === 'storms' && <Storms ctx={ctx} />}
          {tab === 'groups' && <Groups ctx={ctx} />}
          {tab === 'mags' && <MAGs ctx={ctx} />}
          {tab === 'mapping' && <MappingQC ctx={ctx} />}
          {tab === 'marker' && <MarkerGenes ctx={ctx} />}
          {tab === 'batch' && <BatchCorrection ctx={ctx} />}
          {tab === 'types' && <CommunityTypes ctx={ctx} />}
          {tab === 'sources' && <SourceTracking ctx={ctx} />}
          {tab === 'integration' && <Integration ctx={ctx} />}
          {tab === 'lists' && <Lists ctx={ctx} />}
          {tab === 'heattree' && <HeatTree ctx={ctx} />}
          {tab === 'code' && <CodeTab ctx={ctx} />}
          {tab === 'api' && <ApiTab ctx={ctx} />}
          {tab === 'help' && <Help ctx={ctx} />}
          </>}
          </ErrorBoundary>
          </Suspense>
          </div>
        </main>
      </div>
      )}
      <div className="footer">MADAME prototype · Pavlopoulos lab · Local analysis by default · Sharing and optional server tools can send data off this device.</div>
    </>
  );
}
