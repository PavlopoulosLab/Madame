// The answer first: how many taxa differ, which ones most, and what "differs" means here.
import type { Ctx } from '../../app/context';
import { requiredVotes, type DARow } from '../../lib/methods/da';
import { Lede, RowButton, samplesOf } from '../../ui';
import { NAMED, answer, averagesDisagree, hitChange, rowsName, sides } from './wording';

export default function Answer({ ctx, da }: { ctx: Ctx; da: DARow[] }) {
  const { design, contrast, st, idxA, idxB, methods } = ctx;
  const a = answer({ ...ctx, da }), side = sides(ctx);
  const named = [...a.up.slice(0, NAMED), ...a.down.slice(0, NAMED)];
  const tested = `${da.length.toLocaleString('en')} ${rowsName(ctx.ds, ctx.proc)}`;
  const against = contrast.numeric ? [] : named.filter(averagesDisagree);
  return (
    <section className="card da-answer">
      <h2 id="da-answer" tabIndex={-1}>{a.headline}</h2>
      <Lede title="When a taxon is listed" more={<>
        <p>{a.rule}</p>
        {methods.length > 1 && <p>This is an exploratory rule: it does not guarantee a false discovery rate.</p>}
        <p>{design
          ? <>{design.d.samples.length} samples, model <code>{design.d.formula}</code>, {tested}.</>
          : <>{contrast.b} ({idxB.length} samples) against {contrast.a} ({idxA.length} samples), {tested}. For covariates, a numeric variable or paired samples, choose Design formula in the settings of the comparison.</>}</p>
        {against.length > 0 && <p>Where the average share moves the other way, a few samples can dominate the average{design ? ', and the model also adjusts for the covariates' : ''}. Trust the methods, and look at the samples.</p>}
      </>}>{methods.length > 1 && named.length > 0 && `At least ${requiredVotes(methods.length)} of ${methods.length} methods agree on each. `}No method can rule out confounding.{design && design.d.dropped > 0 && ` ${samplesOf(design.d.dropped)} without a value ${design.d.dropped === 1 ? 'is' : 'are'} left out.`}{design && contrast.numeric && st.design?.standardise && ' Changes are per standard deviation.'}
        {st.normalisation === 'absolute' && <> These tests compare relative abundances, not amounts. <button type="button" className="link-btn" onClick={() => ctx.goto('absolute')}>See the changes in amount</button></>}</Lede>
      {named.length > 0
        ? <div className="da-sides">
          <Side ctx={ctx} title={side.up} rows={a.up} dir="up" />
          <Side ctx={ctx} title={side.down} rows={a.down} dir="down" />
        </div>
        : <p>This does not show that nothing changes: small differences, or few samples, can stay below the cut-off. The table below ranks everything by evidence.</p>}
      {against.length > 0 && <p className="small muted">The average share of {against.map((r) => r.taxon).join(', ')} moves the other way.</p>}
      {named.length > 0 && <button className="btn small" onClick={() => ctx.goto('enrichment')}>Compare with published signatures</button>}
    </section>
  );
}

function Side({ ctx, title, rows, dir }: { ctx: Ctx; title: string; rows: DARow[]; dir: 'up' | 'down' }) {
  const { contrast, methods, st } = ctx, single = methods.length === 1;
  return (
    <div className={`da-side ${dir}${single ? ' single' : ''}`}>
      <h3><span aria-hidden>{dir === 'up' ? '↑ ' : '↓ '}</span>{title} ({rows.length})</h3>
      {rows.length > 0 && <p className="da-key"><span>Strongest first{!contrast.numeric && ', mean share'}</span>
        <span>{contrast.numeric ? `log2 change per ${st.design?.standardise ? 'standard deviation' : 'unit'}` : `${contrast.a} → ${contrast.b}`}</span>{!single && <span>Methods</span>}</p>}
      {rows.length ? <ul>{rows.slice(0, NAMED).map((r) => (
        <li key={r.taxon}><span><RowButton pressed={ctx.selected.has(r.taxon)} title="Select in every view" onClick={() => ctx.toggle(r.taxon)}><b>{r.taxon}</b></RowButton></span>
          <span>{hitChange(r, ctx)}</span>{!single && <span>{r.nSig} of {methods.length}</span>}</li>
      ))}</ul> : <p className="muted">None</p>}
      {rows.length > NAMED && <p className="small muted">and {rows.length - NAMED} more in the table</p>}
    </div>
  );
}
