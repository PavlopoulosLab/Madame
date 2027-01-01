// Study design checks: one line next to the result it qualifies, which opens to the list. What can confound is said above (Cautions).
import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import { diagnostics, clrEvidence } from '../../lib/core/diagnostics';
import { download, toTsv } from '../../lib/io/export';
import { DepthLine } from './DepthByGroup';
import { canTest } from './RunTests';
import { rowsNoun } from './wording';

export default function DesignChecks({ctx}: {ctx: Ctx}) {
  const {proc, ds, st, idxA, idxB, design, da} = ctx;
  const review = useMemo(() => diagnostics({proc,ds,st,idxA,idxB,design}), [proc,ds,st,idxA,idxB,design]);
  const unavailable = da?.filter(r => Object.values(r.methods).some(m => !Number.isFinite(m.q))).length;
  // the same points as on the Data check page, so that both pages give one number; then facts that are no weakness of the design
  const open = ctx.review.design.checks.filter((c) => c.level === 'warn' || c.level === 'stop'), points = open.length, testable = canTest(ctx);
  const facts = review.warnings.filter((w) => !open.some((c) => w.startsWith(c.title)) && !review.points.some((p) => p.text === w && p.kind !== 'missing'));
  const size = `${review.samples.length} samples, ${proc.taxa.length.toLocaleString('en')} ${rowsNoun(ds, proc, proc.taxa.length)}${review.sparsity !== null ? `, ${(review.sparsity*100).toFixed(1)}% zeros` : ''}`;
  return <div className={'da-checks'}>
    <details open={!testable}>
      <summary><h3>Study design checks</h3> <span role="status">{!testable ? 'The groups cannot be tested yet'
        : points ? `${points} ${points === 1 ? 'point' : 'points'} to read before you trust the result` : 'Basic checks passed'}</span></summary>
      <p>{size}.</p>
      {(!!unavailable || points > 0 || facts.length > 0) && <ul>
        {open.map((c) => <li key={`${c.id} ${c.kind ?? ''}`} className="point">{c.title}. {c.id !== 'confounding' && c.detail}</li>)}
        {facts.map(w => <li key={w}>{w}</li>)}
        {!!unavailable && <li>{unavailable} {rowsNoun(ds, proc, unavailable)} without a result in at least one method. That method does not count as agreeing.</li>}
      </ul>}
      <p className="small">These checks cannot show that there were enough samples or rule out confounding. Also check that samples are independent, and think of batches and covariates that your metadata do not record.</p>
      <div className="row">
        <button type="button" className="link-btn" onClick={() => ctx.goto('help','diagnostics')}>How to read these checks</button>
        <button type="button" className="link-btn" onClick={() => ctx.goto('power')}>Were there enough samples?</button>
      </div>
    </details>
    {review.depth && <DepthLine depth={review.depth} onMore={() => ctx.open({ tab: 'check', section: 'Read depth of the groups' })} />}
  </div>;
}

/** Intervals and leave-one-out stability of the CLR contrast, for independent groups. */
export function downloadUncertainty({proc, idxA, idxB, da}: Ctx) {
  const effects = new Map(da?.map(row => [row.index, row.methods.clr_t?.effect]));
  download('clr-uncertainty.tsv', toTsv(
    ['taxon','CLR_log2_effect','lower_95','upper_95','leave_one_out_direction_fraction'],
    proc.clr.map((r,i) => {
      const ci = clrEvidence(idxA.map(j => r[j]),idxB.map(j => r[j]));
      return [proc.taxa[i], (effects.get(i) ?? 'NA'),ci?.lower ?? 'NA',ci?.upper ?? 'NA',ci?.stability ?? 'NA'];
    })));
}
