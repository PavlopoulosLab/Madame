// The settings drawer: which samples, what is compared, how taxa are filtered, how results are shown. It opens from the
// marked words of the settings sentence. The page stays usable beside it, so figures update while you change a setting.
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { CompositionScale } from '../features/explore/CompositionScale';
import NoGroups from '../features/compare/NoGroups';
import { useTask, idOf } from '../workers/useTask';
import DesignPanel from '../features/setup/DesignPanel';
import FilterPanel from '../features/setup/FilterPanel';
import { isMissing } from '../lib/core/missing';
import { categoricalFields } from '../lib/core/process';
import { describeFilters } from '../lib/core/subset';
import { RANKS, type Settings } from '../lib/core/types';
import { DIV_SCALES, Field, NumberField, PALETTES, SEQ_SCALES, colorStore, diverging, sequential } from '../ui';
import type { Ctx, SettingsSection } from './context';
import type { DesignSummary } from './SettingsLine';

const SECTIONS: { id: SettingsSection; label: string; title: string }[] = [
  { id: 'data', label: 'Samples', title: 'Which samples' },
  { id: 'compare', label: 'Compare', title: 'What to compare' },
  { id: 'features', label: 'Taxa', title: 'Taxonomic level and filters' },
  { id: 'results', label: 'Results', title: 'Cut-off and number of taxa' },
  { id: 'selected', label: 'Selected taxa', title: 'Selected taxa' },
  { id: 'colours', label: 'Colours', title: 'Colours' },
];
/** below this width the drawer covers the page (as in shell.css), so the keyboard stays inside it */
const BESIDE = '(min-width: 1240px)';

export default function SettingsDrawer({ ctx, design, section, show, close, choosePalette }: { ctx: Ctx; design: DesignSummary | null; section: SettingsSection; show: (s: SettingsSection) => void; close: () => void; choosePalette: (p: string) => void }) {
  const ref = useRef<HTMLElement>(null);
  const { title } = SECTIONS.find((s) => s.id === section)!;
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.fig-max, .export-panel, dialog[open], .more-panel, .session-panel')) close();
      if (e.key !== 'Tab' || !ref.current?.contains(document.activeElement) || matchMedia(BESIDE).matches) return;
      const f = [...ref.current.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled') && x.offsetParent !== null);
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);
  const leave = { ...ctx, goto: (...to: Parameters<Ctx['goto']>) => { close(); ctx.goto(...to); } };
  // rendered into <body>, so no parent can clip it or cover it
  return createPortal(
    <aside id="settings" className="drawer" role="dialog" aria-label="Settings" tabIndex={-1} ref={ref}>
      <div className="drawer-head"><h2>Settings</h2><button className="btn small" onClick={close} title="Close (Esc)">Close</button></div>
      <div className="drawer-tabs" role="group" aria-label="Settings sections">
        {SECTIONS.map((s) => <button key={s.id} className={s.id === section ? 'on' : ''} aria-pressed={s.id === section} onClick={() => show(s.id)}>{s.label}{s.id === 'selected' && ctx.selected.size ? ` (${ctx.selected.size})` : ''}</button>)}
      </div>
      <div className="drawer-body card" key={section}>
        <h3 className="drawer-title">{title}</h3>
        {section === 'data' && <DataPanel ctx={leave} />}
        {section === 'compare' && <ComparePanel ctx={leave} design={design} />}
        {section === 'features' && <TaxaPanel ctx={ctx} />}
        {section === 'results' && <DisplayPanel ctx={ctx} />}
        {section === 'selected' && <SelectionPanel ctx={leave} />}
        {section === 'colours' && <ColoursPanel ctx={ctx} choosePalette={choosePalette} />}
      </div>
      <div className="drawer-foot small muted">Changes apply at once to every page.</div>
    </aside>,
    document.body,
  );
}

/** for a button that is gone after the click: the focus stays in the drawer */
const keepFocus = (e: MouseEvent) => e.currentTarget.closest<HTMLElement>('.drawer')?.focus();

function DataPanel({ ctx }: { ctx: Ctx }) {
  const { ds, dsAll, st, setSt, proc } = ctx;
  return (
    <>
      <p>{proc.samples.length} of {dsAll.samples.length} samples are analysed. {proc.dropped.samples.length > 0 && `${proc.dropped.samples.length} were left out because of low depth, the taxon filters or missing absolute measurements.`}</p>
      {proc.dropped.samples.length > 0 && <details><summary>Samples left out</summary><p style={{ overflowWrap: 'anywhere' }}>{proc.dropped.samples.join(', ')}</p></details>}
      <FilterPanel dsAll={dsAll} st={st} setSt={setSt} />
      <button className="btn small" onClick={() => ctx.goto('data')}>Load other data</button>
    </>
  );
}

