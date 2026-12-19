import { CompositionScale } from '../features/explore/CompositionScale';
import { PanelSize } from './PanelSize';
// The analysis context, shown in the collapsible settings panel: which data, what is compared, how taxa are
// filtered and normalised, how results are shown, what is selected. Each chip opens a drawer with its settings.
// The drawer does not block the page: figures update behind it while you change a setting.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useTask, idOf } from '../workers/useTask';
import DesignPanel from '../features/setup/DesignPanel';
import FilterPanel from '../features/setup/FilterPanel';
import { categoricalFields } from '../lib/core/process';
import { describeFilters } from '../lib/core/subset';
import { describeMarker } from '../lib/core/marker';
import { RANKS, type Settings } from '../lib/core/types';
import { DIV_SCALES, Field, PALETTES, SEQ_SCALES, colorStore, diverging, sequential } from '../ui';
import type { Ctx, TabId } from './context';

// Which settings each page uses; the bar shows only those (progressive disclosure). Data and colours are always shown.
const NO_GROUPS: TabId[] = ['public', 'mapping', 'marker', 'lists', 'code', 'api'];
const NO_FEATURES: TabId[] = ['public', 'mapping', 'lists', 'api'];
const USES_FDR: TabId[] = ['robustness', 'taxon', 'differential', 'heattree', 'enrichment', 'network', 'integration', 'functions', 'virome', 'mags', 'longitudinal', 'meta', 'code'];
const USES_TOPN: TabId[] = ['composition', 'krona', 'differential', 'heattree', 'functions', 'virome', 'mags', 'longitudinal', 'types', 'diversity'];

export interface DesignSummary { formula: string; n: number; dropped: number; label: string; error?: string }
type Panel = 'data' | 'compare' | 'taxa' | 'display' | 'selection' | 'colours';

const NORM_LABEL: Record<Settings['normalisation'], string> = { relative: 'relative', clr: 'CLR', rarefy: 'rarefied', none: 'raw counts', absolute: 'absolute' };

