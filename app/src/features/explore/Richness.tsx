// Richness estimation (breakaway) with standard errors, and betta to compare groups while accounting for them.
// Uses the raw feature-level counts of the analysed samples: no prevalence filter, no rarefying (singletons matter).
import type { Ctx } from '../../app/context';
import { download, toTsv } from '../../lib/io/export';
import { levelName, pText } from './names';
import { betta, type BettaResult } from '../../lib/stats/richness';
import { idOf, useTask } from '../../workers/useTask';
import { PAGE_W, tooWide } from './chart';
import { unadjusted } from './diversityControls';
import { About, Empty, Figure, Pending, RunButton, esc, hideTip, lin, niceTicks, showTip, trunc } from '../../ui';

export default function Richness({ ctx }: { ctx: Ctx }) {
  const { ds, proc, st, levels, groups } = ctx;
  const key = JSON.stringify([idOf(ds), idOf(proc)]);
  const auto = !ds.isRelative && proc.samples.length <= 100;
  // one breakaway fit per sample, in a worker (raw feature-level counts of the analysed samples)
  const task = useTask('breakaway', () => ({ samples: proc.samples.map((s) => { const j = ds.samples.indexOf(s); return ds.counts.map((r) => r[j]); }) }), key, { auto, cache: true });
  const est = task.data;
  let bt: BettaResult | null = null;
  if (est && ctx.idxA.length > 1 && ctx.idxB.length > 1) {
    const idx = [...ctx.idxA, ...ctx.idxB];
    try { bt = betta(idx.map((j) => est[j].estimate), idx.map((j) => est[j].se), idx.map((j) => [1, ctx.idxB.includes(j) ? 1 : 0])); } catch { bt = null; }
  }

  if (ds.isRelative) return (
    <div className="card"><h2>Richness estimation (breakaway)</h2><Empty text="breakaway needs integer read counts with their singletons; this table holds relative abundances." /></div>
  );
  const W = Math.max(PAGE_W, 74 + proc.samples.length * 10), H = 320, m = { l: 64, r: 10, t: 14, b: 40 };
  const order = levels.flatMap((l) => groups.get(l) ?? []);
  const hi = est ? Math.max(...est.map((e) => (Number.isFinite(e.upper) ? e.upper : e.estimate))) : 1;
  const y = lin(0, hi * 1.05, H - m.b, m.t);
  const bw = (W - m.l - m.r) / Math.max(1, order.length);
  return (
    <div className="card">
      <Figure title="Richness estimation (breakaway)" name="breakaway_richness"
        subtitle={<>How many taxa each sample holds, including those present but not sequenced, with 95% intervals (Willis &amp; Bunge 2015).
          {bt && <> {st.groupB} vs {st.groupA}: {bt.beta[1] >= 0 ? '+' : ''}{bt.beta[1].toFixed(1)} ± {bt.se[1].toFixed(1)} taxa, {pText(bt.p[1])} (<b>betta</b>; heterogeneity σ²ᵤ = {bt.ssqU.toFixed(1)}).{unadjusted(ctx)}</>}</>}
        tools={!auto && est ? <RunButton className="btn small" task={task}>Re-estimate</RunButton> : undefined}
        onCsv={est ? () => download('breakaway_richness.tsv', toTsv(['sample', 'group', 'observed', 'estimate', 'se', 'lower', 'upper', 'model'], proc.samples.map((s, j) => [s, ctx.sampleGroup(j), est[j].observed, est[j].estimate, est[j].se, est[j].lower, est[j].upper, est[j].model]))) : undefined}>
        {task.error && <div className="note">{task.error}</div>}
        {!est ? (auto || task.busy ? <Pending task={task} label={`breakaway on ${proc.samples.length} samples`} />
          : <Empty text={`You get one estimate per sample and a test between the two groups. ${proc.samples.length} samples take about ${Math.max(1, Math.round(proc.samples.length / 10))} seconds.`}><RunButton className="btn primary" task={task}>Estimate richness</RunButton></Empty>) : (
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Estimated richness" className={tooWide(W)} width={W}>
            {niceTicks(0, hi * 1.05).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t >= 1000 ? `${+(t / 1000).toFixed(1)}k` : t}</text></g>)}
            <text transform={`translate(14,${(H - m.b + m.t) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>estimated richness (taxa)</text>
            {order.map((j, k) => {
              const e = est[j]; const x = m.l + (k + 0.5) * bw; const col = ctx.groupColor(ctx.sampleGroup(j));
              return <g key={j} onMouseMove={(ev) => showTip(ev, `<b>${esc(proc.samples[j])}</b> (${esc(levelName(ctx.sampleGroup(j)))})<br>${Math.round(e.estimate)} (${Math.round(e.lower)}–${Math.round(e.upper)}) taxa<br>${e.observed} observed<br>model: ${esc(e.model)}`)} onMouseLeave={hideTip}>
                {Number.isFinite(e.upper) && <line x1={x} x2={x} y1={y(e.lower)} y2={y(Math.min(e.upper, hi * 1.05))} stroke={col} strokeOpacity={0.6} />}
                <circle cx={x} cy={y(e.estimate)} r={4} fill={col} /><circle cx={x} cy={y(e.observed)} r={2.5} fill="none" stroke="var(--muted)" />
              </g>;
            })}
            {levels.map((l) => { const ks = order.map((j, k) => ({ j, k })).filter(({ j }) => ctx.sampleGroup(j) === l); if (!ks.length) return null; const x0 = m.l + ks[0].k * bw, x1 = m.l + (ks[ks.length - 1].k + 1) * bw; return <g key={l}><line x1={x0 + 2} x2={x1 - 2} y1={H - m.b + 8} y2={H - m.b + 8} stroke={ctx.groupColor(l)} strokeWidth={4} /><text x={(x0 + x1) / 2} y={H - m.b + 24} textAnchor="middle" fontSize={12}>{trunc(levelName(l), 18)}</text></g>; })}
          </svg>
        )}
        {est && <p className="small muted">Filled dots are estimates, lines their 95% intervals, open circles the observed richness.</p>}
        <About>
          <p>Fits breakaway's rational models of the frequency-count ratios to each sample, falling back to the package's other estimators where they fail. Results match breakaway 4.8 (validated). It uses the raw feature-level counts (no prevalence filter, no rarefying), so singletons inform the estimate. betta compares the groups while accounting for the error of each estimate. Its standard errors come from the full covariance matrix, so they can be larger than those in the table that breakaway prints.</p>
          {est && <p>Models used: {[...new Set(est.map((e) => e.model))].map((mo) => `${mo} (${est.filter((e) => e.model === mo).length})`).join(', ')}.</p>}
        </About>
      </Figure>
    </div>
  );
}
