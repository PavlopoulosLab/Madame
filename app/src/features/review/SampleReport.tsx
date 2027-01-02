// Two samples side by side: sample A against the median of all samples, its main taxa, what differs in sample B, and
// where both lie among the others.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { useTask, idOf } from '../../workers/useTask';
import { Empty, Field, Figure, Hint, Lede, OTHER_COLOR, TAXON_COLORS, fmtPct, trunc, PHONE_W, useNarrow, DimsPick, Space3D, TurnButtons, useTurn, type Dims, shade } from '../../ui';
import { median } from '../../lib/stats/stats';
import { alphaDiversity } from '../../lib/stats/diversity';
import { download, toTsv } from '../../lib/io/export';
import { RANKS } from '../../lib/core/types';
import { levelChoices, levelWord } from '../../lib/core/process';
import { rowsNoun } from '../compare/wording';
import Krona from '../explore/Krona';
import { levelName } from '../explore/names';

const ROW = 25, BARS = [5, 10, 20];

export default function SampleReport({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { proc: p } = ctx;
  // the drawing width, the end of the names, the longest bar, and the middle and longest bar of the differences
  const [W, LABEL, BAR, MID, HALF] = narrow ? [PHONE_W, 122, 156, 202, 72] : [560, 190, 300, 342, 142], cut = narrow ? 17 : 27, R = narrow ? 150 : 170;
  const [left, setLeft] = useState(ctx.focused.samples), [right, setRight] = useKept('view sample second', '');
  const [wheels, setWheels] = useKept('view sample wheels', false);
  const [rank, setRank] = useKept('view sample rank', -1, (v) => Number.isInteger(v));
  const [limit, setLimit] = useKept('view sample bars', 10, (v) => BARS.includes(v));
  const [dims, setDims] = useState<Dims>('2d'), turn = useTurn();
  const n = p.samples.length;
  const a = Math.max(0, p.samples.indexOf(left));
  const b = p.samples.findIndex((s, j) => j !== a && s === right);
  const other = b >= 0 ? b : a === 0 && n > 1 ? 1 : 0;
  const A = p.samples[a], B = p.samples[other];
  const alpha = useMemo(() => alphaDiversity(p), [p]);
  const map = useTask('sampleMap', () => (n >= 3 && n <= 200 ? { src: ctx.div.source('Bray–Curtis'), kind: 'Bray–Curtis' } : null), String(idOf(p)), { cache: true }).data;
  if (!n || !p.taxa.length) return (
    <section className="card">
      <h2>No sample to show</h2>
      <Empty text="The filters leave no sample or no taxon."><button className="btn" onClick={() => ctx.openSettings('features')}>Change the filters</button></Empty>
    </section>
  );
  // as in the settings, with the kingdom for a table of taxa
  const own = RANKS.indexOf(p.rank), offered = levelChoices(ctx.ds, p.rank).map((c) => c.rank), levels = RANKS.slice(0, own + 1).filter((r, i) => offered.includes(r) || (!i && !ctx.ds.rankNames));
  const level = levels.includes(RANKS[rank]) ? rank : own;
  const group = new Map<string, { name: string; x: number; y: number; lineage: string; parent: string }>();
  p.lineage.forEach((path, i) => {
    const lineage = path.slice(0, level + 1).join(' › ');
    const r = group.get(lineage) ?? { name: level === own ? p.taxa[i] : path[level], x: 0, y: 0, lineage, parent: path[0] };
    r.x += p.rel[i][a]; r.y += p.rel[i][other]; group.set(lineage, r);
  });
  const rows = [...group.values()].filter((r) => r.x || r.y).sort((u, v) => v.x - u.x);
  const deltas = [...rows].sort((u, v) => Math.abs(v.y - v.x) - Math.abs(u.y - u.x));
  const deltaMax = Math.max(.000001, Math.abs(deltas[0].y - deltas[0].x));
  const parents = [...new Set(rows.map((r) => r.parent))];
  const parentColor = (parent: string) => (parents.includes(parent) ? shade(TAXON_COLORS, parents.indexOf(parent)) : OTHER_COLOR);
  const stats: [string, number[], (x: number) => string][] = [
    [`${rowsNoun(ctx.ds, p, 2)} observed`, alpha.Observed, String], ['Shannon index', alpha.Shannon, (x) => x.toFixed(2)], ['Simpson index', alpha.Simpson, (x) => x.toFixed(3)],
  ];
  if (!p.isRelative) stats.unshift(['reads after filtering', p.depth, (x) => x.toLocaleString('en-US')]);
  const pick = (j: number) => { setRight(j === other ? A : B); setLeft(p.samples[j]); }; // B stays, also while it is only the suggestion
  const exportRows = () => download('sample-comparison.tsv', toTsv(['lineage', 'A ' + A, 'B ' + B, 'B minus A (pp)'], deltas.map((r) => [r.lineage, r.x, r.y, 100 * (r.y - r.x)])));
  const coord = (d: number) => Math.max(1e-10, ...(map?.coords.map((r) => Math.abs(r[d])) ?? []));
  const scale = Math.max(coord(0), coord(1));
  const in3 = dims === '3d' && !!map && map.explained.length >= 3;
  /** a sample on the map: a click makes it sample A */
  const dot = (j: number, r: number) => <circle r={j === a || j === other ? r + 2.5 : r} fill={ctx.groupColor(ctx.sampleGroup(j))} stroke={j === a || j === other ? 'var(--ink)' : 'var(--panel)'} strokeWidth={j === a || j === other ? 2 : 1} role="button" aria-label={'Choose ' + p.samples[j]} tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => pick(j)} onKeyDown={(e) => { if (['Enter', ' '].includes(e.key)) { e.preventDefault(); pick(j); } }}><title>{[p.samples[j], levelName(ctx.sampleGroup(j))].filter(Boolean).join(', ')}</title></circle>;
  const shown = Math.min(limit, rows.length), unitName = levelWord(ctx.ds, { rank: RANKS[level], unranked: p.unranked });
  const onlyA = rows.filter((r) => !r.y).length, onlyB = rows.filter((r) => !r.x).length, shared = rows.length - onlyA - onlyB;
  return (
    <>
      <section className="card">
        <h2>{A}{ctx.levels.length > 0 && ctx.sampleGroup(a) ? `, ${levelName(ctx.sampleGroup(a))}` : ''}</h2>
        <Lede more={<p>Shares on this page are of the abundance left after the filters.</p>}>The vertical line is the median of {n === 1 ? 'the only sample' : `all ${n} samples`}.</Lede>
        <div className="fields">
          <Field label="Sample A"><select value={A} onChange={(e) => pick(p.samples.indexOf(e.target.value))}>{p.samples.map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
          {n > 1 && <Field label="Sample B"><select value={B} onChange={(e) => setRight(e.target.value)}>{p.samples.map((s) => <option key={s} value={s} disabled={s === A}>{s}</option>)}</select></Field>}
          {!(p.unranked && !ctx.ds.rankNames) && <Field label={ctx.ds.rankNames ? 'Level' : 'Taxonomic level'}><select value={level} onChange={(e) => setRank(+e.target.value)}>{levels.map((v) => <option key={v} value={RANKS.indexOf(v)}>{ctx.ds.rankNames?.[RANKS.indexOf(v)] ?? v}</option>)}</select></Field>}
          <div className="row">
            {n > 1 && <button className="btn" onClick={() => pick(other)}>Swap samples</button>}
            <button className="btn" aria-expanded={wheels} onClick={() => setWheels(!wheels)}>{wheels ? 'Hide' : 'Show'} taxonomy wheels</button>
          </div>
        </div>
        <div className="review-grid" style={{ marginTop: 18 }}>{stats.map(([label, series, format]) => {
          const mid = median(series), max = series.reduce((m, x) => Math.max(m, x), 1e-10);
          return <div key={label} className="stat"><b>{format(series[a])}</b><span>{label}, median {format(mid)}</span>
            <svg viewBox="0 0 170 16" preserveAspectRatio="none" aria-hidden><rect y="4" width="170" height="8" fill="var(--line)" /><rect y="4" width={170 * series[a] / max} height="8" fill="var(--teal)" /><path d={'M' + 169 * mid / max + ' 0v16'} stroke="var(--ink)" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg></div>;
        })}</div>
      </section>
      {wheels && <Krona key={JSON.stringify([A, B])} ctx={ctx} pair={[A, B]} />}
      <section className="card grid2">
        <Figure title={`Most abundant in ${A}`} name="sample_ranks" subtitle={`Share of the sample, by ${unitName}.`} onCsv={exportRows}
          tools={<select aria-label="Number of taxa shown" value={limit} onChange={(e) => setLimit(+e.target.value)}>{BARS.map((v) => <option key={v} value={v}>Top {v}</option>)}</select>}>
          <svg viewBox={`0 0 ${W} ${shown * ROW + 28}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Ranked relative abundance">
            {rows.slice(0, limit).map((r, i) => <g key={r.lineage} transform={`translate(0 ${ROW * i + 28})`}><title>{r.lineage}, {fmtPct(r.x)}</title>
              <text x={LABEL - 8} y="14" textAnchor="end" fontSize="12.5">{trunc(r.name, cut)}</text><rect x={LABEL} width={BAR * r.x / rows[0].x} height="18" rx="2" fill={parentColor(r.parent)} /><text x={LABEL + BAR * r.x / rows[0].x + 8} y="14" fontSize="12.5">{fmtPct(r.x)}</text></g>)}
          </svg>
          {parents.length > 1 && <div className="legend">{parents.map((g) => <span key={g}><i style={{ background: parentColor(g) }} />{g}</span>)}</div>}
        </Figure>
        {n > 1 && <Figure title={`What differs in ${B}`} name="sample_deltas" onCsv={exportRows}
          subtitle={<>{`Bray–Curtis dissimilarity ${(rows.reduce((s, r) => s + Math.abs(r.x - r.y), 0) / 2).toFixed(3)}. The samples share ${shared || 'no'} ${rowsNoun(ctx.ds, p, shared || 2)}; ${onlyA || 'none'} ${onlyA === 1 ? 'occurs' : 'occur'} only in ${A} and ${onlyB || 'none'} only in ${B}.`} <Hint>Differences are in percentage points (pp). They describe these two samples and are not a test.</Hint></>}>
          <svg viewBox={`0 0 ${W} ${shown * ROW + 28}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Differences in percentage points">
            <text x={MID - 8} y="14" textAnchor="end" fontSize="12.5">more in {trunc(A, narrow ? 11 : 16)}</text><text x={MID + 8} y="14" fontSize="12.5">more in {trunc(B, narrow ? 11 : 16)}</text>
            {deltas.slice(0, limit).map((r, i) => {
              const d = r.y - r.x, w = HALF * Math.abs(d) / deltaMax;
              return <g key={r.lineage} transform={`translate(0 ${i * ROW + 28})`}><title>{r.lineage}, {fmtPct(r.x)} in {A}, {fmtPct(r.y)} in {B}</title>
                <text x={LABEL - 8} y="14" textAnchor="end" fontSize="12.5">{trunc(r.name, cut)}</text><rect x={d < 0 ? MID - w : MID} width={w} height="18" rx="2" fill={d < 0 ? 'var(--teal)' : 'var(--coral)'} /><path d={`M${MID} -4v26`} stroke="var(--muted)" /><text x={W - 2} y="14" textAnchor="end" fontSize="12.5">{d > 0 ? '+' : '−'}{Math.abs(100 * d).toFixed(2)} pp</text></g>;
            })}
          </svg>
        </Figure>}
      </section>
      {map && <section className="card"><Figure title="Where the two samples lie among the others" name="sample_map" subtitle={<>Choose a point to make it sample A. <Hint>Samples close together have similar communities (Bray–Curtis PCoA, {levelWord(ctx.ds, p)} level).</Hint></>}
        tools={map.explained.length >= 3 && <DimsPick value={dims} onChange={setDims} />}>
        {in3 ? <>
          <Space3D label="Select sample A on the ordination in 3D" W={narrow ? 345 : 640} H={400} narrow={narrow} pts={map.coords} axes={[0, 1, 2].map((d) => `PCoA ${d + 1} (${fmtPct(map.explained[d])})`)} turn={turn}
            dot={(j, q) => <g key={j} transform={`translate(${q.x} ${q.y})`}>{dot(j, 4.5 * q.k)}</g>}
            over={(at) => [other, a].map((j, i) => { const q = at(map.coords[j]), k = 1 - i; return k && j === a ? null : <g key={k} pointerEvents="none"><circle aria-hidden r={7 * q.k} cx={q.x} cy={q.y} fill={ctx.groupColor(ctx.sampleGroup(j))} stroke="var(--ink)" strokeWidth={2} /><text x={q.x + (k ? 11 : -11)} y={q.y + 4} textAnchor={k ? 'start' : 'end'} fontSize="13" fontWeight="bold" stroke="var(--panel)" strokeWidth="3" paintOrder="stroke">{k ? 'B' : 'A'}</text></g>; })} />
          <TurnButtons turn={turn} spin={false} />
        </> :
        <svg viewBox={narrow ? '156 0 345 400' : '0 0 640 400'} className={narrow ? 'fit-plot' : undefined} width={760} role="group" aria-label="Select sample A on the ordination">
          <path d={`M${narrow ? 178 : 40} 185H620M330 8V362`} stroke="var(--line)" />
          {map.coords.map(([x, y], j) => <g key={j} transform={`translate(${330 + x / scale * R} ${185 - y / scale * R})`}>
            {dot(j, 4.5)}</g>)}
          {/* the two samples once more on top, so that no other dot covers them; the dots below stay the buttons */}
          {[other, a].map((j) => <circle key={j} aria-hidden pointerEvents="none" r={7} cx={330 + map.coords[j][0] / scale * R} cy={185 - map.coords[j][1] / scale * R} fill={ctx.groupColor(ctx.sampleGroup(j))} stroke="var(--ink)" strokeWidth={2} />)}
          {[a, other].map((j, k) => (k && j === a ? null : <text key={k} x={330 + map.coords[j][0] / scale * R + (k ? 11 : -11)} y={185 - map.coords[j][1] / scale * R + 4} textAnchor={k ? 'start' : 'end'} fontSize="13" fontWeight="bold" stroke="var(--panel)" strokeWidth="3" paintOrder="stroke">{k ? 'B' : 'A'}</text>))}
          <text x="330" y="386" textAnchor="middle" fontSize="12">PCoA 1 ({fmtPct(map.explained[0])})</text>
          <text transform={`translate(${narrow ? 168 : 20} 185) rotate(-90)`} textAnchor="middle" fontSize="12">PCoA 2 ({fmtPct(map.explained[1])})</text>
        </svg>}
        <div className="legend">{ctx.levels.map((g) => <span key={g}><i style={{ background: ctx.groupColor(g) }} />{g}</span>)}</div>
      </Figure></section>}
      {n > 200 && <p className="small muted">The map of samples is drawn for up to 200 samples. <button className="link-btn" onClick={() => ctx.goto('beta')}>Open Beta diversity for larger studies</button></p>}
    </>
  );
}
