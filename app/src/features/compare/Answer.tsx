// The answer first: how many taxa differ, which ones most, and what "differs" means here.
import type { Ctx } from '../../app/context';
import type { DARow } from '../../lib/methods/da';
import { RowButton, Hint } from '../../ui';
import Cautions from './Cautions';
import DesignChecks from './Diagnostics';
import { NAMED, answer, averagesDisagree, hitChange, rowsName, sides } from './wording';

export default function Answer({ ctx, da }: { ctx: Ctx; da: DARow[] }) {
  const { design, contrast, st, idxA, idxB, methods } = ctx;
  const a = answer({ ...ctx, da }), side = sides(ctx);
  const named = [...a.up.slice(0, NAMED), ...a.down.slice(0, NAMED)];
  const tested = `${da.length.toLocaleString('en')} ${rowsName(ctx.ds, ctx.proc)}`;
  const against = contrast.numeric ? [] : named.filter(averagesDisagree);
  return (
    <section className="card da-answer">
      <Cautions ctx={ctx} />
      <h2 id="da-answer" tabIndex={-1}>{a.headline}</h2>
      <p className="lede">{design
        ? <>{design.d.samples.length} samples{design.d.dropped ? ` (${design.d.dropped} left out for missing values)` : ''}, model <code>{design.d.formula}</code>, {tested}{contrast.numeric && st.design?.standardise ? '; changes are per standard deviation' : ''}.</>
        : <>{idxB.length} {contrast.b} and {idxA.length} {contrast.a} samples, {tested}. For covariates, a numeric variable or paired samples, <button type="button" className="link-btn" onClick={() => ctx.openSettings('compare')}>use a design formula</button>.</>}
        {st.normalisation === 'absolute' && <> These tests compare relative abundances, not amounts. <button type="button" className="link-btn" onClick={() => ctx.goto('absolute')}>See the changes in amount</button></>}</p>
      <DesignChecks ctx={ctx} />
      {named.length > 0
        ? <div className="da-sides">
          <Side ctx={ctx} title={side.up} rows={a.up} dir="up" />
          <Side ctx={ctx} title={side.down} rows={a.down} dir="down" />
        </div>
        : <p>This does not show that nothing changes: small differences, or few samples, can stay below the cut-off. The table below ranks everything by evidence.</p>}
      {against.length > 0 && <p className="small muted">{against.map((r) => r.taxon).join(', ')}: the average share moves the other way. A few samples can dominate an average{design ? ', and the model also adjusts for the covariates' : ''}; trust the methods, and look at the samples.</p>}
      <div className="row da-rule">
        <p>{methods.length > 1 ? 'An exploratory rule: it does not guarantee a false discovery rate. ' : ''}No method can rule out confounding. <Hint label="When a taxon is listed">{a.rule}</Hint></p>
        <div className="row">
          <button className="btn small" onClick={() => ctx.goto('enrichment')}>Compare with published signatures</button>
          <button className="btn small" onClick={() => ctx.goto('code')}>Methods &amp; exports</button>
        </div>
      </div>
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
