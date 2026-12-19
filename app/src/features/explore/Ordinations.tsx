// Paper-standard ordinations: robust Aitchison PCA biplot (gemelli RPCA) and distance-based RDA (vegan::dbrda)
// with metadata arrows. Both run in a worker.
import { useState } from 'react';
import type { Ctx } from '../../app/context';
import { encodeCovariates } from '../../lib/methods/batch';
import { download, toTsv } from '../../lib/io/export';
import type { Distance } from '../../lib/stats/diversity';
import { Figure, TaskProgress, esc, fmtP, hideTip, lin, showTip, trunc, AllNone } from '../../ui';
import { idOf, useTask } from '../../workers/useTask';
import { useMatrix } from '../../app/useMatrix';
import { MatrixStatus, DistancePick } from './diversityControls';

function Scatter({ ctx, pts, arrows, W = 560, H = 440, xl, yl }: { ctx: Ctx; pts: number[][]; arrows: { label: string; x: number; y: number; color: string }[]; W?: number; H?: number; xl: string; yl: string }) {
  const m = { l: 40, r: 16, t: 14, b: 36 };
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const ext = (v: number[]) => { const lo = Math.min(...v), hi = Math.max(...v), r = hi - lo || 1; return [lo - r * 0.08, hi + r * 0.08]; };
  const [x0, x1] = ext(xs), [y0, y1] = ext(ys);
  const x = lin(x0, x1, m.l, W - m.r), y = lin(y0, y1, H - m.b, m.t);
  // arrows are scaled to 80% of the plot's half-range
  const amax = Math.max(1e-9, ...arrows.map((a) => Math.hypot(a.x, a.y)));
  const sc = 0.8 * Math.min((x1 - x0) / 2, (y1 - y0) / 2) / amax;
  const cx = x(0), cy = y(0);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Ordination biplot" style={{ maxWidth: W }}>
      <defs><marker id="arr-ord" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="var(--ink)" /></marker></defs>
      <line className="gridline" x1={x(0)} x2={x(0)} y1={m.t} y2={H - m.b} /><line className="gridline" x1={m.l} x2={W - m.r} y1={y(0)} y2={y(0)} />
      <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={11.5}>{xl}</text>
      <text transform={`translate(12,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11.5}>{yl}</text>
      {pts.map((p, j) => <circle key={j} cx={x(p[0])} cy={y(p[1])} r={3.6} fill={ctx.groupColor(ctx.sampleGroup(j))} fillOpacity={0.8}
        onMouseMove={(e) => showTip(e, `<b>${esc(ctx.proc.samples[j])}</b><br>${esc(ctx.sampleGroup(j))}`)} onMouseLeave={hideTip} />)}
      {arrows.map((a) => {
        const ex = x(a.x * sc), ey = y(a.y * sc);
        return <g key={a.label}><line x1={cx} y1={cy} x2={ex} y2={ey} stroke={a.color} strokeWidth={1.6} markerEnd="url(#arr-ord)" />
          <text x={ex + (ex >= cx ? 4 : -4)} y={ey + (ey >= cy ? 12 : -4)} textAnchor={ex >= cx ? 'start' : 'end'} fontSize={10.5} style={{ fill: a.color, paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 3 }}>{trunc(a.label, 28)}</text></g>;
      })}
    </svg>
  );
}

export function RpcaCard({ ctx }: { ctx: Ctx }) {
  const { proc } = ctx;
  const task = useTask('rpca', () => (proc.samples.length > 3 && proc.taxa.length > 3 ? { counts: proc.isRelative ? proc.rel : proc.counts, k: 3 } : null), String(idOf(proc)));
  const r = task.data;
  const top = r ? r.features.map((f, i) => ({ i, f, m: Math.hypot(f[0], f[1]) })).sort((a, b) => b.m - a.m).slice(0, 8) : [];
  return (
    <div className="card">
      <Figure title="Robust Aitchison PCA (RPCA biplot)" name="rpca_biplot"
        subtitle={<>DEICODE / gemelli RPCA: robust CLR on the non-zero values (zeros are treated as missing, not imputed), OptSpace rank-3 completion, then PCA. Arrows: the 8 taxa with the largest loadings, i.e. the log-ratios that separate samples. Validated against gemelli (identical distances).{r && <> Axes explain {(r.explained[0] * 100).toFixed(1)}% and {(r.explained[1] * 100).toFixed(1)}% of the variation.</>}</>}
        onCsv={r ? () => download('rpca.tsv', toTsv(['sample', 'group', 'PC1', 'PC2', 'PC3'], proc.samples.map((s, j) => [s, ctx.sampleGroup(j), ...r.samples[j]]))) : undefined}>
        {!r ? (task.error ? <div className="note">{task.error}</div> : <TaskProgress label="Robust Aitchison PCA (OptSpace)" progress={task.progress} />) : (
          <Scatter ctx={ctx} pts={r.samples} xl={`PC1 (${(r.explained[0] * 100).toFixed(1)}%)`} yl={`PC2 (${(r.explained[1] * 100).toFixed(1)}%)`}
            arrows={top.map((t) => ({ label: proc.taxa[t.i], x: t.f[0], y: t.f[1], color: 'var(--ink)' }))} />
        )}
        <div className="legend">{ctx.levels.map((l) => <span key={l}><i style={{ background: ctx.groupColor(l) }} />{l}</span>)}</div>
      </Figure>
    </div>
  );
}

export function DbrdaCard({ ctx }: { ctx: Ctx }) {
  const { proc, ds } = ctx;
  const [dist, setDist] = useState<Distance>('Bray–Curtis');
  const matrix = useMatrix(ctx.div, dist);
  const candidates = ds.metaFields.filter((f) => { const v = new Set(proc.samples.map((s) => ds.metadata[s]?.[f] ?? '')); return v.size > 1 && v.size < proc.samples.length * 0.8; });
  const [fields, setFields] = useState<string[]>(() => [ctx.st.groupField, ...candidates.filter((f) => f !== ctx.st.groupField)].filter(Boolean).slice(0, 2));
  const prep = (() => {
    const keep = proc.samples.map((s, j) => j).filter((j) => fields.every((f) => (ds.metadata[proc.samples[j]]?.[f] ?? '') !== ''));
    try { return { keep, X: fields.length ? encodeCovariates(keep.map((j) => proc.samples[j]), ds.metadata, fields) : [], names: fields }; } catch (e) { return { keep, X: [], names: fields, error: (e as Error).message }; }
  })();
  const colNames = (() => { const out: string[] = []; for (const f of fields) { const v = prep.keep.map((j) => ds.metadata[proc.samples[j]][f]); if (v.every((x) => !isNaN(Number(x)))) out.push(f); else [...new Set(v)].sort().slice(1).forEach((l) => out.push(`${f}: ${l}`)); } return out; })();
  const task = useTask('dbrda', () => {
    if (!prep.X.length || prep.keep.length < 5) return null;
    const D = matrix.data;
    if (!D) return null;
    return { D: prep.keep.map((a) => prep.keep.map((b) => D[a][b])), X: prep.keep.map((_, k) => prep.X.map((c) => c[k])), perms: 999 };
  }, JSON.stringify([idOf(matrix.data), dist, fields, idOf(proc)]));
  if (!matrix.data) return <MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} />;
  const r = task.data;
  return (
    <div className="card">
      <Figure title="Distance-based RDA (constrained ordination)" name={`dbrda_${dist}`}
        subtitle={<>vegan::dbrda: the {dist} distances projected on the space of the chosen variables (validated against vegan). Arrows show the variables (numeric) or levels (categorical) in the constrained space.{r && <> Constrained: <b>{((r.constrained / r.total) * 100).toFixed(1)}%</b> of the total inertia; F = {r.F.toFixed(3)}, p = {fmtP(r.p)} ({r.perms} permutations).</>}</>}
        tools={<>
          <DistancePick ctx={ctx} value={dist} onChange={setDist} />
          <span className="small"><AllNone onAll={() => setFields(candidates.slice(0, 8))} onNone={() => setFields([])} />{' '}{candidates.slice(0, 8).map((f) => <label key={f} style={{ marginRight: 8 }}><input type="checkbox" checked={fields.includes(f)} onChange={(e) => setFields(e.target.checked ? [...fields, f] : fields.filter((x) => x !== f))} /> {f}</label>)}</span>
        </>}
        onCsv={r ? () => download(`dbrda_${dist}.tsv`, toTsv(['sample', 'group', 'dbRDA1', 'dbRDA2'], prep.keep.map((j, k) => [proc.samples[j], ctx.sampleGroup(j), r.sites[k][0] ?? 0, r.sites[k][1] ?? 0]))) : undefined}>
        {'error' in prep && prep.error ? <div className="note">{prep.error}</div> : !fields.length ? <p className="muted">Choose at least one variable.</p> : !r ? (task.error ? <div className="note">{task.error}</div> : <TaskProgress label="db-RDA and permutation test" progress={task.progress} onCancel={task.cancel} />) : (
          <Scatter ctx={{ ...ctx, sampleGroup: (k: number) => ctx.sampleGroup(prep.keep[k]), proc: { ...ctx.proc, samples: prep.keep.map((j) => proc.samples[j]) } }}
            pts={r.sites.map((s) => [s[0] ?? 0, s[1] ?? 0])}
            xl={`dbRDA1 (${((r.eigCon[0] / r.total) * 100).toFixed(1)}%)`} yl={r.eigCon.length > 1 ? `dbRDA2 (${((r.eigCon[1] / r.total) * 100).toFixed(1)}%)` : 'dbRDA2'}
            arrows={r.arrows.map((a, c) => ({ label: colNames[c] ?? `c${c}`, x: a[0] ?? 0, y: a[1] ?? 0, color: '#7C3AED' }))} />
        )}
      </Figure>
    </div>
  );
}
