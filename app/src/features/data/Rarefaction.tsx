// Rarefaction curves: how many taxa each sample would show at a lower sequencing depth.
import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import { rankLabel } from '../../lib/core/process';
import type { Processed } from '../../lib/core/types';
import { download, toTsv } from '../../lib/io/export';
import { lgamma } from '../../lib/stats/stats';
import { levelName } from '../explore/names';
import { Hint, Figure, esc, hideTip, lin, niceTicks, showTip, trunc, PHONE_W, useNarrow } from '../../ui';

// lengths of the dashes and gaps, per group: the line and its colour tell the group
const DASHES = [[], [7, 3], [2, 3], [10, 3, 2, 3]];
/** the same line for the legend: a coloured box seen through a strip of dashes */
function swatch(dash: number[]) {
  let at = 0;
  const stops = dash.length ? dash.map((d, k) => `${k % 2 ? 'transparent' : '#000'} ${at}px ${at += d}px`).join(', ') : '#000 0 100%';
  return { paddingRight: 14, mask: `repeating-linear-gradient(90deg, ${stops}) center / 100% 3px no-repeat` };
}

/** Expected richness under subsampling (Hurlbert/Heck rarefaction), no randomness needed: [reads, taxa] per sample.
 * Taxa with the same count have the same chance of being missed, so each distinct count is worked out once. */
export function rarefactionCurves(proc: Pick<Processed, 'counts' | 'depth'>): [number, number][][] {
  const maxDepth = proc.depth.reduce((a, b) => Math.max(a, b), 0);
  const steps = Array.from({ length: 24 }, (_, i) => Math.round((maxDepth * (i + 1)) / 24));
  return proc.depth.map((_, j) => {
    const taxaWith = new Map<number, number>();
    let N = 0, richness = 0;
    for (const row of proc.counts) {
      const v = row[j];
      if (v > 0) { taxaWith.set(v, (taxaWith.get(v) ?? 0) + 1); N += v; richness++; }
    }
    const all = lgamma(N + 1);
    // probability that none of n reads is one of the v reads of a taxon: C(N − v, n) / C(N, n)
    const counts = [...taxaWith].map(([v, taxa]) => ({ v, taxa, ln: lgamma(N - v + 1) - all }));
    const curve: [number, number][] = [[0, 0]];
    for (const n of steps) {
      if (n > N) break;
      const rest = lgamma(N - n + 1);
      let expected = 0;
      for (const { v, taxa, ln } of counts) expected += N - v >= n ? taxa * (1 - Math.exp(ln - lgamma(N - v - n + 1) + rest)) : taxa;
      curve.push([n, expected]);
    }
    curve.push([N, richness]);
    return curve;
  });
}

export default function Rarefaction({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { proc } = ctx;
  const curves = useMemo(() => rarefactionCurves(proc), [proc]);
  const W = narrow ? PHONE_W : 760, H = narrow ? 260 : 300, m = { l: 58, r: 16, t: 10, b: 38 };
  const maxX = Math.max(...proc.depth), maxY = Math.max(...curves.map((c) => c[c.length - 1][1]));
  const x = lin(0, maxX, m.l, W - m.r), y = lin(0, maxY * 1.05, H - m.b, m.t);
  const minDepth = ctx.st.minDepth;
  const dashOf = (group: string) => DASHES[Math.max(0, ctx.levels.indexOf(group)) % DASHES.length];
  return (
    <Figure title="Rarefaction curves" name="rarefaction" subtitle={<>A curve that flattens means more reads would find few new taxa. <Hint>Expected number of taxa ({rankLabel(ctx.ds, proc).toLowerCase()}) at each sequencing depth, per sample.{minDepth > 0 && ` The vertical line is the minimum of ${minDepth.toLocaleString('en')} reads.`}</Hint></>}
      onCsv={() => download('rarefaction.tsv', toTsv(['sample', 'depth', 'richness'], curves.flatMap((c, j) => c.map(([n, s]) => [proc.samples[j], n, s]))))}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Rarefaction curves" className={narrow ? 'fit-plot' : undefined}>
        {niceTicks(0, maxY).map((t) => <g key={t}><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><g className="axis"><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t}</text></g></g>)}
        {niceTicks(0, maxX, narrow ? 4 : 6).map((t) => <g key={t} className="axis"><text x={x(t)} y={H - m.b + 16} textAnchor="middle">{t >= 1000 ? `${t / 1000}k` : t}</text></g>)}
        <text x={(m.l + W) / 2} y={H - 4} textAnchor="middle" fontSize={12} style={{ fill: 'var(--muted)' }}>reads sampled</text>
        <text transform={`translate(14 ${(m.t + H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12} style={{ fill: 'var(--muted)' }}>taxa found</text>
        {minDepth > 0 && <line x1={x(minDepth)} x2={x(minDepth)} y1={m.t} y2={H - m.b} stroke="var(--amber)" strokeDasharray="4 3" />}
        {curves.map((c, j) => (
          <path key={j} d={'M' + c.map(([a, b]) => `${x(a).toFixed(1)},${y(b).toFixed(1)}`).join('L')} fill="none" stroke={ctx.groupColor(ctx.sampleGroup(j))} strokeWidth={1.4} strokeDasharray={dashOf(ctx.sampleGroup(j)).join(' ') || undefined} opacity={0.75}
            onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[j])}</b><br>${esc(levelName(ctx.sampleGroup(j)))}<br>${Math.round(proc.depth[j]).toLocaleString('en')} reads, ${c[c.length - 1][1]} taxa`)} onMouseLeave={hideTip} />
        ))}
        <line x1={m.l} x2={W - m.r} y1={H - m.b} y2={H - m.b} stroke="var(--line-strong)" />
      </svg>
      <div className="legend">{ctx.levels.map((l) => <span key={l}><i style={{ background: ctx.groupColor(l), ...swatch(dashOf(l)) }} />{trunc(levelName(l), 30)}</span>)}</div>
    </Figure>
  );
}
