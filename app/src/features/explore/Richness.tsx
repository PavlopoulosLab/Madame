// Richness estimation (breakaway) with standard errors, and betta to compare groups while accounting for them.
// Uses the raw feature-level counts of the analysed samples: no prevalence filter, no rarefying (singletons matter).
import { useEffect, useState } from 'react';
import type { Ctx } from '../../app/context';
import { download, toTsv } from '../../lib/io/export';
import { betta, breakaway, type BettaResult, type RichnessEstimate } from '../../lib/stats/richness';
import { Figure, esc, fmtP, hideTip, lin, niceTicks, showTip, trunc } from '../../ui';

export default function Richness({ ctx }: { ctx: Ctx }) {
  const { ds, proc, st, levels, groups } = ctx;
  const key = JSON.stringify([proc.samples, ds.features.length]);
  const [res, setRes] = useState<{ key: string; est: RichnessEstimate[] } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { setProgress(null); setErr(''); }, [key]);
  const run = async () => {
    setErr('');
    setProgress(0);
    const out: RichnessEstimate[] = [];
    try {
      for (let k = 0; k < proc.samples.length; k++) {
        const j = ds.samples.indexOf(proc.samples[k]);
        out.push(breakaway(ds.counts.map((r) => r[j])));
        if (k % 3 === 2) { setProgress((k + 1) / proc.samples.length); await new Promise((r) => setTimeout(r, 0)); }
      }
      setRes({ key, est: out });
    } catch (e) { setErr((e as Error).message); }
    setProgress(null);
  };
  const est = res?.key === key ? res.est : null;
  let bt: BettaResult | null = null;
  if (est && ctx.idxA.length > 1 && ctx.idxB.length > 1) {
    const idx = [...ctx.idxA, ...ctx.idxB];
    try { bt = betta(idx.map((j) => est[j].estimate), idx.map((j) => est[j].se), idx.map((j) => [1, ctx.idxB.includes(j) ? 1 : 0])); } catch { bt = null; }
  }

  if (ds.isRelative) return (
    <div className="card"><h2>Richness estimation (breakaway)</h2><p className="muted">breakaway needs integer read counts with their singletons; this table holds relative abundances.</p></div>
  );
  const W = Math.max(520, 120 + proc.samples.length * 10), H = 300, m = { l: 64, r: 10, t: 14, b: 40 };
  const order = levels.flatMap((l) => groups.get(l) ?? []);
  const hi = est ? Math.max(...est.map((e) => (Number.isFinite(e.upper) ? e.upper : e.estimate))) : 1;
  const y = lin(0, hi * 1.05, H - m.b, m.t);
  const bw = (W - m.l - m.r) / Math.max(1, order.length);
  return (
    <div className="card">
      <Figure title="Richness estimation (breakaway)" name="breakaway_richness"
        subtitle={<>Estimated total richness per sample, including taxa present but not sequenced, with 95% intervals (breakaway; Willis &amp; Bunge 2015). Uses the raw feature-level counts (no prevalence filter, no rarefying), so singletons inform the estimate.
          {bt && <> <b>betta</b> ({st.groupB} vs {st.groupA}): difference {bt.beta[1] >= 0 ? '+' : ''}{bt.beta[1].toFixed(1)} ± {bt.se[1].toFixed(1)} taxa, p = {fmtP(bt.p[1])}; heterogeneity σ²ᵤ = {bt.ssqU.toFixed(1)}.</>}</>}
        tools={<button className="btn small" disabled={progress !== null} onClick={run}>{progress !== null ? `Estimating… ${Math.round(progress * 100)}%` : est ? 'Re-estimate' : 'Estimate richness'}</button>}
        onCsv={est ? () => download('breakaway_richness.tsv', toTsv(['sample', 'group', 'observed', 'estimate', 'se', 'lower', 'upper', 'model'], proc.samples.map((s, j) => [s, ctx.sampleGroup(j), est[j].observed, est[j].estimate, est[j].se, est[j].lower, est[j].upper, est[j].model]))) : undefined}>
        {err && <div className="note">{err}</div>}
        {!est ? <p className="muted small">Fits breakaway's rational models of the frequency-count ratios to each sample ({proc.samples.length} samples, about 0.1 s each), falling back to the package's other estimators where they fail. Results match breakaway 4.8 (validated).</p> : (
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Estimated richness" className={W > 1000 ? 'fixed' : ''} width={W > 1000 ? W : undefined}>
            {niceTicks(0, hi * 1.05).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t >= 1000 ? `${+(t / 1000).toFixed(1)}k` : t}</text></g>)}
            <text transform={`translate(14,${(H - m.b + m.t) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>richness</text>
            {order.map((j, k) => {
              const e = est[j]; const x = m.l + (k + 0.5) * bw; const col = ctx.groupColor(ctx.sampleGroup(j));
              return <g key={j} onMouseMove={(ev) => showTip(ev, `<b>${esc(proc.samples[j])}</b> · ${esc(ctx.sampleGroup(j))}<br>${Math.round(e.estimate)} (${Math.round(e.lower)}–${Math.round(e.upper)}) taxa<br>observed ${e.observed} · ${esc(e.model)}`)} onMouseLeave={hideTip}>
                {Number.isFinite(e.upper) && <line x1={x} x2={x} y1={y(e.lower)} y2={y(Math.min(e.upper, hi * 1.05))} stroke={col} strokeOpacity={0.6} />}
                <circle cx={x} cy={y(e.estimate)} r={3.4} fill={col} /><circle cx={x} cy={y(e.observed)} r={2} fill="none" stroke="var(--muted)" />
              </g>;
            })}
            {levels.map((l) => { const ks = order.map((j, k) => ({ j, k })).filter(({ j }) => ctx.sampleGroup(j) === l); if (!ks.length) return null; const x0 = m.l + ks[0].k * bw, x1 = m.l + (ks[ks.length - 1].k + 1) * bw; return <g key={l}><line x1={x0 + 2} x2={x1 - 2} y1={H - m.b + 8} y2={H - m.b + 8} stroke={ctx.groupColor(l)} strokeWidth={4} /><text x={(x0 + x1) / 2} y={H - m.b + 24} textAnchor="middle" fontSize={11}>{trunc(l, 18)}</text></g>; })}
          </svg>
        )}
        {est && <p className="small muted">Filled dots = estimate (bars: 95% interval); open circles = observed richness. Models used: {[...new Set(est.map((e) => e.model))].map((mo) => `${mo} (${est.filter((e) => e.model === mo).length})`).join(', ')}.</p>}
      </Figure>
    </div>
  );
}
