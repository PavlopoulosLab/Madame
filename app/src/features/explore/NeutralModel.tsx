// Sloan neutral community model (Sloan et al. 2006; fitted as Burns et al. 2016 ISME J): how well occurrence
// frequency follows mean abundance under neutral drift and dispersal, the migration rate m, and which taxa are found
// in more (selected for, or dispersing better) or fewer samples (selected against, or dispersal-limited) than predicted.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import type { NeutralClass } from '../../lib/methods/neutral';
import { download, toTsv } from '../../lib/io/export';
import { idOf, useTask } from '../../workers/useTask';
import { OTHER_COLOR, Figure, Seg, TaskProgress, diverging, esc, fmtPct, hideTip, lin, niceTicks, showTip, trunc } from '../../ui';

// read at render time: the diverging scale follows the user's colour settings
const clsColor = (c: NeutralClass) => (c === 'above' ? diverging(0.85) : c === 'below' ? diverging(-0.85) : OTHER_COLOR);
const CLS_LABEL: Record<NeutralClass, string> = { above: 'above prediction', within: 'within prediction', below: 'below prediction' };
const fmtNum = (x: number) => (Math.abs(x) >= 1000 || Math.abs(x) < 0.01 ? x.toExponential(2) : x.toPrecision(3));

export default function NeutralModel({ ctx }: { ctx: Ctx }) {
  if(ctx.proc.isRelative) return <section className="card"><h2>Neutral community models</h2><p role="status">Original read counts are required. Relative abundances do not preserve library size.</p><button className="btn" onClick={()=>ctx.goto('data')}>Load counts</button></section>;
  return <CountAnalysis ctx={ctx}/>;
}

