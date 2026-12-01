// Community-level association tests on several distances at once: ANOSIM (Clarke 1993; vegan::anosim) for the groups,
// and MiRKAT (Zhao et al. 2015, AJHG 96:797; MiRKAT::MiRKAT, method = "permutation", omnibus = "permutation") for a
// binary or numeric outcome adjusted for covariates, with one kernel per distance and the min-p omnibus over kernels.
// The distance matrices are built in the worker (lib/stats/assoc assocTests), only for the samples the tests use.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { DISTANCES, type Distance } from '../../lib/stats/diversity';
import { PHYLO_DISTANCES } from '../../lib/stats/phylo';
import type { DistSource } from '../../lib/stats/assoc';
import { buildDesign, fieldType } from '../../lib/stats/lm';
import { download, toTsv } from '../../lib/io/export';
import { idOf, useTask } from '../../workers/useTask';
import { Figure, Seg, TaskProgress, esc, fmtP, hideTip, lin, niceTicks, showTip, trunc } from '../../ui';

const missing = (v: string | undefined) => v === undefined || v === '' || /^(na|nan|null|none|missing|unknown)$/i.test(v.trim());
const PHYLO = new Set<string>(PHYLO_DISTANCES);

export default function AssocTests({ ctx }: { ctx: Ctx }) {
  const { proc, ds, st, levels, groups } = ctx;
  const [outcome, setOutcome] = useState<'group' | 'numeric'>('group');
  const [numField, setNumField] = useState('');
  const [covs, setCovs] = useState<string[]>([]);
  const [dists, setDists] = useState<Distance[] | null>(null); // null = Bray–Curtis, Jaccard, Aitchison (UniFrac on request: slower)
  const [perms, setPerms] = useState(999);
  const [scope, setScope] = useState<'ab' | 'all'>('ab');
  const [boxD, setBoxD] = useState<Distance | ''>('');
  const val = (j: number, f: string) => ds.metadata[proc.samples[j]]?.[f];
  const numFields = useMemo(() => ds.metaFields.filter((f) => fieldType(proc.samples.map((s) => ds.metadata[s]?.[f] ?? '')) === 'numeric'), [ds, proc]);
  const nf = numFields.includes(numField) ? numField : numFields[0] ?? '';
  const hasAB = levels.includes(st.groupA) && levels.includes(st.groupB) && st.groupA !== st.groupB;
  const outField = outcome === 'group' ? st.groupField : nf;
  // usable covariates: not the outcome, at least two values, and not a per-sample identifier
  const covOpts = useMemo(() => ds.metaFields.filter((f) => {
    if (f === outField) return false;
    const v = proc.samples.map((s) => ds.metadata[s]?.[f]).filter((x) => !missing(x));
    const u = new Set(v).size;
    return u >= 2 && (fieldType(v as string[]) === 'numeric' || u < v.length);
  }), [ds, proc, outField]);
  const covSel = covs.filter((c) => covOpts.includes(c));
  const dSel = (dists ?? DISTANCES).filter((d) => ctx.div.distances.includes(d));

  // MiRKAT input: outcome, then drop samples with a missing covariate; covariates dummy-coded as in the design formula
  const mk = useMemo(() => {
    let idx: number[], y: number[];
    if (outcome === 'group') { idx = hasAB ? [...ctx.idxA, ...ctx.idxB] : []; y = idx.map((j) => (ctx.idxB.includes(j) ? 1 : 0)); }
    else { idx = nf ? proc.samples.map((_, j) => j).filter((j) => !missing(val(j, nf)) && isFinite(Number(val(j, nf)))) : []; y = idx.map((j) => Number(val(j, nf))); }
    const n0 = idx.length;
    if (!covSel.length || !idx.length) return { idx, y, X: null as number[][] | null, n0, dropped: 0, err: '' };
    try {
      const type = (f: string) => fieldType(idx.map((j) => val(j, f) ?? ''));
      const d = buildDesign(idx.map((j) => proc.samples[j]), ds.metadata, { main: { name: covSel[0], type: type(covSel[0]) }, covariates: covSel.slice(1).map((c) => ({ name: c, type: type(c) })), standardise: false });
      return { idx: d.samples.map((r) => idx[r]), y: d.samples.map((r) => y[r]), X: d.X.map((r) => r.slice(1)), n0, dropped: d.dropped, err: '' };
    } catch (e) { return { idx: [], y: [], X: null, n0, dropped: 0, err: (e as Error).message }; }
  }, [outcome, hasAB, ctx.idxA, ctx.idxB, nf, proc, ds, covSel.join('\u0001')]);
  const nB = mk.y.filter((v) => v === 1).length, nCol = mk.X?.[0]?.length ?? 0;
  const afterDrop = mk.dropped ? ` after dropping ${mk.dropped} with a missing covariate` : '';
  // why MiRKAT cannot run ('' = it can)
  const mkWhy = mk.err ? mk.err : !dSel.length ? 'select at least one distance'
    : outcome === 'group' && !hasAB ? 'set Group A and Group B to two different groups'
    : outcome === 'numeric' && !nf ? 'there is no numeric metadata field'
    : mk.n0 > 0 && !mk.idx.length ? `all ${mk.n0} samples have a missing value in a selected covariate`
    : outcome === 'group' && (nB < 2 || mk.y.length - nB < 2) ? `Group A and Group B need at least two samples each${afterDrop}`
    : outcome === 'numeric' && (mk.y.length < 5 || new Set(mk.y).size < 2) ? `${nf} needs at least five samples with different values${afterDrop}`
    : mk.y.length <= nCol + 2 ? `${mk.y.length} samples are too few for ${nCol} covariate column${nCol === 1 ? '' : 's'}` : '';
  const mkOk = !mkWhy;

  // ANOSIM: the groups of the group field (the two compared groups, or all groups with a value)
  const realLv = levels.filter((l) => !missing(l) && (groups.get(l)?.length ?? 0) > 0);
  const naN = levels.filter((l) => missing(l)).reduce((s, l) => s + (groups.get(l)?.length ?? 0), 0);
  const aLv = scope === 'ab' && hasAB ? [st.groupA, st.groupB] : realLv;
  const aIdx = aLv.flatMap((l) => groups.get(l) ?? []);
  const aLab = aIdx.map((j) => ctx.sampleGroup(j));
  const anWhy = !dSel.length ? 'select at least one distance' : aLv.length < 2 ? `${st.groupField || 'the group field'} needs at least two groups with a value`
    : !aLv.some((l) => (groups.get(l)?.length ?? 0) >= 2) ? 'at least one group needs two or more samples' : '';
  const anOk = !anWhy;

  const task = useTask('assocTests', () => {
    if (!anOk && !mkOk) return null;
    // the samples either test uses; distances are computed for these only, in the worker
    const U = [...new Set([...(anOk ? aIdx : []), ...(mkOk ? mk.idx : [])])].sort((a, b) => a - b);
    const pos = new Map(U.map((j, i) => [j, i]));
    const cols = (m: number[][]) => m.map((r) => U.map((j) => r[j]));
    const src: DistSource = { n: U.length };
    if (dSel.includes('Bray–Curtis') || dSel.includes('Jaccard')) src.rel = cols(proc.rel);
    if (dSel.includes('Aitchison')) src.clr = cols(proc.clr);
    if (dSel.some((d) => PHYLO.has(d))) {
      const at = new Map(ds.samples.map((s, j) => [s, j])), sc = U.map((j) => at.get(proc.samples[j])!);
      src.phylo = { newick: ctx.div.phylo?.kind === 'phylogeny' ? ds.newick ?? null : null, features: ds.features, taxonomy: ds.taxonomy, counts: ds.counts.map((r) => (r ? sc.map((j) => r[j]) : r)) };
    }
    return {
      src, kinds: dSel, perms,
      anosim: anOk ? { idx: aIdx.map((j) => pos.get(j)!), labels: aLab } : null,
      mirkat: mkOk ? { idx: mk.idx.map((j) => pos.get(j)!), y: mk.y, X: mk.X, type: outcome === 'group' ? 'D' as const : 'C' as const } : null,
    };
  }, JSON.stringify(['assoc', idOf(ctx.div), idOf(ds), idOf(proc), dSel, perms, anOk, st.groupField, aIdx, aLab, mkOk, outcome, outField, st.groupA, st.groupB, mk.idx, mk.y, covSel]), { auto: false });

  const busy = task.busy;
  const an = task.data?.anosim ?? null, mr = task.data?.mirkat ?? null;
  const floor = 1 / (perms + 1);
  const pTxt = (p: number | undefined) => (p === undefined || isNaN(p) ? '–' : p <= floor + 1e-12 ? `≤ ${fmtP(floor)}` : fmtP(p));
  const outLabel = outcome === 'group' ? `${st.groupB} vs ${st.groupA}` : nf;
  const anLabel = aLv.length === 2 ? `${aLv[1]} vs ${aLv[0]}` : `${aLv.length} groups of ${st.groupField}`;
  const rows = dSel.map((d, k) => ({ d, a: an?.[k], m: mr?.kernels[k] }));

  // −log10 p chart
  const W = 600, rh = 26, ml = 170, mr_ = 30, H = 14 + (rows.length + (mr && mr.kernels.length > 1 ? 1 : 0)) * rh + 36;
  const maxL = Math.max(1.5, -Math.log10(floor) + 0.1);
  const x = lin(0, maxL, ml, W - mr_);
  const lp = (p: number | undefined) => (p === undefined || !isFinite(p) ? null : -Math.log10(Math.max(p, 1e-300)));
  // ANOSIM rank box plot for one distance: Tukey boxes (boxplot.stats) as plot.anosim, without notches or outlier points
  const bk = Math.max(0, dSel.indexOf(boxD as Distance));
  const box = an?.[bk];
  const BW = 360, BH = 220, bm = { l: 46, r: 10, t: 12, b: 40 };
  const M = (aIdx.length * (aIdx.length - 1)) / 2;
  const by = lin(0, Math.max(1, M), BH - bm.b, bm.t);
  const bw = box ? (BW - bm.l - bm.r) / box.classes.length : 0;

  const csv = () => download('association_tests.tsv', toTsv(
    ['distance', 'anosim_comparison', 'anosim_R', 'anosim_p', 'mirkat_outcome', 'mirkat_covariates', 'mirkat_n', 'mirkat_Q', 'mirkat_kernel_R2', 'mirkat_p', 'mirkat_omnibus_p', 'permutations'],
    rows.map((r) => [r.d, an ? anLabel : '', r.a?.R ?? '', r.a?.p ?? '', mr ? outLabel : '', mr ? covSel.join('+') : '', mr?.n ?? '', r.m?.Q ?? '', r.m?.R2 ?? '', r.m?.p ?? '', mr && mr.kernels.length > 1 ? mr.omnibusP : '', perms])));

  return (
    <div className="card">
      <Figure title="Community association tests" name="association_tests"
        subtitle={<>Is overall community composition associated with an outcome? <b>ANOSIM</b> asks whether distances between groups rank higher than distances within groups (R near 0: no separation, near 1: complete separation). <b>MiRKAT</b> turns each distance into a kernel and tests the outcome adjusted for covariates; the <b>omnibus</b> p combines all distances without having to pick the best one afterwards. Both use permutation p-values.</>}
        tools={<>
          <Seg value={outcome} options={[{ value: 'group', label: hasAB ? `${trunc(st.groupB, 10)} vs ${trunc(st.groupA, 10)}` : 'Groups' }, { value: 'numeric', label: 'Numeric field' }]} onChange={setOutcome} />
          {outcome === 'numeric' && (numFields.length ? <select className="input" style={{ width: 'auto' }} value={nf} onChange={(e) => setNumField(e.target.value)} aria-label="Numeric outcome">{numFields.map((f) => <option key={f}>{f}</option>)}</select> : <span className="small muted">no numeric field</span>)}
          {realLv.length > 2 && hasAB && <Seg value={scope} options={[{ value: 'ab', label: 'ANOSIM: 2 groups' }, { value: 'all', label: 'ANOSIM: all groups' }]} onChange={setScope} />}
          <label className="small">Permutations <select value={perms} onChange={(e) => setPerms(+e.target.value)}>{[199, 999, 4999, 9999].map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
          <button className="btn small primary" disabled={busy || (!anOk && !mkOk)} onClick={task.run}>{an || mr ? 'Run again' : 'Run tests'}</button>
        </>}
        onCsv={an || mr ? csv : undefined}>
        <div className="small" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 6 }}>
          <span className="muted">Distances:</span>
          {ctx.div.distances.map((d) => <button key={d} type="button" className={'chip' + (dSel.includes(d) ? ' on' : '')} aria-pressed={dSel.includes(d)} onClick={() => setDists(dSel.includes(d) ? dSel.filter((x) => x !== d) : ctx.div.distances.filter((x) => x === d || dSel.includes(x)))}>{d}</button>)}
        </div>
        <div className="small" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginBottom: 10 }}>
          <span className="muted">MiRKAT covariates:</span>
          {covOpts.length === 0 ? <span className="muted">none available</span> : covOpts.map((f) => <button key={f} type="button" className={'chip' + (covSel.includes(f) ? ' on' : '')} aria-pressed={covSel.includes(f)} onClick={() => setCovs(covSel.includes(f) ? covSel.filter((c) => c !== f) : [...covSel, f])}>{trunc(f, 22)}</button>)}
        </div>
        {busy && <TaskProgress label={`Distances and permutation tests on ${dSel.length} distance${dSel.length === 1 ? '' : 's'}`} progress={task.progress} onCancel={task.cancel} />}
        {task.error && <div className="note">{task.error}</div>}
        {task.data?.anosimError && <div className="note">ANOSIM: {task.data.anosimError}</div>}
        {task.data?.mirkatError && <div className="note">MiRKAT: {task.data.mirkatError}</div>}
        {mk.err ? <div className="note">MiRKAT covariates: {mk.err}</div> : !mkOk && <p className="small muted">MiRKAT cannot run: {mkWhy}.</p>}
        {!anOk && <p className="small muted">ANOSIM cannot run: {anWhy}.</p>}
        {(an || mr) && (
          <>
            <div className="scroll"><table className="data">
              <thead><tr><th>Distance</th><th>ANOSIM R</th><th>ANOSIM p</th><th title="Kernel R²: squared correlation between the kernel and the outcome similarity (no covariates)">MiRKAT kernel R²</th><th>MiRKAT p</th></tr></thead>
              <tbody>
                {rows.map((r) => <tr key={r.d}><td>{r.d}{r.m && r.m.negEigen > 0 ? <span className="muted" title={`${r.m.negEigen} negative eigenvalues (${(r.m.negShare * 100).toFixed(1)}% of the total) set to 0 to make a valid kernel`}> *</span> : null}</td>
                  <td>{r.a ? r.a.R.toFixed(3) : '–'}</td><td style={{ fontWeight: (r.a?.p ?? 1) < 0.05 ? 700 : 400 }}>{pTxt(r.a?.p)}</td>
                  <td>{r.m ? r.m.R2.toFixed(4) : '–'}</td><td style={{ fontWeight: (r.m?.p ?? 1) < 0.05 ? 700 : 400 }}>{pTxt(r.m?.p)}</td></tr>)}
                {mr && mr.kernels.length > 1 && <tr><td><b>Omnibus (all kernels)</b></td><td /><td /><td /><td style={{ fontWeight: mr.omnibusP < 0.05 ? 700 : 400 }}>{pTxt(mr.omnibusP)}</td></tr>}
              </tbody>
            </table></div>
            <p className="small muted">
              {an && <>ANOSIM: {anLabel} ({aIdx.length} samples{naN && !(scope === 'ab' && hasAB) ? `; ${naN} without a ${st.groupField} value left out` : ''}). </>}
              {mr && <>MiRKAT: {outcome === 'group' ? <>{outLabel} (logistic null model)</> : <>{nf} (linear null model)</>}, {covSel.length ? <>adjusted for {covSel.join(', ')}</> : 'no covariates'}; n = {mr.n}{mk.dropped ? `, ${mk.dropped} dropped for missing covariates` : ''}. </>}
              {perms} permutations, so the smallest possible p is {fmtP(floor)}.{mr?.kernels.some((k) => k.negEigen > 0) ? ' * non-Euclidean distance: negative eigenvalues were set to 0, as MiRKAT does.' : ''}
            </p>
            <div className="split">
              <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Permutation p-values of ANOSIM and MiRKAT per distance" style={{ maxWidth: W }}>
                {niceTicks(0, maxL, 5).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={10} y2={H - 30} /><text x={x(t)} y={H - 16} textAnchor="middle">{t}</text></g>)}
                <line x1={x(-Math.log10(0.05))} x2={x(-Math.log10(0.05))} y1={10} y2={H - 30} stroke="var(--coral)" strokeDasharray="4 3" />
                {[...rows.map((r) => ({ label: r.d, a: r.a?.p, m: r.m?.p })), ...(mr && mr.kernels.length > 1 ? [{ label: 'Omnibus (MiRKAT)', a: undefined, m: mr.omnibusP }] : [])].map((r, i) => {
                  const yy = 14 + i * rh + rh / 2, la = lp(r.a), lm = lp(r.m);
                  return (
                    <g key={r.label} onMouseMove={(e) => showTip(e, `<b>${esc(r.label)}</b>${r.a !== undefined ? `<br>ANOSIM p ${pTxt(r.a)}` : ''}${r.m !== undefined ? `<br>MiRKAT p ${pTxt(r.m)}` : ''}`)} onMouseLeave={hideTip}>
                      <text x={ml - 8} y={yy + 4} textAnchor="end" fontSize={11.5} fontWeight={r.label.startsWith('Omnibus') ? 700 : 400}>{trunc(r.label, 24)}</text>
                      <line x1={ml} x2={W - mr_} y1={yy} y2={yy} stroke="var(--line)" />
                      {la !== null && <circle cx={x(la)} cy={yy} r={5.5} fill="var(--amber)" />}
                      {lm !== null && <path d={`M${x(lm)},${yy - 6.5}L${x(lm) + 6.5},${yy}L${x(lm)},${yy + 6.5}L${x(lm) - 6.5},${yy}Z`} fill="var(--teal)" />}
                    </g>
                  );
                })}
                <text x={(ml + W - mr_) / 2} y={H - 2} textAnchor="middle" fontSize={11}>−log10 permutation p (dashed: p = 0.05)</text>
              </svg>
              {box && (
                <div>
                  {dSel.length > 1 && <select className="input" style={{ width: 'auto', marginBottom: 4 }} value={dSel[bk]} onChange={(e) => setBoxD(e.target.value as Distance)} aria-label="Distance for the rank plot">{dSel.map((d) => <option key={d}>{d}</option>)}</select>}
                  <svg viewBox={`0 0 ${BW} ${BH}`} role="img" aria-label={`ANOSIM distance ranks between and within groups (${dSel[bk]})`} style={{ maxWidth: BW }}>
                    {niceTicks(0, M, 4).map((t) => <g key={t} className="axis"><line className="gridline" x1={bm.l} x2={BW - bm.r} y1={by(t)} y2={by(t)} /><text x={bm.l - 4} y={by(t) + 3} textAnchor="end">{t}</text></g>)}
                    {box.classes.map((c, i) => {
                      const cx = bm.l + bw * (i + 0.5), w = Math.min(36, bw * 0.55), col = i === 0 ? 'var(--muted)' : ctx.groupColor(c.cls);
                      if (!c.n) return <text key={c.cls} x={cx} y={BH - bm.b + 14} textAnchor="middle" fontSize={10}>{trunc(c.cls, 10)}</text>;
                      return (
                        <g key={c.cls} onMouseMove={(e) => showTip(e, `<b>${esc(c.cls)}</b> (${c.n} pairs)<br>median rank ${c.q[2].toFixed(0)} of ${M}${c.out ? `<br>${c.out} pairs beyond the whiskers (1.5 IQR), not drawn` : ''}`)} onMouseLeave={hideTip}>
                          <line x1={cx} x2={cx} y1={by(c.q[0])} y2={by(c.q[4])} stroke={col} />
                          <rect x={cx - w / 2} y={by(c.q[3])} width={w} height={Math.max(1, by(c.q[1]) - by(c.q[3]))} fill={col} fillOpacity={0.25} stroke={col} />
                          <line x1={cx - w / 2} x2={cx + w / 2} y1={by(c.q[2])} y2={by(c.q[2])} stroke={col} strokeWidth={2} />
                          <text x={cx} y={BH - bm.b + 14} textAnchor="middle" fontSize={10}>{trunc(c.cls, 10)}</text>
                        </g>
                      );
                    })}
                    <text x={12} y={(BH - bm.b + bm.t) / 2} transform={`rotate(-90 12 ${(BH - bm.b + bm.t) / 2})`} textAnchor="middle" fontSize={11}>rank of distance</text>
                    <text x={(bm.l + BW - bm.r) / 2} y={BH - 6} textAnchor="middle" fontSize={11}>ANOSIM R = {box.R.toFixed(3)}</text>
                  </svg>
                </div>
              )}
            </div>
            <div className="legend"><span><i style={{ background: 'var(--amber)' }} />ANOSIM</span><span><i style={{ background: 'var(--teal)' }} />MiRKAT</span></div>
            <p className="small muted" style={{ marginBottom: 0 }}>Caveats: a significant ANOSIM or MiRKAT result can come from differences in spread (dispersion) rather than in location; check the dispersion in the Beta diversity card. MiRKAT permutes the residuals of the covariate model: when the covariates are also related to community composition (the usual reason to adjust for them) this is approximate and tends to be conservative, and for a binary outcome the logistic residuals have unequal variances, so they are not strictly exchangeable. p-values are Monte-Carlo estimates from random permutations (vegan enumerates all permutations for very small n). Test only the distances you planned to; the omnibus p already accounts for trying several, at a small cost in power.</p>
          </>
        )}
      </Figure>
    </div>
  );
}