export default function ContextBar({ tab, ctx, design, choosePalette }: { tab: TabId; ctx: Ctx; design: DesignSummary | null; choosePalette: (p: string) => void }) {
  const [open, setOpen] = useState<Panel | null>(null);
  // the chip that opened the drawer, recorded on click (before the drawer takes focus) so focus can go back to it
  const opener = useRef<HTMLElement | null>(null);
  const { ds, dsAll, st, proc, selected } = ctx;
  const rankLabel = ds.rankNames ? ds.rankNames[RANKS.indexOf(st.rank)] : st.rank;
  const nFilters = (st.filters?.length ?? 0) + (st.excluded?.length ?? 0) + describeMarker(st.marker).length + (st.absolute ? 1 : 0);
  const compareText = design
    ? design.error ? 'Design formula: needs attention' : `Model: ${design.label}`
    : st.groupField && st.groupA && st.groupB ? `${st.groupB} vs ${st.groupA}` : 'No comparison set';
  const compareWarn = !!design?.error || (!design && (!st.groupField || st.groupA === st.groupB || Math.min(ctx.idxA.length, ctx.idxB.length) < 2));

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const chip = (id: Panel, label: string, value: ReactNode, opts: { warn?: boolean; title?: string } = {}) => (
    <button className={'ctx-chip' + (open === id ? ' on' : '') + (opts.warn ? ' warn' : '')} aria-expanded={open === id} aria-controls="ctx-drawer"
      title={opts.title} onClick={(e) => { opener.current = e.currentTarget; setOpen(open === id ? null : id); }}>
      <span className="ctx-label">{label}</span><span className="ctx-value">{value}</span><span className="ctx-caret" aria-hidden>▾</span>
    </button>
  );

  return (
    <>
      <div className="ctxbar" role="region" aria-label="Analysis settings">
        <PanelSize side="right" />
        <div className="ctxbar-inner">
          <div className="work-heading">Analysis settings</div>
          {chip('data', 'Data', <><b>{ds.name}</b> · {proc.samples.length}{proc.samples.length !== dsAll.samples.length ? ` of ${dsAll.samples.length}` : ''} samples · {proc.isRelative ? 'Relative' : 'Counts'}{nFilters ? ' · filtered' : ''}</>, { title: 'Dataset and sample filters' })}
          {!NO_GROUPS.includes(tab) && chip('compare', 'Compare', <>{compareText}{!design && st.groupField && <> · {ctx.idxB.length} vs {ctx.idxA.length} samples</>}{compareWarn && <> · Review required</>}</>, { warn: compareWarn, title: st.groupField ? `Grouping: ${st.groupField}` : 'Choose what to compare' })}
          {!NO_FEATURES.includes(tab) && chip('taxa', 'Features', `${rankLabel}${tab === 'composition' ? ' · ' + NORM_LABEL[st.normalisation] : ''} · ≥${Number((st.minPrevalence * 100).toFixed(4))}% prevalence · ${proc.taxa.length} kept`, { title: tab === 'composition' ? 'Taxonomic level, filters and normalisation' : 'Taxonomic level and filters' })}
          {(USES_FDR.includes(tab) || USES_TOPN.includes(tab)) && chip('display', 'Results', [USES_FDR.includes(tab) && `FDR ${st.alpha}`, USES_TOPN.includes(tab) && `top ${st.topN} taxa`].filter(Boolean).join(' · '), { title: 'Significance threshold and number of taxa shown' })}
          {chip('selection', 'Selected', selected.size ? `${selected.size} taxa` : 'none', { title: 'Taxa selected across all views' })}
          {chip('colours', 'Colours', <span className="ctx-swatch">{PALETTES[ctx.palette]?.colors.slice(0, 6).map((c) => <i key={c} style={{ background: c }} />)}</span>, { title: `Colour palette: ${PALETTES[ctx.palette]?.label ?? ''}` })}
        </div>
      </div>
      {open && (
        <Drawer title={{ data: 'Data and samples', compare: 'What to compare', taxa: tab === 'composition' ? 'Features: level, filters, normalisation' : 'Feature filters', display: 'Results', selection: 'Selected taxa', colours: 'Colours' }[open]} onClose={() => setOpen(null)} opener={opener}>
          {open === 'data' && <DataPanel ctx={ctx} close={() => setOpen(null)} nFilters={nFilters} />}
          {open === 'compare' && <ComparePanel ctx={ctx} design={design} />}
          {open === 'taxa' && <TaxaPanel ctx={ctx} composition={tab === 'composition'} />}
          {open === 'display' && <DisplayPanel ctx={ctx} />}
          {open === 'colours' && <ColoursPanel ctx={ctx} choosePalette={choosePalette} />}
          {open === 'selection' && <SelectionPanel ctx={ctx} close={() => setOpen(null)} />}
        </Drawer>
      )}
    </>
  );
}

function Drawer({ title, onClose, opener, children }: { title: string; onClose: () => void; opener: RefObject<HTMLElement | null>; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); }, [title]);
  // return focus to the chip that opened the drawer, and keep Tab inside the drawer while it is open
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !ref.current) return;
      const f = [...ref.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled') && x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); const back = opener.current; if (back?.isConnected) back.focus(); };
  }, [opener]);
  // rendered into <body>: the sticky header's backdrop-filter would otherwise trap position: fixed
  return createPortal(
    <aside id="ctx-drawer" className="drawer" role="dialog" aria-label={title} tabIndex={-1} ref={ref}>
      <div className="drawer-head">
        <h3>{title}</h3>
        <button className="icon-btn" onClick={onClose} aria-label="Close settings" title="Close (Esc)">✕</button>
      </div>
      <div className="drawer-body">{children}</div>
      <div className="drawer-foot small muted">Preview prevalence before applying. Other changes apply immediately. Esc closes this panel.</div>
    </aside>,
    document.body,
  );
}