function CountAnalysis({ ctx }: { ctx: Ctx }) {
  const { proc, levels, groups, st } = ctx;
  const ALL = '\u0000all'; // cannot be a metadata value
  const [scope, setScope] = useState(ALL);
  const [rar, setRar] = useState<'raw' | 'rare'>('raw');
  const lv = levels.includes(scope) ? scope : '';  // '' = all samples
  const idx = useMemo(() => (lv ? groups.get(lv) ?? [] : proc.samples.map((_, j) => j)), [lv, groups, proc]);
  const useRare = rar === 'rare' && !proc.isRelative;
  // runs in a worker (rarefying is O(taxa) per sample, the fit O(taxa) per SSE evaluation); starts by itself unless
  // the table is very large. The key carries which samples are used, not only the level name.
  const auto = proc.taxa.length * idx.length <= 4e6;
  const task = useTask('neutral', () => ({ X: proc.counts.map((r) => idx.map((j) => r[j])), taxa: proc.taxa, rarefy: useRare, seed: 42 }),
    JSON.stringify([idOf(proc), st.groupField, lv, idx, useRare]), { auto });
  const run = task.data, fit = run?.fit ?? null;

  const W = 600, H = 360, ml = 48, mr = 14, mt = 12, mb = 42;
  const lp = fit ? fit.taxa.map((t) => Math.log10(t.p)) : [];
  let x0 = 0;
  for (const v of lp) if (v < x0) x0 = v;
  x0 = Math.floor(x0 - 0.2);
  const x = lin(x0, 0, ml, W - mr), y = lin(0, 1, H - mb, mt);
  const band = fit ? fit.curve.filter((c) => Math.log10(c.p) >= x0) : [];
  const poly = [...band.map((c) => `${x(Math.log10(c.p))},${y(Math.min(1, c.upr))}`), ...[...band].reverse().map((c) => `${x(Math.log10(c.p))},${y(Math.max(0, c.lwr))}`)].join(' ');
  const line = band.map((c, k) => `${k ? 'L' : 'M'}${x(Math.log10(c.p)).toFixed(1)},${y(c.pred).toFixed(1)}`).join('');
  const off = fit ? fit.taxa.filter((t) => t.cls !== 'within').sort((a, b) => Math.abs(b.freq - b.pred) - Math.abs(a.freq - a.pred)) : [];
  const where = lv ? `${groups.get(lv)?.length ?? 0} samples of ${lv}` : `all ${proc.samples.length} samples`;

  return (
    <div className="card">
      <Figure title="Neutral community model" name="neutral_model"
        subtitle={<>If community assembly were neutral (random birth, death and immigration from a shared pool), a taxon's mean abundance would predict in how many samples it is found (Sloan et al. 2006). The curve is that prediction, fitted by least squares for the migration rate <i>m</i> (Burns et al. 2016); the band is its 95% interval. Points above it occur in more samples than their abundance explains, points below in fewer. Fitted on {where}, {proc.rank.toLowerCase()} level.</>}
        tools={<>
          {levels.length > 1 && <label className="small">Samples <select value={levels.includes(scope) ? scope : ALL} onChange={(e) => setScope(e.target.value)}><option value={ALL}>All</option>{levels.filter((l) => l !== '').map((l) => <option key={l} value={l}>{trunc(l, 20)}</option>)}</select></label>}
          {!proc.isRelative && <Seg value={rar} options={[{ value: 'raw', label: 'Counts' }, { value: 'rare', label: 'Rarefied' }]} onChange={setRar} />}
          {(!auto || (!run && !task.busy)) && <button className="btn small primary" disabled={task.busy} onClick={task.run}>{run ? 'Fit again' : 'Fit model'}</button>}
        </>}
        onCsv={fit ? () => download('neutral_model.tsv', toTsv(['taxon', 'pooled_relative_abundance', 'occurrence', 'predicted', 'lower95', 'upper95', 'class'], fit.taxa.map((t) => [t.taxon, t.p, t.freq, t.pred, t.lwr, t.upr, t.cls]))) : undefined}>
        {task.busy && <TaskProgress label={useRare ? 'Rarefying and fitting' : 'Fitting the neutral model'} progress={task.progress} onCancel={task.cancel} />}
        {task.error && <div className="note">{task.error}</div>}
        {!auto && !run && !task.busy && <p className="muted">{proc.taxa.length} taxa × {idx.length} samples: press Fit model to run it.</p>}
        {run && !fit && <p className="muted">{run.problem}</p>}
        {run && fit && (<>
          {fit.boundary === 'high' && <div className="note">No interior optimum: the fit keeps improving as <i>m</i> grows (almost every taxon is in almost every sample), so <i>m</i> is the upper search limit (1000), not an estimate. The neutral model cannot be judged on these data; try a finer rank or rarefied counts.</div>}
          {fit.boundary === 'low' && <div className="note">No interior optimum: the fit keeps improving as <i>m</i> shrinks towards 0 (taxa are found in far fewer samples than their abundance predicts, even with almost no immigration), so <i>m</i> is the lower search limit, not an estimate.</div>}
          {!fit.boundary && fit.m > 1 && !Number.isNaN(fit.rsq) && <div className="note">The best fit has <i>m</i> &gt; 1. In Sloan's model <i>m</i> is a probability, so here it cannot be read as an immigration rate; the curve is still the least-squares fit (Burns et al. 2016 do not constrain <i>m</i> either).</div>}
          {Number.isNaN(fit.rsq) && <div className="note">Every taxon has the same occurrence, so R² is undefined and the curve cannot be judged.</div>}
          {fit.rsq < 0 && <div className="note">R² is negative: the neutral curve predicts occurrence worse than a flat line at the mean occurrence, so these data do not follow the neutral expectation.</div>}
          {run.emptySamples > 0 && <div className="note">{run.emptySamples} sample{run.emptySamples === 1 ? ' has' : 's have'} no reads after the taxon filters and count{run.emptySamples === 1 ? 's' : ''} as a sample where every taxon is absent.</div>}
          <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', marginBottom: 10 }}>
            <div className="stat"><b>{fit.boundary ? (fit.boundary === 'high' ? '≥ ' : '≤ ') + fmtNum(fit.m) : fmtNum(fit.m)}</b><span>migration rate m{fit.boundary ? ' (search limit)' : (Number.isFinite(fit.mSE) ? ` (SE ${fmtNum(fit.mSE)})` : '')}</span></div>
            <div className="stat"><b>{fmtNum(fit.Nm)}</b><span>Nm (N = {Math.round(fit.N)} reads/sample{run.depth !== null ? `, rarefied to ${run.depth}` : ''})</span></div>
            <div className="stat"><b>{Number.isNaN(fit.rsq) ? '—' : fit.rsq.toFixed(3)}</b><span>R² of the fit</span></div>
            {(['above', 'within', 'below'] as const).map((c) => <div className="stat" key={c}><b style={{ color: c === 'within' ? undefined : clsColor(c) }}>{fit.counts[c]}</b><span>taxa {CLS_LABEL[c]}</span></div>)}
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Occurrence frequency against mean relative abundance with the neutral model prediction" style={{ maxWidth: W }}>
            {niceTicks(0, 1, 5).map((v) => <g key={v}><line x1={ml} x2={W - mr} y1={y(v)} y2={y(v)} stroke="var(--grid)" /><text x={ml - 6} y={y(v) + 3.5} textAnchor="end" fontSize={10}>{v}</text></g>)}
            {Array.from({ length: -x0 + 1 }, (_, k) => x0 + k).map((v) => <text key={v} x={x(v)} y={H - mb + 15} textAnchor="middle" fontSize={10}>{v === 0 ? '1' : `1e${v}`}</text>)}
            <polygon points={poly} fill="var(--teal)" opacity={0.14} />
            <path d={line} fill="none" stroke="var(--ink)" strokeWidth={1.6} />
            {fit.taxa.map((t, k) => {
              const sel = ctx.selected.has(t.taxon);
              return <circle key={t.taxon} cx={x(lp[k])} cy={y(t.freq)} r={sel ? 4.5 : 3} fill={clsColor(t.cls)} fillOpacity={t.cls === 'within' ? 0.55 : 0.85} stroke={sel ? 'var(--ink)' : 'none'} style={{ cursor: 'pointer' }}
                onClick={() => ctx.toggle(t.taxon)} onMouseLeave={hideTip}
                onMouseMove={(e) => showTip(e, `<b>${esc(t.taxon)}</b><br>pooled relative abundance ${fmtPct(t.p)}<br>in ${fmtPct(t.freq)} of samples; predicted ${fmtPct(t.pred)} (95% ${fmtPct(Math.max(0, t.lwr))}–${fmtPct(Math.min(1, t.upr))})<br>${CLS_LABEL[t.cls]}`)} />;
            })}
            <text x={(ml + W - mr) / 2} y={H - 6} textAnchor="middle" fontSize={11}>pooled relative abundance, mean count ÷ mean depth (log scale)</text>
            <text transform={`translate(13 ${(mt + H - mb) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11}>occurrence frequency</text>
          </svg>
          {off.length > 0 && (
            <div className="scroll" style={{ maxHeight: 320, marginTop: 10 }}><table className="data">
              <thead><tr><th>Taxon</th><th>class</th><th>pooled abundance</th><th>occurrence</th><th>predicted</th><th>95% band</th></tr></thead>
              <tbody>{off.map((t) => (
                <tr key={t.taxon}><td>{trunc(t.taxon, 40)}</td><td style={{ color: clsColor(t.cls), fontWeight: 600 }}>{t.cls}</td><td>{fmtPct(t.p)}</td><td>{fmtPct(t.freq)}</td><td>{fmtPct(t.pred)}</td><td>{fmtPct(Math.max(0, t.lwr))}–{fmtPct(Math.min(1, t.upr))}</td></tr>))}</tbody>
            </table></div>
          )}
        </>)}
      </Figure>
      {fit && (
        <p className="small muted" style={{ marginBottom: 0 }}>m is the probability that a lost individual is replaced by an immigrant from the pool rather than by local reproduction; higher R² means occurrence is well explained by abundance alone. A poor fit or many off-curve taxa point to selection or dispersal limitation, but the model is a null expectation, not a test of mechanism: depth, the taxonomic rank and the grouping {st.groupField ? `(${st.groupField})` : ''} all change it. The pool is taken to be the mean of these samples, as in Burns et al. 2016, so abundance is pooled (mean count ÷ mean depth), not the mean of per-sample proportions; the two differ when depths differ, which Rarefied removes. The fit uses the counts after MADAME's taxon filters (prevalence, abundance, variance): filtering lowers N and drops the rare, low-occurrence taxa at the left of the curve.{run?.rounded ? ' Non-integer counts were rounded to whole reads before rarefying.' : ''}</p>
      )}
    </div>
  );
}
