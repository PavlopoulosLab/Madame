// Where the methods agree and where they do not: overlaps between them (UpSet), and every method next to every taxon.
import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import { hitDirection, voteText, type DARow, type MethodId } from '../../lib/methods/da';
import { maxOf } from '../../lib/stats/stats';
import { download, toTsv } from '../../lib/io/export';
import { Hint, Figure, diverging, esc, fmtP, hideTip, lin, niceTicks, showTip, trunc, PHONE_W, phoneName, useNarrow } from '../../ui';
import { effectColumn, effectUnit, oddsNote } from './ResultsTable';

export function UpSet({ ctx, da }: { ctx: Ctx; da: DARow[] }) {
  const narrow = useNarrow();
  const { st } = ctx;
  const sets = ctx.methods.map((m) => new Set(da.filter((r) => r.methods[m.id].q < st.alpha).map((r) => r.taxon)));
  const combos = useMemo(() => {
    const map = new Map<string, string[]>();
    da.forEach((r) => {
      const key = ctx.methods.map((_, k) => (sets[k].has(r.taxon) ? '1' : '0')).join('');
      if (key.includes('1')) { if (!map.has(key)) map.set(key, []); map.get(key)!.push(r.taxon); }
    });
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [da, st.alpha, ctx.methods]);
  const W = narrow ? PHONE_W : 520, sizeW = narrow ? 30 : 50, m = { l: narrow ? 122 : 150, t: 16 }, barH = 150, rowH = 24;
  const H = m.t + barH + 14 + ctx.methods.length * rowH + 16;
  const colW = Math.min(36, (W - m.l - 10) / Math.max(1, combos.length));
  const maxC = Math.max(1, ...combos.map((c) => c[1].length));
  const maxS = Math.max(1, ...sets.map((s) => s.size));
  const yb = lin(0, maxC, m.t + barH, m.t);
  return (
    <Figure title="Agreement between methods" name="upset"
      subtitle="Each bar counts the taxa found by exactly the methods marked below it (UpSet plot). Click a bar to select them."
      onCsv={() => download('upset.tsv', toTsv(['methods', 'n', 'taxa'], combos.map(([k, t]) => [ctx.methods.filter((_, i) => k[i] === '1').map((mm) => mm.short).join('+'), t.length, t.join(';')])))}>
      {combos.length === 0 ? <p className="muted">No method finds significant taxa at FDR &lt; {st.alpha}.</p> : (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="UpSet plot" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.2 }}>
          {niceTicks(0, maxC, 4).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W} y1={yb(t)} y2={yb(t)} /><text x={m.l - 6} y={yb(t) + 4} textAnchor="end">{t}</text></g>)}
          {combos.map(([key, taxa], c) => {
            const cx = m.l + c * colW + colW / 2;
            const on = ctx.methods.map((_, k) => key[k] === '1');
            const all = on.every(Boolean);
            return (
              <g key={key} style={{ cursor: 'pointer' }} onClick={() => ctx.setSelected(new Set(taxa))}
                onMouseMove={(e) => showTip(e, `<b>${taxa.length} taxa</b><br>${ctx.methods.filter((_, k) => on[k]).map((mm) => mm.short).join(' ∩ ')}<br>${taxa.slice(0, 12).map(esc).join(', ')}${taxa.length > 12 ? '…' : ''}`)} onMouseLeave={hideTip}>
                <rect x={cx - colW * 0.35} width={colW * 0.7} y={yb(taxa.length)} height={yb(0) - yb(taxa.length)} fill={all ? 'var(--teal)' : 'var(--violet)'} rx={2} />
                <text x={cx} y={yb(taxa.length) - 3} textAnchor="middle" fontSize={11}>{taxa.length}</text>
                {ctx.methods.map((_, k) => <circle key={k} cx={cx} cy={m.t + barH + 14 + k * rowH + rowH / 2} r={5.5} fill={on[k] ? 'var(--ink)' : 'var(--line)'} />)}
                {(() => { const ks = on.map((o, k) => (o ? k : -1)).filter((k) => k >= 0); return ks.length > 1 ? <line x1={cx} x2={cx} y1={m.t + barH + 14 + ks[0] * rowH + rowH / 2} y2={m.t + barH + 14 + ks[ks.length - 1] * rowH + rowH / 2} stroke="var(--ink)" strokeWidth={2} /> : null; })()}
              </g>
            );
          })}
          {ctx.methods.map((mm, k) => {
            const yy = m.t + barH + 14 + k * rowH;
            const w = (sets[k].size / maxS) * sizeW;
            return (
              <g key={mm.id}>
                <rect x={m.l - 8 - w} y={yy + 6} width={w} height={rowH - 12} fill="var(--line-strong)" />
                <text x={m.l - 12 - sizeW} y={yy + rowH / 2 + 4} textAnchor="end" fontSize={11}>{mm.short} ({sets[k].size})</text>
              </g>
            );
          })}
        </svg>
      )}
    </Figure>
  );
}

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
                  <g key={c.id} onMouseMove={(ev) => showTip(ev, `<b>${esc(r.taxon)}</b><br>${c.name}: ${c.unit} ${e.toFixed(2)}, ${c.q} ${fmtP(q)}`)} onMouseLeave={hideTip}>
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
