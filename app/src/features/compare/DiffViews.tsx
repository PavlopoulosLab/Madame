// Alternative views of the same differential-abundance results (switch the plot, keep the data).
import { maxOf } from '../../lib/stats/stats';
import { useMemo } from 'react';
import { oneOf, useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { hitDirection, hitName, voteText, type DARow, type MethodId } from '../../lib/methods/da';
import { download, toTsv } from '../../lib/io/export';
import { effectColumn, effectUnit, oddsNote } from './ResultsTable';
import { hitWord, rowsAre, sides, wasTested } from './wording';
import { Figure, Seg, TAXON_COLORS, diverging, esc, fitName, fixed, fmtP, fmtPct, hideTip, lin, niceTicks, shade, showTip, trunc, PHONE_W, phoneName, useNarrow } from '../../ui';

type View = 'bars' | 'bubble' | 'bump' | 'forest';
type Order = 'effect' | 'significance' | 'name';

export default function DiffViews({ ctx, da }: { ctx: Ctx; da: DARow[] }) {
  const { st } = ctx;
  const [view, setView] = useKept<View>('differential view', 'bars', oneOf('bars', 'bubble', 'bump', 'forest'));
  const [top, setTop] = useKept('differential top', 25, oneOf(10, 15, 25, 40, 60));
  const [order, setOrder] = useKept<Order>('differential order', 'effect', oneOf('effect', 'significance', 'name'));
  const [only, setOnly] = useKept<'hits' | 'all' | 'selected'>('differential only', 'hits', oneOf('hits', 'all', 'selected'));

  const wanted = useMemo(() => (only === 'selected' ? da.filter((x) => ctx.selected.has(x.taxon)) : only === 'hits' ? da.filter((x) => hitDirection(x, ctx.methods, st.alpha) !== 'ns') : da), [da, only, ctx.selected, ctx.methods, st.alpha]);
  // a taxon without a result has no effect, no interval and no rank to draw
  const tested = useMemo(() => da.filter((r) => wasTested(r, ctx.methods)), [da, ctx.methods]);
  const matching = useMemo(() => wanted.filter((r) => wasTested(r, ctx.methods)), [wanted, ctx.methods]), absent = wanted.length - matching.length;
  const rows = useMemo(() => {
    const r = [...(matching.length ? matching : tested)].sort((a, b) => a.rra - b.rra).slice(0, top);
    if (order === 'effect') r.sort((a, b) => b.consensusEffect - a.consensusEffect);
    else if (order === 'name') r.sort((a, b) => a.taxon.localeCompare(b.taxon));
    return r;
  }, [tested, matching, top, order]);
  const single = ctx.methods.length === 1;

  const subtitle: Record<View, string> = {
    bars: single ? `Log2 fold change from ${ctx.methods[0].name} (${ctx.contrast.b} / ${ctx.contrast.a}).` : `Median log2 fold change over the methods (${ctx.contrast.b} / ${ctx.contrast.a}). A stronger colour means that more methods agree.`,
    bubble: 'A larger bubble means a lower FDR, colour is the log2 fold change, and a dark outline marks a significant result.' + oddsNote(ctx.methods),
    bump: 'Rank of each taxon (by p-value) in every method. Flat lines mean the methods agree; crossing lines show where they disagree.',
    forest: 'Effect size per method with an approximate 95% interval. Filled points are significant.' + oddsNote(ctx.methods),
  };

  return (
    <Figure title="Other plots of the same results" name={`differential_${view}`} subtitle={subtitle[view] + (absent ? ` ${rowsAre(ctx.ds, ctx.proc, absent)} not drawn: absent from every compared sample, so not tested.` : '') + (matching.length ? '' : ` ${only === 'selected' ? (absent ? 'No other taxon is selected' : 'No taxon is selected') : `There are no ${hitWord(ctx.methods)} hits`}, so all ${tested.length < da.length ? 'tested ' : ''}taxa are used.`)}
      tools={<>
        <Seg value={view} options={[{ value: 'bars', label: 'Bars' }, { value: 'bubble', label: 'Bubble' }, { value: 'bump', label: 'Bump' }, { value: 'forest', label: 'Forest' }]} onChange={setView} />
        <select className="input" value={only} onChange={(e) => setOnly(e.target.value as typeof only)} aria-label="Taxa">
          <option value="hits">{hitName(ctx.methods)} hits</option><option value="all">All taxa</option><option value="selected">Selected taxa</option>
        </select>
        <select className="input" value={top} onChange={(e) => setTop(+e.target.value)} aria-label="Top N">
          {[10, 15, 25, 40, 60].map((n) => <option key={n} value={n}>Top {n}</option>)}
        </select>
        <select className="input" value={order} onChange={(e) => setOrder(e.target.value as Order)} aria-label="Order by">
          <option value="effect">Order: effect</option><option value="significance">Order: significance</option><option value="name">Order: name</option>
        </select>
      </>}
      onCsv={() => download(`differential_${view}.tsv`, toTsv(['taxon', 'median_log2FC', 'methods_agreeing', ...ctx.methods.flatMap((m) => [effectColumn(m), `${m.short}_q`])], rows.map((r) => [r.taxon, r.consensusEffect, r.nSig, ...ctx.methods.flatMap((m) => [r.methods[m.id].effect, r.methods[m.id].q])])))}>
      {view === 'bars' && <Bars ctx={ctx} rows={rows} />}
      {view === 'bubble' && <Bubble ctx={ctx} rows={rows} />}
      {view === 'bump' && <Bump ctx={ctx} rows={rows} da={da} />}
      {view === 'forest' && <Forest ctx={ctx} rows={rows} />}
    </Figure>
  );
}

const LABEL_W = 220, PHONE_LABEL_W = 118;

function TaxonLabel({ ctx, r, x, y }: { ctx: Ctx; r: DARow; x: number; y: number }) {
  const narrow = useNarrow();
  const sel = ctx.selected.has(r.taxon);
  return <text x={x} y={y} textAnchor="end" fontSize={11} fontWeight={sel ? 700 : 400} style={{ cursor: 'pointer', fill: sel ? 'var(--teal)' : undefined }} onClick={() => ctx.toggle(r.taxon)}
    {...(narrow && { onMouseMove: (e: React.MouseEvent) => showTip(e, `<b>${esc(r.taxon)}</b>`), onMouseLeave: hideTip })}>{narrow ? phoneName(r.taxon) : trunc(r.taxon, 32)}</text>;
}

function Bars({ ctx, rows }: { ctx: Ctx; rows: DARow[] }) {
  const narrow = useNarrow();
  const rh = 18, m = { l: narrow ? PHONE_LABEL_W : LABEL_W, r: narrow ? 10 : 30, t: 24, b: 34 };
  const W = narrow ? PHONE_W : 760, H = m.t + rows.length * rh + m.b;
  const ex = Math.max(1, ...rows.map((r) => Math.abs(r.consensusEffect))) * (narrow ? 1.25 : 1.05); // room for the votes beside the longest bar
  const x = lin(-ex, ex, m.l, W - m.r);
  const side = sides(ctx), half = (W - m.l - m.r) / 22 - 2; // each name keeps to its half
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Diverging bar chart" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.15 }}>
      {niceTicks(-ex, ex).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{t}</text></g>)}
      <text x={narrow ? 2 : x(-ex)} y={14} fontSize={11} style={{ fill: 'var(--teal)' }}>← {narrow ? trunc(side.down, 22) : fitName(side.down, half)}</text>
      <text x={narrow ? W - 2 : x(ex)} y={14} fontSize={11} textAnchor="end" style={{ fill: 'var(--coral)' }}>{narrow ? trunc(side.up, 22) : fitName(side.up, half)} →</text>
      {rows.map((r, i) => {
        const y = m.t + i * rh;
        const e = r.consensusEffect;
        return (
          <g key={r.taxon} onMouseMove={(ev) => showTip(ev, `<b>${esc(r.taxon)}</b><br>log2FC ${fixed(e, 2)}, ${voteText(r, ctx.methods.length)} methods`)} onMouseLeave={hideTip}>
            <TaxonLabel ctx={ctx} r={r} x={m.l - 6} y={y + rh * 0.7} />
            <rect x={Math.min(x(0), x(e))} y={y + 2} width={Math.abs(x(e) - x(0))} height={rh - 4} rx={3} fill={e > 0 ? 'var(--coral)' : 'var(--teal)'} opacity={0.3 + (0.7 * r.nSig) / ctx.methods.length} />
            {ctx.methods.length > 1 && <text x={x(e) + (e > 0 ? 4 : -4)} y={y + rh * 0.7} fontSize={11} textAnchor={e > 0 ? 'start' : 'end'} style={{ fill: 'var(--muted)' }}>{r.nSig}/{ctx.methods.length}</text>}
          </g>
        );
      })}
      <line x1={x(0)} x2={x(0)} y1={m.t} y2={H - m.b} stroke="var(--ink)" />
      <text x={(m.l + W) / 2} y={H - 4} textAnchor="middle" fontSize={12}>{ctx.methods.length > 1 ? 'median ' : ''}log2 fold change</text>
    </svg>
  );
}