/** The choices of a menu with the one in use, also when the filters left no sample of it: a menu without it would show another one as chosen. */
const withChosen = (all: string[], now: string) => (all.includes(now) ? all : [now, ...all]);

function ComparePanel({ ctx, design }: { ctx: Ctx; design: DesignSummary | null }) {
  const { ds, st, setSt } = ctx;
  const cats = categoricalFields(ds);
  // no groups to choose from: how to get them, and the design formula, which can also test a numeric field
  if (!cats.length && !st.design?.enabled) return <><NoGroups ctx={ctx} inCompare />{ds.metaFields.length > 0 && <DesignPanel ds={ds} st={st} setSt={setSt} info={design} />}</>;
  const allLevels = st.groupField ? [...new Set(ds.samples.map((s) => ds.metadata[s]?.[st.groupField] ?? ''))].filter((l) => !isMissing(l)).sort() : [];
  const groupOptions = (now: string) => withChosen(allLevels, now).map((l) => <option key={l} value={l}>{l ? (allLevels.includes(l) ? l : `${l} (no samples)`) : 'none'}</option>);
  return (
    <>
      <p className="small muted" style={{ marginTop: 0 }}>Used by differential abundance, enrichment, prediction and every group colour.</p>
      <Field label="Group samples by">
        <select aria-label="Group samples by" value={st.groupField} onChange={(e) => {
          const f = e.target.value;
          const lv = [...new Set(ds.samples.map((s) => ds.metadata[s]?.[f] ?? ''))].filter((l) => !isMissing(l)).sort();
          const d = st.design, follows = d && (!d.main || d.main === st.groupField); // a formula about another field stays
          setSt({ groupField: f, groupA: lv[0] ?? '', groupB: lv[1] ?? '',
            ...(follows && { design: { ...d, main: d.main && f, mainAsFactor: false, block: d.block === f ? '' : d.block, covariates: d.covariates.filter((c) => c !== f) } }) });
        }}>
          {withChosen(cats, st.groupField).map((f) => <option key={f} value={f}>{f || (cats.length ? 'choose a field' : '(no metadata)')}</option>)}{/* with a value: the text of an option loses double spaces */}
        </select>
      </Field>
      <div className="row">
        <Field label="Reference (A)">
          <select aria-label="Reference group" title="Selecting the other group swaps A and B" value={st.groupA} onChange={(e) => setSt({ groupA: e.target.value, groupB: e.target.value === st.groupB ? st.groupA : st.groupB })}>{groupOptions(st.groupA)}</select>
        </Field>
        <Field label="Compared (B)">
          <select aria-label="Comparison group" title="Selecting the other group swaps A and B" value={st.groupB} onChange={(e) => setSt({ groupB: e.target.value, groupA: e.target.value === st.groupA ? st.groupB : st.groupA })}>{groupOptions(st.groupB)}</select>
        </Field>
      </div>
      <DesignPanel ds={ds} st={st} setSt={setSt} info={design} />
    </>
  );
}

