// Data drawer: subset samples by metadata rules (and see the samples unticked on the Data check page).
import { useEffect, useMemo, useState } from 'react';
import type { Dataset, SampleFilter, Settings } from '../../lib/core/types';
import { isMissing, notRecorded } from '../../lib/core/missing';
import { describeFilters, keptSamples, sampleMatches } from '../../lib/core/subset';
import { fieldType } from '../../lib/stats/lm';
import { AllNone, Field } from '../../ui';

/** Number box that may be empty (no limit); it applies on Enter or when it loses focus, not at every key. */
function LimitField({ value, label, placeholder, onCommit }: { value: number | null | undefined; label: string; placeholder: string; onCommit: (v: number | null) => void }) {
  const shown = value == null ? '' : String(value);
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  const commit = () => { if (draft !== shown) onCommit(draft === '' ? null : Number(draft)); };
  return <input className="input" type="number" step="any" style={{ width: 110 }} aria-label={label} placeholder={placeholder} value={draft}
    onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />;
}

export default function FilterPanel({ dsAll, st, setSt }: { dsAll: Dataset; st: Settings; setSt: (p: Partial<Settings>) => void; kept?: number }) {
  const filters = st.filters ?? [];
  const [open, setOpen] = useState(filters.length > 0 || (st.excluded?.length ?? 0) > 0); // shown when it already removes samples
  const types = useMemo(() => Object.fromEntries(dsAll.metaFields.map((f) => [f, fieldType(dsAll.samples.map((s) => dsAll.metadata[s]?.[f] ?? ''))])), [dsAll]);
  const usable = dsAll.metaFields.filter((f) => !filters.some((r) => r.field === f));

  /** Apply new rules; if the comparison groups vanish from the subset, fall back to the levels that remain. */
  const apply = (next: SampleFilter[], excluded = st.excluded ?? []) => {
    const keep = keptSamples(dsAll, { filters: next, excluded });
    const patch: Partial<Settings> = { filters: next, excluded };
    if (st.groupField) {
      const lv = [...new Set(keep.map((s) => dsAll.metadata[s]?.[st.groupField] ?? ''))].filter((v) => !isMissing(v)).sort();
      if (!lv.includes(st.groupA) || !lv.includes(st.groupB)) {
        const a = lv.includes(st.groupA) ? st.groupA : lv[0] ?? '';
        patch.groupA = a; patch.groupB = lv.includes(st.groupB) && st.groupB !== a ? st.groupB : lv.find((l) => l !== a) ?? '';
      }
    }
    setSt(patch);
  };
  const levels = (f: string) => {
    const c = new Map<string, number>();
    dsAll.samples.forEach((s) => { const v = dsAll.metadata[s]?.[f] ?? ''; c.set(v, (c.get(v) || 0) + 1); });
    return [...c.entries()].sort((a, b) => (types[f] === 'numeric' ? Number(notRecorded(a[0])) - Number(notRecorded(b[0])) || Number(a[0]) - Number(b[0]) || 0 : a[0].localeCompare(b[0], undefined, { numeric: true })));
  };
  const addRule = (f: string) => {
    if (!f) return;
    const r: SampleFilter = types[f] === 'numeric' && levels(f).length > 12
      ? (() => { const v = dsAll.samples.map((s) => dsAll.metadata[s]?.[f]).filter((x) => !notRecorded(x)).map(Number); return { kind: 'range', field: f, min: Math.min(...v), max: Math.max(...v) }; })()
      : { kind: 'in', field: f, values: levels(f).map(([v]) => v) };
    apply([...filters, r]);
    setOpen(true);
  };
  const update = (k: number, r: SampleFilter) => apply(filters.map((x, i) => (i === k ? r : x)));
  const desc = describeFilters(st);

  return (
    <div className="filter-panel">
      <div className="row" style={{ marginBottom: open ? 10 : 0 }}><button className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide filters' : filters.length ? `Change filters (${filters.length})` : 'Filter samples'}</button></div>
      {!open && desc && <p className="small muted">{desc}</p>}
      {open && <>
        {filters.map((f, k) => {
          const n = dsAll.samples.filter((s) => sampleMatches(dsAll, s, f)).length, values = levels(f.field);
          return (
            <div key={f.field} className="filter-rule">
              <div className="row">
                <b>{f.field}</b><span className="small muted">{n} of {dsAll.samples.length} match</span>
                {f.kind === 'in' && <AllNone onAll={() => update(k, { ...f, values: values.map(([v]) => v) })} onNone={() => update(k, { ...f, values: [] })}
                  extra={[{ label: 'invert', title: 'Invert the selection', on: () => update(k, { ...f, values: values.map(([v]) => v).filter((v) => !f.values.includes(v)) }) }]} />}
                <span className="all-none"><button className="link-btn" aria-label={'Remove filter on ' + f.field} onClick={() => apply(filters.filter((_, i) => i !== k))}>remove</button></span>
              </div>
              {f.kind === 'in' ? (
                <div className="taglist">
                  {values.map(([v, c]) => {
                    const on = f.values.includes(v);
                    return <button type="button" key={v} aria-pressed={on} className={'chip' + (on ? ' on' : '')} onClick={() => update(k, { ...f, values: on ? f.values.filter((x) => x !== v) : [...f.values, v] })}>{v || '(missing)'} {c}</button>;
                  })}
                </div>
              ) : (
                <div className="row">
                  <LimitField label={f.field + ' minimum'} placeholder="lowest" value={f.min} onCommit={(min) => update(k, { ...f, min })} />
                  <span className="small">to</span>
                  <LimitField label={f.field + ' maximum'} placeholder="highest" value={f.max} onCommit={(max) => update(k, { ...f, max })} />
                </div>
              )}
            </div>
          );
        })}
        <Field label="Add a filter rule">
          <select value="" onChange={(e) => addRule(e.target.value)}>
            <option value="">Choose a field</option>
            {usable.map((f) => <option key={f} value={f}>{f} ({types[f] === 'numeric' ? 'numbers' : `${levels(f).length} values`})</option>)}
          </select>
        </Field>
        {(filters.length > 0 || (st.excluded?.length ?? 0) > 0) && <button className="btn small" onClick={() => apply([], [])}>Use all samples again</button>}
        {(st.excluded?.length ?? 0) > 0 && <p className="small muted">{st.excluded!.length} {st.excluded!.length === 1 ? 'sample is' : 'samples are'} unticked on the Data check page. <button className="link-btn" onClick={() => apply(filters, [])}>Bring {st.excluded!.length === 1 ? 'it' : 'them'} back</button></p>}
      </>}
    </div>
  );
}