function Bubble({ ctx, rows }: { ctx: Ctx; rows: DARow[] }) {
  const narrow = useNarrow();
  const rh = 22, m = { l: narrow ? PHONE_LABEL_W : LABEL_W, t: 34, b: 50 }, cw = narrow ? (PHONE_W - m.l) / ctx.methods.length : 80;
  const W = narrow ? PHONE_W : m.l + ctx.methods.length * cw + 40, H = m.t + rows.length * rh + m.b;
  // a log odds ratio can be many times larger than any fold change, so it does not set the scale
  const lim = maxOf(rows.flatMap((r) => ctx.methods.filter((mm) => mm.inEffect !== false).map((mm) => Math.abs(r.methods[mm.id].effect))), 1);
  const maxLq = maxOf(rows.flatMap((r) => ctx.methods.map((mm) => -Math.log10(Math.max(r.methods[mm.id].q, 1e-12)))).filter(Number.isFinite), 2);
  const rad = (q: number) => 2 + 8.5 * Math.sqrt(-Math.log10(Math.max(q, 1e-12)) / maxLq);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Bubble plot" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.15 }}>
      {ctx.methods.map((mm, k) => <text key={mm.id} x={m.l + k * cw + cw / 2} y={m.t - 14} textAnchor="middle" fontSize={11} fontWeight={600}>{mm.short}</text>)}
      {rows.map((r, i) => {
        const y = m.t + i * rh + rh / 2;
        return (
          <g key={r.taxon}>
            <line x1={m.l} x2={m.l + ctx.methods.length * cw} y1={y} y2={y} className="gridline" stroke="var(--grid)" />
            <TaxonLabel ctx={ctx} r={r} x={m.l - 8} y={y + 4} />
            {ctx.methods.map((mm, k) => {
              const res = r.methods[mm.id];
              const sig = res.q < ctx.st.alpha;
              if (!Number.isFinite(res.q)) return <text key={mm.id} x={m.l + k * cw + cw / 2} y={y + 4} textAnchor="middle" fontSize={11} style={{ fill: 'var(--muted)' }}>–</text>;
              return <circle key={mm.id} cx={m.l + k * cw + cw / 2} cy={y} r={rad(res.q)} fill={diverging(res.effect / lim)} stroke={sig ? 'var(--ink)' : 'var(--line-strong)'} strokeWidth={sig ? 1.4 : 0.8}
                onMouseMove={(ev) => showTip(ev, `<b>${esc(r.taxon)}</b><br>${mm.name}: ${effectUnit(mm)} ${fixed(res.effect, 2)}, q ${fmtP(res.q)}`)} onMouseLeave={hideTip} />;
            })}
          </g>
        );
      })}
      <g transform={`translate(${narrow ? 40 : m.l},${H - 30})`}>
        {[0.05, 0.001, 1e-6].map((q, k) => <g key={q} transform={`translate(${k * (narrow ? 90 : 84)},0)`}><circle cx={8} cy={0} r={rad(q)} fill="none" stroke="var(--muted)" /><text x={22} y={4} fontSize={11}>q = {q}</text></g>)}
      </g>
    </svg>
  );
}

