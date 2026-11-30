// Comparison-drawer controls for design formulas: variable of interest, covariates, pairing/blocking.
import { useMemo } from 'react';
import type { Dataset, Settings, DesignSettings } from '../../lib/core/types';
import { fieldType, type VarType } from '../../lib/stats/lm';
import { Field, Seg, AllNone } from '../../ui';

export function fieldTypes(ds: Dataset): Record<string, VarType> {
  return Object.fromEntries(ds.metaFields.map((f) => [f, fieldType(ds.samples.map((s) => ds.metadata[s]?.[f] ?? ''))]));
}

export default function DesignPanel(props: { ds: Dataset; st: Settings; setSt: (p: Partial<Settings>) => void; info: { formula: string; n: number; dropped: number; label: string; error?: string } | null }) {
  const { ds, st, setSt, info } = props;
  const types = useMemo(() => fieldTypes(ds), [ds]);
  const d: DesignSettings = st.design ?? { enabled: false, main: '', covariates: [], block: '', standardise: true };
  const set = (p: Partial<DesignSettings>) => setSt({ design: { ...d, ...p } });
  const levelsOf = (f: string) => new Set(ds.samples.map((s) => ds.metadata[s]?.[f] ?? '')).size;
  const main = d.main || st.groupField;
  const numericFields = ds.metaFields.filter((f) => types[f] === 'numeric');
  const catFields = ds.metaFields.filter((f) => types[f] === 'categorical' && levelsOf(f) >= 2 && levelsOf(f) <= 12);
  const blockFields = ds.metaFields.filter((f) => types[f] === 'categorical' && levelsOf(f) > 2 && levelsOf(f) < ds.samples.length);
  const covCandidates = ds.metaFields.filter((f) => f !== main && f !== d.block && (types[f] === 'numeric' || (levelsOf(f) >= 2 && levelsOf(f) <= 20)));
  return (
    <>
      <Field label="Model">
        <Seg value={d.enabled ? 'design' : 'two'} options={[{ value: 'two', label: 'Two groups' }, { value: 'design', label: 'Design formula' }]} onChange={(v) => set({ enabled: v === 'design' })} />
      </Field>
      {d.enabled && (
        <div className="design-box">
          <Field label="Variable of interest" hint="Categorical: compares Compared (B) with Reference (A), adjusting for the covariates. Numeric: effect per SD.">
            <select value={main} onChange={(e) => {
              const f = e.target.value;
              if (types[f] === 'categorical') {
                const lv = [...new Set(ds.samples.map((s) => ds.metadata[s]?.[f] ?? 'NA'))].sort();
                setSt({ groupField: f, groupA: lv[0] ?? '', groupB: lv[1] ?? '', design: { ...d, main: f, covariates: d.covariates.filter((c) => c !== f) } });
              } else set({ main: f, covariates: d.covariates.filter((c) => c !== f) });
            }}>
              <optgroup label="Categorical (A vs B)">{catFields.map((f) => <option key={f} value={f}>{f}</option>)}</optgroup>
              {numericFields.length > 0 && <optgroup label="Numeric (per SD)">{numericFields.map((f) => <option key={f} value={f}>{f}</option>)}</optgroup>}
            </select>
          </Field>
          {types[main] === 'numeric' && (
            <label className="small" style={{ display: 'block', marginBottom: 8 }}>
              <input type="checkbox" checked={!!d.mainAsFactor} onChange={(e) => {
                if (e.target.checked) {
                  const lv = [...new Set(ds.samples.map((s) => ds.metadata[s]?.[main] ?? ''))].filter(Boolean).sort((a, b) => Number(a) - Number(b));
                  setSt({ groupField: main, groupA: lv[0] ?? '', groupB: lv[1] ?? '', design: { ...d, main, mainAsFactor: true } });
                } else set({ mainAsFactor: false });
              }} /> treat {main} as discrete levels (compare B with A)
            </label>
          )}
          <div className="lbl">Adjust for covariates {covCandidates.length > 1 && <AllNone onAll={() => set({ covariates: [...covCandidates] })} onNone={() => set({ covariates: [] })} />}</div>
          <div className="cov-list">
            {covCandidates.length === 0 && <span className="small muted">No other metadata fields.</span>}
            {covCandidates.map((f) => (
              <label key={f} className="small">
                <input type="checkbox" checked={d.covariates.includes(f)} onChange={(e) => set({ covariates: e.target.checked ? [...d.covariates, f] : d.covariates.filter((c) => c !== f) })} />
                {' '}{f} <span className="pill" style={{ padding: '0 6px' }}>{types[f] === 'numeric' ? 'num' : `${levelsOf(f)} lv`}</span>
              </label>
            ))}
          </div>
          <Field label="Paired / repeated samples (block)" hint="Subject or pair ID. Fitted as a fixed blocking factor (paired design); PERMANOVA permutes within blocks.">
            <select value={d.block} onChange={(e) => set({ block: e.target.value, covariates: d.covariates.filter((c) => c !== e.target.value) })}>
              <option value="">none</option>
              {blockFields.filter((f) => f !== main).map((f) => <option key={f} value={f}>{f} ({levelsOf(f)} levels)</option>)}
            </select>
          </Field>
          {info && !info.error && (
            <div className="small formula">
              <code>{info.formula}</code>
              <div className="muted">{info.n} samples{info.dropped ? `, ${info.dropped} dropped (missing values)` : ''} · effect: {info.label}</div>
            </div>
          )}
          {info?.error && <div className="note">{info.error}</div>}
        </div>
      )}
    </>
  );
}
