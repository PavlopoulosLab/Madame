// Where the methods agree and where they do not: every method next to every taxon. Their overlaps are in MethodOverlap.
import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import { hitDirection, voteText, type DARow, type MethodId } from '../../lib/methods/da';
import { maxOf } from '../../lib/stats/stats';
import { download, toTsv } from '../../lib/io/export';
import { Hint, Figure, diverging, esc, fixed, fmtP, hideTip, showTip, trunc, PHONE_W, phoneName, useNarrow } from '../../ui';
import { effectColumn, effectUnit, oddsNote } from './ResultsTable';

export function MethodsHeatmap({ ctx, da }: { ctx: Ctx; da: DARow[] }) {
  const narrow = useNarrow();
  const { st, selected } = ctx;
  const all = useMemo(() => {
    const hits = da.filter((r) => ctx.methods.some((m) => r.methods[m.id].q < st.alpha) || selected.has(r.taxon));
    const base = hits.length ? hits : [...da].sort((a, b) => a.rra - b.rra).slice(0, 20);
    return [...base].sort((a, b) => b.consensusEffect - a.consensusEffect);
  }, [da, st.alpha, selected, ctx.methods]);
  // at most 60 are drawn, chosen by evidence: the first 60 by effect would leave out every taxon that is lower
  const rows = useMemo(() => {
    const drawn = new Set([...all].sort((a, b) => Number(selected.has(b.taxon)) - Number(selected.has(a.taxon)) || a.rra - b.rra).slice(0, 60));
    return all.filter((r) => drawn.has(r));
  }, [all, selected]);
  const single = ctx.methods.length === 1; // one model: no consensus column
  const cols = [...ctx.methods.map((m) => ({ id: m.id as string, name: m.short, unit: effectUnit(m), q: 'q' })), ...(single ? [] : [{ id: 'consensus', name: 'Consensus', unit: 'median log2FC', q: 'RRA q' }])];
  // a log odds ratio can be many times larger than any fold change, so it does not set the scale
  const lim = maxOf(rows.flatMap((r) => ctx.methods.filter((m) => m.inEffect !== false).map((m) => Math.abs(r.methods[m.id].effect))), 1);
  const m = narrow ? { l: 118, t: 60, r: 42 } : { l: 220, t: 34, r: 140 };
  const cw = narrow ? (PHONE_W - m.l - m.r) / cols.length : 82, rh = 17;
  const W = m.l + cols.length * cw + m.r, H = m.t + rows.length * rh + 40;
  return (
    <Figure title="Every method, taxon by taxon" name="methods_heatmap"
      subtitle={<>Colour is the log2 fold change of each method; a dot marks FDR below {st.alpha}.{oddsNote(ctx.methods)} <Hint>{single ? 'Rows are ordered by effect.' : 'Rows are taxa found by any method; disagreement between methods is itself a result.'}</Hint>{all.length > rows.length && ` The ${rows.length} of ${all.length} taxa with the strongest evidence are drawn; the table has all.`}</>}
      onCsv={() => download('methods_x_taxa.tsv', toTsv(['taxon', ...ctx.methods.flatMap((mm) => [effectColumn(mm), `${mm.short}_q`]), 'median_log2FC', 'votes_up', 'votes_down', 'RRA_q', 'call'], all.map((r) => [r.taxon, ...ctx.methods.flatMap((mm) => [r.methods[mm.id].effect, r.methods[mm.id].q]), r.consensusEffect, r.votes.up, r.votes.down, r.rraQ, hitDirection(r, ctx.methods, st.alpha)])))}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Methods by taxa heatmap" className={narrow ? 'fit-plot' : W > 1000 ? 'fixed' : ''} style={W > 1000 ? undefined : { maxWidth: W * 1.1 }}>
        {cols.map((c, k) => <text key={c.id} {...(narrow ? { transform: `translate(${m.l + k * cw + cw / 2 + 2},${m.t - 6}) rotate(-55)` } : { x: m.l + k * cw + cw / 2, y: m.t - 10, textAnchor: 'middle' })} fontSize={11} fontWeight={c.id === 'consensus' ? 700 : 500}>{c.name}</text>)}
        {rows.map((r, i) => {
          const yy = m.t + i * rh;
          const isSel = selected.has(r.taxon), call = hitDirection(r, ctx.methods, st.alpha);
          return (
            <g key={r.taxon}>
              <text x={m.l - 6} y={yy + rh * 0.75} textAnchor="end" fontSize={11} fontWeight={isSel ? 700 : 400} style={{ cursor: 'pointer', fill: isSel ? 'var(--teal)' : undefined }} onClick={() => ctx.toggle(r.taxon)}
                {...(narrow && { onMouseMove: (e: React.MouseEvent) => showTip(e, `<b>${esc(r.taxon)}</b>`), onMouseLeave: hideTip })}>{narrow ? phoneName(r.taxon) : trunc(r.taxon, 34)}</text>
              {cols.map((c, k) => {
                const e = c.id === 'consensus' ? r.consensusEffect : r.methods[c.id as MethodId].effect;
                const q = c.id === 'consensus' ? r.rraQ : r.methods[c.id as MethodId].q;
                const sig = c.id === 'consensus' ? r.call !== 'ns' : q < st.alpha;
                return (
                  <g key={c.id} onMouseMove={(ev) => showTip(ev, `<b>${esc(r.taxon)}</b><br>${c.name}: ${c.unit} ${fixed(e, 2)}, ${c.q} ${fmtP(q)}`)} onMouseLeave={hideTip}>
                    <rect x={m.l + k * cw + (c.id === 'consensus' ? 6 : 0)} y={yy} width={cw - 1.5} height={rh - 1.5} fill={diverging(e / lim)} />
                    {sig && <circle cx={m.l + k * cw + cw / 2 + (c.id === 'consensus' ? 3 : 0)} cy={yy + rh / 2} r={2.6} fill="var(--ink)" />}
                  </g>
                );
              })}
              <text x={m.l + cols.length * cw + (narrow ? 8 : 14)} y={yy + rh * 0.75} fontSize={11} style={{ fill: 'var(--muted)' }}>{single ? '' : `${voteText(r, ctx.methods.length)}${call === 'ns' ? '' : narrow ? ' ' : ', '}`}{call === 'ns' ? '' : (call === 'up' ? '↑ ' : '↓ ') + (narrow ? '' : trunc(ctx.contrast.b, 10))}</text>
            </g>
          );
        })}
        <defs><linearGradient id="mx-grad">{Array.from({ length: 11 }, (_, k) => <stop key={k} offset={`${k * 10}%`} stopColor={diverging(k / 5 - 1)} />)}</linearGradient></defs>
        <rect x={m.l} y={H - 26} width={160} height={9} fill="url(#mx-grad)" />
        <text x={m.l} y={H - 4} fontSize={11}>−{lim.toFixed(1)}</text>
        <text x={m.l + 80} y={H - 4} fontSize={11} textAnchor="middle">0</text>
        <text x={m.l + 160} y={H - 4} fontSize={11} textAnchor="end">+{lim.toFixed(1)} log2FC</text>
      </svg>
    </Figure>
  );
}