function TaxaPanel({ ctx }: { ctx: Ctx }) {
  const { ds, st, setSt, proc, setSelected } = ctx;
  const [preview, setPreview] = useState<{value: number; source: Settings} | null>(null);
  const draft = preview?.source === st ? preview : null;
  const check = useTask('preview', () => draft ? {ds, st: {...st, minPrevalence: draft.value, normalisation: st.normalisation==='absolute' ? 'absolute' : 'relative'}} : null,
    JSON.stringify([idOf(ds), idOf(st), draft?.value]), {auto: false});
  useEffect(() => {
    if (!draft) return;
    const timer = window.setTimeout(check.run, 140);
    return () => clearTimeout(timer);
  }, [draft, ds, check.run]);
  return (
    <>
      <Field label={ds.rankNames ? 'Level' : 'Taxonomic level'} hint={ds.kind === 'functions' ? 'Functional profile: the last level is the function itself; EC numbers also collapse to their classes' : undefined}>
        <select value={st.rank} onChange={(e) => { setSt({ rank: e.target.value as Settings['rank'] }); setSelected(new Set()); }}>
          {RANKS.map((r, i) => ({ r, i })).slice(1)
            .filter(({ i }) => !ds.rankNames || i === RANKS.length - 1 || (ds.rankNames[i] !== ds.rankNames[i - 1] && ds.features.some((f) => ds.taxonomy[f]?.[i] !== ds.taxonomy[f]?.[0])))
            .map(({ r, i }) => <option key={r} value={r}>{ds.rankNames ? ds.rankNames[i] : r}</option>)}
        </select>
      </Field>
      <Field label={`Keep taxa present in at least ${Number(((draft?.value ?? st.minPrevalence) * 100).toFixed(4))}% of samples`} hint="Prevalence filter">
        <input type="range" min={0} max={0.8} step={0.05} aria-label="Preview minimum prevalence" value={draft?.value ?? st.minPrevalence} onChange={(e) => {
          const value = +e.target.value;
          setPreview({value, source: st});
        }} />
      </Field>
      {draft && <div className="note" role="status">
        {check.data ? <>This keeps {check.data.samples} samples and {check.data.taxa} taxa (now {proc.samples.length} and {proc.taxa.length}).</> : check.error || 'Calculating preview…'}
        <div className="row"><button className="btn small" disabled={!check.data?.samples || !check.data?.taxa} onClick={(e) => { keepFocus(e); setSt({minPrevalence: draft.value}); }}>Apply prevalence</button>
        <button className="btn small" onClick={(e) => { keepFocus(e); setPreview(null); }}>Discard</button></div>
      </div>}
      <div className="row">
        <Field label="Counts as present" hint="A taxon counts as present in a sample above this relative abundance">
          <select value={st.minRelAbundance} onChange={(e) => setSt({ minRelAbundance: +e.target.value })}>
            {[0, 0.0001, 0.001, 0.005, 0.01].map((v) => <option key={v} value={v}>{v === 0 ? 'above 0' : `above ${v * 100}%`}</option>)}
          </select>
        </Field>
        <Field label="Minimum reads per sample">
          <NumberField label="Minimum reads per sample" min={0} step={1} value={st.minDepth} disabled={ds.isRelative} onCommit={(v) => setSt({ minDepth: Math.floor(v) })} />
        </Field>
      </div>
      <div className="row">
        <Field label="Low-count filter" hint="Keep taxa with at least this many reads in the share of samples on the right (MicrobiomeAnalyst default: 4 reads in 20%)">
          <select value={st.minCount ?? 0} disabled={ds.isRelative} onChange={(e) => setSt({ minCount: +e.target.value || undefined })}>
            {[0, 2, 4, 10, 20].map((v) => <option key={v} value={v}>{v ? `at least ${v} reads` : 'off'}</option>)}
          </select>
        </Field>
        <Field label="in this share of samples">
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
        <Field label="Leave out">
          <select value={st.varDrop ?? 0.1} disabled={!st.varFilter} onChange={(e) => setSt({ varDrop: +e.target.value })}>
            {[0.05, 0.1, 0.2, 0.3].map((v) => <option key={v} value={v}>{v * 100}%</option>)}
          </select>
        </Field>
      </div>
      <Field label="Composition and heatmap scale" hint="Rarefied also applies to alpha diversity. CLR applies to the heatmap only: stacked bars need values above zero.">
        <CompositionScale ctx={ctx} label="Composition and heatmap scale" />
      </Field>
      {proc.dropped.samples.length > 0 && <div className="note">{proc.dropped.samples.length} {proc.dropped.samples.length === 1 ? 'sample' : 'samples'} removed after depth, availability and feature checks.</div>}
      <div className="small muted">{proc.taxa.length} taxa kept, {proc.dropped.taxa} removed by the filters. Statistics use detected taxa only.</div>
    </>
  );
}

function DisplayPanel({ ctx }: { ctx: Ctx }) {
  const { st, setSt } = ctx;
  return (
    <>
      <div className="row">
        <Field label="FDR threshold">
          <select value={st.alpha} onChange={(e) => setSt({ alpha: +e.target.value })}>{[0.01, 0.05, 0.1, 0.2].map((v) => <option key={v} value={v}>{v}</option>)}</select>
        </Field>
        <Field label="Top taxa shown">
          <select value={st.topN} onChange={(e) => setSt({ topN: +e.target.value })}>{[8, 10, 15, 20, 30].map((v) => <option key={v} value={v}>{v}</option>)}</select>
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
      <p className="small muted">Each figure also has a <b>Colours</b> button: give one figure its own palette, or pick any series' colour by hand.</p>
    </>
  );
}

function SelectionPanel({ ctx }: { ctx: Ctx }) {
  const { selected, setSelected } = ctx;
  if (!selected.size) return <div className="small muted">Click taxa in any view (or drag on the volcano plot) to select them; the selection is shared by every view.</div>;
  return (
    <>
      <div className="taglist">{[...selected].slice(0, 60).map((t) => <button key={t} className="chip on" onClick={(e) => { keepFocus(e); ctx.toggle(t); }} aria-label={`Remove ${t}`}>{t} ×</button>)}</div>
      <div className="row" style={{ marginTop: 8 }}>
        <button className="btn small" onClick={() => navigator.clipboard?.writeText([...selected].join('\n'))}>Copy list</button>
        <button className="btn small" onClick={(e) => { keepFocus(e); setSelected(new Set()); }}>Clear</button>
        <button className="btn small" onClick={() => ctx.goto('taxon')}>Explore selected taxa</button>
        <button className="btn small" onClick={() => ctx.goto('lists')}>Save as a list…</button>
      </div>
    </>
  );
}
