// LEfSe LDA effect sizes: the bar chart LEfSe users expect, next to the cladogram.
import { useState } from 'react';
import type { Ctx } from '../../app/context';
import { LDA_BLOCKS, LDA_MAX } from '../../lib/methods/lefse';
import { idOf, useTask } from '../../workers/useTask';
import { download, toTsv } from '../../lib/io/export';
import { RANKS } from '../../lib/core/types';
import { Figure, TaskProgress, esc, fmtP, fmtPct, hideTip, lin, showTip, trunc } from '../../ui';

export default function Lefse({ ctx }: { ctx: Ctx }) {
  const { proc, st, dsAll } = ctx;
  const [thr, setThr] = useState(2);
  const [alpha, setAlpha] = useState(0.05);
  const ok = ctx.idxA.length > 1 && ctx.idxB.length > 1;
  const task = useTask('lefse', () => (ok ? { paths: proc.lineage, rel: proc.rel, idxA: ctx.idxA, idxB: ctx.idxB, alpha } : null),
    JSON.stringify([idOf(proc), ctx.idxA, ctx.idxB, alpha]));
  const rows = task.data ?? [];
  const nSingle = rows.filter((r) => !r.joint).length;
  const shown = rows.filter((r) => r.lda >= thr).sort((a, b) => (a.higher === b.higher ? b.lda - a.lda : a.higher === 'A' ? -1 : 1));
  const rankName = (r: number) => (dsAll.rankNames ? dsAll.rankNames[r] : RANKS[r]) ?? '';
  const W = 640, rh = 17, ml = 260, H = shown.length * rh + 40;
  const mx = Math.max(thr + 0.5, ...shown.map((r) => r.lda));
  const x = lin(-mx, mx, ml, W - 16);
  const cA = ctx.groupColor(st.groupA), cB = ctx.groupColor(st.groupB);
  if (!ok) return <div className="card"><h2>LEfSe LDA scores</h2><p className="muted">Set two groups with at least two samples each.</p></div>;
  return (
    <div className="card">
      <Figure title="LEfSe LDA scores" name="lefse_lda"
        subtitle={<>Clades at every rank down to {proc.rank.toLowerCase()} that differ between <b style={{ color: cA }}>{st.groupA}</b> and <b style={{ color: cB }}>{st.groupB}</b> (Kruskal–Wallis p &lt; {alpha}, no multiple-testing correction, as in LEfSe) with LDA score (log10) ≥ {thr}: {task.data ? <>{shown.length} of {rows.length} significant clades</> : '…'}. Effect sizes: LDA on abundances scaled to 10<sup>6</sup>, 30 bootstraps (Segata et al. 2011){rows.length > LDA_MAX && <>; with more than {LDA_MAX} significant clades the discriminant is fitted in blocks of {LDA_MAX} clades ranked by p{nSingle > 0 && <>, and past {LDA_MAX * LDA_BLOCKS} clades the other {nSingle} are scored one clade at a time (mean group difference; marked † in the tooltip, LDA_fit in the TSV)</>}</>}. For FDR-controlled calls use the consensus on the Differential abundance page.</>}
        tools={<>
          <label className="small">LDA ≥ <select value={thr} onChange={(e) => setThr(+e.target.value)}>{[2, 2.5, 3, 3.5, 4].map((v) => <option key={v}>{v}</option>)}</select></label>
          <label className="small">KW α <select value={alpha} onChange={(e) => setAlpha(+e.target.value)}>{[0.01, 0.05, 0.1].map((v) => <option key={v}>{v}</option>)}</select></label>
        </>}
        onCsv={task.data ? () => download('lefse_lda.tsv', toTsv(['clade', 'rank', 'higher_in', 'LDA_log10', 'p_KW', `mean_${st.groupA}`, `mean_${st.groupB}`, 'LDA_fit'], rows.map((r) => [r.clade.replace(/\|/g, ';'), rankName(r.rank), r.higher === 'A' ? st.groupA : st.groupB, r.lda, r.p, r.meanA, r.meanB, r.joint ? 'joint' : 'single clade']))) : undefined}>
        {task.busy && <TaskProgress label="LEfSe (Kruskal–Wallis and 30 LDA bootstraps)" progress={task.progress} />}
        {task.error && <div className="note">{task.error}</div>}
        {!task.data ? null : shown.length === 0 ? <p className="muted">No clade passes these thresholds.</p> : (
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="LEfSe LDA scores per clade" style={{ maxWidth: W }}>
            {[-mx, -thr, 0, thr, mx].map((v, k) => <g key={k} className="axis"><line className="gridline" x1={x(v)} x2={x(v)} y1={6} y2={H - 28} /><text x={x(v)} y={H - 14} textAnchor="middle">{Math.abs(v).toFixed(1)}</text></g>)}
            {shown.map((r, k) => {
              const v = r.higher === 'B' ? r.lda : -r.lda, name = r.clade.split('|').pop() ?? r.clade;
              return (
                <g key={r.clade} onMouseMove={(e) => showTip(e, `<b>${esc(name)}</b> (${esc(rankName(r.rank))})<br>${esc(r.clade.split('|').join(' › '))}<br>LDA ${r.lda.toFixed(2)}${r.joint ? '' : ' † (single-clade fit)'} · KW p = ${fmtP(r.p)}<br>${esc(st.groupA)} ${fmtPct(r.meanA)} · ${esc(st.groupB)} ${fmtPct(r.meanB)}`)} onMouseLeave={hideTip}>
                  <text x={ml - 6} y={8 + k * rh + rh * 0.6} textAnchor="end" fontSize={10.5}>{trunc(name, 30)} <tspan fill="var(--muted)" fontSize={9}>{rankName(r.rank).slice(0, 1).toLowerCase()}</tspan></text>
                  <rect x={Math.min(x(0), x(v))} y={8 + k * rh} width={Math.abs(x(v) - x(0))} height={rh - 4} rx={2} fill={r.higher === 'B' ? cB : cA} />
                </g>
              );
            })}
            <text x={(ml + W) / 2} y={H - 1} textAnchor="middle" fontSize={11}>LDA score (log10)</text>
          </svg>
        )}
      </Figure>
    </div>
  );
}
