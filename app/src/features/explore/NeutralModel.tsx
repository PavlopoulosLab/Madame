// Sloan neutral community model (Sloan et al. 2006; fitted as Burns et al. 2016 ISME J): how well occurrence
// frequency follows mean abundance under neutral drift and dispersal, the migration rate m, and which taxa are found
// in more (selected for, or dispersing better) or fewer samples (selected against, or dispersal-limited) than predicted.
import { useMemo } from 'react';
import { useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { MEASURES, measureOf } from '../../lib/core/types';
import type { NeutralClass, NeutralTaxon } from '../../lib/methods/neutral';
import { isMissing } from '../../lib/core/missing';
import { levelWord } from '../../lib/core/process';
import { download, toTsv } from '../../lib/io/export';
import { idOf, useTask } from '../../workers/useTask';
import { Hint, About, Empty, OTHER_COLOR, Figure, RowButton, Seg, TaskProgress, diverging, esc, fmtPct, hideTip, lin, niceTicks, showTip, trunc, RunButton, useRowCap, PHONE_W, useNarrow } from '../../ui';
import { groupText } from '../../ui/groupText';

// read at render time: the diverging scale follows the user's colour settings
const clsColor = (c: NeutralClass) => (c === 'above' ? diverging(0.85) : c === 'below' ? diverging(-0.85) : OTHER_COLOR);
const CLS_LABEL: Record<NeutralClass, string> = { above: 'above prediction', within: 'within prediction', below: 'below prediction' };
const fmtNum = (x: number) => (Math.abs(x) >= 1000 || Math.abs(x) < 0.01 ? x.toExponential(2) : x.toPrecision(3));

export default function NeutralModel({ ctx }: { ctx: Ctx }) {
  if(ctx.proc.isRelative) return <section className="card"><h2>Neutral community model</h2><Empty text={`Original read counts are required. These data hold ${MEASURES[measureOf(ctx.ds)].plural}, which do not say how many reads a sample had.`}><button className="btn" onClick={() => ctx.goto('data')}>Load counts</button></Empty></section>;
  return <CountAnalysis ctx={ctx}/>;
}

/** Occurrence, prediction and band as percentages, with as many digits as it takes to see why a taxon lies outside the band. */
export function neutralText(t: NeutralTaxon) {
  const values = [t.freq, t.pred, Math.max(0, t.lwr), Math.min(1, t.upr)], passed = t.cls === 'above' ? 3 : 2;
  let text = values.map(fmtPct);
  for (let d = 2; d < 8 && t.cls !== 'within' && text[0] === text[passed]; d++) text = values.map((v) => `${(v * 100).toFixed(d)}%`);
  return { freq: text[0], pred: text[1], band: `${text[2]}–${text[3]}` };
}

function CountAnalysis({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { proc, levels, groups, st } = ctx;
  const ALL = '\u0000all'; // cannot be a metadata value
  const [scope, setScope] = useKept('neutral scope', ALL);
  const [rar, setRar] = useKept<'raw' | 'rare'>('neutral counts', 'raw', (v) => ['raw', 'rare'].includes(v));
  const lv = levels.includes(scope) ? scope : '';  // '' = all samples
  const idx = useMemo(() => (lv ? groups.get(lv) ?? [] : proc.samples.map((_, j) => j)), [lv, groups, proc]);
  const useRare = rar === 'rare' && !proc.isRelative;
  // runs in a worker (rarefying is O(taxa) per sample, the fit O(taxa) per SSE evaluation); starts by itself unless
  // the table is very large. The key carries which samples are used, not only the level name.
  const auto = proc.taxa.length * idx.length <= 4e6;
  const task = useTask('neutral', () => ({ X: proc.counts.map((r) => idx.map((j) => r[j])), taxa: proc.taxa, rarefy: useRare, seed: 42 }),
    JSON.stringify([idOf(proc), st.groupField, lv, idx, useRare]), { auto });
  const run = task.data, fit = run?.fit ?? null;

  const W = narrow ? PHONE_W : 660, H = narrow ? 320 : 400, ml = 48, mr = 14, mt = 12, mb = 44;
  const lp = fit ? fit.taxa.map((t) => Math.log10(t.p)) : [];
  let x0 = 0;
  for (const v of lp) if (v < x0) x0 = v;
  x0 = Math.floor(x0 - 0.2);
  const x = lin(x0, 0, ml, W - mr), y = lin(0, 1, H - mb, mt);
  const band = fit ? fit.curve.filter((c) => Math.log10(c.p) >= x0) : [];
  const poly = [...band.map((c) => `${x(Math.log10(c.p))},${y(Math.min(1, c.upr))}`), ...[...band].reverse().map((c) => `${x(Math.log10(c.p))},${y(Math.max(0, c.lwr))}`)].join(' ');
  const line = band.map((c, k) => `${k ? 'L' : 'M'}${x(Math.log10(c.p)).toFixed(1)},${y(c.pred).toFixed(1)}`).join('');
  const off = fit ? fit.taxa.filter((t) => t.cls !== 'within').sort((a, b) => Math.abs(b.freq - b.pred) - Math.abs(a.freq - a.pred)) : [];
  const table = useRowCap(off, { keep: (t) => ctx.selected.has(t.taxon) });
  const where = lv ? `${groups.get(lv)?.length ?? 0} samples of ${lv}` : `all ${proc.samples.length} samples`;

  return (
    <div className="card" data-closed>
      <Figure title="Advanced: neutral community model" name="neutral_model"
        subtitle={<>If taxa came and went at random, they would follow the curve. <Hint>A taxon's mean abundance would then predict in how many samples it is found (curve, with its 95% band; Sloan et al. 2006, Burns et al. 2016). Points above the band are in more samples than that, points below in fewer (fitted on {where}, {levelWord(ctx.ds, proc)} level).</Hint></>}
        tools={<>
          {levels.length > 1 && <select value={levels.includes(scope) ? scope : ALL} onChange={(e) => setScope(e.target.value)} aria-label="Samples"><option value={ALL}>All samples</option>{levels.filter((l) => !isMissing(l)).map((l) => <option key={l} value={l}>Samples of {trunc(l, 20)}</option>)}</select>}
          {!proc.isRelative && <Seg value={rar} options={[{ value: 'raw', label: 'Counts' }, { value: 'rare', label: 'Rarefied' }]} onChange={setRar} />}
          {(!auto || !run) && <RunButton className="btn small primary" task={task}>{run ? 'Fit again' : 'Fit model'}</RunButton>}
        </>}
        onCsv={fit ? () => download('neutral_model.tsv', toTsv(['taxon', 'pooled_relative_abundance', 'occurrence', 'predicted', 'lower95', 'upper95', 'class'], fit.taxa.map((t) => [t.taxon, t.p, t.freq, t.pred, t.lwr, t.upr, t.cls]))) : undefined}>
        {task.busy && <TaskProgress label={useRare ? 'Rarefying and fitting' : 'Fitting the neutral model'} progress={task.progress} />}
        {task.error && <div className="note">{task.error}</div>}
        {!auto && !run && !task.busy && <Empty text={`This table is large (${proc.taxa.length} taxa in ${idx.length} samples), so the model waits for you to press Fit model.`} />}
        {run && !fit && <Empty text={run.problem} />}
        {run && fit && (<>
          {fit.boundary === 'high' && <div className="note">No interior optimum: the fit keeps improving as <i>m</i> grows (almost every taxon is in almost every sample), so <i>m</i> is the upper search limit (1000), not an estimate. The neutral model cannot be judged on these data; try a finer rank or rarefied counts.</div>}
          {fit.boundary === 'low' && <div className="note">No interior optimum: the fit keeps improving as <i>m</i> shrinks towards 0 (taxa are found in far fewer samples than their abundance predicts, even with almost no immigration), so <i>m</i> is the lower search limit, not an estimate.</div>}
          {!fit.boundary && fit.m > 1 && !Number.isNaN(fit.rsq) && <div className="note">The best fit has <i>m</i> &gt; 1. In Sloan's model <i>m</i> is a probability, so here it cannot be read as an immigration rate; the curve is still the least-squares fit (Burns et al. 2016 do not constrain <i>m</i> either).</div>}
          {Number.isNaN(fit.rsq) && <div className="note">Every taxon has the same occurrence, so R² is undefined and the curve cannot be judged.</div>}
          {fit.rsq < 0 && <div className="note">R² is negative: the neutral curve predicts occurrence worse than a flat line at the mean occurrence, so these data do not follow the neutral expectation.</div>}
          {run.emptySamples > 0 && <div className="note">{run.emptySamples} sample{run.emptySamples === 1 ? ' has' : 's have'} no reads after the taxon filters and count{run.emptySamples === 1 ? 's' : ''} as a sample where every taxon is absent.</div>}
          <div className="split">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" className={narrow ? 'fit-plot' : undefined} width={W} aria-label="Occurrence frequency against mean relative abundance with the neutral model prediction">
            {niceTicks(0, 1, 5).map((v) => <g key={v}><line x1={ml} x2={W - mr} y1={y(v)} y2={y(v)} stroke="var(--grid)" /><text x={ml - 6} y={y(v) + 3.5} textAnchor="end" fontSize={11}>{v}</text></g>)}
            {Array.from({ length: -x0 + 1 }, (_, k) => x0 + k).map((v) => <text key={v} x={x(v)} y={H - mb + 15} textAnchor="middle" fontSize={11}>{v === 0 ? '1' : `1e${v}`}</text>)}
            <polygon points={poly} fill="var(--teal)" opacity={0.14} />
            <path d={line} fill="none" stroke="var(--ink)" strokeWidth={1.6} />
            {fit.taxa.map((t, k) => {
              const sel = ctx.selected.has(t.taxon);
              return <circle key={t.taxon} cx={x(lp[k])} cy={y(t.freq)} r={sel ? 5.5 : 4} fill={clsColor(t.cls)} fillOpacity={t.cls === 'within' ? 0.55 : 0.85} stroke={sel ? 'var(--ink)' : 'none'} style={{ cursor: 'pointer' }}
                onClick={() => ctx.toggle(t.taxon)} onMouseLeave={hideTip}
                onMouseMove={(e) => showTip(e, `<b>${esc(t.taxon)}</b><br>pooled relative abundance ${fmtPct(t.p)}<br>in ${neutralText(t).freq} of samples; predicted ${neutralText(t).pred} (95% ${neutralText(t).band})<br>${CLS_LABEL[t.cls]}`)} />;
            })}
            <text x={(ml + W - mr) / 2} y={H - 6} textAnchor="middle" fontSize={12}>pooled relative abundance{narrow ? '' : ', mean count ÷ mean depth'} (log scale)</text>
            <text transform={`translate(13 ${(mt + H - mb) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>occurrence frequency</text>
          </svg>
          <div className="grid3">
            <div className="stat"><b>{fit.boundary ? (fit.boundary === 'high' ? '≥ ' : '≤ ') + fmtNum(fit.m) : fmtNum(fit.m)}</b><span>migration rate m{fit.boundary ? ' (search limit)' : (Number.isFinite(fit.mSE) ? ` (SE ${fmtNum(fit.mSE)})` : '')}</span></div>
            <div className="stat"><b>{fmtNum(fit.Nm)}</b><span>Nm (N = {Math.round(fit.N)} reads/sample{run.depth !== null ? `, rarefied to ${run.depth}` : ''})</span></div>
            <div className="stat"><b>{Number.isNaN(fit.rsq) ? '—' : fit.rsq.toFixed(3)}</b><span>R² of the fit</span></div>
            {(['above', 'within', 'below'] as const).map((c) => <div className="stat" key={c}><b style={{ color: c === 'within' ? undefined : groupText(clsColor(c)) }}>{fit.counts[c]}</b><span>taxa {CLS_LABEL[c]}</span></div>)}
          </div>
          </div>
          {off.length > 0 && (
            <div className="scroll" style={{ maxHeight: 320, marginTop: 14 }}><table className="data" {...table.nosort}>
              <thead><tr><th>Taxon off the curve</th><th>Position</th><th>Pooled abundance</th><th>Occurrence</th><th>Predicted</th><th>95% band</th></tr></thead>
              <tbody>{table.shown.map((t) => (
                <tr key={t.taxon} className={ctx.selected.has(t.taxon) ? 'sel' : ''}><td><RowButton pressed={ctx.selected.has(t.taxon)} title={t.taxon} onClick={() => ctx.toggle(t.taxon)}>{trunc(t.taxon, 40)}</RowButton></td><td style={{ color: groupText(clsColor(t.cls)), fontWeight: 600 }}>{t.cls}</td><td>{fmtPct(t.p)}</td><td>{neutralText(t).freq}</td><td>{neutralText(t).pred}</td><td>{neutralText(t).band}</td></tr>))}</tbody>
            </table></div>
          )}
          {table.note}
        </>)}
      </Figure>
      {fit && (
        <About>
          <p>The neutral expectation is random birth, death and immigration from a shared pool. The curve is fitted by least squares for the migration rate <i>m</i> (Burns et al. 2016), the probability that a lost individual is replaced by an immigrant from the pool rather than by local reproduction. A higher R² means that abundance alone explains occurrence well.</p>
          <p>A poor fit or many off-curve taxa point to selection or dispersal limitation, but the model is a null expectation, not a test of mechanism: depth, the taxonomic rank and the grouping {st.groupField ? `(${st.groupField})` : ''} all change it.</p>
          <p>The pool is taken to be the mean of these samples, as in Burns et al. 2016, so abundance is pooled (mean count ÷ mean depth), not the mean of per-sample proportions; the two differ when depths differ, which Rarefied removes. The fit uses the counts after MADAME's taxon filters (prevalence, abundance, variance): filtering lowers N and drops the rare, low-occurrence taxa at the left of the curve.{run?.rounded ? ' Non-integer counts were rounded to whole reads before rarefying.' : ''}</p>
        </About>
      )}
    </div>
  );
}
