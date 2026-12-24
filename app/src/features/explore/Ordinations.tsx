// Paper-standard ordinations: robust Aitchison PCA biplot (gemelli RPCA) and distance-based RDA (vegan::dbrda)
// with metadata arrows. Both run in a worker.
import { useState } from 'react';
import type { Ctx } from '../../app/context';
import { encodeCovariates } from '../../lib/methods/batch';
import { download, toTsv } from '../../lib/io/export';
import type { Distance } from '../../lib/stats/diversity';
import { About, AllNone, Empty, Figure, Pending, RowButton, TaskProgress, esc, hideTip, lin, placeLabels, showTip, trunc, PHONE_W, useFigureStyle, useNarrow } from '../../ui';
import { idOf, useTask } from '../../workers/useTask';
import { useMatrix } from '../../app/useMatrix';
import { GroupLegend, Mark } from './chart';
import { MatrixStatus, DistancePick } from './diversityControls';
import { isMissing } from '../../lib/core/missing';
import { levelName, pText } from './names';

interface Arrow { label: string; x: number; y: number; color: string }

function Scatter({ ctx, name, pts, arrows, xl, yl }: { ctx: Ctx; name: string; pts: number[][]; arrows: Arrow[]; xl: string; yl: string }) {
  const narrow = useNarrow(), { points } = useFigureStyle(name).style;
  const W = narrow ? PHONE_W : 660, H = narrow ? 320 : 460, m = { l: 40, r: 16, t: 14, b: 36 };
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const ext = (v: number[]) => { const lo = Math.min(...v), hi = Math.max(...v), r = hi - lo || 1; return [lo - r * 0.08, hi + r * 0.08]; };
  const [x0, x1] = ext(xs), [y0, y1] = ext(ys);
  const x = lin(x0, x1, m.l, W - m.r), y = lin(y0, y1, H - m.b, m.t);
  // arrows are scaled to 80% of the plot's half-range
  const amax = Math.max(1e-9, ...arrows.map((a) => Math.hypot(a.x, a.y)));
  const sc = 0.8 * Math.min((x1 - x0) / 2, (y1 - y0) / 2) / amax;
  const cx = x(0), cy = y(0);
  const tips = arrows.map((a) => ({ ...a, ex: x(a.x * sc), ey: y(a.y * sc) }));
  // the names of the arrows overlap neither each other nor an arrow, and do not leave the plot
  const shafts = tips.flatMap((a) => Array.from({ length: 20 }, (_, k) => ({ x: cx + ((a.ex - cx) * k) / 21, y: cy + ((a.ey - cy) * k) / 21, r: 1 })));
  const names = placeLabels(tips.map((a) => ({ key: a.label, x: a.ex, y: a.ey, text: trunc(a.label, narrow ? 18 : 28), fontSize: 12, side: a.ex >= cx ? 'right' : 'left' })), { x0: m.l, x1: W, y0: m.t, y1: H - m.b }, shafts);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Ordination biplot">
      <defs><marker id="arr-ord" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="var(--ink)" /></marker></defs>
      <line className="gridline" x1={cx} x2={cx} y1={m.t} y2={H - m.b} /><line className="gridline" x1={m.l} x2={W - m.r} y1={cy} y2={cy} />
      <text x={(m.l + W) / 2} y={H - 8} textAnchor="middle" fontSize={12}>{xl}</text>
      <text transform={`translate(14,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>{yl}</text>
      {pts.map((p, j) => <Mark key={j} ctx={ctx} group={ctx.sampleGroup(j)} x={x(p[0])} y={y(p[1])} r={5 * points} fillOpacity={0.8}
        onMouseMove={(e) => showTip(e, `<b>${esc(ctx.proc.samples[j])}</b><br>${esc(levelName(ctx.sampleGroup(j)))}`)} onMouseLeave={hideTip} />)}
      {tips.map((a) => <line key={a.label} x1={cx} y1={cy} x2={a.ex} y2={a.ey} stroke={a.color} strokeWidth={1.6} markerEnd="url(#arr-ord)" />)}
      {names.map((n) => <g key={n.key}>
        {n.moved && <line x1={n.px} y1={n.py} x2={n.anchor === 'start' ? n.x - 2 : n.x + 2} y2={n.y - 4} stroke="var(--line-strong)" />}
        <text x={n.x} y={n.y} textAnchor={n.anchor} fontSize={12} style={{ paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 3 }}>{n.text}</text>
      </g>)}
    </svg>
  );
}

const ARROWS = 8;

export function RpcaCard({ ctx }: { ctx: Ctx }) {
  const { proc } = ctx;
  const enough = proc.samples.length > 3 && proc.taxa.length > 3;
  const task = useTask('rpca', () => (enough ? { counts: proc.isRelative ? proc.rel : proc.counts, k: 3 } : null), String(idOf(proc)), { cache: true });
  const r = task.data;
  const top = r ? r.features.map((f, i) => ({ i, f, m: Math.hypot(f[0], f[1]) })).sort((a, b) => b.m - a.m).slice(0, ARROWS) : [];
  return (
    <div className="card">
      <Figure title="Robust Aitchison PCA (RPCA biplot)" name="rpca_biplot"
        subtitle={<>Samples close together have similar communities; the arrows are the {ARROWS} taxa that separate them most.{r && <> The two axes explain {(r.explained[0] * 100).toFixed(1)}% and {(r.explained[1] * 100).toFixed(1)}% of the variation.</>}</>}
        onCsv={r ? () => download('rpca.tsv', toTsv(['sample', 'group', 'PC1', 'PC2', 'PC3'], proc.samples.map((s, j) => [s, ctx.sampleGroup(j), ...r.samples[j]]))) : undefined}>
        {!enough ? <Empty text="This needs at least four samples and four taxa." /> : !r ? (task.error ? <div className="note">{task.error}</div> : <TaskProgress label="Robust Aitchison PCA (OptSpace)" progress={task.progress} />) : (
          <div className="split">
            <div>
              <Scatter ctx={ctx} name="rpca_biplot" pts={r.samples} xl={`PC1 (${(r.explained[0] * 100).toFixed(1)}%)`} yl={`PC2 (${(r.explained[1] * 100).toFixed(1)}%)`}
                arrows={top.map((t) => ({ label: proc.taxa[t.i], x: t.f[0], y: t.f[1], color: 'var(--ink)' }))} />
              <GroupLegend ctx={ctx} marks />
            </div>
            <table className="data">
              <thead><tr><th>Taxon</th><th>PC1 loading</th><th>PC2 loading</th></tr></thead>
              <tbody>{top.map((t) => { const name = proc.taxa[t.i]; return (
                <tr key={name} className={ctx.selected.has(name) ? 'sel' : ''}><td><RowButton pressed={ctx.selected.has(name)} title={name} onClick={() => ctx.toggle(name)}>{trunc(name, 40)}</RowButton></td><td>{t.f[0].toFixed(3)}</td><td>{t.f[1].toFixed(3)}</td></tr>); })}</tbody>
            </table>
          </div>
        )}
      </Figure>
      <About>
        <p>DEICODE / gemelli RPCA: robust CLR on the non-zero values (zeros are treated as missing, not imputed), OptSpace rank-3 completion, then PCA. The arrows are the taxa with the largest loadings, i.e. the log-ratios that separate samples. Validated against gemelli (identical distances).</p>
      </About>
    </div>
  );
}

export function DbrdaCard({ ctx }: { ctx: Ctx }) {
  const { proc, ds } = ctx;
  const [dist, setDist] = useState<Distance>('Bray–Curtis');
  const matrix = useMatrix(ctx.div, dist);
  const candidates = ds.metaFields.filter((f) => { const v = new Set(proc.samples.map((s) => ds.metadata[s]?.[f]).filter((x) => !isMissing(x))); return v.size > 1 && v.size < proc.samples.length * 0.8; });
  const [fields, setFields] = useState<string[]>(() => [ctx.st.groupField, ...candidates.filter((f) => f !== ctx.st.groupField)].filter(Boolean).slice(0, 2));
  const prep = (() => {
    const keep = proc.samples.map((s, j) => j).filter((j) => fields.every((f) => !isMissing(ds.metadata[proc.samples[j]]?.[f])));
    try { return { keep, X: fields.length ? encodeCovariates(keep.map((j) => proc.samples[j]), ds.metadata, fields) : [], names: fields }; } catch (e) { return { keep, X: [], names: fields, error: (e as Error).message }; }
  })();
  const colNames = (() => { const out: string[] = []; for (const f of fields) { const v = prep.keep.map((j) => ds.metadata[proc.samples[j]][f]); if (v.every((x) => !isNaN(Number(x)))) out.push(f); else [...new Set(v)].sort().slice(1).forEach((l) => out.push(`${f}: ${l}`)); } return out; })();
  const task = useTask('dbrda', () => {
    if (!prep.X.length || prep.keep.length < 5) return null;
    const D = matrix.data;
    if (!D) return null;
    return { D: prep.keep.map((a) => prep.keep.map((b) => D[a][b])), X: prep.keep.map((_, k) => prep.X.map((c) => c[k])), perms: 999 };
  }, JSON.stringify([idOf(matrix.data), dist, fields, idOf(proc)]), { cache: true });
  if (!matrix.data) return <div className="card"><MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} title="Distance-based RDA (constrained ordination)" /></div>;
  const problem = 'error' in prep && prep.error;
  const r = task.data, undefinedTest = !!r && (Number.isNaN(r.F) || Number.isNaN(r.p));
  return (
    <div className="card">
      <Figure title="Distance-based RDA (constrained ordination)" name={`dbrda_${dist}`}
        subtitle={<>How much of the differences between samples ({dist}) follow the variables you choose?{r && !undefinedTest && <> They explain <b>{((r.constrained / r.total) * 100).toFixed(1)}%</b> of the total inertia in {prep.keep.length} samples; F = {r.F.toFixed(3)}, {pText(r.p)} ({r.perms} permutations).</>}{prep.keep.length < proc.samples.length && ` ${proc.samples.length - prep.keep.length} samples without a value for these variables are left out.`}</>}
        tools={<DistancePick ctx={ctx} value={dist} onChange={setDist} />}
        onCsv={r ? () => download(`dbrda_${dist}.tsv`, toTsv(['sample', 'group', 'dbRDA1', 'dbRDA2'], prep.keep.map((j, k) => [proc.samples[j], ctx.sampleGroup(j), r.sites[k][0] ?? 0, r.sites[k][1] ?? 0]))) : undefined}>
        <div className="split">
          <div>
            {problem ? <div className="note">{problem}</div> : !fields.length ? <Empty text="Choose at least one variable." />
              : !r ? (prep.keep.length < 5 ? <Empty text="At least five samples need a value for every chosen variable." /> : <Pending task={task} label="db-RDA and permutation test" />)
              : undefinedTest ? <Empty text="This cannot be computed: the samples all have the same profile, or there are too few samples for these variables." /> : <>
                <Scatter ctx={{ ...ctx, sampleGroup: (k: number) => ctx.sampleGroup(prep.keep[k]), proc: { ...ctx.proc, samples: prep.keep.map((j) => proc.samples[j]) } }}
                  name={`dbrda_${dist}`} pts={r.sites.map((s) => [s[0] ?? 0, s[1] ?? 0])}
                  xl={`dbRDA1 (${((r.eigCon[0] / r.total) * 100).toFixed(1)}%)`} yl={r.eigCon.length > 1 ? `dbRDA2 (${((r.eigCon[1] / r.total) * 100).toFixed(1)}%)` : 'dbRDA2'}
                  arrows={r.arrows.map((a, c) => ({ label: colNames[c] ?? `c${c}`, x: a[0] ?? 0, y: a[1] ?? 0, color: 'var(--ink)' }))} />
                <GroupLegend ctx={ctx} marks />
              </>}
          </div>
          <div>
            <div role="group" aria-label="Variables">
              <b>Variables</b> <AllNone onAll={() => setFields(candidates.slice(0, 8))} onNone={() => setFields([])} />
              {candidates.slice(0, 8).map((f) => <label key={f} className="check-row"><input type="checkbox" checked={fields.includes(f)} onChange={(e) => setFields(e.target.checked ? [...fields, f] : fields.filter((x) => x !== f))} /> {f}</label>)}
            </div>
            <p className="small muted">A point is where the variables place a sample, so samples with the same values share one point.</p>
          </div>
        </div>
      </Figure>
      <About>
        <p>vegan::dbrda: the {dist} distances projected on the space of the chosen variables (validated against vegan). Arrows show the variables (numeric) or levels (categorical) in the constrained space.</p>
      </About>
    </div>
  );
}
