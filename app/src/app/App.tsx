import { useEffect, useMemo, useRef, useState, useSyncExternalStore, Fragment } from 'react';
import { exampleDataset } from '../data/example';
import { timecourseDataset } from '../data/timecourse';
import { lowBiomassDataset } from '../data/lowbiomass';
import { functionsDataset } from '../data/functions';
import { multiOmicsExample } from '../data/multiomics';
import { viromeExample } from '../data/virome';
import { magsExample } from '../data/mags';
import Contamination from '../features/qc/Contamination';
import { groupsOf, processDataset } from '../lib/core/process';
import { defaultSettings } from '../lib/core/defaults';
import { consensusRows, setActiveMethods, TWO_GROUP_METHODS, type MethodResult } from '../lib/methods/da';
import { DESIGN_METHODS } from '../lib/methods/designDA';
import { buildDesign, type Design } from '../lib/stats/lm';
import { fieldTypes } from '../features/setup/DesignPanel';
import { subsetDataset } from '../lib/core/subset';
import type { Dataset, Settings } from '../lib/core/types';
import { ErrorBoundary, GROUP_COLORS, Logo, PALETTES, ToolMark, colorStore } from '../ui';
import Lists, { type TaxonList } from '../features/lists/Lists';
import type { Ctx, RResults, TabId } from './context';
import { moduleHasData, parentOf, RELATED, SECTIONS, sectionOf, tabFromHash, TABS, type SectionId } from './navigation';
import PageNav from './PageNav';
import { SECTION_ACCENT, SECTION_ICON, VIEW_TOOLS } from './sectionStyle';
import ContextBar from './ContextBar';
import { useTask } from '../workers/useTask';
import Functions from '../features/explore/Functions';
import Virome from '../features/virome/Virome';
import Crispr from '../features/crispr/Crispr';
import Resistome from '../features/resistome/Resistome';
import Absolute from '../features/qc/Absolute';
import Strains from '../features/strains/Strains';
import Power from '../features/compare/Power';
import Storms from '../features/reproduce/Storms';
import Groups from '../features/compare/Groups';
import MAGs from '../features/mags/MAGs';
import MappingQC from '../features/qc/MappingQC';
import MarkerGenes from '../features/qc/MarkerGenes';
import BatchCorrection from '../features/qc/BatchCorrection';
import CommunityTypes from '../features/types/CommunityTypes';
import SourceTracking from '../features/types/SourceTracking';
import Integration from '../features/integrate/Integration';
import { useDiversity } from './usePhylo';
import Enrichment from '../features/compare/Enrichment';
import Longitudinal from '../features/studies/Longitudinal';
import Meta from '../features/studies/Meta';
import ML from '../features/compare/ML';
import type { Study } from '../lib/methods/meta';
import Network from '../features/network/Network';
import DataTab from '../features/data/DataTab';
import Home from '../features/home/Home';
import Composition from '../features/explore/Composition';
import Krona from '../features/explore/Krona';
import Core from '../features/explore/Core';
import NeutralModel from '../features/explore/NeutralModel';
import Patterns from '../features/network/Patterns';
import Diversity from '../features/explore/Diversity';
import Differential from '../features/compare/Differential';
import HeatTree from '../features/explore/HeatTree';
import CodeTab from '../features/reproduce/CodeTab';
import ApiTab from '../features/reproduce/ApiTab';
import Help from '../features/help/Help';
import { ShareBanner, ShareDialog, type ShareNotice } from '../features/share/Share';
import { decodeState, deleteSnapshot, getSnapshot, parseShareHash, type ShareState } from '../lib/io/share';
import { importMgnify } from '../lib/io/remote';
import { loadPublicExample } from '../lib/io/publicExamples';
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
    const on = () => setTab(tabFromHash(location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const goto = (t: TabId, topic?: string) => { location.hash = topic ? `${t}/${topic}` : t; setTab(t); window.scrollTo({ top: 0 }); };
  // remember the last view opened in each section, so switching sections returns to it
  const [lastInSection, setLastInSection] = useState<Partial<Record<SectionId, TabId>>>({});
  const section = sectionOf(tab);
  useEffect(() => setLastInSection((m) => (m[section.id] === tab ? m : { ...m, [section.id]: tab })), [tab, section.id]);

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
  const patchDataset = (d: Dataset) => setDs(d);

  // ---------- session files ----------
  const saveSession = () => {
    const s = buildSession({ ds: dsAll, st, tab, selected, lists, palette });
    download(sessionFileName(dsAll), JSON.stringify(s), 'application/json');
  };
  const openSession = async (f: File) => {
    try {
      const j = parseSession(await f.text());
      const st0 = { ...defaultSettings(j.dataset), ...j.settings }; // before setDs, so a failure leaves the current analysis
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
    if (data) setDs(data);
    setStRaw({ ...defaultSettings(base), ...state.settings });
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
    const openLink = async () => {
      const link = parseShareHash(location.hash);
      if (!link) return;
      const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
      setNotice({ kind: 'loading', text: 'Opening shared analysis…' });
      try {
        if (link.kind === 'settings') {
          const state = await decodeState(link.token);
          const d = state.dataset;
          if (d.kind === 'example') {
            applyShared(state, d.example === 'timecourse' ? timecourseDataset() : d.example === 'lowbiomass' ? lowBiomassDataset() : d.example === 'functions' ? functionsDataset() : d.example === 'multiomics' ? multiOmicsExample() : d.example === 'virome' ? viromeExample() : d.example === 'mags' ? magsExample() : exampleDataset());
            setNotice({ kind: 'opened', text: `Opened from a shared link (created ${when(state.created)}): the built-in example with the sender's settings, selection and view.` });
          } else if (d.kind === 'public') {
            setNotice({ kind: 'loading', text: 'Opening shared analysis: loading the public example…' });
            applyShared(state, await loadPublicExample(d.id));
            setNotice({ kind: 'opened', text: `Opened from a shared link (created ${when(state.created)}): a public example dataset with the sender's settings.` });
          } else if (d.kind === 'mgnify') {
            setNotice({ kind: 'loading', text: `Opening shared analysis: downloading ${d.mgys} from MGnify…` });
            applyShared(state, await importMgnify(d.accession, d.mgys, d.studyName, d.tableUrl, d.label));
            setNotice({ kind: 'opened', text: `Opened from a shared link (created ${when(state.created)}): MGnify ${d.mgys}, re-downloaded from MGnify, with the sender's settings.` });
          } else {
            setPendingShare(state);
            history.replaceState(null, '', '#data');
            setTab('data');
            setNotice({ kind: 'settings-only', text: `This link carries settings only, not data. Load the same files (“${d.name}”, ${d.samples} samples × ${d.features} features) on this page, then apply the shared settings to reproduce the analysis.` });
          }
        } else {
          const snap = await getSnapshot(link.id);
          applyShared(snap.state, { ...snap.dataset, notes: [`Opened from a shared snapshot (stored until ${when(snap.expiresAt)}).`, ...(snap.dataset.notes || [])] });
          if (link.del) setNotice({ kind: 'delete-offer', text: `You opened the delete link of this snapshot (stored until ${when(snap.expiresAt)}). Delete it from the server?`, snapshot: { id: link.id, token: link.del } });
          else setNotice({ kind: 'opened', text: `Opened from a shared snapshot (created ${when(snap.createdAt)}, available until ${when(snap.expiresAt)}).` });
        }
      } catch (e) {
        setNotice({ kind: 'error', text: `Could not open the shared link: ${(e as Error).message}` });
      }
    };
    openLink();
    window.addEventListener('hashchange', openLink);
    return () => window.removeEventListener('hashchange', openLink);
  }, []);

  // sample subset (metadata rules + manual exclusions) applied before any processing
  const ds = useMemo(() => subsetDataset(dsAll, st), [dsAll, st.filters, st.excluded, st.removedFeatures, st.viralFilter, st.minBreadth, st.lengthNorm, st.magQuality, st.marker, st.absolute]);
  const proc = useMemo(() => processDataset(ds, st), [ds, st.rank, st.minPrevalence, st.minRelAbundance, st.minDepth, st.normalisation, st.absolute, st.minCount, st.minCountPrev, st.varFilter, st.varDrop]);
  const groups = useMemo(() => (st.groupField ? groupsOf(ds, proc.samples, st.groupField) : new Map([['All', proc.samples.map((_, j) => j)]])), [ds, proc, st.groupField]);
  const levels = useMemo(() => [...groups.keys()].sort((a, b) => (a === st.groupA ? -1 : b === st.groupA ? 1 : a === st.groupB ? -1 : b === st.groupB ? 1 : a.localeCompare(b))), [groups, st.groupA, st.groupB]);
  const idxA = groups.get(st.groupA) ?? [];
  const idxB = groups.get(st.groupB) ?? [];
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
  const analysisKey = JSON.stringify([proc.samples, proc.taxa.length, st.alpha, st.design?.enabled ? [designInfo?.ok ? designInfo.d.formula : '', designInfo?.ok ? designInfo.label : ''] : [st.groupField, st.groupA, st.groupB]]);
  // differential abundance runs in a worker; its key changes with the processed table, contrast and design
  const procId = useMemo(() => ++procCounter, [proc]);
  const daKey = JSON.stringify([procId, st.alpha, designInfo?.ok ? [designInfo.d.formula, designInfo.col, designInfo.d.samples.length] : designInfo ? 'invalid' : [idxA, idxB]]);
  useMemo(() => setActiveMethods(designInfo?.ok ? DESIGN_METHODS : TWO_GROUP_METHODS), [designInfo]);
  const daTask = useTask('differential', () => {
    if (designInfo?.ok) return { proc, alpha: st.alpha, design: { d: designInfo.d, col: designInfo.col } };
    if (designInfo) return null;
    return idxA.length >= 2 && idxB.length >= 2 && proc.taxa.length > 1 ? { proc, alpha: st.alpha, idxA, idxB } : null;
  }, daKey);
  const daBase = daTask.data;
  // merge R-package results (same taxa, same contrast) into the consensus as extra methods
  const da = useMemo(() => {
    const baseDefs = designInfo?.ok ? DESIGN_METHODS : TWO_GROUP_METHODS;
    if (!daBase || !rResults || !rResults.include || rResults.key !== analysisKey) { setActiveMethods(baseDefs); return daBase; }
    const res: Record<string, MethodResult[]> = {};
    for (const m of baseDefs) { res[m.id] = new Array(proc.taxa.length); daBase.forEach((r) => (res[m.id][r.index] = r.methods[m.id])); }
    Object.assign(res, rResults.res);
    const defs = [...baseDefs, ...rResults.defs];
    setActiveMethods(defs);
    const meanA = new Array(proc.taxa.length), meanB = new Array(proc.taxa.length);
    daBase.forEach((r) => { meanA[r.index] = r.meanA; meanB[r.index] = r.meanB; });
    return consensusRows(proc, defs, res, st.alpha, meanA, meanB);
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
  const ctx: Ctx = {
    div, patchDataset, daStatus: { busy: daTask.busy, progress: daTask.progress, error: daTask.error },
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
        <div className="topbar-inner">
          <a className="brand" href="#home" onClick={(e) => { e.preventDefault(); goto('home'); }} style={{ color: 'var(--ink)' }}>
            <Logo />
            <div>
              <div className="brand-word">M<span>A</span>DAME</div>
              <div className="brand-sub">Microbiome Analysis, Data integration, Annotation, Meta-analysis &amp; Exploration</div>
            </div>
          </a>
          <nav className="tabs" aria-label="Sections">
            {SECTIONS.map((sec) => (
              <button key={sec.id} className={'tab' + (section.id === sec.id ? ' active' : '')} title={sec.blurb || undefined}
                onClick={() => goto(lastInSection[sec.id] ?? sec.tabs[0].id)}>{sec.label}</button>
            ))}
          </nav>
          <button className="icon-btn" title="Save the whole analysis (data, settings, figure styles) as a file on your computer" aria-label="Save session" onClick={saveSession}>⤓<span className="share-label"> Save</span></button>
          <label className="icon-btn" title="Open a saved MADAME session file" aria-label="Open session" style={{ cursor: 'pointer' }}>⤒<span className="share-label"> Open</span>
            <input type="file" accept=".json,.madame.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) openSession(f); e.target.value = ''; }} />
          </label>
          <button className="icon-btn share-btn" title="Share this analysis as a link" onClick={() => setShareOpen(true)} aria-label="Share this analysis">⤴<span className="share-label"> Share</span></button>
          <button className="icon-btn" aria-label={`Theme: ${theme}`} title="Theme: light → dark → auto (follow the system)" onClick={() => setTheme(theme === 'light' ? 'dark' : theme === 'dark' ? 'auto' : 'light')}>
            {theme === 'auto' ? '◐' : theme === 'light' ? '☀' : '☾'}<span className="share-label"> {theme}</span>
          </button>
        </div>
        {section.tabs.length > 1 && (
          <div className="subnav" style={{ ['--accent' as string]: SECTION_ACCENT[section.id] ?? 'var(--teal)' }}>
            <div className="subnav-inner">
              <span className="subnav-title" title={section.blurb}>{section.question}</span>
              {/* phones: one dropdown instead of a row that scrolls sideways; groups become option groups */}
              <select className="subselect" aria-label={`${section.label} views`} value={parentOf(tab)} onChange={(e) => goto(e.target.value as TabId)}>
                {[...new Set((section.tabs as readonly { parent?: string; group?: string }[]).filter((t) => !t.parent).map((t) => t.group ?? ''))].map((g) => {
                  const opts = (section.tabs as readonly { id: TabId; label: string; parent?: string; group?: string }[]).filter((t) => !t.parent && (t.group ?? '') === g)
                    .map((t) => <option key={t.id} value={t.id}>{t.label}{moduleHasData(t.id, dsAll) ? '' : ' (no data loaded)'}</option>);
                  return g ? <optgroup key={g} label={g}>{opts}</optgroup> : opts;
                })}
                {(RELATED[section.id as SectionId] ?? []).map((r) => <optgroup key={r.id} label={r.caption}><option value={r.id}>{r.label}</option></optgroup>)}
              </select>
              <nav className="subtabs" aria-label={`${section.label} views`}>
                {(section.tabs as readonly { id: TabId; label: string; blurb: string; parent?: string; group?: string }[]).filter((t) => !t.parent).map((t, i, arr) => {
                  const has = moduleHasData(t.id, dsAll);
                  // a thematic caption starts each run of tabs that share a group
                  const caption = t.group && t.group !== arr[i - 1]?.group ? <span className="subgroup" aria-hidden>{t.group}</span> : null;
                  return <Fragment key={t.id}>{caption}<button className={'subtab' + (parentOf(tab) === t.id ? ' active' : '') + (has ? '' : ' dim')} title={has ? t.blurb : `${t.blurb}. Not in the loaded data: open to add files or load an example.`} aria-label={t.group ? `${t.label} (${t.group})` : undefined} onClick={() => goto(t.id)}>{t.label}</button></Fragment>;
                })}
                {(RELATED[section.id as SectionId] ?? []).map((r) => (
                  <Fragment key={r.id}><span className="subgroup subgroup-related" aria-hidden>{r.caption}</span>
                    <button className="subtab subtab-related" title={`${TABS.find((t) => t.id === r.id)?.blurb ?? ''} (under ${sectionOf(r.id).label})`} onClick={() => goto(r.id)}>{r.label}</button></Fragment>
                ))}
              </nav>
            </div>
          </div>
        )}
        {tab !== 'home' && <ContextBar tab={tab} ctx={ctx} choosePalette={choosePalette} design={designInfo ? (designInfo.ok ? { formula: designInfo.d.formula, n: designInfo.d.samples.length, dropped: designInfo.d.dropped, label: designInfo.label } : { formula: '', n: 0, dropped: 0, label: '', error: designInfo.error }) : null} />}
      </header>
      {daTask.busy && <div className="busy-strip" role="progressbar" aria-label="Computing differential abundance" aria-valuenow={Math.round(daTask.progress * 100)} title={`Computing differential abundance… ${Math.round(daTask.progress * 100)}%`}><i style={{ width: `${daTask.progress * 100}%` }} /></div>}
      {notice && (
        <ShareBanner notice={notice} onClose={() => { setNotice(null); setPendingShare(null); }}
          onApply={pendingShare ? () => { applyShared(pendingShare, null); setPendingShare(null); setNotice({ kind: 'opened', text: 'Shared settings applied to the current data.' }); } : undefined}
          onDelete={notice.snapshot ? async () => {
            try { await deleteSnapshot(notice.snapshot!.id, notice.snapshot!.token); setNotice({ kind: 'deleted', text: 'Snapshot deleted from the server. The data stay open in this tab until you leave.' }); }
            catch (e) { setNotice({ kind: 'error', text: `Could not delete: ${(e as Error).message}` }); }
          } : undefined} />
      )}
      {shareOpen && <ShareDialog input={{ ds: dsAll, st, tab, selected, lists, palette }} onClose={() => setShareOpen(false)} />}

      {tab === 'home' ? <div id="main" tabIndex={-1} style={{ outline: 'none' }}><Home ctx={ctx} /></div> : (
      <div className="layout" style={{ ['--accent' as string]: SECTION_ACCENT[section.id] ?? 'var(--teal)' }}>
        <main className="main" id="main" tabIndex={-1}>
          {tab !== 'help' && (
            <div className="masthead">
              <span className="masthead-icon" aria-hidden><svg viewBox="0 0 24 24" width="20" height="20">{SECTION_ICON[section.id]}</svg></span>
              <div className="masthead-text">
                <div className="masthead-crumb">{section.label}{section.question ? <span> · {section.question}</span> : null}</div>
                <div className="masthead-title">{TABS.find((t) => t.id === parentOf(tab))?.label}<span className="masthead-blurb">{TABS.find((t) => t.id === tab)?.blurb}</span></div>
              </div>
              {VIEW_TOOLS[tab] && <span className="masthead-tools"><span className="tool-marks-label">Works with</span>{VIEW_TOOLS[tab].map((t) => <ToolMark key={t} id={t} h={18} link />)}</span>}
              <a className="masthead-help" href={`#help/${parentOf(tab)}`} title="Help on this view">? Help</a>
            </div>
          )}
          <PageNav tab={tab} goto={goto} body={pageRef} />
          <div className="page" ref={pageRef}>
          <ErrorBoundary resetKey={`${tab}|${dsAll.name}`}>
          {(tab === 'data' || tab === 'public') && <DataTab ctx={ctx} publicView={tab === 'public'} />}
          {tab === 'composition' && <Composition ctx={ctx} />}
          {tab === 'krona' && <Krona ctx={ctx} />}
          {tab === 'core' && <><Core ctx={ctx} /><NeutralModel ctx={ctx} /></>}
          {tab === 'patterns' && <Patterns ctx={ctx} />}
          {tab === 'diversity' && <Diversity ctx={ctx} />}
          {tab === 'differential' && <Differential ctx={ctx} />}
          {tab === 'network' && <Network ctx={ctx} />}
          {tab === 'enrichment' && <Enrichment ctx={ctx} />}
          {tab === 'qc' && <Contamination ctx={ctx} />}
          {tab === 'longitudinal' && <Longitudinal ctx={ctx} />}
          {tab === 'meta' && <Meta ctx={ctx} />}
          {tab === 'ml' && <ML ctx={ctx} />}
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
          </ErrorBoundary>
          </div>
        </main>
      </div>
      )}
      <div className="footer">MADAME prototype · Pavlopoulos lab · your data are analysed in this browser and never uploaded.</div>
    </>
  );
}