function DataPanel({ ctx, close, nFilters }: { ctx: Ctx; close: () => void; nFilters: number }) {
  const { ds, dsAll, st, setSt, proc } = ctx;
  return (
    <>
      <div style={{ fontWeight: 700 }}>{ds.name}</div>
      <div className="row small muted" style={{ margin: '6px 0 10px' }}>
        <span className="pill">{proc.samples.length} samples analysed</span>
        <span className="pill">{dsAll.features.length} features</span>
        <span className="pill">{dsAll.metaFields.length} metadata fields</span>
      </div>
      <button className="btn small" onClick={() => { close(); ctx.goto('data'); }}>Load other data…</button>
      {proc.dropped.samples.length > 0 && <details><summary>Review {proc.dropped.samples.length} depth or filtering exclusions</summary><p style={{ overflowWrap: 'anywhere' }}>{proc.dropped.samples.join(', ')}</p></details>}
      <h4 className="drawer-sub">Which samples</h4>
      <FilterPanel dsAll={dsAll} st={st} setSt={setSt} kept={ds.samples.length} />
      {nFilters > 0 && <div className="small muted" style={{ marginTop: 6 }}>{describeFilters(st) || `${st.excluded?.length ?? 0} sample(s) excluded by hand on the Load page.`}</div>}
      {proc.dropped.samples.length > 0 && <div className="note">{proc.dropped.samples.length} sample(s) below the read-depth cut-off or empty after filtering are also left out.</div>}
    </>
  );
}

function ComparePanel({ ctx, design }: { ctx: Ctx; design: DesignSummary | null }) {
  const { ds, st, setSt } = ctx;
  const cats = categoricalFields(ds);
  const allLevels = st.groupField ? [...new Set(ds.samples.map((s) => ds.metadata[s]?.[st.groupField] ?? ''))].filter(Boolean).sort() : [];
  return (
    <>
      <p className="small muted" style={{ marginTop: 0 }}>Used by differential abundance, enrichment, prediction and every group colour.</p>
      <Field label="Group samples by">
        <select aria-label="Group samples by" value={st.groupField} onChange={(e) => {
          const f = e.target.value;
          const lv = [...new Set(ds.samples.map((s) => ds.metadata[s]?.[f] ?? ''))].filter(Boolean).sort();
          setSt({ groupField: f, groupA: lv[0] ?? '', groupB: lv[1] ?? '' });
        }}>
          {cats.length === 0 && <option value="">(no metadata)</option>}
          {cats.map((f) => <option key={f}>{f}</option>)}
        </select>
      </Field>
      <div className="row">
        <Field label="Reference (A)">
          <select aria-label="Reference group" title="Selecting the other group swaps A and B" value={st.groupA} onChange={(e) => setSt({ groupA: e.target.value, groupB: e.target.value === st.groupB ? st.groupA : st.groupB })}>{allLevels.map((l) => <option key={l}>{l}</option>)}</select>
        </Field>
        <Field label="Compared (B)">
          <select aria-label="Comparison group" title="Selecting the other group swaps A and B" value={st.groupB} onChange={(e) => setSt({ groupB: e.target.value, groupA: e.target.value === st.groupA ? st.groupB : st.groupA })}>{allLevels.map((l) => <option key={l}>{l}</option>)}</select>
        </Field>
      </div>
      <DesignPanel ds={ds} st={st} setSt={setSt} info={design} />
    </>
  );
}

