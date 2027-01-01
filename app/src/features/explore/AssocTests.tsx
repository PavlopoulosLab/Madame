// Community-level association tests on several distances at once: ANOSIM (Clarke 1993; vegan::anosim) for the groups,
// and MiRKAT (Zhao et al. 2015, AJHG 96:797; MiRKAT::MiRKAT, method = "permutation", omnibus = "permutation") for a
// binary or numeric outcome adjusted for covariates, with one kernel per distance and the min-p omnibus over kernels.
// The distance matrices are built in the worker (lib/stats/assoc assocTests), only for the samples the tests use.
import { useMemo } from 'react';
import { useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { DISTANCES, type Distance } from '../../lib/stats/diversity';
import { PHYLO_DISTANCES } from '../../lib/stats/phylo';
import type { DistSource } from '../../lib/stats/assoc';
import { kindOfValues, termOf } from '../../lib/core/design';
import { isMissing } from '../../lib/core/missing';
import { buildDesign, fieldType } from '../../lib/stats/lm';
import { download, toTsv } from '../../lib/io/export';
import { idOf, useTask } from '../../workers/useTask';
import { unadjusted } from './diversityControls';
import { Hint, About, Empty, Figure, Seg, TaskProgress, esc, fmtP, hideTip, lin, niceTicks, showTip, trunc, RunButton, PHONE_W, phoneName, useNarrow } from '../../ui';

const PHYLO = new Set<string>(PHYLO_DISTANCES), PERMS = [199, 999, 4999, 9999];

export default function AssocTests({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { proc, ds, st, levels, groups } = ctx;
  const [outcome, setOutcome] = useKept<'group' | 'numeric'>('association outcome', 'group', (v) => ['group', 'numeric'].includes(v));
  const [numField, setNumField] = useKept('association field', '');
  // null = the covariates of the design formula, if it is on
  const [covs, setCovs] = useKept<string[] | null>('association covariates', null, (v) => v === null || (Array.isArray(v) && v.every((f) => ds.metaFields.includes(f))));
  // null = Bray–Curtis, Jaccard, Aitchison (UniFrac on request: slower)
  const [dists, setDists] = useKept<Distance[] | null>('association distances', null, (v) => v === null || Array.isArray(v));
  const [perms, setPerms] = useKept('association permutations', 999, (v) => PERMS.includes(v));
  const [scope, setScope] = useKept<'ab' | 'all'>('association scope', 'ab', (v) => ['ab', 'all'].includes(v));
  const [boxD, setBoxD] = useKept<Distance | ''>('view association distance', '');
  const val = (j: number, f: string) => ds.metadata[proc.samples[j]]?.[f];
  const numFields = useMemo(() => ds.metaFields.filter((f) => fieldType(proc.samples.map((s) => ds.metadata[s]?.[f] ?? '')) === 'numeric'), [ds, proc]);
  const nf = numFields.includes(numField) ? numField : numFields[0] ?? '';
  const hasAB = levels.includes(st.groupA) && levels.includes(st.groupB) && st.groupA !== st.groupB;
  const outField = outcome === 'group' ? st.groupField : nf;
  // usable covariates: not the outcome, at least two values, and not a per-sample identifier
  const covOpts = useMemo(() => ds.metaFields.filter((f) => {
    if (f === outField) return false;
    const v = proc.samples.map((s) => ds.metadata[s]?.[f]).filter((x) => !isMissing(x));
    const u = new Set(v).size;
    return u >= 2 && (kindOfValues(f, v as string[]) === 'number' || u < v.length);
  }), [ds, proc, outField]);
  const covSel = (covs ?? (ctx.design && st.design?.covariates) ?? []).filter((c) => covOpts.includes(c));
  const offered = (l: readonly Distance[]) => l.filter((d) => ctx.div.distances.includes(d));
  const dSel = offered(!dists || (dists.length && !offered(dists).length) ? DISTANCES : dists); // the usual ones when the tree of the chosen ones is gone

  // MiRKAT input: outcome, then drop samples with a missing covariate; covariates dummy-coded as in the design formula
  const mk = useMemo(() => {
    let idx: number[], y: number[];
    if (outcome === 'group') { idx = hasAB ? [...ctx.idxA, ...ctx.idxB] : []; y = idx.map((j) => (ctx.idxB.includes(j) ? 1 : 0)); }
    else { idx = nf ? proc.samples.map((_, j) => j).filter((j) => !isMissing(val(j, nf)) && isFinite(Number(val(j, nf)))) : []; y = idx.map((j) => Number(val(j, nf))); }
    const n0 = idx.length;
    if (!covSel.length || !idx.length) return { idx, y, X: null as number[][] | null, n0, dropped: 0, err: '' };
    try {
      const term = (f: string) => termOf(f, idx.map((j) => val(j, f) ?? ''));
      const d = buildDesign(idx.map((j) => proc.samples[j]), ds.metadata, { main: term(covSel[0]), covariates: covSel.slice(1).map(term), standardise: false });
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
  const realLv = levels.filter((l) => !isMissing(l) && (groups.get(l)?.length ?? 0) > 0);
  const naN = levels.filter((l) => isMissing(l)).reduce((s, l) => s + (groups.get(l)?.length ?? 0), 0);
  const aLv = scope === 'ab' && hasAB ? [st.groupA, st.groupB] : realLv;
  const aIdx = aLv.flatMap((l) => groups.get(l) ?? []);
  const aLab = aIdx.map((j) => ctx.sampleGroup(j));
  const anWhy = !dSel.length ? 'select at least one distance' : aLv.length < 2 ? `${st.groupField || 'the group field'} needs at least two groups with a value`
    : !aLv.some((l) => (groups.get(l)?.length ?? 0) >= 2) ? 'at least one group needs two or more samples' : '';
  const anOk = !anWhy;

  const auto = proc.samples.length <= 100 && perms <= 999 && !dSel.some((d) => PHYLO.has(d));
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
  // the default tests take a fraction of a second; UniFrac, many samples or many permutations wait for the button
  }, JSON.stringify(['assoc', idOf(ctx.div), idOf(ds), idOf(proc), dSel, perms, anOk, st.groupField, aIdx, aLab, mkOk, outcome, outField, st.groupA, st.groupB, mk.idx, mk.y, covSel]), { auto, cache: true });

  const an = task.data?.anosim ?? null, mr = task.data?.mirkat ?? null;
  const floor = 1 / (perms + 1);
  const pTxt = (p: number | undefined) => (p === undefined || isNaN(p) ? '–' : p <= floor + 1e-12 ? `≤ ${fmtP(floor)}` : fmtP(p));
  const outLabel = outcome === 'group' ? `${st.groupB} vs ${st.groupA}` : nf;
  const anLabel = aLv.length === 2 ? `${aLv[1]} vs ${aLv[0]}` : `${aLv.length} groups of ${st.groupField}`;
  const rows = dSel.map((d, k) => ({ d, a: an?.[k], m: mr?.kernels[k] }));
  const tested = [...(an ?? []), ...(mr?.kernels ?? [])], nothing = tested.length > 0 && tested.every((t) => Number.isNaN(t.p));
  const num = (v: number | undefined, digits: number) => (v === undefined || Number.isNaN(v) ? '–' : v.toFixed(digits));

  // −log10 p chart
  const W = narrow ? PHONE_W : 660, rh = 32, ml = narrow ? 118 : 180, mr_ = 24, H = 14 + (rows.length + (mr && mr.kernels.length > 1 ? 1 : 0)) * rh + 36;
  const maxL = Math.max(1.5, -Math.log10(floor) + 0.1);
  const x = lin(0, maxL, ml, W - mr_);
  const lp = (p: number | undefined) => (p === undefined || !isFinite(p) ? null : -Math.log10(Math.max(p, 1e-300)));
  // ANOSIM rank box plot for one distance: Tukey boxes (boxplot.stats) as plot.anosim, without notches or outlier points
  const bk = Math.max(0, dSel.indexOf(boxD as Distance));
  const box = an?.[bk];
  const BW = narrow ? PHONE_W : 440, BH = 270, bm = { l: 46, r: 10, t: 12, b: 44 };
  const M = (aIdx.length * (aIdx.length - 1)) / 2;
  const by = lin(0, Math.max(1, M), BH - bm.b, bm.t);
  const bw = box ? (BW - bm.l - bm.r) / box.classes.length : 0;

  const csv = () => download('association_tests.tsv', toTsv(
    ['distance', 'anosim_comparison', 'anosim_R', 'anosim_p', 'mirkat_outcome', 'mirkat_covariates', 'mirkat_n', 'mirkat_Q', 'mirkat_kernel_R2', 'mirkat_p', 'mirkat_omnibus_p', 'permutations'],
    rows.map((r) => [r.d, an ? anLabel : '', r.a?.R ?? '', r.a?.p ?? '', mr ? outLabel : '', mr ? covSel.join('+') : '', mr?.n ?? '', r.m?.Q ?? '', r.m?.R2 ?? '', r.m?.p ?? '', mr && mr.kernels.length > 1 ? mr.omnibusP : '', perms])));

  return (
    <div className="card" data-closed>
      <Figure title="Community association tests" name="association_tests"
        subtitle={<>Is the overall composition associated with an outcome? <Hint><b>ANOSIM</b> asks whether distances between groups rank higher than distances within groups (R near 0: no separation, near 1: complete separation). <b>MiRKAT</b> tests the outcome on each distance, adjusted for covariates, and its <b>omnibus</b> p combines the distances.</Hint></>}
        tools={<>
          <Seg value={outcome} options={[{ value: 'group', label: hasAB ? `${trunc(st.groupB, 10)} vs ${trunc(st.groupA, 10)}` : 'Groups' }, { value: 'numeric', label: 'Numeric field' }]} onChange={setOutcome} />
          {outcome === 'numeric' && (numFields.length ? <select value={nf} onChange={(e) => setNumField(e.target.value)} aria-label="Numeric outcome">{numFields.map((f) => <option key={f} value={f}>{f}</option>)}</select> : <span className="small muted">The metadata have no numeric field.</span>)}
          {realLv.length > 2 && hasAB && <Seg value={scope} options={[{ value: 'ab', label: 'ANOSIM: 2 groups' }, { value: 'all', label: 'ANOSIM: all groups' }]} onChange={setScope} />}
          <select value={perms} onChange={(e) => setPerms(+e.target.value)} aria-label="Permutations">{PERMS.map((v) => <option key={v} value={v}>{v} permutations</option>)}</select>
        </>}
        onCsv={an || mr ? csv : undefined}>
        <div className="fields">
          <div className="field wide">
            <span className="lbl" id="assoc-distances">Distances</span>
            <div className="taglist" role="group" aria-labelledby="assoc-distances">
              {ctx.div.distances.map((d) => <button key={d} type="button" className={'chip' + (dSel.includes(d) ? ' on' : '')} aria-pressed={dSel.includes(d)} onClick={() => setDists(dSel.includes(d) ? dSel.filter((x) => x !== d) : ctx.div.distances.filter((x) => x === d || dSel.includes(x)))}>{d}</button>)}
            </div>
          </div>
          <div className="field wide">
            <span className="lbl" id="assoc-covariates">MiRKAT covariates</span>
            <div className="taglist" role="group" aria-labelledby="assoc-covariates">
              {covOpts.length === 0 ? <span className="small muted">The metadata have no field that can be used.</span> : covOpts.map((f) => <button key={f} type="button" className={'chip' + (covSel.includes(f) ? ' on' : '')} aria-pressed={covSel.includes(f)} onClick={() => setCovs(covSel.includes(f) ? covSel.filter((c) => c !== f) : [...covSel, f])}>{trunc(f, 22)}</button>)}
            </div>
          </div>
        </div>
        {(!auto || (!an && !mr && !task.busy)) && <div className="row"><RunButton className="btn primary" task={task} disabled={!anOk && !mkOk}>{an || mr ? 'Run again' : 'Run tests'}</RunButton></div>}
        {task.busy && <TaskProgress label={`Distances and permutation tests on ${dSel.length} distance${dSel.length === 1 ? '' : 's'}`} progress={task.progress} />}
        {task.error && <div className="note">{task.error}</div>}
        {task.data?.anosimError && <div className="note">ANOSIM: {task.data.anosimError}</div>}
        {task.data?.mirkatError && <div className="note">MiRKAT: {task.data.mirkatError}</div>}
        {mk.err ? <div className="note">MiRKAT covariates: {mk.err}</div> : !mkOk && <p className="small muted">MiRKAT cannot run: {mkWhy}.</p>}
        {!anOk && <p className="small muted">ANOSIM cannot run: {anWhy}.</p>}
        {nothing ? <Empty text="This cannot be computed: the samples all have the same profile." /> : (an || mr) && (
          <>
            <div className="split">
              <div>
              <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Permutation p-values of ANOSIM and MiRKAT per distance">
                {niceTicks(0, maxL, 5).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={10} y2={H - 30} /><text x={x(t)} y={H - 16} textAnchor="middle">{t}</text></g>)}
                <line x1={x(-Math.log10(0.05))} x2={x(-Math.log10(0.05))} y1={10} y2={H - 30} stroke="var(--coral)" strokeDasharray="4 3" />
                {[...rows.map((r) => ({ label: r.d, a: r.a?.p, m: r.m?.p })), ...(mr && mr.kernels.length > 1 ? [{ label: 'Omnibus (MiRKAT)', a: undefined, m: mr.omnibusP }] : [])].map((r, i) => {
                  const yy = 14 + i * rh + rh / 2, la = lp(r.a), lm = lp(r.m), ym = la === null ? yy : yy + 5; // side by side when both are drawn
                  return (
                    <g key={r.label} onMouseMove={(e) => showTip(e, `<b>${esc(r.label)}</b>${r.a !== undefined ? `<br>ANOSIM p ${pTxt(r.a)}` : ''}${r.m !== undefined ? `<br>MiRKAT p ${pTxt(r.m)}` : ''}`)} onMouseLeave={hideTip}>
                      <text x={ml - 8} y={yy + 4} textAnchor="end" fontSize={12} fontWeight={r.label.startsWith('Omnibus') ? 700 : 400}>{narrow ? phoneName(r.label) : trunc(r.label, 24)}</text>
                      <line x1={ml} x2={W - mr_} y1={yy} y2={yy} stroke="var(--line)" />
                      {la !== null && <circle cx={x(la)} cy={yy - 5} r={5} fill="var(--amber)" />}
                      {lm !== null && <path d={`M${x(lm)},${ym - 6}L${x(lm) + 6},${ym}L${x(lm)},${ym + 6}L${x(lm) - 6},${ym}Z`} fill="var(--teal)" />}
                    </g>
                  );
                })}
                <text x={(ml + W - mr_) / 2} y={H - 2} textAnchor="middle" fontSize={12}>−log10 {narrow ? '' : 'permutation '}p (dashed: p = 0.05)</text>
              </svg>
              <div className="legend"><span><i style={{ background: 'var(--amber)' }} />ANOSIM</span><span><i style={{ background: 'var(--teal)' }} />MiRKAT</span></div>
              </div>
              {box && (
                <div>
                  {dSel.length > 1 && <div className="figure-tools"><select value={dSel[bk]} onChange={(e) => setBoxD(e.target.value as Distance)} aria-label="Distance for the rank plot">{dSel.map((d) => <option key={d} value={d}>{d} ranks</option>)}</select></div>}
                  <svg viewBox={`0 0 ${BW} ${BH}`} role="img" aria-label={`ANOSIM distance ranks between and within groups (${dSel[bk]})`} className={narrow ? 'fit-plot' : undefined} width={BW} style={{ minWidth: 0 }}>
                    {niceTicks(0, M, 4).map((t) => <g key={t} className="axis"><line className="gridline" x1={bm.l} x2={BW - bm.r} y1={by(t)} y2={by(t)} /><text x={bm.l - 4} y={by(t) + 3} textAnchor="end">{t}</text></g>)}
                    {box.classes.map((c, i) => {
                      const cx = bm.l + bw * (i + 0.5), w = Math.min(36, bw * 0.55), col = i === 0 ? 'var(--muted)' : ctx.groupColor(c.cls);
                      if (!c.n) return <text key={c.cls} x={cx} y={BH - bm.b + 16} textAnchor="middle" fontSize={12}>{trunc(c.cls, Math.max(6, Math.floor(bw / 7.5)))}</text>;
                      return (
                        <g key={c.cls} onMouseMove={(e) => showTip(e, `<b>${esc(c.cls)}</b> (${c.n} pairs)<br>median rank ${c.q[2].toFixed(0)} of ${M}${c.out ? `<br>${c.out} pairs beyond the whiskers (1.5 IQR), not drawn` : ''}`)} onMouseLeave={hideTip}>
                          <line x1={cx} x2={cx} y1={by(c.q[0])} y2={by(c.q[4])} stroke={col} />
                          <rect x={cx - w / 2} y={by(c.q[3])} width={w} height={Math.max(1, by(c.q[1]) - by(c.q[3]))} fill={col} fillOpacity={0.25} stroke={col} />
                          <line x1={cx - w / 2} x2={cx + w / 2} y1={by(c.q[2])} y2={by(c.q[2])} stroke={col} strokeWidth={2} />
                          <text x={cx} y={BH - bm.b + 16} textAnchor="middle" fontSize={12}>{trunc(c.cls, Math.max(6, Math.floor(bw / 7.5)))}</text>
                        </g>
                      );
                    })}
                    <text x={12} y={(BH - bm.b + bm.t) / 2} transform={`rotate(-90 12 ${(BH - bm.b + bm.t) / 2})`} textAnchor="middle" fontSize={12}>rank of distance</text>
                    <text x={(bm.l + BW - bm.r) / 2} y={BH - 6} textAnchor="middle" fontSize={12}>ANOSIM R = {num(box.R, 3)}</text>
                  </svg>
                </div>
              )}
            </div>
            <div className="scroll" style={{ marginTop: 16 }}><table className="data">
              <thead><tr><th>Distance</th><th>ANOSIM R</th><th>ANOSIM p</th><th title="Kernel R²: squared correlation between the kernel and the outcome similarity (no covariates)">MiRKAT kernel R²</th><th>MiRKAT p</th></tr></thead>
              <tbody>
                {rows.map((r) => <tr key={r.d}><td>{r.d}{r.m && r.m.negEigen > 0 ? <span className="muted" title={`${r.m.negEigen} negative ${r.m.negEigen === 1 ? 'eigenvalue' : 'eigenvalues'} (${(r.m.negShare * 100).toFixed(1)}% of the total) set to 0 to make a valid kernel`}> *</span> : null}</td>
                  <td>{num(r.a?.R, 3)}</td><td style={{ fontWeight: (r.a?.p ?? 1) < 0.05 ? 700 : 400 }}>{pTxt(r.a?.p)}</td>
                  <td>{num(r.m?.R2, 4)}</td><td style={{ fontWeight: (r.m?.p ?? 1) < 0.05 ? 700 : 400 }}>{pTxt(r.m?.p)}</td></tr>)}
                {mr && mr.kernels.length > 1 && <tr><td><b>Omnibus (all kernels)</b></td><td /><td /><td /><td style={{ fontWeight: mr.omnibusP < 0.05 ? 700 : 400 }}>{pTxt(mr.omnibusP)}</td></tr>}
              </tbody>
            </table></div>
            <p className="small muted">
              {an && <>ANOSIM: {anLabel} ({aIdx.length} samples{naN && !(scope === 'ab' && hasAB) ? `; ${naN} without a ${st.groupField} value left out` : ''}).{unadjusted(ctx)} </>}
              {mr && <>MiRKAT: {outcome === 'group' ? <>{outLabel} (logistic null model)</> : <>{nf} (linear null model)</>}, {covSel.length ? <>adjusted for {covSel.join(', ')}</> : 'no covariates'}; n = {mr.n}{mk.dropped ? `, ${mk.dropped} dropped for missing covariates` : ''}. </>}
              {perms} permutations, so the smallest possible p is {fmtP(floor)}.{mr?.kernels.some((k) => k.negEigen > 0) ? ' * non-Euclidean distance: negative eigenvalues were set to 0, as MiRKAT does.' : ''}
            </p>
            <p className="note info">A significant result can come from a difference in spread rather than in location: check the <button type="button" className="link-btn" onClick={() => ctx.goto('beta')}>dispersion test between samples</button>.</p>
            <About>
              <p>ANOSIM: Clarke 1993, as vegan::anosim. MiRKAT turns each distance into a kernel (Zhao et al. 2015); its omnibus p combines all distances without having to pick the best one afterwards. Both use permutation p-values. Test only the distances you planned to; the omnibus p already accounts for trying several, at a small cost in power.</p>
              <p>MiRKAT permutes the residuals of the covariate model: when the covariates are also related to community composition (the usual reason to adjust for them) this is approximate and tends to be conservative, and for a binary outcome the logistic residuals have unequal variances, so they are not strictly exchangeable. p-values are Monte-Carlo estimates from random permutations (vegan enumerates all permutations for very small n).</p>
            </About>
          </>
        )}
      </Figure>
    </div>
  );
}