function Bump({ ctx, rows, da }: { ctx: Ctx; rows: DARow[]; da: DARow[] }) {
  const narrow = useNarrow();
  const ranks = useMemo(() => {
    const out: Record<MethodId, Map<string, number>> = {} as Record<MethodId, Map<string, number>>;
    for (const mm of ctx.methods) {
      const sorted = da.filter((r) => Number.isFinite(r.methods[mm.id].p)).sort((a, b) => a.methods[mm.id].p - b.methods[mm.id].p);
      out[mm.id] = new Map(sorted.map((r, i) => [r.taxon, i + 1]));
    }
    return out;
  }, [da]);
  const maxRank = maxOf(rows.flatMap((r) => ctx.methods.map((mm) => ranks[mm.id].get(r.taxon) ?? 1)));
  const W = narrow ? PHONE_W : 760, m = { l: narrow ? 122 : 170, r: narrow ? 24 : 170, t: 30, b: 20 };
  const H = Math.max(320, m.t + Math.min(maxRank, 60) * 14 + m.b);
  const x = (k: number) => m.l + (k * (W - m.l - m.r)) / Math.max(1, ctx.methods.length - 1);
  const y = lin(1, maxRank, m.t, H - m.b);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Bump chart of method ranks" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.15 }}>
      {ctx.methods.map((mm, k) => <g key={mm.id}><line x1={x(k)} x2={x(k)} y1={m.t} y2={H - m.b} stroke="var(--grid)" /><text x={x(k)} y={m.t - 12} textAnchor="middle" fontSize={11} fontWeight={600}>{mm.short}</text></g>)}
      {rows.map((r, i) => {
        // a method without a result for this taxon is passed over
        const pts = ctx.methods.flatMap((mm, k) => { const rank = ranks[mm.id].get(r.taxon); return rank ? [[x(k), y(rank)] as [number, number]] : []; });
        const col = shade(TAXON_COLORS, i);
        const sel = ctx.selected.has(r.taxon);
        const dim = ctx.selected.size > 0 && !sel;
        const d = pts.map(([px, py], k) => (k === 0 ? `M${px},${py}` : `C${(pts[k - 1][0] + px) / 2},${pts[k - 1][1]} ${(pts[k - 1][0] + px) / 2},${py} ${px},${py}`)).join('');
        return (
          <g key={r.taxon} opacity={dim ? 0.2 : 1} style={{ cursor: 'pointer' }} onClick={() => ctx.toggle(r.taxon)}
            onMouseMove={(ev) => showTip(ev, `<b>${esc(r.taxon)}</b><br>${ctx.methods.map((mm) => `${mm.short}: ${ranks[mm.id].has(r.taxon) ? `#${ranks[mm.id].get(r.taxon)}` : 'no result'}`).join(', ')}`)} onMouseLeave={hideTip}>
            <path d={d} fill="none" stroke={col} strokeWidth={sel ? 3.5 : 2} />
            {pts.map(([px, py], k) => <circle key={k} cx={px} cy={py} r={3.5} fill={col} />)}
            <text x={pts[0][0] - 8} y={pts[0][1] + 4} textAnchor="end" fontSize={11}>{narrow ? phoneName(r.taxon) : trunc(r.taxon, 24)}</text>
            {!narrow && <text x={pts[pts.length - 1][0] + 8} y={pts[pts.length - 1][1] + 4} fontSize={11}>{trunc(r.taxon, 24)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

function Forest({ ctx, rows }: { ctx: Ctx; rows: DARow[] }) {
  const narrow = useNarrow();
  const sub = 9, rh = ctx.methods.length * sub + 8, m = { l: narrow ? PHONE_LABEL_W : LABEL_W, r: narrow ? 10 : 30, t: 26, b: 36 };
  const W = narrow ? PHONE_W : 760, H = m.t + rows.length * rh + m.b;
  // approximate 95% CI from effect and p (normal approximation): se = |effect| / z(p)
  const z = (p: number) => { const q = Math.max(1e-300, Math.min(1 - 1e-12, p)) / 2; const t = Math.sqrt(-2 * Math.log(q)); return t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t ** 3); };
  const ci = (e: number, p: number) => { const zz = z(p); const se = zz > 0.01 ? Math.abs(e) / zz : Math.abs(e) + 1; return [e - 1.96 * se, e + 1.96 * se]; };
  const all = rows.flatMap((r) => ctx.methods.filter((mm) => mm.inEffect !== false).map((mm) => ci(r.methods[mm.id].effect, r.methods[mm.id].p)).flat()).filter(Number.isFinite);
  const ex = Math.min(12, Math.max(1, ...all.map(Math.abs))) * 1.02;
  const x = lin(-ex, ex, m.l, W - m.r);
  const clamp = (v: number) => Math.max(-ex, Math.min(ex, v));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Forest plot" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.15 }}>
      {niceTicks(-ex, ex).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{t}</text></g>)}
      <line x1={x(0)} x2={x(0)} y1={m.t} y2={H - m.b} stroke="var(--ink)" />
      {ctx.methods.map((mm, k) => <text key={mm.id} x={W - m.r - 4 - (ctx.methods.length - 1 - k) * (narrow ? 74 : 82)} y={14} textAnchor="end" fontSize={11}><tspan style={{ fill: TAXON_COLORS[k] }}>●</tspan> {mm.short}</text>)}
      {rows.map((r, i) => {
        const y0 = m.t + i * rh;
        return (
          <g key={r.taxon}>
            {i % 2 === 0 && <rect x={m.l} y={y0} width={W - m.l - m.r} height={rh} fill="var(--panel-2)" opacity={0.6} />}
            <TaxonLabel ctx={ctx} r={r} x={m.l - 6} y={y0 + rh / 2 + 4} />
            {ctx.methods.map((mm, k) => {
              const res = r.methods[mm.id];
              if (!Number.isFinite(res.p)) return null;
              const [lo, hi] = ci(res.effect, res.p);
              const yy = y0 + 4 + k * sub + sub / 2;
              const sig = res.q < ctx.st.alpha;
              return (
                <g key={mm.id} onMouseMove={(ev) => showTip(ev, `<b>${esc(r.taxon)}</b><br>${mm.name}: ${effectUnit(mm)} ${fixed(res.effect, 2)} [${fixed(lo, 2)}, ${fixed(hi, 2)}], q ${fmtP(res.q)}<br>${esc(ctx.contrast.a)} ${fmtPct(r.meanA)} → ${esc(ctx.contrast.b)} ${fmtPct(r.meanB)}`)} onMouseLeave={hideTip}>
                  <line x1={x(clamp(lo))} x2={x(clamp(hi))} y1={yy} y2={yy} stroke={TAXON_COLORS[k]} strokeWidth={1.5} />
                  <circle cx={x(clamp(res.effect))} cy={yy} r={3.2} fill={sig ? TAXON_COLORS[k] : 'var(--panel)'} stroke={TAXON_COLORS[k]} strokeWidth={1.4} />
                </g>
              );
            })}
          </g>
        );
      })}
      <text x={narrow ? W / 2 : (m.l + W) / 2} y={H - 4} textAnchor="middle" fontSize={12}>log2 fold change ({narrow ? trunc(ctx.contrast.b, 16) : ctx.contrast.b} / {narrow ? trunc(ctx.contrast.a, 16) : ctx.contrast.a})</text>
    </svg>
  );
}