function TaxaPanel({ ctx, composition }: { ctx: Ctx; composition: boolean }) {
  const { ds, st, setSt, proc, setSelected } = ctx;
  const [preview, setPreview] = useState<{value: number; source: Settings} | null>(null);
  const draft = preview?.source === st ? preview : null;
  const check = useTask('preview', () => draft ? {ds, st: {...st, minPrevalence: draft.value, normalisation: 'relative'}} : null,
    JSON.stringify([idOf(ds), idOf(st), draft?.value]), {auto: false});
  useEffect(() => {
    if (!draft) return;
    const timer = window.setTimeout(check.run, 140);
    return () => clearTimeout(timer);
  }, [draft, ds, check.run]);
  return (
    <>
      <Field label={ds.rankNames ? 'Collapse to level' : 'Collapse to rank'} hint={ds.kind === 'functions' ? 'Functional profile: the last level is the function itself; EC numbers also collapse to their classes' : undefined}>
        <select value={st.rank} onChange={(e) => { setSt({ rank: e.target.value as Settings['rank'] }); setSelected(new Set()); }}>
          {RANKS.map((r, i) => ({ r, i })).slice(1)
            .filter(({ i }) => !ds.rankNames || i === RANKS.length - 1 || (ds.rankNames[i] !== ds.rankNames[i - 1] && ds.features.some((f) => ds.taxonomy[f]?.[i] !== ds.taxonomy[f]?.[0])))
            .map(({ r, i }) => <option key={r} value={r}>{ds.rankNames ? ds.rankNames[i] : r}</option>)}
        </select>
      </Field>
      <Field label={`Keep taxa present in ≥ ${Number(((draft?.value ?? st.minPrevalence) * 100).toFixed(4))}% of samples`} hint="Prevalence filter">
        <input type="range" min={0} max={0.8} step={0.05} aria-label="Preview minimum prevalence" value={draft?.value ?? st.minPrevalence} onChange={(e) => {
          const value = +e.target.value;
          setPreview({value, source: st});
        }} />
      </Field>
      {draft && <div className="note" role="status">
        {check.data ? <>Samples {proc.samples.length} → {check.data.samples} · Features {proc.taxa.length} → {check.data.taxa}</> : check.error || 'Calculating preview…'}
        <div className="row"><button className="btn small" disabled={!check.data?.samples || !check.data?.taxa} onClick={() => setSt({minPrevalence: draft.value})}>Apply prevalence</button>
        <button className="btn small" onClick={() => setPreview(null)}>Discard</button></div>
      </div>}
      <div className="row">
        <Field label="Detection > (rel.)" hint="A taxon counts as present in a sample above this relative abundance">
          <select value={st.minRelAbundance} onChange={(e) => setSt({ minRelAbundance: +e.target.value })}>
            {[0, 0.0001, 0.001, 0.005, 0.01].map((v) => <option key={v} value={v}>{v === 0 ? '> 0' : `${v * 100}%`}</option>)}
          </select>
        </Field>
        <Field label="Min. reads/sample">
          <input type="number" min={0} step={1} value={st.minDepth} disabled={ds.isRelative} onChange={(e) => setSt({ minDepth: Math.max(0, Math.floor(+e.target.value)) })} />
        </Field>
      </div>
      <div className="row">
        <Field label="Low-count filter" hint="Keep taxa with at least this many reads in the share of samples on the right (MicrobiomeAnalyst default: 4 reads in 20%)">
          <select value={st.minCount ?? 0} disabled={ds.isRelative} onChange={(e) => setSt({ minCount: +e.target.value || undefined })}>
            {[0, 2, 4, 10, 20].map((v) => <option key={v} value={v}>{v ? `≥ ${v} reads` : 'off'}</option>)}
          </select>
        </Field>
        <Field label="in ≥ samples">
          <select value={st.minCountPrev ?? 0.2} disabled={!st.minCount || ds.isRelative} onChange={(e) => setSt({ minCountPrev: +e.target.value })}>
            {[0.1, 0.2, 0.3, 0.5].map((v) => <option key={v} value={v}>{v * 100}%</option>)}
          </select>
        </Field>
      </div>
      <div className="row">
        <Field label="Low-variance filter" hint="Drop the least variable taxa: they cannot separate groups and add to the multiple-testing burden">
          <select value={st.varFilter ?? ''} onChange={(e) => setSt({ varFilter: (e.target.value || undefined) as Settings['varFilter'], varDrop: e.target.value ? st.varDrop ?? 0.1 : undefined })}>
            <option value="">off</option><option value="iqr">by IQR</option><option value="sd">by SD</option><option value="cv">by CV</option>
          </select>
        </Field>
        <Field label="drop">
          <select value={st.varDrop ?? 0.1} disabled={!st.varFilter} onChange={(e) => setSt({ varDrop: +e.target.value })}>
            {[0.05, 0.1, 0.2, 0.3].map((v) => <option key={v} value={v}>{v * 100}%</option>)}
          </select>
        </Field>
      </div>
      {composition && <Field label="Composition and heatmap scale" hint="CLR applies to the heatmap. Stacked bars always need nonnegative values.">
        <CompositionScale ctx={ctx} label="Composition and heatmap scale" />
      </Field>}
      {proc.dropped.samples.length > 0 && <div className="note">{proc.dropped.samples.length} sample(s) below the depth cut-off or empty after filtering were removed.</div>}
      <div className="small muted">{proc.taxa.length} kept; filters removed {proc.dropped.taxa}. Statistics use detected taxa only.</div>
    </>
  );
}

