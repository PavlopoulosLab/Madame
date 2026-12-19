import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import { diagnostics, clrEvidence } from '../../lib/core/diagnostics';
import { download, toTsv } from '../../lib/io/export';

export default function Diagnostics({ctx}: {ctx: Ctx}) {
  const {proc, ds, st, idxA, idxB, design, da} = ctx;
  const review = useMemo(() => diagnostics({proc,ds,st,idxA,idxB,design}), [proc,ds,st,idxA,idxB,design]);
  const unavailable = da?.filter(r => Object.values(r.methods).some(m => !Number.isFinite(m.q))).length;
  const effects = new Map(da?.map(row => [row.index, row.methods.clr_t?.effect]));
  const intervals = () => download('clr-uncertainty.tsv', toTsv(
    ['taxon','CLR_log2_effect','lower_95','upper_95','leave_one_out_direction_fraction'],
    proc.clr.map((r,i) => {
      const ci = clrEvidence(idxA.map(j => r[j]),idxB.map(j => r[j]));
      return [proc.taxa[i], (effects.get(i) ?? 'NA'),ci?.lower ?? 'NA',ci?.upper ?? 'NA',ci?.stability ?? 'NA'];
    })));
  return <section className="card">
    <h2>Study design checks</h2>
    <p role="status"><strong>{(st.design?.enabled ? !design : !st.groupField || st.groupA===st.groupB || Math.min(idxA.length,idxB.length)<2) || proc.taxa.length<2 ? 'Unavailable' : review.warnings.length || unavailable ? 'Review required' : 'Basic checks passed'}</strong> · Agreement between methods cannot rule out confounding.</p>
    {review.warnings.some(w=>w.includes('no levels shared')) && <p role="alert">Groups have no overlap for at least one metadata field. If that field is a batch, group and batch effects cannot be separated from these data.</p>}
    <p>{review.samples.length} observations · {proc.taxa.length} features
      {review.sparsity !== null && ' · ' + (review.sparsity*100).toFixed(1) + '% zero entries'}</p>
    {review.warnings.length > 0 && <ul className="note">{review.warnings.map(w => <li key={w}>{w}</li>)}</ul>}
    {!!unavailable && <p>{unavailable} features have at least one unavailable test. Missing tests cannot vote.</p>}
    <p className="small muted">Check independence, batch and covariate balance before interpreting results. These screening rules cannot establish adequate power or rule out confounding.</p>
    <div className="row">
      <button className="btn small" onClick={() => ctx.goto('power')}>Review sample size</button>
      {da && !st.design?.enabled && <button className="btn small" onClick={intervals}>Download CLR uncertainty</button>}
      <button className="btn small" onClick={() => ctx.goto('help','diagnostics')}>How to interpret these checks</button>
    </div>
  </section>;
}
