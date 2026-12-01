// PERMDISP (Anderson 2006; vegan::betadisper type = "centroid" + permutest): do the groups differ in spread
// (multivariate dispersion) on the chosen beta-diversity distance? Shown under the PCoA, next to PERMANOVA, because
// PERMANOVA reacts to differences in spread as well as in location.
import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import { download, toTsv } from '../../lib/io/export';
import type { Distance } from '../../lib/stats/diversity';
import { maxOf } from '../../lib/stats/stats';
import { Figure, TaskProgress, esc, fmtP, hideTip, lin, niceTicks, showTip, trunc } from '../../ui';
import { idOf, useTask } from '../../workers/useTask';

const PERMS = 999;

export default function DispersionTest({ ctx, distance }: { ctx: Ctx; distance: Distance }) {
  const { proc, levels, st } = ctx;
  const D = useMemo(() => ctx.div.dist(distance), [ctx.div, distance]);
  const labels = useMemo(() => proc.samples.map((_, j) => ctx.sampleGroup(j)), [proc, ctx.groups]);
  const grp = useMemo(() => levels.filter((l) => (ctx.groups.get(l)?.length ?? 0) > 0), [levels, ctx.groups]);
  const n = labels.length;
  const task = useTask('permdisp', () => (grp.length > 1 && n > grp.length ? { D, labels, groups: grp, perms: PERMS } : null),
    JSON.stringify([idOf(D), labels, grp, PERMS]), { auto: n <= 2000 });
  const r = task.data;

  if (grp.length < 2) return <p className="small muted">Dispersion test (PERMDISP): choose a grouping with at least two groups.</p>;
  if (!r) return (
    <div>
      {task.busy ? <TaskProgress label={`Dispersion test (PERMDISP, ${PERMS} permutations)`} progress={task.progress} onCancel={task.cancel} />
        : <p className="small">Dispersion test (PERMDISP): <button className="btn small primary" onClick={task.run}>Test whether the groups differ in spread</button></p>}
      {task.error && <div className="note">{task.error}</div>}
    </div>
  );

  const alpha = st.alpha ?? 0.05;
  const sig = r.pPerm < alpha;
  const order = r.groups.map((_, k) => k).sort((a, b) => r.groupMean[b] - r.groupMean[a]);
  const hi = order[0], lo = order[order.length - 1];
  const nNeg = r.eig.filter((v) => v < 0).length;
  // strip chart: one row per group, every sample's distance to its group centroid, box = quartiles, bar = mean
  const rowH = 34, ml = 130, mr = 20, mt = 10, mb = 38, W = 620, H = mt + r.groups.length * rowH + mb;
  const xmax = maxOf(r.distances, 0) || 1;
  const x = lin(0, xmax * 1.05, ml, W - mr);
  const q = (v: number[], p: number) => { const s = (v.length - 1) * p, a = Math.floor(s), b = Math.ceil(s); return v[a] + (v[b] - v[a]) * (s - a); };
  const byG = r.groups.map((_, k) => r.distances.filter((_, i) => r.g[i] === k).sort((a, b) => a - b));

  return (
    <Figure title="Dispersion test (PERMDISP)" name={`permdisp_${distance}`}
      subtitle={<>Distance of each sample to its group centroid in the full PCoA space of the {distance} distance (vegan betadisper, centroid), compared across <b>{st.groupField}</b> groups with an ANOVA F and {r.perms} permutations of its residuals: F = {r.F.toFixed(2)} ({r.df1}, {r.df2}), permutation p = <b>{fmtP(r.pPerm)}</b> (parametric p = {fmtP(r.pParam)}).{' '}
        {sig ? <>The groups differ in spread: <b>{r.groups[hi]}</b> is the most variable (mean {r.groupMean[hi].toFixed(3)} vs {r.groupMean[lo].toFixed(3)} for {r.groups[lo]}). A significant PERMANOVA may then reflect this difference in spread rather than (only) a shift in composition; it is most misleading when the smaller group is the more dispersed one.</>
          : <>No evidence that the groups differ in spread, so a significant PERMANOVA can be read as a difference in location (centroids). Not significant is not proof of equal spread, especially with few samples.</>}</>}
      onCsv={() => download(`permdisp_${distance}.tsv`, toTsv(['sample', 'group', 'distance_to_centroid'], proc.samples.map((s, j) => [s, labels[j], r.distances[j]])))}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Distance to group centroid per ${st.groupField || 'group'}`} style={{ maxWidth: W }}>
        {niceTicks(0, xmax * 1.05).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={mt} y2={H - mb} /><text x={x(t)} y={H - mb + 16} textAnchor="middle">{+t.toFixed(3)}</text></g>)}
        <text x={(ml + W - mr) / 2} y={H - 6} textAnchor="middle" fontSize={12}>distance to group centroid ({distance})</text>
        {r.groups.map((l, k) => {
          const v = byG[k], cy = mt + k * rowH + rowH / 2, col = ctx.groupColor(l);
          return (
            <g key={l}>
              <text x={ml - 8} y={cy + 4} textAnchor="end" fontSize={11.5} style={{ fill: col }} fontWeight={700}>{trunc(l, 18)}</text>
              {v.length > 1 && <rect x={x(q(v, 0.25))} y={cy - 9} width={Math.max(1, x(q(v, 0.75)) - x(q(v, 0.25)))} height={18} fill={col} fillOpacity={0.12} stroke={col} strokeOpacity={0.5} />}
              {r.distances.map((d, i) => (r.g[i] !== k ? null : (
                <circle key={i} cx={x(d)} cy={cy + (((i * 0.618034) % 1) - 0.5) * 14} r={3.5} fill={col} fillOpacity={0.75}
                  onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[i])}</b><br>${esc(l)}: ${d.toFixed(4)} from the centroid`)} onMouseLeave={hideTip} />)))}
              <line x1={x(r.groupMean[k])} x2={x(r.groupMean[k])} y1={cy - 13} y2={cy + 13} stroke="var(--ink)" strokeWidth={2.5} />
            </g>
          );
        })}
      </svg>
      <table className="data">
        <thead><tr><th>Group</th><th>n</th><th>mean dist. to centroid</th><th>median</th></tr></thead>
        <tbody>{r.groups.map((l, k) => <tr key={l}><td><span style={{ color: ctx.groupColor(l) }}>●</span> {l}</td><td>{r.n[k]}</td><td>{r.groupMean[k].toFixed(4)}</td><td>{r.groupMedian[k].toFixed(4)}</td></tr>)}</tbody>
      </table>
      {r.pairwise.length > 1 && (
        <table className="data" style={{ marginTop: 8 }}>
          <thead><tr><th>Pair</th><th>t</th><th>p (t-test)</th><th>p (permutation)</th></tr></thead>
          <tbody>{r.pairwise.map((p) => <tr key={p.a + '|' + p.b}><td>{trunc(p.a, 16)} vs {trunc(p.b, 16)}</td><td>{p.t.toFixed(2)}</td><td>{fmtP(p.pParam)}</td><td>{fmtP(p.pPerm)}</td></tr>)}</tbody>
        </table>
      )}
      <p className="small muted" style={{ marginBottom: 0 }}>Bar = group mean, box = quartiles.{r.pairwise.length > 1 ? ' Pairwise p-values are not adjusted for multiple comparisons.' : ''}{nNeg > 0 ? ` ${distance} is not Euclidean: ${nNeg} negative PCoA eigenvalues (${(r.negInertia * 100).toFixed(1)}% of the inertia) are included, as vegan does, so distances live in a pseudo-Euclidean space.` : ''}{r.zeroed > 0 ? ` ${r.zeroed} sample(s) had a negative squared distance, set to 0.` : ''}{r.eig.length === 0 ? ' Large dataset: distances to centroids computed directly from the distance matrix (the same values as the PCoA route).' : ''}</p>
    </Figure>
  );
}