function DisplayPanel({ ctx }: { ctx: Ctx }) {
  const { st, setSt } = ctx;
  return (
    <>
      <div className="row">
        <Field label="FDR threshold">
          <select value={st.alpha} onChange={(e) => setSt({ alpha: +e.target.value })}>{[0.01, 0.05, 0.1, 0.2].map((v) => <option key={v}>{v}</option>)}</select>
        </Field>
        <Field label="Top taxa shown">
          <select value={st.topN} onChange={(e) => setSt({ topN: +e.target.value })}>{[8, 10, 15, 20, 30].map((v) => <option key={v}>{v}</option>)}</select>
        </Field>
      </div>
    </>
  );
}

function ColoursPanel({ ctx, choosePalette }: { ctx: Ctx; choosePalette: (p: string) => void }) {
  const { palette } = ctx;
  return (
    <>
      <Field label="Colour palette (all figures)">
        <select value={palette} onChange={(e) => choosePalette(e.target.value)}>{Object.entries(PALETTES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
      </Field>
      <div className="palette-swatch">{PALETTES[palette].colors.slice(0, 12).map((c) => <i key={c} style={{ background: c }} />)}</div>
      <Field label="Heatmap scale (abundance, correlation magnitude)">
        <select value={colorStore.get().seq} onChange={(e) => colorStore.set({ seq: e.target.value })}>{Object.entries(SEQ_SCALES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
      </Field>
      <div className="cp-grad" style={{ background: `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map(sequential).join(', ')})` }} />
      <Field label="Diverging scale (fold changes, CLR, correlations)">
        <select value={colorStore.get().div} onChange={(e) => colorStore.set({ div: e.target.value })}>{Object.entries(DIV_SCALES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
      </Field>
      <div className="cp-grad" style={{ background: `linear-gradient(90deg, ${[-1, -0.5, 0, 0.5, 1].map(diverging).join(', ')})` }} />
      <p className="small muted">Each figure also has a <b>Colours ▾</b> button: give one figure its own palette, or pick any series' colour by hand.</p>
    </>
  );
}

function SelectionPanel({ ctx, close }: { ctx: Ctx; close: () => void }) {
  const { selected, setSelected } = ctx;
  if (!selected.size) return <div className="small muted">Click taxa in any view (or drag on the volcano plot) to select them; the selection is shared by every view.</div>;
  return (
    <>
      <div className="taglist">{[...selected].slice(0, 60).map((t) => <span key={t} className="chip on" onClick={() => ctx.toggle(t)} title="Remove">{t} ×</span>)}</div>
      <div className="row" style={{ marginTop: 8 }}>
        <button className="btn small" onClick={() => navigator.clipboard?.writeText([...selected].join('\n'))}>Copy list</button>
        <button className="btn small" onClick={() => setSelected(new Set())}>Clear</button>
        <button className="btn small" onClick={() => {close();ctx.goto('taxon');}}>Explore selected taxa</button>
        <button className="btn small" onClick={() => {close();ctx.goto('lists');}}>Save as a list…</button>
      </div>
    </>
  );
}
