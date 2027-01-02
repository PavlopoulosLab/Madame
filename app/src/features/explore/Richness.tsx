// Richness estimates with standard errors (Willis & Bunge 2015), and a comparison of the groups that accounts for these errors
// (Willis, Bunge & Whitman 2017).
// Uses the raw feature-level counts of the analysed samples: no prevalence filter, no rarefying (singletons matter).
import type { Ctx } from '../../app/context';
import { MEASURES, measureOf } from '../../lib/core/types';
import { download, toTsv } from '../../lib/io/export';
import { levelName, pText } from './names';
import { betta, type BettaResult } from '../../lib/stats/richnessRatios';
import { idOf, useTask } from '../../workers/useTask';
import { PAGE_W, tooWide } from './chart';
import { unadjusted } from './diversityControls';
import { About, Empty, Figure, Pending, RunButton, esc, fixed, hideTip, lin, niceTicks, showTip, trunc } from '../../ui';

export default function Richness({ ctx }: { ctx: Ctx }) {
  const { ds, proc, st, levels, groups } = ctx;
  const key = JSON.stringify([idOf(ds), idOf(proc)]);
  const auto = !ds.isRelative && proc.samples.length <= 100;
  // one fit per sample, in a worker (raw feature-level counts of the analysed samples)
  const task = useTask('breakaway', () => ({ samples: proc.samples.map((s) => { const j = ds.samples.indexOf(s); return ds.counts.map((r) => r[j]); }) }), key, { auto, cache: true });
  const est = task.data;
  let bt: BettaResult | null = null;
  if (est && ctx.idxA.length > 1 && ctx.idxB.length > 1) {
    const idx = [...ctx.idxA, ...ctx.idxB];
    try { bt = betta(idx.map((j) => est[j].estimate), idx.map((j) => est[j].se), idx.map((j) => [1, ctx.idxB.includes(j) ? 1 : 0])); } catch { bt = null; }
  }

  if (ds.isRelative) return (
    <div className="card"><h2>Richness estimation</h2><Empty text={`This estimate needs read counts with their singletons. These data hold ${MEASURES[measureOf(ctx.ds)].plural}.`} /></div>
  );
  const W = Math.max(PAGE_W, 74 + proc.samples.length * 10), H = 320, m = { l: 64, r: 10, t: 14, b: 40 };
  const order = levels.flatMap((l) => groups.get(l) ?? []);
  const hi = est ? Math.max(...est.map((e) => (Number.isFinite(e.upper) ? e.upper : e.estimate))) : 1;
  // a few very uncertain samples would flatten all others on a linear axis
  const seen = est ? est.map((e) => e.observed).filter((v) => v > 0) : [1];
  const log = hi > 20 * Math.max(1, ...seen);
  const lo10 = Math.floor(Math.log10(Math.max(1, Math.min(...seen)))), hi10 = Math.log10(hi * 1.05);
  const ly = lin(lo10, hi10, H - m.b, m.t), ry = lin(0, hi * 1.05, H - m.b, m.t);
  const y = (v: number) => (log ? ly(Math.max(lo10, Math.log10(Math.max(v, 1)))) : ry(v));
  const ticks = log ? Array.from({ length: Math.floor(hi10) - lo10 + 1 }, (_, i) => 10 ** (lo10 + i)) : niceTicks(0, hi * 1.05);
  const warned = est ? est.filter((e) => e.warning).length : 0;
  const bw = (W - m.l - m.r) / Math.max(1, order.length);
  return (
    <div className="card">
      <Figure title="Richness estimation" name="richness_estimates"
        subtitle={<>How many taxa each sample holds, also those that were not sequenced.
          {bt && <> {st.groupB} vs {st.groupA}: {fixed(bt.beta[1], 1).startsWith('-') ? '' : '+'}{fixed(bt.beta[1], 1)} ± {bt.se[1].toFixed(1)} taxa, {pText(bt.p[1])} (test of Willis et al. 2017; heterogeneity σ²ᵤ = {bt.ssqU.toFixed(1)}).{unadjusted(ctx)}</>}</>}
        tools={!auto && est ? <RunButton className="btn small" task={task}>Re-estimate</RunButton> : undefined}
        onCsv={est ? () => download('richness_estimates.tsv', toTsv(['sample', 'group', 'observed', 'estimate', 'se', 'lower', 'upper', 'model', 'note'], proc.samples.map((s, j) => [s, ctx.sampleGroup(j), est[j].observed, est[j].estimate, est[j].se, est[j].lower, est[j].upper, est[j].model, est[j].warning ?? '']))) : undefined}>
        {task.error && <div className="note">{task.error}</div>}
        {!est ? (auto || task.busy ? <Pending task={task} label={`Richness of ${proc.samples.length} samples`} />
          : <Empty text={`You get one estimate per sample and a test between the two groups. ${proc.samples.length} samples take about ${Math.max(1, Math.round(proc.samples.length / 10))} seconds.`}><RunButton className="btn primary" task={task}>Estimate richness</RunButton></Empty>) : (
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Estimated richness" className={tooWide(W)} width={W}>
            {ticks.map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t >= 1e6 ? `${+(t / 1e6).toPrecision(6)}M` : t >= 1000 ? `${+(t / 1000).toPrecision(6)}k` : t}</text></g>)}
            <text transform={`translate(14,${(H - m.b + m.t) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>estimated richness (taxa{log ? ', log scale' : ''})</text>
            {order.map((j, k) => {
              const e = est[j]; const x = m.l + (k + 0.5) * bw; const col = ctx.groupColor(ctx.sampleGroup(j));
              return <g key={j} onMouseMove={(ev) => showTip(ev, `<b>${esc(proc.samples[j])}</b> (${esc(levelName(ctx.sampleGroup(j)))})<br>${Math.round(e.estimate)} (${Math.round(e.lower)}–${Math.round(e.upper)}) taxa<br>${e.observed} observed<br>model: ${esc(e.model)}${e.warning ? `<br>${esc(e.warning)}` : ''}`)} onMouseLeave={hideTip}>
                {Number.isFinite(e.upper) && <line x1={x} x2={x} y1={y(e.lower)} y2={y(Math.min(e.upper, hi * 1.05))} stroke={col} strokeOpacity={0.6} />}
                <circle cx={x} cy={y(e.estimate)} r={4} fill={col} /><circle cx={x} cy={y(e.observed)} r={2.5} fill="none" stroke="var(--muted)" />
              </g>;
            })}
            {levels.map((l) => { const ks = order.map((j, k) => ({ j, k })).filter(({ j }) => ctx.sampleGroup(j) === l); if (!ks.length) return null; const x0 = m.l + ks[0].k * bw, x1 = m.l + (ks[ks.length - 1].k + 1) * bw; return <g key={l}><line x1={x0 + 2} x2={x1 - 2} y1={H - m.b + 8} y2={H - m.b + 8} stroke={ctx.groupColor(l)} strokeWidth={4} /><text x={(x0 + x1) / 2} y={H - m.b + 24} textAnchor="middle" fontSize={12}>{trunc(levelName(l), 18)}</text></g>; })}
          </svg>
        )}
        {est && <p className="small muted">Filled dots are estimates, lines their 95% intervals, open circles the observed richness.{warned > 0 && ` ${warned} of ${est.length} estimates are uncertain; point at a sample to see why.`}</p>}
        <About>
          <p>How many taxa were missed is estimated from the numbers of taxa seen once, twice, three times and so on (Willis &amp; Bunge 2015). If no curve fits these numbers, a simpler estimator is used; the model is given for each sample. It uses the raw feature-level counts (no prevalence filter, no rarefying), because the singletons carry the information.</p>
          <p>MADAME has its own version of this method, written from the publications. Results can differ from those of the R package breakaway. In simulations the 95% intervals held the true richness in about 8 of 10 samples, so read them as somewhat too narrow.</p>
          <p>The comparison of the groups takes the error of each estimate into account (Willis, Bunge &amp; Whitman 2017).</p>
          {est && <p>Models used: {[...new Set(est.map((e) => e.model))].map((mo) => `${mo} (${est.filter((e) => e.model === mo).length})`).join(', ')}.</p>}
        </About>
      </Figure>
    </div>
  );
}
