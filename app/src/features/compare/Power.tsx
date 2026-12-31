// Power and sample size from the loaded data used as a pilot: how many samples per group are needed to detect a
// given fold change (differential abundance) and the observed community difference (PERMANOVA)?
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { bhLevels, changedSpread, daPower, daSampleSize, pooledSD } from '../../lib/methods/power';
import type { BasicDistance } from '../../lib/stats/diversity';
import { rankLabel } from '../../lib/core/process';
import { median, quantile } from '../../lib/stats/stats';
import { download, toTsv } from '../../lib/io/export';
import { idOf, useTask } from '../../workers/useTask';
import { Hint, About, Field, Figure, Pending, Seg, fmtPct, hideTip, lin, niceTicks, showTip, trunc, PHONE_W, useNarrow, useRowCap, SubTabs } from '../../ui';
import NoGroups from './NoGroups';
import { leftOutText, rowsName, rowsNoun, usableGroups } from './wording';
import './compare.css';

const NS = [3, 5, 8, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 125, 150, 200, 250, 300];
const LARGER = [500, 1000, 2000]; // for the sample sizes of single taxa

export default function Power({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { ds, proc, idxA, idxB, st } = ctx;
  const [fc, setFc] = useState(2);
  const [pi, setPi] = useState(0.1);
  const [target, setTarget] = useState(0.8);
  const two = idxA.length >= 2 && idxB.length >= 2;
  const sd = useMemo(() => (two ? pooledSD(proc.clr, idxA, idxB) : []), [proc, two, idxA.join(), idxB.join()]);
  const found = useMemo(() => { const idx = [...idxA, ...idxB]; return proc.counts.map((r) => idx.filter((j) => r[j] > 0).length / Math.max(1, idx.length)); }, [proc, idxA.join(), idxB.join()]);
  // the spread that counts, for a rise and for a fall of each taxon; power is the mean of the two
  const [up, down] = useMemo(() => {
    let min = Infinity;
    if (ds.isRelative) for (const r of proc.counts) for (const v of r) if (v > 0 && v < min) min = v;
    return two ? changedSpread(proc.clr, proc.counts, ds.isRelative ? min / 2 : 0.5, idxA, idxB, fc) : [[], []]; // pseudocount as in processDataset
  }, [ds, proc, two, idxA.join(), idxB.join(), fc]);
  // unequal groups count as the harmonic mean of their sizes
  const nNow = Math.max(2, Math.round(2 / (1 / Math.max(1, idxA.length) + 1 / Math.max(1, idxB.length))));
  const level = useMemo(() => bhLevels([...up, ...down], fc, [...NS, ...LARGER], st.alpha, pi), [up, down, fc, st.alpha, pi]);
  const power = (i: number, n: number) => (daPower(up[i], fc, n, level(n)) + daPower(down[i], fc, n, level(n))) / 2;
  const curve = useMemo(() => NS.map((n) => {
    const p = up.map((_, i) => power(i, n)).filter(Number.isFinite);
    return { n, med: median(p), lo: quantile(p, 0.25), hi: quantile(p, 0.75) };
  }), [up, down, fc, level]);
  const nFor = (frac: number) => { const c = curve.find((x) => x.med >= frac); return c ? c.n : null; };
  const rows = useMemo(() => proc.taxa.map((t, i) => ({ t, sd: sd[i], found: found[i], now: power(i, nNow), need: daSampleSize([up[i], down[i]], fc, level, target) })).filter((r) => Number.isFinite(r.now)), [proc, sd, found, up, down, fc, nNow, level, target]);
  const W = narrow ? PHONE_W : 640, H = narrow ? 280 : 340, m = { l: 48, r: 14, t: 14, b: 44 };
  const x = lin(Math.log(NS[0]), Math.log(NS[NS.length - 1]), m.l, W - m.r), y = lin(0, 1, H - m.b, m.t);
  const path = (k: 'med' | 'lo' | 'hi') => curve.map((c, i) => `${i ? 'L' : 'M'}${x(Math.log(c.n)).toFixed(1)},${y(c[k]).toFixed(1)}`).join('');
  const band = `${path('hi')} ${[...curve].reverse().map((c) => `L${x(Math.log(c.n)).toFixed(1)},${y(c.lo).toFixed(1)}`).join('')} Z`;
  const half = nFor(target);
  const listed = useRowCap(rows, { first: 400, rest: '' });
  const medNow = median(rows.map((r) => r.now).filter(Number.isFinite));
  const leftOut = st.groupField ? leftOutText(usableGroups(ds, proc.samples, st.groupField).missing, st.groupField) : '';
  if (!two) return <div className="card"><h2>Choose two groups first</h2><NoGroups ctx={ctx} what="Estimating the sample size">The spread within the groups decides how many samples are needed. {leftOut}</NoGroups></div>;

  if (!rows.length) return <div className="card"><h2>The sample size cannot be estimated</h2><p className="lede">No {rowsNoun(ds, proc, 1)} varies between the samples of {st.groupA} and {st.groupB}, and the estimate needs that spread. {proc.taxa.length < 2 && 'Shares of a single taxon are always 100%. '}<button type="button" className="link-btn" onClick={() => ctx.openSettings('features')}>Change the filters</button></p></div>;

  return (
    <SubTabs name="power" label="What to detect" tabs={[{ id: 'taxa', label: 'Single taxa', content: <>
      <div className="card">
        <h2>{half ? <>{half} samples per group detect a {fc}-fold change</> : <>More than {NS[NS.length - 1]} samples per group are needed</>}</h2>
        <p className="lede">{half ? <>With {half} per group, half of the taxa would be found at least {Math.round(target * 100)}% of the time if they changed {fc}-fold.</> : <>Even then, half of the taxa would be found less than {Math.round(target * 100)}% of the time if they changed {fc}-fold.</>} The spread within the loaded {st.groupA} and {st.groupB} groups, and how many samples contain each taxon, set this number. It holds when about as many taxa rise as fall; <b>if most change in the same direction, plan for more</b>. {leftOut}</p>
        <div className="fields">
          <Field label="Fold change to detect"><Seg value={String(fc)} options={['1.5', '2', '3', '4'].map((v) => ({ value: v, label: `${v}×` }))} onChange={(v) => setFc(+v)} /></Field>
          <Field label="Share of taxa that truly differ" hint="Sets the per-taxon level that keeps the FDR"><Seg value={String(pi)} options={[{ value: '0.05', label: '5%' }, { value: '0.1', label: '10%' }, { value: '0.2', label: '20%' }]} onChange={(v) => setPi(+v)} /></Field>
          <Field label="Target power"><Seg value={String(target)} options={[{ value: '0.8', label: '80%' }, { value: '0.9', label: '90%' }]} onChange={(v) => setTarget(+v)} /></Field>
        </div>
        <div className="beside sub">
          <Figure title="Power to detect a fold change" name="power_curve" subtitle={`Line: the median taxon. Band: the middle half of the ${rows.length} ${rowsName(ds, proc)}. The vertical dashed line marks the size you have now.`}
            onCsv={() => download('power_curve.tsv', toTsv(['n_per_group', 'median_power', 'q25', 'q75'], curve.map((c) => [c.n, c.med, c.lo, c.hi])))}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Power curve" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
            {[0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => <g key={t} className="axis">{t !== target && <line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} />}<text x={m.l - 6} y={y(t) + 4} textAnchor="end">{Math.round(t * 100)}%</text></g>)}
            {[3, 10, 30, 100, 300].map((n) => <g key={n} className="axis"><line className="gridline" x1={x(Math.log(n))} x2={x(Math.log(n))} y1={m.t} y2={H - m.b} /><text x={x(Math.log(n))} y={H - m.b + 16} textAnchor="middle">{n}</text></g>)}
            <path d={band} fill="var(--accent, var(--teal))" fillOpacity={0.15} />
            <path d={path('med')} fill="none" stroke="var(--accent, var(--teal))" strokeWidth={2.5} />
            <line x1={m.l} x2={W - m.r} y1={y(target)} y2={y(target)} stroke="var(--amber)" strokeDasharray="4 4" />
            {half && <text x={m.l + 6} y={y(target) - 6} fontSize={11} style={{ fill: 'var(--amber-ink)' }}>target {Math.round(target * 100)}%</text>}
            {nNow >= NS[0] && <line x1={x(Math.log(nNow))} x2={x(Math.log(nNow))} y1={m.t} y2={H - m.b} stroke="var(--ink)" strokeDasharray="3 3" />}
            {curve.map((c) => <circle key={c.n} cx={x(Math.log(c.n))} cy={y(c.med)} r={3} fill="var(--accent, var(--teal))" onMouseMove={(e) => showTip(e, `${c.n} per group<br>median power ${fmtPct(c.med)}`)} onMouseLeave={hideTip} />)}
            <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={12}>samples per group</text>
          </svg>
          </Figure>
          <aside>
            <h3>What you have now</h3>
            <ul className="plain-list">
              <li><span>Samples per group{idxA.length !== idxB.length && <> ({idxA.length} and {idxB.length} count as)</>}</span><b>{nNow}</b></li>
              <li><span>Median power for {fc}×, FDR {st.alpha}</span><b>{fmtPct(medNow)}</b></li>
              <li><span>Taxa with {Math.round(target * 100)}% power</span><b>{rows.filter((r) => r.need <= nNow).length} of {rows.length}</b></li>
            </ul>
            <p className="small muted">Use this to plan a study, or to judge whether a negative result had enough samples.</p>
          </aside>
        </div>
        <About><p>The loaded data serve as a pilot study: the spread of each taxon's centred log-ratio abundance between samples sets how many samples are needed to detect a change. Spread is estimated within {st.groupA} and {st.groupB}. The curve is the power of a two-sample t test on CLR values to detect a {fc}-fold difference at FDR {st.alpha} (Benjamini–Hochberg, assuming {Math.round(pi * 100)}% of taxa differ), by samples per group (log scale). The change is put into the loaded samples: values are multiplied or divided by {fc}, zeros stay zeros, and the power is the mean of a rise and a fall.</p></About>
      </div>
      <div className="card" data-closed>
        <h2>Samples needed for each {rowsNoun(ds, proc, 1)}</h2>
        <p className="lede">A {rowsNoun(ds, proc, 1)} that varies more between samples, or is found in fewer of them, needs more samples.{listed.shown.length === rows.length && ' Click a column to sort.'}</p>
        <div className="scroll">
          <table className="data" {...listed.nosort}><thead><tr><th>{rankLabel(ds, proc)}</th><th>Spread (CLR SD)</th><th>Found in</th><th>Power now</th><th>Samples per group for {Math.round(target * 100)}%</th></tr></thead>
            <tbody>{listed.shown.map((r) => <tr key={r.t}><td>{trunc(r.t, 34)}</td><td>{r.sd.toFixed(2)}</td><td>{fmtPct(r.found)}</td><td>{fmtPct(r.now)}</td><td>{Number.isFinite(r.need) ? r.need : '> 2000'}</td></tr>)}</tbody></table>
        </div>
        {listed.note}
      </div>
    </> }, { id: 'community', label: 'Whole community', content: <BetaPower ctx={ctx} /> }]} />
  );
}

