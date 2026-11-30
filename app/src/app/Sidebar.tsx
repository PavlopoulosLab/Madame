// Left-hand analysis settings, in the order an analysis is set up:
// which samples → what to compare → how taxa are filtered and normalised → how results are shown.
import DesignPanel from '../features/setup/DesignPanel';
import FilterPanel from '../features/setup/FilterPanel';
import { categoricalFields } from '../lib/core/process';
import { RANKS, type Settings } from '../lib/core/types';
import { Field, PALETTES } from '../ui';
import type { Ctx } from './context';

export interface DesignSummary { formula: string; n: number; dropped: number; label: string; error?: string }

export default function Sidebar({ ctx, design, choosePalette }: { ctx: Ctx; design: DesignSummary | null; choosePalette: (p: string) => void }) {
  const { ds, dsAll, st, setSt, proc, selected, setSelected, palette } = ctx;
  const cats = categoricalFields(ds);
  const allLevels = st.groupField ? [...new Set(ds.samples.map((s) => ds.metadata[s]?.[st.groupField] ?? 'NA'))].sort() : [];

  return (
    <aside className="sidebar">
      <details className="card settings" open={typeof window === 'undefined' || window.innerWidth > 1000}>
        <summary><span className="small muted">Dataset · settings</span></summary>
        <div className="small muted">Dataset</div>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>{ds.name}</div>
        <div className="row small muted" style={{ marginBottom: 10 }}>
          <span className="pill">{proc.samples.length} samples</span>
          <span className="pill">{proc.taxa.length} {ds.rankNames ? (ds.rankNames[RANKS.indexOf(st.rank)] === 'vOTU' ? 'vOTUs' : `${ds.rankNames[RANKS.indexOf(st.rank)].toLowerCase()} features`) : `${st.rank.toLowerCase()} taxa`}</span>
        </div>

        <div className="side-step"><span>1</span> Samples</div>
        <FilterPanel dsAll={dsAll} st={st} setSt={setSt} kept={ds.samples.length} />

        <div className="side-step"><span>2</span> Comparison</div>
        <Field label="Group samples by">
          <select value={st.groupField} onChange={(e) => {
            const f = e.target.value;
            const lv = [...new Set(ds.samples.map((s) => ds.metadata[s]?.[f] ?? 'NA'))].sort();
            setSt({ groupField: f, groupA: lv[0] ?? '', groupB: lv[1] ?? '' });
          }}>
            {cats.length === 0 && <option value="">(no metadata)</option>}
            {cats.map((f) => <option key={f}>{f}</option>)}
          </select>
        </Field>
        <div className="row">
          <Field label="Reference (A)">
            <select value={st.groupA} onChange={(e) => setSt({ groupA: e.target.value })}>{allLevels.map((l) => <option key={l}>{l}</option>)}</select>
          </Field>
          <Field label="Compared (B)">
            <select value={st.groupB} onChange={(e) => setSt({ groupB: e.target.value })}>{allLevels.map((l) => <option key={l}>{l}</option>)}</select>
          </Field>
        </div>
        <DesignPanel ds={ds} st={st} setSt={setSt} info={design} />

        <div className="side-step"><span>3</span> Taxa &amp; normalisation</div>
        <Field label={ds.rankNames ? 'Collapse to level' : 'Collapse to rank'} hint={ds.kind === 'functions' ? 'Functional profile: the last level is the function itself; EC numbers also collapse to their classes' : undefined}>
          <select value={st.rank} onChange={(e) => { setSt({ rank: e.target.value as Settings['rank'] }); setSelected(new Set()); }}>
            {RANKS.map((r, i) => ({ r, i })).slice(1)
              // functional profiles: only the levels that exist (e.g. EC class, subclass…) and the function itself
              .filter(({ i }) => !ds.rankNames || i === RANKS.length - 1 || (ds.rankNames[i] !== ds.rankNames[i - 1] && ds.features.some((f) => ds.taxonomy[f]?.[i] !== ds.taxonomy[f]?.[0])))
              .map(({ r, i }) => <option key={r} value={r}>{ds.rankNames ? ds.rankNames[i] : r}</option>)}
          </select>
        </Field>
        <Field label={`Keep taxa present in ≥ ${Math.round(st.minPrevalence * 100)}% of samples`} hint="Prevalence filter">
          <input type="range" min={0} max={0.8} step={0.05} value={st.minPrevalence} onChange={(e) => setSt({ minPrevalence: +e.target.value })} />
        </Field>
        <div className="row">
          <Field label="Detection ≥ (rel.)" hint="A taxon counts as present in a sample above this relative abundance">
            <select value={st.minRelAbundance} onChange={(e) => setSt({ minRelAbundance: +e.target.value })}>
              {[0, 0.0001, 0.001, 0.005, 0.01].map((v) => <option key={v} value={v}>{v === 0 ? '> 0' : `${v * 100}%`}</option>)}
            </select>
          </Field>
          <Field label="Min. reads/sample">
            <input type="number" min={0} step={500} value={st.minDepth} disabled={ds.isRelative} onChange={(e) => setSt({ minDepth: +e.target.value })} />
          </Field>
        </div>
        <Field label="Normalisation (composition & heatmap)">
          <select value={st.normalisation} onChange={(e) => setSt({ normalisation: e.target.value as Settings['normalisation'] })}>
            <option value="relative">Relative abundance</option>
            <option value="clr">CLR (centred log-ratio)</option>
            <option value="rarefy" disabled={ds.isRelative}>Rarefy to min. depth</option>
            <option value="none">Raw counts</option>
          </select>
        </Field>
        {proc.dropped.samples.length > 0 && <div className="note">{proc.dropped.samples.length} sample(s) below the depth cut-off were removed.</div>}
        <div className="small muted">Filters removed {proc.dropped.taxa} taxa. Statistics use detected taxa only.</div>

        <div className="side-step"><span>4</span> Results &amp; appearance</div>
        <div className="row">
          <Field label="FDR threshold">
            <select value={st.alpha} onChange={(e) => setSt({ alpha: +e.target.value })}>{[0.01, 0.05, 0.1, 0.2].map((v) => <option key={v}>{v}</option>)}</select>
          </Field>
          <Field label="Top taxa shown">
            <select value={st.topN} onChange={(e) => setSt({ topN: +e.target.value })}>{[8, 10, 15, 20, 30].map((v) => <option key={v}>{v}</option>)}</select>
          </Field>
        </div>
        <Field label="Colour palette (all figures)">
          <select value={palette} onChange={(e) => choosePalette(e.target.value)}>{Object.entries(PALETTES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
        </Field>
        <div className="palette-swatch">{PALETTES[palette].colors.slice(0, 12).map((c) => <i key={c} style={{ background: c }} />)}</div>

        <h3>Selection <span className="muted">({selected.size})</span></h3>
        {selected.size === 0 ? (
          <div className="small muted">Click taxa in any view (or drag on the volcano plot) to select them; the selection is shared by every view.</div>
        ) : (
          <>
            <div className="taglist">{[...selected].slice(0, 30).map((t) => <span key={t} className="chip on" onClick={() => ctx.toggle(t)} title="Remove">{t} ×</span>)}</div>
            <div className="row" style={{ marginTop: 8 }}>
              <button className="btn small" onClick={() => navigator.clipboard?.writeText([...selected].join('\n'))}>Copy list</button>
              <button className="btn small" onClick={() => setSelected(new Set())}>Clear</button>
            </div>
          </>
        )}
      </details>
    </aside>
  );
}
