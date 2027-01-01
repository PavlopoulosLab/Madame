// Two charts of the tab "Biomarkers": the rank of every taxon in every model, and in how many training sets a model kept a taxon.
import { useMemo, type ReactNode } from 'react';
import { oneOf, useKept } from '../../../app/kept';
import type { Ctx } from '../../../app/context';
import { download } from '../../../lib/io/export';
import { figureTable, type Note } from '../../../lib/io/figureTable';
import type { FoldRanks } from '../../../lib/ml/stability';
import { Figure, Hint, PHONE_W, Seg, esc, fitName, fmtPct, inkOn, sequential, useNarrow } from '../../../ui';
import { useRoving } from '../../overlap/roving';
import { percentile, type ModelSet } from './agreement';
import { modelInfo } from './models';

const MOST = 30;
const rankText = (r: number) => (r < 100 ? String(+r.toFixed(r % 1 ? 1 : 0)) : r.toFixed(0));

/** Taxa × models. The colour is the place within a model, never its importance value: those have no common scale. */
export function RankMap({ ctx, sets, taxon, onPick, notes }: { ctx: Ctx; sets: ModelSet[]; taxon: string; onPick: (t: string) => void; notes: Note[] }) {
  const narrow = useNarrow(), [show, setShow] = useKept<'rank' | 'percent'>('view ml ranks', 'rank', oneOf('rank', 'percent'));
  const rows = useMemo(() => {
    const at = sets.map((s) => new Map(s.rows.map((r) => [r.feature, r]))), wanted = [...new Set(sets.flatMap((s) => [...s.members]))];
    return wanted.map((t) => {
      const cells = sets.map((s, k) => { const r = at[k].get(t); return r && Number.isFinite(r.medianRank) ? { rank: r.medianRank, place: percentile(r.medianRank, s.rows.length), of: s.rows.length, in: s.members.has(t) } : null; });
      const known = cells.filter((c) => c !== null);
      return { taxon: t, cells, models: known.filter((c) => c.in).length, mean: known.reduce((a, c) => a + c.place, 0) / (known.length || 1) };
    }).sort((a, b) => b.models - a.models || b.mean - a.mean);
  }, [sets]);
  const shown = rows.slice(0, MOST), box = useRoving<SVGSVGElement>(shown.length, '.rank-row', 'y');
  const left = narrow ? 126 : 230, W = narrow ? PHONE_W : Math.min(900, left + sets.length * 92 + 10), cw = (W - left - (narrow ? 24 : 6)) / sets.length, rh = 24, top = narrow ? 84 : 34, H = top + shown.length * rh + 54;
  const save = () => download('ml_ranks.tsv', figureTable([['figure', 'Ranks of the taxa in every model'], ...notes, ['rank', 'median rank over the training sets; 1 is the most important'], ['place', '1 for the first rank of a model, 0 for its last'], ['empty', 'never offered to the model: the filters removed it in every training set']],
    ['taxon', 'models_that_count_it', ...sets.flatMap((s) => [`${s.name}: rank`, `${s.name}: place`, `${s.name}: counts`])], rows.map((r) => [r.taxon, r.models, ...r.cells.flatMap((c) => (c ? [c.rank, c.place, c.in ? 'yes' : 'no'] : ['', '', '']))])));
  const key = Array.from({ length: 24 }, (_, k) => k / 23), kw = Math.min(160, W - left - 90);
  return (
    <Figure title="Where each model ranks the taxa" name="ml_ranks" onCsv={save} tools={<Seg value={show} options={[{ value: 'rank', label: 'Rank' }, { value: 'percent', label: 'Percentile' }]} onChange={setShow} />}
      subtitle={<>{rows.length > MOST ? `The first ${MOST} of ${rows.length} taxa` : 'All taxa'} that count for at least one model; an outline marks where a taxon counts. Click a taxon for its details. <Hint>{show === 'rank' ? 'The number is the median rank over the training sets: 1 is the most important taxon of that model.' : 'The number is the place within the model: 100 for the most important taxon, 0 for the last.'} The colour is that place too. Taxa that a model gives no weight or importance share the same rank near the end. Importance values are not shown side by side, because those of different models have no common scale.</Hint></>}>
      <svg ref={box.box} viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Ranks of ${shown.length} taxa in ${sets.length} models`} className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
        {sets.map((s, k) => narrow ? <text key={s.id} transform={`translate(${left + (k + 0.5) * cw + 4},${top - 8}) rotate(-55)`} fontSize={11.5}>{modelInfo(s.id)!.short}</text> : <text key={s.id} x={left + (k + 0.5) * cw} y={top - 10} textAnchor="middle" fontSize={12} fontWeight={600}>{modelInfo(s.id)!.short}</text>)}
        {shown.map((r, i) => {
          const y = top + i * rh, on = r.taxon === taxon, text = r.cells.map((c, k) => `${sets[k].name} ${c ? `${rankText(c.rank)} of ${c.of}` : 'never offered'}`);
          return <g key={r.taxon} className="roving rank-row" {...box.mark(i, () => onPick(r.taxon), () => `<b>${esc(r.taxon)}</b><br>${text.map(esc).join('<br>')}`)} aria-pressed={on} aria-label={`${r.taxon}: ${text.join(', ')}`}>
            <rect className="roving-hit" x={0} y={y} width={W} height={rh} rx={4} fill="transparent" />
            <text x={left - 8} y={y + 16} textAnchor="end" fontSize={12} fontWeight={on || ctx.selected.has(r.taxon) ? 700 : 400}>{fitName(r.taxon, narrow ? 9.5 : 17.5)}</text>
            {r.cells.map((c, k) => { const x = left + k * cw + 1.5, fill = c ? sequential(c.place) : 'none'; return <g key={k}><rect x={x} y={y + 1.5} width={cw - 3} height={rh - 3} rx={3} fill={fill} stroke={c?.in ? 'var(--ink)' : c ? 'none' : 'var(--line-strong)'} strokeWidth={c?.in ? 1.8 : 1} strokeDasharray={c ? undefined : '3 3'} />
              <text x={x + cw / 2 - 1.5} y={y + 16} textAnchor="middle" fontSize={11} style={{ fill: c ? inkOn(fill) : 'var(--muted)' }}>{c ? (show === 'rank' ? rankText(c.rank) : Math.round(100 * c.place)) : '–'}</text></g>; })}
          </g>;
        })}
        {key.map((t, k) => <rect key={k} x={left + (k * kw) / key.length} y={H - 36} width={kw / key.length + 0.5} height={10} fill={sequential(t)} />)}
        <text x={left} y={H - 12} fontSize={11}>last rank</text><text x={left + kw} y={H - 12} textAnchor="end" fontSize={11}>first rank</text>
        {shown.some((r) => r.cells.includes(null)) && <text x={left - 8} y={H - 27} textAnchor="end" fontSize={11} style={{ fill: 'var(--muted)' }}>–  never offered</text>}
      </svg>
    </Figure>
  );
}

export interface Steady { taxon: string; share: number; sign: number; rank: number }
/** Bars of the share of training sets; or, with `perFit`, the rank in every single one. */
export function StabilityBars({ ctx, name, rows, perFit, taxon, onPick, notes, what, fits, tools }: { ctx: Ctx; name: string; rows: Steady[]; perFit: FoldRanks | null; taxon: string; onPick: (t: string) => void; notes: Note[]; what: string; fits: number; tools: ReactNode }) {
  const narrow = useNarrow(), shown = rows.slice(0, MOST), box = useRoving<SVGSVGElement>(shown.length, '.rank-row', 'y'), { a, b } = ctx.contrast;
  const left = narrow ? 126 : 230, W = narrow ? PHONE_W : 760, right = perFit ? 8 : 52, rh = 22, top = perFit ? 24 : 8, H = top + shown.length * rh + (perFit ? 24 : 40), room = W - left - right;
  const signs = shown.some((r) => r.sign), colour = (r: Steady) => (r.sign ? ctx.groupColor(r.sign > 0 ? ctx.st.groupB : ctx.st.groupA) : 'var(--violet)'), place = perFit && new Map(perFit.features.map((f, i) => [f, i]));
  const save = () => download('ml_stability.tsv', figureTable([['figure', `How steadily ${name} uses the taxa`], ...notes], ['taxon', 'share', 'points_to', 'median_rank', ...(perFit?.folds.map((f) => `repeat ${f.repeat + 1}, split ${f.split + 1}: rank`) ?? [])], rows.map((r) => [r.taxon, r.share, r.sign ? (r.sign > 0 ? b : a) : 'no direction', r.rank, ...(perFit ? perFit.rank[place!.get(r.taxon)!] : [])])));
  const first = perFit?.folds.flatMap((f, k) => (f.split === 0 ? [k] : [])) ?? [];
  return (
    <Figure title={`How steadily ${name} uses the taxa`} name="ml_stability" onCsv={save} tools={tools} subtitle={<>{rows.length > MOST && `The first ${MOST} of ${rows.length} taxa. `}{perFit ? <>Each column is one of {fits} training sets, and the colour is the rank of the taxon there: dark is important, empty is not used.</> : <>Share of the {fits} training sets in which the taxon was {what}.{signs && <> The colour and the sign say where it points: + to {b}, - to {a}.</>}</>}</>}>
      <svg ref={box.box} viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Stability of ${shown.length} taxa, ${name}`} className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
        {!perFit && [0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={left + t * room} x2={left + t * room} y1={top} y2={H - 32} /><text x={left + t * room} y={H - 18} textAnchor="middle">{100 * t}%</text></g>)}
        {first.length > 1 && first.map((k, r) => <text key={k} x={left + (k * room) / fits + 2} y={top - 8} fontSize={11} style={{ fill: 'var(--muted)' }}>{narrow ? r + 1 : `repeat ${r + 1}`}</text>)}
        {shown.map((r, i) => {
          const y = top + i * rh, on = r.taxon === taxon, side = r.sign ? (r.sign > 0 ? b : a) : '';
          return <g key={r.taxon} className="roving rank-row" {...box.mark(i, () => onPick(r.taxon), () => `<b>${esc(r.taxon)}</b><br>${fmtPct(r.share)} of the training sets, median rank ${rankText(r.rank)}${side && `<br>points to ${esc(side)}`}`)} aria-pressed={on} aria-label={`${r.taxon}: ${fmtPct(r.share)} of the training sets${side && `, points to ${side}`}`}>
            <rect className="roving-hit" x={0} y={y} width={W} height={rh} rx={4} fill="transparent" />
            <text x={left - 8} y={y + 15} textAnchor="end" fontSize={12} fontWeight={on || ctx.selected.has(r.taxon) ? 700 : 400}>{fitName(r.taxon, narrow ? 9.5 : 17.5)}</text>
            {perFit ? perFit.rank[place!.get(r.taxon)!].map((v, k) => { const used = perFit.used[place!.get(r.taxon)!][k] && Number.isFinite(v); return <rect key={k} x={left + (k * room) / fits + 0.5} y={y + 2} width={Math.max(0.6, room / fits - 1)} height={rh - 4} fill={used ? sequential(percentile(v, perFit.features.length)) : 'none'} stroke={used ? 'none' : 'var(--line)'} />; })
              : <><rect x={left} y={y + 4} width={Math.max(1, r.share * room)} height={rh - 8} rx={2} fill={colour(r)} />
                {signs && r.share * room > 16 && <text x={left + 6} y={y + 15} fontSize={12} fontWeight={700} style={{ fill: '#fff' }}>{r.sign > 0 ? '+' : r.sign < 0 ? '-' : ''}</text>}
                <text x={left + r.share * room + 6} y={y + 15} fontSize={11.5}>{Math.round(100 * r.share)}%</text></>}
          </g>;
        })}
        {!perFit && <text x={left + room / 2} y={H - 3} textAnchor="middle" fontSize={12}>share of training sets</text>}
      </svg>
    </Figure>
  );
}
