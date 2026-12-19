// Data drawer: subset samples by metadata rules (and see manual exclusions from the Data tab).
import { useMemo, useState } from 'react';
import type { Dataset, SampleFilter, Settings } from '../../lib/core/types';
import { describeFilters, keptSamples, sampleMatches } from '../../lib/core/subset';
import { fieldType } from '../../lib/stats/lm';

export default function FilterPanel({ dsAll, st, setSt, kept }: { dsAll: Dataset; st: Settings; setSt: (p: Partial<Settings>) => void; kept: number }) {
  const filters = st.filters ?? [];
  const [open, setOpen] = useState(filters.length > 0);
  const types = useMemo(() => Object.fromEntries(dsAll.metaFields.map((f) => [f, fieldType(dsAll.samples.map((s) => dsAll.metadata[s]?.[f] ?? ''))])), [dsAll]);
  const usable = dsAll.metaFields.filter((f) => !filters.some((r) => r.field === f));

  /** Apply new rules; if the comparison groups vanish from the subset, fall back to the levels that remain. */
  const apply = (next: SampleFilter[], excluded = st.excluded ?? []) => {
    const keep = keptSamples(dsAll, { filters: next, excluded });
    const patch: Partial<Settings> = { filters: next, excluded };
    if (st.groupField) {
      const lv = [...new Set(keep.map((s) => dsAll.metadata[s]?.[st.groupField] ?? ''))].filter(Boolean).sort();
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
    return [...c.entries()].sort((a, b) => (types[f] === 'numeric' ? Number(a[0]) - Number(b[0]) : a[0].localeCompare(b[0], undefined, { numeric: true })));
  };
  const addRule = (f: string) => {
    if (!f) return;
    const r: SampleFilter = types[f] === 'numeric' && levels(f).length > 12
      ? (() => { const v = dsAll.samples.map((s) => Number(dsAll.metadata[s]?.[f])).filter((x) => !isNaN(x)); return { kind: 'range', field: f, min: Math.min(...v), max: Math.max(...v) }; })()
      : { kind: 'in', field: f, values: levels(f).map(([v]) => v) };
    apply([...filters, r]);
    setOpen(true);
  };
  const update = (k: number, r: SampleFilter) => apply(filters.map((x, i) => (i === k ? r : x)));
  const desc = describeFilters(st);

  return (
    <div className="filter-panel">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="small"><b>{kept}</b> of {dsAll.samples.length} samples used</span>
        <button className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide filters' : filters.length ? `Filters (${filters.length})` : 'Filter samples'}</button>
      </div>
      {!open && desc && <div className="small muted" style={{ marginTop: 4 }}>{desc}</div>}
      {open && (
        <div style={{ marginTop: 8 }}>
          {filters.map((f, k) => {
            const n = dsAll.samples.filter((s) => sampleMatches(dsAll, s, f)).length;
            return (
              <div key={f.field} className="filter-rule">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <b className="small">{f.field}</b>
                  <span className="small muted">{n} match <button className="link-btn" aria-label={'Remove filter on ' + f.field} title="Remove rule" onClick={() => apply(filters.filter((_, i) => i !== k))}>✕</button></span>
                </div>
                {f.kind === 'in' ? (
                  <div className="taglist" style={{ marginTop: 4 }}>
                    {levels(f.field).map(([v, c]) => {
                      const on = f.values.includes(v);
                      return <button type="button" key={v} aria-pressed={on} className={'chip' + (on ? ' on' : '')} onClick={() => update(k, { ...f, values: on ? f.values.filter((x) => x !== v) : [...f.values, v] })}>{v || '(missing)'} <span style={{ opacity: 0.7 }}>{c}</span></button>;
                    })}
                    <button type="button" className="chip" onClick={() => update(k, { ...f, values: levels(f.field).map(([v]) => v) })} title="Keep every value">all</button>
                    <button type="button" className="chip" onClick={() => update(k, { ...f, values: [] })} title="Keep no value (then tick the ones you want)">none</button>
                    <button type="button" className="chip" onClick={() => update(k, { ...f, values: levels(f.field).map(([v]) => v).filter((v) => !f.values.includes(v)) })} title="Invert selection">invert</button>
                  </div>
                ) : (
                  <div className="row" style={{ marginTop: 4 }}>
                    <input className="input" type="number" style={{ width: 90 }} aria-label={f.field + ' minimum'} value={f.min ?? ''} placeholder="min" onChange={(e) => update(k, { ...f, min: e.target.value === '' ? null : +e.target.value })} />
                    <span className="small">to</span>
                    <input className="input" type="number" style={{ width: 90 }} aria-label={f.field + ' maximum'} value={f.max ?? ''} placeholder="max" onChange={(e) => update(k, { ...f, max: e.target.value === '' ? null : +e.target.value })} />
                  </div>
                )}
              </div>
            );
          })}
          <div className="row" style={{ marginTop: 6 }}>
            <select className="input" style={{ flex: 1 }} value="" onChange={(e) => addRule(e.target.value)} aria-label="Add a filter rule">
              <option value="">+ add rule on…</option>
              {usable.map((f) => <option key={f} value={f}>{f} ({types[f] === 'numeric' ? 'numeric' : `${levels(f).length} levels`})</option>)}
            </select>
            {(filters.length > 0 || (st.excluded?.length ?? 0) > 0) && <button className="btn small" onClick={() => apply([], [])}>Reset</button>}
          </div>
          {(st.excluded?.length ?? 0) > 0 && <div className="small muted" style={{ marginTop: 4 }}>{st.excluded!.length} sample(s) excluded by hand on the Data › Load page. <button className="link-btn" onClick={() => apply(filters, [])}>restore</button></div>}
          <div className="small muted" style={{ marginTop: 4 }}>Rules apply before filtering and normalisation; every tab, test and export uses the kept samples.</div>
        </div>
      )}
    </div>
  );
}
