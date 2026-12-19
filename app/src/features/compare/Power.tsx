// Power and sample size from the loaded data used as a pilot: how many samples per group are needed to detect a
// given fold change (differential abundance) and the observed community difference (PERMANOVA)?
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { daPower, daSampleSize, pooledSD } from '../../lib/methods/power';
import type { BasicDistance } from '../../lib/stats/diversity';
import { download, toTsv } from '../../lib/io/export';
import { idOf, useTask } from '../../workers/useTask';
import { Field, Figure, Seg, TaskProgress, fmtPct, hideTip, lin, niceTicks, showTip, trunc } from '../../ui';

const NS = [3, 5, 8, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 125, 150, 200, 250, 300];

export default function Power({ ctx }: { ctx: Ctx }) {
  const { proc, idxA, idxB, st } = ctx;
  const [fc, setFc] = useState(2);
  const [pi, setPi] = useState(0.1);
  const [target, setTarget] = useState(0.8);
  const two = idxA.length >= 2 && idxB.length >= 2;
  const sd = useMemo(() => (two ? pooledSD(proc.clr, idxA, idxB) : []), [proc, two, idxA.join(), idxB.join()]);
  const alphaStar = st.alpha * pi;
  const nNow = Math.round((idxA.length + idxB.length) / 2);
  const curve = useMemo(() => NS.map((n) => {
    const p = sd.map((s) => daPower(s, fc, n, alphaStar)).filter(Number.isFinite).sort((x, y) => x - y);
    const q = (f: number) => p[Math.min(p.length - 1, Math.floor(f * (p.length - 1)))] ?? NaN;
    return { n, med: q(0.5), lo: q(0.25), hi: q(0.75) };
  }), [sd, fc, alphaStar]);
  const nFor = (frac: number) => { const c = curve.find((x) => x.med >= frac); return c ? c.n : null; };
  const rows = proc.taxa.map((t, i) => ({ t, sd: sd[i], now: daPower(sd[i], fc, nNow, alphaStar), need: daSampleSize(sd[i], fc, alphaStar, target) })).filter((r) => Number.isFinite(r.sd));
  const W = 560, H = 300, m = { l: 48, r: 12, t: 12, b: 40 };
  const x = lin(Math.log(NS[0]), Math.log(NS[NS.length - 1]), m.l, W - m.r), y = lin(0, 1, H - m.b, m.t);
  const path = (k: 'med' | 'lo' | 'hi') => curve.map((c, i) => `${i ? 'L' : 'M'}${x(Math.log(c.n)).toFixed(1)},${y(c[k]).toFixed(1)}`).join('');
  const band = `${path('hi')} ${[...curve].reverse().map((c) => `L${x(Math.log(c.n)).toFixed(1)},${y(c.lo).toFixed(1)}`).join('')} Z`;
  const half = nFor(target);
  const medNow = (() => { const p = rows.map((r) => r.now).filter(Number.isFinite).sort((x, y) => x - y); return p.length ? p[Math.floor(0.5 * (p.length - 1))] : NaN; })();
  if (!two) return <div className="card"><h2>Power and sample size</h2><p className="muted">Set two groups with at least two samples each under Compare ▾: the within-group spread of the data sets the power.</p></div>;

  return (
    <>
      <div className="card">
        <h2>Power and sample size</h2>
        <p className="lede">The loaded data serve as a pilot study: the spread of each taxon's centred log-ratio abundance between samples sets how many samples are needed to detect a change. Spread is estimated within {st.groupA} and {st.groupB}. Use it to plan a study, or to judge whether a negative result had enough samples.</p>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
          <Field label="Fold change to detect"><Seg value={String(fc)} options={['1.5', '2', '3', '4'].map((v) => ({ value: v, label: `${v}×` }))} onChange={(v) => setFc(+v)} /></Field>
          <Field label="Share of taxa that truly differ" hint="Sets the per-taxon level that keeps the FDR"><Seg value={String(pi)} options={[{ value: '0.05', label: '5%' }, { value: '0.1', label: '10%' }, { value: '0.2', label: '20%' }]} onChange={(v) => setPi(+v)} /></Field>
          <Field label="Target power"><Seg value={String(target)} options={[{ value: '0.8', label: '80%' }, { value: '0.9', label: '90%' }]} onChange={(v) => setTarget(+v)} /></Field>
        </div>
        <div className="grid3" style={{ marginTop: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
          <div className="stat"><b>{nNow}</b><span>samples per group now</span></div>
          <div className="stat"><b>{fmtPct(medNow)}</b><span>median power now ({fc}×, FDR {st.alpha})</span></div>
          <div className="stat"><b>{half ?? `> ${NS[NS.length - 1]}`}</b><span>per group for {Math.round(target * 100)}% median power</span></div>
          <div className="stat"><b>{rows.filter((r) => r.need <= nNow).length} / {rows.length}</b><span>taxa already powered at {nNow}</span></div>
        </div>
      </div>
      <div className="card">
        <Figure title="Power to detect a fold change" name="power_curve" subtitle={`Power of a two-sample test on CLR values to detect a ${fc}-fold difference at FDR ${st.alpha} (assuming ${Math.round(pi * 100)}% of taxa differ), by samples per group (log scale): median over the ${rows.length} ${proc.rank.toLowerCase()}-level taxa, band = middle half. The dashed line marks the current size.`}
          onCsv={() => download('power_curve.tsv', toTsv(['n_per_group', 'median_power', 'q25', 'q75'], curve.map((c) => [c.n, c.med, c.lo, c.hi])))}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Power curve" style={{ maxWidth: W }}>
            {[0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{Math.round(t * 100)}%</text></g>)}
            {[3, 10, 30, 100, 300].map((n) => <g key={n} className="axis"><line className="gridline" x1={x(Math.log(n))} x2={x(Math.log(n))} y1={m.t} y2={H - m.b} /><text x={x(Math.log(n))} y={H - m.b + 16} textAnchor="middle">{n}</text></g>)}
            <path d={band} fill="var(--accent, var(--teal))" fillOpacity={0.15} />
            <path d={path('med')} fill="none" stroke="var(--accent, var(--teal))" strokeWidth={2.5} />
            <line x1={m.l} x2={W - m.r} y1={y(target)} y2={y(target)} stroke="var(--amber)" strokeDasharray="4 4" />
            {nNow >= NS[0] && <line x1={x(Math.log(nNow))} x2={x(Math.log(nNow))} y1={m.t} y2={H - m.b} stroke="var(--ink)" strokeDasharray="3 3" />}
            {curve.map((c) => <circle key={c.n} cx={x(Math.log(c.n))} cy={y(c.med)} r={3} fill="var(--accent, var(--teal))" onMouseMove={(e) => showTip(e, `${c.n} per group<br>median power ${fmtPct(c.med)}`)} onMouseLeave={hideTip} />)}
            <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={12}>samples per group</text>
          </svg>
        </Figure>
        <div className="scroll" style={{ maxHeight: 300, marginTop: 10 }}>
          <table className="data"><thead><tr><th>{proc.rank.toLowerCase()}</th><th>CLR SD</th><th>power now</th><th>n per group for {Math.round(target * 100)}%</th></tr></thead>
            <tbody>{rows.slice(0, 400).map((r) => <tr key={r.t}><td>{trunc(r.t, 34)}</td><td>{r.sd.toFixed(2)}</td><td>{fmtPct(r.now)}</td><td>{Number.isFinite(r.need) ? r.need : '> 2000'}</td></tr>)}</tbody></table>
        </div>
      </div>
      <BetaPower ctx={ctx} />
    </>
  );
}

function BetaPower({ ctx }: { ctx: Ctx }) {
  const { proc, idxA, idxB, st } = ctx;
  const [dist, setDist] = useState<BasicDistance>('Bray–Curtis');
  // subsampling without replacement: sizes stop at the smaller pilot group (capped for run time)
  const nMax = Math.min(idxA.length, idxB.length, 300);
  const ns = [...[3, 5, 10, 15, 20, 30, 40, 60, 80, 100, 150, 200].filter((n) => n < nMax), nMax];
  const task = useTask('powerPermanova', () => ({ src: ctx.div.source(dist), kind: dist, idxA, idxB, ns, reps: 40, perms: 99, alpha: 0.05 }), JSON.stringify([idOf(proc), dist, st.groupField, idxA, idxB]), { auto: false });
  const res = task.data;
  const W = 520, H = 260, m = { l: 48, r: 12, t: 12, b: 40 };
  const lx = Math.log(ns[0]), hx = Math.max(Math.log(nMax), lx + 1);
  const x = lin(lx, hx, m.l, W - m.r), y = lin(0, 1, H - m.b, m.t);
  const n80 = res?.find((r) => r.power >= 0.8)?.n;
  return (
    <div className="card">
      <Figure title="Power to detect the community difference (PERMANOVA)" name="permanova_power"
        subtitle={<>Subsampling n of the {st.groupA} and {st.groupB} samples without replacement, 40 times per size up to the smaller group ({nMax}), PERMANOVA with 99 permutations ({dist}); power = share of subsamples with p &lt; 0.05. {res && <>Mean R² at {nMax} per group ≈ {((res[res.length - 1]?.meanR2 ?? 0) * 100).toFixed(1)}%. {n80 ? <><b>{n80}</b> per group reach 80% power.</> : `Below 80% power at every size up to ${nMax} per group.`}</>}</>}
        tools={<select className="input" style={{ width: 'auto' }} value={dist} onChange={(e) => setDist(e.target.value as BasicDistance)}>{(['Bray–Curtis', 'Jaccard', 'Aitchison'] as BasicDistance[]).map((d) => <option key={d}>{d}</option>)}</select>}
        onCsv={res ? () => download('permanova_power.tsv', toTsv(['n_per_group', 'power', 'mean_R2'], res.map((r) => [r.n, r.power, r.meanR2]))) : undefined}>
        {!res && !task.busy && <button className="btn primary small" onClick={task.run}>Estimate PERMANOVA power</button>}
        {task.busy && <TaskProgress label="Resampling and testing" progress={task.progress} onCancel={task.cancel} />}
        {task.error && <div className="note">{task.error}</div>}
        {res && (
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="PERMANOVA power curve" style={{ maxWidth: W }}>
            {[0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{Math.round(t * 100)}%</text></g>)}
            {res.map((r) => <g key={r.n} className="axis"><text x={x(Math.log(r.n))} y={H - m.b + 16} textAnchor="middle">{r.n}</text></g>)}
            <line x1={m.l} x2={W - m.r} y1={y(0.8)} y2={y(0.8)} stroke="var(--amber)" strokeDasharray="4 4" />
            <path d={res.map((r, i) => `${i ? 'L' : 'M'}${x(Math.log(r.n)).toFixed(1)},${y(r.power).toFixed(1)}`).join('')} fill="none" stroke="var(--accent, var(--teal))" strokeWidth={2.5} />
            {res.map((r) => <circle key={r.n} cx={x(Math.log(r.n))} cy={y(r.power)} r={3.5} fill="var(--accent, var(--teal))" onMouseMove={(e) => showTip(e, `${r.n} per group<br>power ${fmtPct(r.power)}<br>mean R² ${(r.meanR2 * 100).toFixed(1)}%`)} onMouseLeave={hideTip} />)}
            <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={12}>samples per group</text>
          </svg>
        )}
      </Figure>
      {res && <p className="small muted" style={{ marginBottom: 0 }}>The estimate assumes a new study resembles this one; sizes beyond the pilot groups cannot be estimated this way (duplicating samples would make the test anti-conservative), and near the pilot size the curve mostly reflects whether the pilot itself was significant. To plan a larger study, simulate one (e.g. micropower, Kelly et al. 2015).</p>}
    </div>
  );
}
