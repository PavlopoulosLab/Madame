// Comparison-drawer controls for design formulas: variable of interest, covariates, pairing/blocking.
import { useMemo } from 'react';
import type { Dataset, Settings, DesignSettings } from '../../lib/core/types';
import { fieldTypes, kindOf } from '../../lib/core/design';
import { SUBJECT_ID } from '../../lib/core/diagnostics';
import { isMissing } from '../../lib/core/missing';
import { Field, Seg, AllNone } from '../../ui';

export default function DesignPanel(props: { ds: Dataset; st: Settings; setSt: (p: Partial<Settings>) => void; info: { formula: string; n: number; dropped: number; label: string; error?: string } | null }) {
  const { ds, st, setSt, info } = props;
  const types = useMemo(() => fieldTypes(ds), [ds]);
  const number = useMemo(() => new Set(ds.metaFields.filter((f) => kindOf(ds, f) === 'number')), [ds]); // batches 1, 2, 3 are groups
  const d: DesignSettings = st.design ?? { enabled: false, main: '', covariates: [], block: '', standardise: true };
  const set = (p: Partial<DesignSettings>) => setSt({ design: { ...d, ...p } });
  const levels = (f: string) => [...new Set(ds.samples.map((s) => ds.metadata[s]?.[f] ?? ''))].filter((v) => !isMissing(v));
  const levelsOf = (f: string) => levels(f).length;
  const main = d.main || st.groupField;
  const numericFields = ds.metaFields.filter((f) => types[f] === 'numeric');
  const catFields = ds.metaFields.filter((f) => types[f] === 'categorical' && levelsOf(f) >= 2 && levelsOf(f) <= 12);
  const blockFields = ds.metaFields.filter((f) => types[f] === 'categorical' && levelsOf(f) > 2 && levelsOf(f) < ds.samples.length);
  // the group field when it can be used, else (a table with numbers only) the first number that is not a subject ID
  const usable = (f: string) => catFields.includes(f) || numericFields.includes(f);
  const enable = () => set({ enabled: true, main: usable(main) || catFields.length ? d.main : numericFields.find((f) => !SUBJECT_ID.test(f)) ?? '' });
  const covCandidates = ds.metaFields.filter((f) => f !== main && f !== d.block && (number.has(f) || (levelsOf(f) >= 2 && levelsOf(f) <= 20)));
  return (
    <>
      <Field label="Model">
        <Seg value={d.enabled ? 'design' : 'two'} options={[{ value: 'two', label: 'Two groups' }, { value: 'design', label: 'Design formula' }]} onChange={(v) => (v === 'design' ? enable() : set({ enabled: false }))} />
      </Field>
      {d.enabled && (
        <div className="design-box">
          <Field label="Variable of interest" hint="Groups: the compared group against the reference, adjusted for the covariates. Numbers: effect per SD.">
            <select value={usable(main) ? main : ''} onChange={(e) => {
              const f = e.target.value;
              // what was set for the variable before does not carry over: its levels, or the new variable as the block
              const next = { ...d, main: f, mainAsFactor: false, block: d.block === f ? '' : d.block, covariates: d.covariates.filter((c) => c !== f) };
              if (types[f] === 'categorical') {
                const lv = levels(f).sort();
                setSt({ groupField: f, groupA: lv[0] ?? '', groupB: lv[1] ?? '', design: next });
              } else set(next);
            }}>
              {!usable(main) && <option value="" disabled>Choose a field</option>}
              {catFields.length > 0 && <optgroup label="Groups">{catFields.map((f) => <option key={f} value={f}>{f}</option>)}</optgroup>}
              {numericFields.length > 0 && <optgroup label="Numbers (effect per SD)">{numericFields.map((f) => <option key={f} value={f}>{f}</option>)}</optgroup>}
            </select>
          </Field>
          {types[main] === 'numeric' && (
            <label className="check-row">
              <input type="checkbox" checked={!!d.mainAsFactor} onChange={(e) => {
                if (e.target.checked) {
                  const lv = levels(main).sort((a, b) => Number(a) - Number(b));
                  setSt({ groupField: main, groupA: lv[0] ?? '', groupB: lv[1] ?? '', design: { ...d, main, mainAsFactor: true } });
                } else set({ mainAsFactor: false });
              }} /><span>Treat {main} as groups and compare two of them</span>
            </label>
          )}
          <div className="lbl">Adjust for {covCandidates.length > 1 && <AllNone onAll={() => set({ covariates: [...covCandidates] })} onNone={() => set({ covariates: [] })} />}</div>
          <div className="cov-list">
            {covCandidates.length === 0 && <span className="small muted">No other metadata fields.</span>}
            {covCandidates.map((f) => (
              <label key={f} className="small">
                <input type="checkbox" checked={d.covariates.includes(f)} onChange={(e) => set({ covariates: e.target.checked ? [...d.covariates, f] : d.covariates.filter((c) => c !== f) })} />
                {' '}{f} <span className="muted">({number.has(f) ? 'number' : `${levelsOf(f)} groups`})</span>
              </label>
            ))}
          </div>
          <Field label="Paired or repeated samples" hint="Subject or pair ID. Fitted as a fixed blocking factor (paired design); PERMANOVA permutes within blocks.">
            <select value={d.block} onChange={(e) => set({ block: e.target.value, covariates: d.covariates.filter((c) => c !== e.target.value) })}>
              <option value="">None</option>
              {blockFields.filter((f) => f !== main).map((f) => <option key={f} value={f}>{f} ({levelsOf(f)} groups)</option>)}
            </select>
          </Field>
          {info && !info.error && (
            <div className="small formula">
              <code>{info.formula}</code>
              <div className="muted">{info.n} samples{info.dropped ? `, ${info.dropped} left out for missing values` : ''}. Effect: {info.label}.</div>
            </div>
          )}
          {info?.error && <div className="note">{info.error}</div>}
        </div>
      )}
    </>
  );
}
