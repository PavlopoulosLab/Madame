// PERMDISP (Anderson 2006; vegan::betadisper type = "centroid" + permutest): do the groups differ in spread
// (multivariate dispersion) on the chosen beta-diversity distance? Shown beside the PCoA and its PERMANOVA, because
// PERMANOVA reacts to differences in spread as well as in location.
import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import { download, toTsv } from '../../lib/io/export';
import type { Distance } from '../../lib/stats/diversity';
import { permutationsFor } from '../../lib/stats/permanova';
import { maxOf, quantile } from '../../lib/stats/stats';
import { leftText, pText, subMatrix, testable, testedGroups } from './names';
import { widest } from './chart';
import { unadjusted } from './diversityControls';
import { useRan } from './diversityRuns';
import { Hint, About, Empty, Figure, Pending, esc, fixed, fmtP, hideTip, lin, niceTicks, showTip, trunc, PHONE_W, useNarrow } from '../../ui';
import { idOf, useTask } from '../../workers/useTask';

export default function DispersionTest({ ctx, distance, D }: { ctx: Ctx; distance: Distance; D: number[][] }) {
  const narrow = useNarrow();
  const { proc, levels, st } = ctx, perms = permutationsFor(st, 'groups', proc.samples.length);
  // only samples with a value are tested: row i of the result is sample keep[i]
  const tested = useMemo(() => testedGroups(ctx), [proc, levels, ctx.groups]);
  const { keep, labels, levels: grp } = tested, n = keep.length;
  const task = useTask('permdisp', () => (testable(tested) ? { D: subMatrix(D, keep), labels, groups: grp, perms } : null),
    JSON.stringify([idOf(D), keep, labels, grp, perms]), { auto: n <= 2000, cache: true });
  const r = task.data;
  useRan(ctx, 'permdisp', Number.isFinite(r?.pPerm));

  const title = 'Dispersion test (PERMDISP)';
  if (!testable(tested)) return <div><h2>{title}</h2><Empty text="This test needs at least two groups, one of them with two or more samples."><button className="btn" onClick={() => ctx.openSettings('compare')}>Change the groups</button></Empty></div>;
  if (!r) return (
    <div>
      <h2>{title}</h2>
      <p className="lede">Do the groups differ in spread? PERMANOVA reacts to spread as well as to location.</p>
      <Pending task={task} label={`Dispersion test (PERMDISP, ${perms} permutations)`} />
    </div>
  );
  if (Number.isNaN(r.F) || Number.isNaN(r.pPerm)) return <div><h2>{title}</h2><p className="lede">This test cannot be computed: the samples do not differ in their distance to the group centroid.{leftText(tested, st.groupField)}</p></div>;

  const alpha = st.alpha ?? 0.05;
  const sig = r.pPerm < alpha;
  const order = r.groups.map((_, k) => k).sort((a, b) => r.groupMean[b] - r.groupMean[a]);
  const hi = order[0], lo = order[order.length - 1];
  const nNeg = r.eig.filter((v) => v < 0).length;
  // strip chart: one row per group, every sample's distance to its group centroid, box = quartiles, bar = mean
  const cut = narrow ? 14 : 18;
  const rowH = 46, ml = 14 + widest(r.groups.map((l) => trunc(l, cut)), 12.5), mr = 14, mt = 10, mb = 44, W = narrow ? PHONE_W : 440, H = mt + r.groups.length * rowH + mb;
  const xmax = maxOf(r.distances, 0) || 1;
  const x = lin(0, xmax * 1.05, ml, W - mr);
  const byG = r.groups.map((_, k) => r.distances.filter((_, i) => r.g[i] === k));

  const many = r.pairwise.length > 6; // the tables of many groups go below both columns
  const tables = <>
    <table className="data">
      <thead><tr><th>Group</th><th>n</th><th>Mean distance</th><th>Median</th></tr></thead>
      <tbody>{r.groups.map((l, k) => <tr key={l}><td><span style={{ color: ctx.groupColor(l) }}>●</span> {l}</td><td>{r.n[k]}</td><td>{r.groupMean[k].toFixed(4)}</td><td>{r.groupMedian[k].toFixed(4)}</td></tr>)}</tbody>
    </table>
    {r.pairwise.length > 1 && <div className={many ? 'scroll' : undefined} style={many ? { maxHeight: 340 } : undefined}>
      <table className="data">
        <thead><tr><th>Pair</th><th>t</th><th>p (t-test)</th><th>p (permutation)</th></tr></thead>
        <tbody>{r.pairwise.map((p) => <tr key={p.a + '|' + p.b}><td>{trunc(p.a, 16)} vs {trunc(p.b, 16)}</td><td>{fixed(p.t, 2)}</td><td>{fmtP(p.pParam)}</td><td>{p.pPerm.toFixed(4)}</td></tr>)}</tbody>
      </table>
    </div>}
  </>;

  return (<>
    <Figure title={title} name={`permdisp_${distance}`}
      subtitle={<>{sig ? <>The groups differ in spread: <b>{r.groups[hi]}</b> is the most variable (mean {r.groupMean[hi].toFixed(3)} vs {r.groupMean[lo].toFixed(3)} for {r.groups[lo]}). A significant PERMANOVA may then reflect this difference in spread rather than (only) a shift in composition. <Hint>It is most misleading when the smaller group is the more dispersed one.</Hint></>
        : <>No evidence that the groups differ in spread, so a significant PERMANOVA can be read as a difference in location. <Hint>Not significant is not proof of equal spread, especially with few samples.</Hint></>}{' '}
        {grp.length > 2 && `Across all ${grp.length} groups: `}F = {r.F.toPrecision(4)} ({r.df1}, {r.df2}), <b>p = {r.pPerm.toFixed(4)}</b> ({r.perms} permutations).{unadjusted(ctx)}{leftText(tested, st.groupField)}</>}
      onCsv={() => download(`permdisp_${distance}.tsv`, toTsv(['sample', 'group', 'distance_to_centroid'], keep.map((j, i) => [proc.samples[j], labels[i], r.distances[i]])))}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Distance to group centroid per ${st.groupField || 'group'}`} className={narrow ? 'fit-plot' : undefined} width={W} style={{ minWidth: 0 }}>
        {niceTicks(0, xmax * 1.05, 4).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={mt} y2={H - mb} /><text x={x(t)} y={H - mb + 16} textAnchor="middle">{t}</text></g>)}
        <text x={(ml + W - mr) / 2} y={H - 6} textAnchor="middle" fontSize={12}>distance to group centroid</text>
        {r.groups.map((l, k) => {
          const v = byG[k], cy = mt + k * rowH + rowH / 2, col = ctx.groupColor(l);
          return (
            <g key={l}>
              <text x={ml - 8} y={cy + 4} textAnchor="end" fontSize={12.5} fontWeight={700}>{trunc(l, cut)}</text>
              {v.length > 1 && <rect x={x(quantile(v, 0.25))} y={cy - 9} width={Math.max(1, x(quantile(v, 0.75)) - x(quantile(v, 0.25)))} height={18} fill={col} fillOpacity={0.12} stroke={col} strokeOpacity={0.5} />}
              {r.distances.map((d, i) => (r.g[i] !== k ? null : (
                <circle key={i} cx={x(d)} cy={cy + (((i * 0.618034) % 1) - 0.5) * 14} r={3.5} fill={col} fillOpacity={0.75}
                  onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[keep[i]])}</b><br>${esc(l)}: ${d.toFixed(4)} from the centroid`)} onMouseLeave={hideTip} />)))}
              <line x1={x(r.groupMean[k])} x2={x(r.groupMean[k])} y1={cy - 13} y2={cy + 13} stroke="var(--ink)" strokeWidth={2.5} />
            </g>
          );
        })}
      </svg>
      {!many && tables}
      <p className="small muted">Bar = group mean, box = quartiles.{r.pairwise.length > 1 ? ' Pairwise p-values are not adjusted for multiple comparisons.' : ''}</p>
      <About>
        <p>PERMANOVA is sensitive to differences in spread as well as location; compare dispersions before reading a significant result as a shift in composition.</p>
        <p>Each sample's distance to its group centroid is measured in the full PCoA space of the {distance} distance (vegan betadisper, centroid). The groups are compared with an ANOVA F and {r.perms} permutations of its residuals; parametric {pText(r.pParam)}. Two groups with at most two samples each are not compared: both samples of a group lie equally far from their centre.</p>
        {(nNeg > 0 || r.zeroed > 0 || r.eig.length === 0) && <p>{nNeg > 0 ? `${distance} is not Euclidean: ${nNeg} negative PCoA eigenvalues (${(r.negInertia * 100).toFixed(1)}% of the inertia) are included, as vegan does, so distances live in a pseudo-Euclidean space.` : ''}{r.zeroed > 0 ? ` ${r.zeroed} sample(s) had a negative squared distance, set to 0.` : ''}{r.eig.length === 0 ? ' Large dataset: distances to centroids computed directly from the distance matrix (the same values as the PCoA route).' : ''}</p>}
        {distance === 'Aitchison' && <p>Aitchison is the Euclidean distance on CLR values (compositionally valid).</p>}
      </About>
    </Figure>
    {many && <div className="grid2" style={{ gridColumn: '1 / -1', alignItems: 'start' }}>{tables}</div>}
  </>);
}
