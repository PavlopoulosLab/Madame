// LEfSe LDA effect sizes: the bar chart LEfSe users expect, next to the cladogram.
import { oneOf, useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { LDA_BLOCKS, LDA_MAX, drawSize } from '../../lib/methods/lefse';
import { idOf, useTask } from '../../workers/useTask';
import { download, toTsv } from '../../lib/io/export';
import { hitName } from '../../lib/methods/da';
import NoGroups from '../compare/NoGroups';
import { depthNames } from './names';
import { PAGE_W, widest } from './chart';
import { unadjusted } from './diversityControls';
import { Hint, About, Empty, Figure, TaskProgress, esc, fmtP, fmtPct, hideTip, lin, niceTicks, showTip, trunc, PHONE_W, phoneName, useNarrow } from '../../ui';
import { groupText } from '../../ui/groupText';

export default function Lefse({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { proc, st } = ctx;
  const [thr, setThr] = useKept('lefse threshold', 2, oneOf(2, 2.5, 3, 3.5, 4));
  const [alpha, setAlpha] = useKept('lefse alpha', 0.05, oneOf(0.01, 0.05, 0.1));
  const ok = ctx.idxA.length > 1 && ctx.idxB.length > 1;
  const task = useTask('lefse', () => (ok ? { paths: proc.lineage, rel: proc.rel, idxA: ctx.idxA, idxB: ctx.idxB, alpha } : null),
    JSON.stringify([idOf(proc), ctx.idxA, ctx.idxB, alpha]));
  const rows = task.data ?? [];
  const nSingle = rows.filter((r) => !r.joint).length, nDrawn = drawSize(ctx.idxA.length + ctx.idxB.length);
  const shown = rows.filter((r) => r.lda >= thr).sort((a, b) => (a.higher === b.higher ? b.lda - a.lda : a.higher === 'A' ? -1 : 1));
  const names = depthNames(ctx);
  const rankName = (r: number) => names[r] ?? '';
  // one panel per group, side by side, or one below the other on a phone
  const panels = (['A', 'B'] as const).map((side) => shown.filter((r) => r.higher === side)).filter((p) => p.length);
  const PW = narrow ? PHONE_W : panels.length > 1 ? 554 : 660, GAP = 32, W = panels.length > 1 && !narrow ? PAGE_W : PW, rh = 20, top = 30;
  const heights = panels.map((p) => p.length * rh + top + 44), H = narrow ? heights.reduce((a, b) => a + b, 0) : Math.max(top + 44, ...heights);
  const mx = Math.max(thr + 0.5, ...shown.map((r) => r.lda));
  const label = (clade: string) => { const name = clade.split('|').pop() ?? clade; return narrow ? phoneName(name) : trunc(name, 28); };
  const ml = narrow ? 118 : 12 + widest(shown.map((r) => `${label(r.clade)} ${rankName(r.rank)}`), 12);
  const x = lin(0, mx, ml, PW - 10);
  const cA = ctx.groupColor(st.groupA), cB = ctx.groupColor(st.groupB);
  if (!ok) return <div className="card"><h2>LEfSe LDA scores</h2><NoGroups ctx={ctx} /></div>;
  return (
    <div className="card">
      <Figure title="LEfSe LDA scores" name="lefse_lda"
        subtitle={<>{task.data ? <>{shown.length} of {rows.length} significant clades, at every rank down to {names[names.length - 1].toLowerCase()}, {shown.length === 1 ? 'has' : 'have'} an LDA score (log10) of at least {thr}. </> : <>Clades at every rank that differ between {st.groupA} and {st.groupB}. </>}LEfSe does not correct for multiple testing.{unadjusted(ctx)} <Hint>Clades pass Kruskal–Wallis p &lt; {alpha}. For FDR-controlled calls use the {ctx.methods.length === 1 ? `${hitName(ctx.methods)} results` : 'consensus'} on the Differential abundance page.</Hint></>}
        tools={<>
          <select value={thr} onChange={(e) => setThr(+e.target.value)} aria-label="Lowest LDA score">{[2, 2.5, 3, 3.5, 4].map((v) => <option key={v} value={v}>LDA score at least {v}</option>)}</select>
          <select value={alpha} onChange={(e) => setAlpha(+e.target.value)} aria-label="Kruskal–Wallis threshold">{[0.01, 0.05, 0.1].map((v) => <option key={v} value={v}>Kruskal–Wallis p &lt; {v}</option>)}</select>
        </>}
        onCsv={task.data ? () => download('lefse_lda.tsv', toTsv(['clade', 'rank', 'higher_in', 'LDA_log10', 'p_KW', `mean_${st.groupA}`, `mean_${st.groupB}`, 'LDA_fit'], rows.map((r) => [r.clade.replace(/\|/g, ';'), rankName(r.rank), r.higher === 'A' ? st.groupA : st.groupB, r.lda, r.p, r.meanA, r.meanB, r.joint ? 'joint' : 'single clade']))) : undefined}>
        {task.busy && <TaskProgress label="LEfSe (Kruskal–Wallis and 30 LDA bootstraps)" progress={task.progress} />}
        {task.error && <div className="note">{task.error}</div>}
        {!task.data ? null : shown.length === 0 ? <Empty text="No clade passes these thresholds." /> : (
          <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="LEfSe LDA scores per clade">
            {panels.map((rs, p) => {
              const isB = rs[0].higher === 'B', end = top + rs.length * rh, color = isB ? cB : cA;
              return (
                <g key={rs[0].higher} transform={narrow ? `translate(0,${p ? heights[0] : 0})` : `translate(${p * (PW + GAP)},0)`}>
                  <text x={narrow ? 4 : ml} y={14} fontSize={13} fontWeight={700} style={{ fill: groupText(color) }}>Higher in {trunc(isB ? st.groupB ?? '' : st.groupA ?? '', 24)} ({rs.length})</text>
                  {niceTicks(0, mx).map((v) => <g key={v} className="axis"><line className="gridline" x1={x(v)} x2={x(v)} y1={top - 6} y2={end} /><text x={x(v)} y={end + 16} textAnchor="middle">{v}</text></g>)}
                  {rs.map((r, k) => {
                    const yy = top + k * rh;
                    return (
                      <g key={r.clade} onMouseMove={(e) => showTip(e, `<b>${esc(r.clade.split('|').pop() ?? r.clade)}</b> (${esc(rankName(r.rank))})<br>${esc(r.clade.split('|').join(' › '))}<br>LDA ${r.lda.toFixed(2)}${r.joint ? '' : ' † (single-clade fit)'}, KW p = ${fmtP(r.p)}<br>${esc(st.groupA)} ${fmtPct(r.meanA)}, ${esc(st.groupB)} ${fmtPct(r.meanB)}`)} onMouseLeave={hideTip}>
                        <text x={ml - 8} y={yy + 12} textAnchor="end" fontSize={12}>{label(r.clade)}{narrow ? null : <> <tspan style={{ fill: 'var(--muted)' }} fontSize={11}>{rankName(r.rank).toLowerCase()}</tspan></>}</text>
                        <rect x={x(0)} y={yy} width={x(r.lda) - x(0)} height={rh - 4} rx={2} fill={color} />
                      </g>
                    );
                  })}
                  <text x={(ml + PW) / 2} y={end + 34} textAnchor="middle" fontSize={12}>LDA score (log10)</text>
                </g>
              );
            })}
          </svg>
        )}
      </Figure>
      <About>
        <p>LEfSe (Segata et al. 2011) tests every clade with Kruskal–Wallis, with no multiple-testing correction. The effect sizes are LDA scores on abundances scaled to 10<sup>6</sup>, averaged over 30 random draws of two thirds of the samples, as in the original program. MADAME compares two groups and has no subclasses.</p>
        <p>The draws are random but use a fixed seed, so a rerun gives the same scores. With other draws a score usually changes by less than 0.1.</p>
        {rows.length > LDA_MAX && nDrawn > LDA_MAX && <p>With more than {LDA_MAX} significant clades and more than {LDA_MAX} samples per draw, the discriminant is fitted in blocks of {LDA_MAX} clades ranked by p.</p>}
        {nSingle > 0 && <p>Past {LDA_MAX * LDA_BLOCKS} significant clades, the other {nSingle} are scored one at a time from the mean group difference (marked † in the tooltip, LDA_fit in the TSV).</p>}
      </About>
    </div>
  );
}