function BetaPower({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { proc, idxA, idxB, st } = ctx;
  const [dist, setDist] = useState<BasicDistance>('Bray–Curtis');
  // subsampling without replacement: sizes stop at the smaller pilot group (capped for run time)
  const nMax = Math.min(idxA.length, idxB.length, 300);
  const ns = [...[3, 5, 10, 15, 20, 30, 40, 60, 80, 100, 150, 200].filter((n) => n < nMax), nMax];
  const quick = nMax <= 150; // starts by itself; larger pilots start with a button
  const task = useTask('powerPermanova', () => ({ src: ctx.div.source(dist), kind: dist, idxA, idxB, ns, reps: 40, perms: 99, alpha: 0.05 }), JSON.stringify([idOf(proc), dist, st.groupField, idxA, idxB]), { auto: quick, cache: true });
  const res = task.data;
  const W = narrow ? PHONE_W : 640, H = narrow ? 280 : 300, m = { l: 48, r: 14, t: 14, b: 44 };
  const lx = Math.log(ns[0]), hx = Math.max(Math.log(nMax), lx + 1);
  const x = lin(lx, hx, m.l, W - m.r), y = lin(0, 1, H - m.b, m.t);
  // Above half the pilot the drawn studies share most of their samples and repeat the pilot's own result: in simulations
  // with a true power of 69% at the pilot size, 6 of 10 pilots reached 80% there (validation/power).
  const reached = res?.find((r) => r.power >= 0.8)?.n;
  const n80 = reached && reached <= nMax / 2 ? reached : undefined;
  const same = !!res && !res.some((r) => Number.isFinite(r.meanR2)); // e.g. Jaccard when every taxon is in every sample
  return (
    <div className="card">
      <h2>Samples needed to see the community difference</h2>
      <p className="lede">{!res ? `Smaller studies are drawn from the ${st.groupA} and ${st.groupB} samples, and each is tested with PERMANOVA.`
        : same ? `With the ${dist} distance all samples have the same profile, so there is no difference to plan for.`
        : <>{n80 ? <><b>{n80} per group</b> are enough: PERMANOVA then finds the difference in at least 80% of smaller studies drawn from these samples.</> : reached ? <>The curve reaches 80% only at {reached} per group, <b>too close to the {nMax} of this pilot to count on</b>. Plan for more.</> : <>PERMANOVA stays <b>below 80% power</b> at every size up to {nMax} per group.</>} Mean R² at {nMax} per group is {((res[res.length - 1]?.meanR2 ?? 0) * 100).toFixed(1)}%.</>}</p>
      <div className="fields">
        <Field label="Distance"><select value={dist} onChange={(e) => setDist(e.target.value as BasicDistance)}>{(['Bray–Curtis', 'Jaccard', 'Aitchison'] as BasicDistance[]).map((d) => <option key={d} value={d}>{d}</option>)}</select></Field>
      </div>
      {!res && <Pending task={task} label="Drawing and testing smaller studies" />}
      {res && !same && <div className="beside sub">
        <Figure title="Power of PERMANOVA" name="permanova_power" subtitle="Share of the drawn studies with p of at most 0.05, by samples per group (log scale). The dashed line is 80%."
          onCsv={() => download('permanova_power.tsv', toTsv(['n_per_group', 'power', 'mean_R2'], res.map((r) => [r.n, r.power, r.meanR2])))}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="PERMANOVA power curve" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
            {[0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => <g key={t} className="axis">{t !== 0.8 && <line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} />}<text x={m.l - 6} y={y(t) + 4} textAnchor="end">{Math.round(t * 100)}%</text></g>)}
            {res.filter((r, i) => !narrow || i === res.length - 1 || Math.min(x(Math.log(res[i + 1].n)), x(hx)) - x(Math.log(r.n)) > 20).map((r) => <g key={r.n} className="axis"><text x={x(Math.log(r.n))} y={H - m.b + 16} textAnchor="middle">{r.n}</text></g>)}
            <line x1={m.l} x2={W - m.r} y1={y(0.8)} y2={y(0.8)} stroke="var(--amber)" strokeDasharray="4 4" />
            <path d={res.map((r, i) => `${i ? 'L' : 'M'}${x(Math.log(r.n)).toFixed(1)},${y(r.power).toFixed(1)}`).join('')} fill="none" stroke="var(--accent, var(--teal))" strokeWidth={2.5} />
            {res.map((r) => <circle key={r.n} cx={x(Math.log(r.n))} cy={y(r.power)} r={3.5} fill="var(--accent, var(--teal))" onMouseMove={(e) => showTip(e, `${r.n} per group<br>power ${fmtPct(r.power)}<br>mean R² ${(r.meanR2 * 100).toFixed(1)}%`)} onMouseLeave={hideTip} />)}
            <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={12}>samples per group</text>
          </svg>
        </Figure>
        <aside>
          <h3>What this cannot tell</h3>
          <p className="small muted">The estimate assumes a new study resembles this one. A single pilot can be far off, more so towards its own size. <Hint>Above half the pilot size the curve mostly reflects whether the pilot itself was significant. Sizes beyond the pilot groups cannot be estimated this way (duplicating samples would make the test anti-conservative); to plan a larger study, simulate one (e.g. micropower, Kelly et al. 2015).</Hint></p>
        </aside>
      </div>}
      <About><p>Subsampling n of the {st.groupA} and {st.groupB} samples without replacement, 40 times per size up to the smaller group ({nMax}; standard error up to 8 points), PERMANOVA with 99 permutations ({dist}); power = share of subsamples with p ≤ 0.05.</p></About>
    </div>
  );
}
