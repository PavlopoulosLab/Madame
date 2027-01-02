// Study design checks: one line before the result it qualifies; every point, its reason and what to do opens in a popup.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { diagnostics, clrEvidence } from '../../lib/core/diagnostics';
import { download, toTsv } from '../../lib/io/export';
import { Modal } from '../../ui/Modal';
import { act, actionOf, named, serious, weakPoints } from './Cautions';
import { DepthLine } from './DepthByGroup';
import { canTest } from './RunTests';
import { rowsNoun } from './wording';

export default function DesignChecks({ctx}: {ctx: Ctx}) {
  const {proc, ds, st, idxA, idxB, design, da} = ctx, [shown, show] = useState(false);
  const review = useMemo(() => diagnostics({proc,ds,st,idxA,idxB,design}), [proc,ds,st,idxA,idxB,design]);
  const unavailable = da?.filter(r => Object.values(r.methods).some(m => !Number.isFinite(m.q))).length;
  // the same points as on the Data check page, so that both pages give one number; then facts that are no weakness of the design
  const open = weakPoints(ctx), worst = serious(ctx), points = open.length, testable = canTest(ctx), confounded = worst.some((c) => c.id === 'confounding');
  const facts = review.warnings.filter((w) => !open.some((c) => w.startsWith(c.title)) && !review.points.some((p) => p.text === w && p.kind !== 'missing'));
  const leave = (then: () => void) => () => { show(false); then(); };
  return <section className={'da-checks' + (worst.length ? ' note' : '')} aria-label="Study design checks">
    <div role={confounded ? 'alert' : undefined}><h3>Study design checks:</h3> {!testable ? 'the groups cannot be tested yet.'
      : worst.length ? named(worst, points) + (confounded ? ' If a field without shared values is a batch or a centre, its effect cannot be separated from that of the groups.' : '')
      : points ? `${points} ${points === 1 ? 'concern' : 'concerns'} to read before you trust the result.` : 'basic checks passed.'}{' '}
      <button type="button" className="link-btn" aria-haspopup="dialog" onClick={() => show(true)}>{points ? 'Review concerns' : 'See the checks'}</button></div>
    {shown && <Modal title="Study design checks" className="explain da-points" onDismiss={() => show(false)} onOutside={() => show(false)} close="Close"><div className="explain-body">
      {(!!unavailable || points > 0 || facts.length > 0) && <ul>
        {open.map((c) => <li key={`${c.id} ${c.kind ?? ''}`} className="point"><b>{c.title}.</b> {c.detail} {actionOf(c) && <button type="button" className="link-btn" onClick={leave(() => act(ctx, c))}>{actionOf(c)}</button>}</li>)}
        {facts.map(w => <li key={w}>{w}</li>)}
        {!!unavailable && <li>{unavailable} {rowsNoun(ds, proc, unavailable)} without a result in at least one method. That method does not count as agreeing.</li>}
      </ul>}
      {review.depth && <DepthLine depth={review.depth} onMore={leave(() => ctx.open({ tab: 'check', section: 'Read depth of the groups' }))} />}
      <p>{review.samples.length} samples, {proc.taxa.length.toLocaleString('en')} {rowsNoun(ds, proc, proc.taxa.length)}{review.sparsity !== null && `, ${(review.sparsity*100).toFixed(1)}% zeros`}.</p>
      <p>These checks cannot show that there were enough samples or rule out confounding. Also check that samples are independent, and think of batches and covariates that your metadata do not record.</p>
      <div className="row">
        <button type="button" className="link-btn" onClick={leave(() => ctx.goto('help','diagnostics'))}>How to read these checks</button>
        <button type="button" className="link-btn" onClick={leave(() => ctx.goto('power'))}>Were there enough samples?</button>
      </div>
    </div></Modal>}
  </section>;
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
