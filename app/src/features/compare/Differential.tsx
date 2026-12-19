import { maxOf } from '../../lib/stats/stats';
import { useMemo, useRef, useState } from 'react';
import type { Ctx } from '../../app/context';
import Diagnostics from "./Diagnostics";
import { requiredVotes, voteThreshold, type DARow, type MethodId } from '../../lib/methods/da';
import { download, toTsv } from '../../lib/io/export';
import DiffViews from './DiffViews';
import RBackend from './RBackend';
import validation from '../../data/validation.json';
import validationDesign from '../../data/validation_design.json';
import { Figure, Seg, TaskProgress, diverging, esc, fmtP, fmtPct, hideTip, lin, niceTicks, showTip, trunc, placeLabels } from '../../ui';

type VolMode = 'consensus' | MethodId;

export default function Differential({ ctx }: { ctx: Ctx }) {
  const { da, st } = ctx;
  if (ctx.daStatus.error) return <div className="card" role="alert">{ctx.daStatus.error} <button className="btn" onClick={ctx.daStatus.run}>Retry</button></div>;
  if (!da && ctx.daStatus.busy) return <div className="card"><h2>Differential abundance</h2><TaskProgress label="Running the differential abundance methods" progress={ctx.daStatus.progress} /><button className="btn" onClick={ctx.daStatus.cancel}>Cancel calculation</button></div>;
  if (!da && (ctx.design || (!st.design?.enabled && st.groupA !== st.groupB && ctx.idxA.length >= 2 && ctx.idxB.length >= 2 && ctx.proc.taxa.length > 1))) {
    return <><Diagnostics ctx={ctx} /><button className="btn" onClick={ctx.daStatus.run}>Run differential analysis</button></>;
  }
  if (!da) {
    return <><Diagnostics ctx={ctx} /><div className="card"><h2>Differential abundance</h2><p className="muted">{st.design?.enabled ? 'The design formula could not be fitted: check Compare ▾ in Settings (variable of interest, covariates, missing values).' : 'Pick a grouping field and two groups with at least 2 samples each under Compare ▾ in Settings.'}</p></div></>;
  }
  const nA = ctx.idxA.length, nB = ctx.idxB.length;
  const sigBy = (m: MethodId) => da.filter((r) => r.methods[m].q < st.alpha).length;
  const cons = da.filter((r) => r.call !== 'ns');
  return (
    <>
      <div className="card">
        <h2>Differential abundance: {ctx.contrast.title}</h2>
        {ctx.design ? (
          <p className="lede">Design <code>{ctx.design.d.formula}</code>, coefficient <b>{ctx.design.label}</b>{ctx.contrast.numeric && ctx.st.design?.standardise ? ' (log2 fold change per standard deviation)' : ''}; {ctx.design.d.samples.length} samples with complete metadata{ctx.design.d.dropped ? ` (${ctx.design.d.dropped} dropped)` : ''}, {da.length} {ctx.proc.rank.toLowerCase()}-level taxa. {ctx.proc.isRelative ? 'Relative inputs use CLR regression only.' : ctx.design.d.terms.some(t=>t.type==='block') ? 'The browser prevalence model is excluded because it cannot account for subject blocks.' : 'The prevalence model contributes a vote. Its log-odds effect is excluded from the median.'}</p>
        ) : (
          <p className="lede">{nB} vs {nA} samples, {da.length} {ctx.proc.rank.toLowerCase()}-level taxa. Ranks are also combined with Robust Rank Aggregation (RRA). Need covariates, a continuous variable or paired samples? Switch <b>Compare ▾</b> (Settings) to <b>Design formula</b>.</p>
        )}
        <p className="note"> {ctx.proc.isRelative && 'Relative input. Count models and R submission are disabled. '}{ctx.methods.length === 1 ? 'One model available. Use the individual model results. Consensus calls are disabled.' : 'Exploratory agreement requires at least '+requiredVotes(ctx.methods.length)+' of '+ctx.methods.length+' methods in the same direction.'} The threshold applies within each method. Agreement does not guarantee control of the false discovery rate across consensus calls.</p>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
          {ctx.methods.map((m) => <div key={m.id} className="stat" title={m.desc}><b>{sigBy(m.id)}</b><span>{m.name}</span></div>)}
          {ctx.methods.length>1 && <div className="stat" style={{ background: 'var(--teal-soft)' }}><b>{cons.length}</b><span>consensus ({cons.filter((r) => r.call === 'up').length}↑ {cons.filter((r) => r.call === 'down').length}↓)</span></div>}
        </div>
        {ctx.methods.length>2 && <p className="note">Directional agreement · {ctx.methods.slice(requiredVotes(ctx.methods.length)-1).map((_,i)=>{
          const votes=requiredVotes(ctx.methods.length)+i;
          return '≥ '+votes+' of '+ctx.methods.length+' methods: '+cons.filter(r=>r.nSig>=votes).length+' taxa';
        }).join(' · ')}. Shared confounding can affect every method.</p>}
        {!ctx.design && nA + nB < 12 && <div className="note">Small groups: p-values from rank tests are coarse with fewer than ~6 samples per group.</div>}
      </div>
      <Diagnostics ctx={ctx} />
      {!ctx.proc.isRelative && <div className="card"><RBackend ctx={ctx} /></div>}
      <div className="grid2">
        <div className="card"><Volcano ctx={ctx} da={da} /></div>
        <div className="card"><UpSet ctx={ctx} da={da} /></div>
      </div>
      <div className="card"><MethodsHeatmap ctx={ctx} da={da} /></div>
      <div className="card"><DiffViews ctx={ctx} da={da} /></div>
      <div className="card"><ResultsTable ctx={ctx} da={da} /></div>
      <div className="card">{ctx.design ? <DesignValidation /> : <Validation />}</div>
    </>
  );
}

function Volcano({ ctx, da }: { ctx: Ctx; da: DARow[] }) {
  const { st, selected } = ctx;
  const [mode, setMode] = useState<VolMode>('consensus');
  const [brush, setBrush] = useState<null | { x0: number; y0: number; x1: number; y1: number }>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const active = ctx.methods.length===1 ? ctx.methods[0].id : ctx.methods.some(m => m.id === mode) ? mode : 'consensus';
  const consensus = active === 'consensus';
  const metric = consensus ? 'directional vote threshold' : 'adjusted p';
  const pts = da.map(r => {
    const e = consensus ? r.consensusEffect : r.methods[active].effect;
    const q = consensus ? voteThreshold(r, ctx.methods) : r.methods[active].q;
    return { r, e, q, ly: -Math.log10(Math.max(q, 1e-300)), sig: q < st.alpha };
  }).filter(p => Number.isFinite(p.e) && Number.isFinite(p.ly));
  const W = 520, H = 420, m = { l: 48, r: 14, t: 14, b: 44 };
  const ex = maxOf(pts.map(p => Math.abs(p.e)), 1) * 1.08;
  const ymax = maxOf(pts.map(p => p.ly), 2) * 1.08;
  const x = lin(-ex, ex, m.l, W - m.r), y = lin(0, ymax, H - m.b, m.t);
  const toLocal = (e: React.MouseEvent) => {
    const s = svgRef.current!;
    const pt = s.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(s.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };
  const labelled = [...pts].filter((p) => p.sig).sort((a, b) => b.ly - a.ly).slice(0, 8);
  const finish = () => {
    if (!brush) return;
    const [bx0, bx1] = [Math.min(brush.x0, brush.x1), Math.max(brush.x0, brush.x1)];
    const [by0, by1] = [Math.min(brush.y0, brush.y1), Math.max(brush.y0, brush.y1)];
    if (bx1 - bx0 > 4 && by1 - by0 > 4) {
      const hit = pts.filter((p) => x(p.e) >= bx0 && x(p.e) <= bx1 && y(p.ly) >= by0 && y(p.ly) <= by1).map((p) => p.r.taxon);
      ctx.setSelected(new Set(hit));
    }
    setBrush(null);
  };
  return (
    <Figure title="Volcano plot" name={`volcano_${active}`}
      subtitle={`log2 fold change (${ctx.contrast.b} / ${ctx.contrast.a}) vs −log10 ${metric}. ${da.length - pts.length} omitted without a finite score. Drag a box to select taxa; click a point to toggle it.`}
      tools={<select className="input" style={{ width: 'auto' }} aria-label="Volcano method" value={active} onChange={(e) => setMode(e.target.value as VolMode)}>
        {ctx.methods.length>1 && <option value="consensus">Exploratory agreement</option>}
        {ctx.methods.map((mm) => <option key={mm.id} value={mm.id}>{mm.name}</option>)}
      </select>}>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Volcano plot" style={{ touchAction: 'none', userSelect: 'none' }}
        onMouseDown={(e) => { const p = toLocal(e); setBrush({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }); }}
        onMouseMove={(e) => { if (brush) { const p = toLocal(e); setBrush({ ...brush, x1: p.x, y1: p.y }); } }}
        onMouseUp={finish} onMouseLeave={() => setBrush(null)}>
        {niceTicks(-ex, ex).map((t) => <g key={'x' + t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 16} textAnchor="middle">{t}</text></g>)}
        {niceTicks(0, ymax).map((t) => <g key={'y' + t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
        <line x1={m.l} x2={W - m.r} y1={y(-Math.log10(st.alpha))} y2={y(-Math.log10(st.alpha))} stroke="var(--amber)" strokeDasharray="5 4" />
        <text x={W - m.r} y={y(-Math.log10(st.alpha)) - 4} textAnchor="end" fontSize={10} style={{ fill: 'var(--amber)' }}>Cutoff {st.alpha}</text>
        <line x1={x(0)} x2={x(0)} y1={m.t} y2={H - m.b} stroke="var(--line-strong)" />
        <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={12}>log2 fold change</text>
        <text transform={`translate(13,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>−log10 {metric}</text>
        <text x={m.l + 4} y={m.t + 10} fontSize={11} style={{ fill: 'var(--teal)' }}>← higher in {trunc(ctx.contrast.a, 14)}</text>
        <text x={W - m.r - 4} y={m.t + 10} fontSize={11} textAnchor="end" style={{ fill: 'var(--coral)' }}>higher in {trunc(ctx.contrast.b, 14)} →</text>
        {pts.map((p) => {
          const isSel = selected.has(p.r.taxon);
          const col = !p.sig ? 'var(--line-strong)' : p.e > 0 ? 'var(--coral)' : 'var(--teal)';
          return (
            <circle key={p.r.taxon} cx={x(p.e)} cy={y(p.ly)} r={isSel ? 6.5 : 4.5} fill={col} fillOpacity={p.sig ? 0.85 : 0.6} stroke={isSel ? 'var(--ink)' : 'var(--panel)'} strokeWidth={isSel ? 2 : 0.8} style={{ cursor: 'pointer' }}
              onMouseDown={(e) => e.stopPropagation()} onClick={() => ctx.toggle(p.r.taxon)}
              onMouseMove={(e) => showTip(e, `<b>${esc(p.r.taxon)}</b><br>log2FC ${p.e.toFixed(2)} · ${metric} ${fmtP(p.q)}<br>${esc(ctx.contrast.a)} ${fmtPct(p.r.meanA)} → ${esc(ctx.contrast.b)} ${fmtPct(p.r.meanB)}<br>${p.r.nSig}/${ctx.methods.length} methods agree`)} onMouseLeave={hideTip} />
          );
        })}
        {placeLabels(labelled.map((p) => ({ key: p.r.taxon, x: x(p.e), y: y(p.ly), text: trunc(p.r.taxon, 22), side: p.e > 0 ? 'right' : 'left' })), { x0: m.l, x1: W - m.r, y0: m.t + 14, y1: H - m.b }, pts.filter((p) => p.sig).map((p) => ({ x: x(p.e), y: y(p.ly), r: 4.5 })))
          .map((l) => <g key={'l' + l.key} style={{ pointerEvents: 'none' }}>
            {l.moved && <line x1={l.px} y1={l.py} x2={l.anchor === 'start' ? l.x - 2 : l.x + 2} y2={l.y - 3} stroke="var(--muted)" strokeWidth={0.6} />}
            <text x={l.x} y={l.y} fontSize={10} textAnchor={l.anchor} style={{ paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 3 }}>{l.text}</text>
          </g>)}
        {brush && <rect x={Math.min(brush.x0, brush.x1)} y={Math.min(brush.y0, brush.y1)} width={Math.abs(brush.x1 - brush.x0)} height={Math.abs(brush.y1 - brush.y0)} fill="var(--focus)" fillOpacity={0.12} stroke="var(--focus)" />}
      </svg>
      <div className="row" style={{ marginTop: 6 }}>
        <button className="btn small" onClick={() => ctx.setSelected(new Set(da.filter((r) => r.call === 'up').map((r) => r.taxon)))}>Select consensus ↑</button>
        <button className="btn small" onClick={() => ctx.setSelected(new Set(da.filter((r) => r.call === 'down').map((r) => r.taxon)))}>Select consensus ↓</button>
        <button className="btn small" onClick={() => ctx.setSelected(new Set(da.filter((r) => r.call !== 'ns').map((r) => r.taxon)))}>Select all hits</button>
      </div>
    </Figure>
  );
}

function UpSet({ ctx, da }: { ctx: Ctx; da: DARow[] }) {
  const { st } = ctx;
  const sets = ctx.methods.map((m) => new Set(da.filter((r) => r.methods[m.id].q < st.alpha).map((r) => r.taxon)));
  const combos = useMemo(() => {
    const map = new Map<string, string[]>();
    da.forEach((r) => {
      const key = ctx.methods.map((_, k) => (sets[k].has(r.taxon) ? '1' : '0')).join('');
      if (key.includes('1')) { if (!map.has(key)) map.set(key, []); map.get(key)!.push(r.taxon); }
    });
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [da, st.alpha]);
  const W = 520, m = { l: 150, t: 16 }, barH = 150, rowH = 24;
  const H = m.t + barH + 14 + ctx.methods.length * rowH + 16;
  const colW = Math.min(36, (W - m.l - 10) / Math.max(1, combos.length));
  const maxC = Math.max(1, ...combos.map((c) => c[1].length));
  const maxS = Math.max(1, ...sets.map((s) => s.size));
  const yb = lin(0, maxC, m.t + barH, m.t);
  return (
    <Figure title="Agreement between methods (UpSet)" name="upset"
      subtitle="Taxa significant per method and their overlaps. Click a bar to select that intersection."
      onCsv={() => download('upset.tsv', toTsv(['methods', 'n', 'taxa'], combos.map(([k, t]) => [ctx.methods.filter((_, i) => k[i] === '1').map((mm) => mm.short).join('+'), t.length, t.join(';')])))}>
      {combos.length === 0 ? <p className="muted">No method finds significant taxa at FDR &lt; {st.alpha}.</p> : (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="UpSet plot">
          {niceTicks(0, maxC, 4).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W} y1={yb(t)} y2={yb(t)} /><text x={m.l - 6} y={yb(t) + 4} textAnchor="end">{t}</text></g>)}
          {combos.map(([key, taxa], c) => {
            const cx = m.l + c * colW + colW / 2;
            const on = ctx.methods.map((_, k) => key[k] === '1');
            const all = on.every(Boolean);
            return (
              <g key={key} style={{ cursor: 'pointer' }} onClick={() => ctx.setSelected(new Set(taxa))}
                onMouseMove={(e) => showTip(e, `<b>${taxa.length} taxa</b> · ${ctx.methods.filter((_, k) => on[k]).map((mm) => mm.short).join(' ∩ ')}<br>${taxa.slice(0, 12).map(esc).join(', ')}${taxa.length > 12 ? '…' : ''}`)} onMouseLeave={hideTip}>
                <rect x={cx - colW * 0.35} width={colW * 0.7} y={yb(taxa.length)} height={yb(0) - yb(taxa.length)} fill={all ? 'var(--teal)' : 'var(--violet)'} rx={2} />
                <text x={cx} y={yb(taxa.length) - 3} textAnchor="middle" fontSize={10}>{taxa.length}</text>
                {ctx.methods.map((_, k) => <circle key={k} cx={cx} cy={m.t + barH + 14 + k * rowH + rowH / 2} r={5.5} fill={on[k] ? 'var(--ink)' : 'var(--line)'} />)}
                {(() => { const ks = on.map((o, k) => (o ? k : -1)).filter((k) => k >= 0); return ks.length > 1 ? <line x1={cx} x2={cx} y1={m.t + barH + 14 + ks[0] * rowH + rowH / 2} y2={m.t + barH + 14 + ks[ks.length - 1] * rowH + rowH / 2} stroke="var(--ink)" strokeWidth={2} /> : null; })()}
              </g>
            );
          })}
          {ctx.methods.map((mm, k) => {
            const yy = m.t + barH + 14 + k * rowH;
            const w = (sets[k].size / maxS) * 50;
            return (
              <g key={mm.id}>
                <rect x={m.l - 8 - w} y={yy + 6} width={w} height={rowH - 12} fill="var(--line-strong)" />
                <text x={m.l - 62} y={yy + rowH / 2 + 4} textAnchor="end" fontSize={11}>{mm.short} ({sets[k].size})</text>
              </g>
            );
          })}
        </svg>
      )}
    </Figure>
  );
}

function MethodsHeatmap({ ctx, da }: { ctx: Ctx; da: DARow[] }) {
  const { st, selected } = ctx;
  const rows = useMemo(() => {
    const hits = da.filter((r) => ctx.methods.some((m) => r.methods[m.id].q < st.alpha) || selected.has(r.taxon));
    const base = hits.length ? hits : [...da].sort((a, b) => a.rra - b.rra).slice(0, 20);
    return [...base].sort((a, b) => b.consensusEffect - a.consensusEffect).slice(0, 60);
  }, [da, st.alpha, selected]);
  const cols = [...ctx.methods.map((m) => ({ id: m.id as string, name: m.short })), { id: 'consensus', name: 'Consensus' }];
  const lim = maxOf(rows.flatMap((r) => ctx.methods.map((m) => Math.abs(r.methods[m.id].effect))), 1);
  const cw = 74, rh = 15;
  const m = { l: 220, t: 34, r: 140 };
  const W = m.l + cols.length * cw + m.r, H = m.t + rows.length * rh + 40;
  return (
    <Figure title="Methods × taxa" name="methods_heatmap"
      subtitle={`Effect size (log2 fold change) per method; ● = FDR < ${st.alpha}. Rows are taxa called by any method, ordered by consensus effect. Disagreement between methods is itself a result.`}
      onCsv={() => download('methods_x_taxa.tsv', toTsv(['taxon', ...ctx.methods.flatMap((mm) => [`${mm.short}_log2FC`, `${mm.short}_q`]), 'consensus_log2FC', 'n_methods_sig', 'RRA_q', 'call'], rows.map((r) => [r.taxon, ...ctx.methods.flatMap((mm) => [r.methods[mm.id].effect, r.methods[mm.id].q]), r.consensusEffect, r.nSig, r.rraQ, r.call])))}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Methods by taxa heatmap" className={W > 1000 ? 'fixed' : ''}>
        {cols.map((c, k) => <text key={c.id} x={m.l + k * cw + cw / 2} y={m.t - 10} textAnchor="middle" fontSize={11} fontWeight={c.id === 'consensus' ? 700 : 500}>{c.name}</text>)}
        {rows.map((r, i) => {
          const yy = m.t + i * rh;
          const isSel = selected.has(r.taxon);
          return (
            <g key={r.taxon}>
              <text x={m.l - 6} y={yy + rh * 0.75} textAnchor="end" fontSize={11} fontWeight={isSel ? 700 : 400} style={{ cursor: 'pointer', fill: isSel ? 'var(--teal)' : undefined }} onClick={() => ctx.toggle(r.taxon)}>{trunc(r.taxon, 34)}</text>
              {cols.map((c, k) => {
                const e = c.id === 'consensus' ? r.consensusEffect : r.methods[c.id as MethodId].effect;
                const q = c.id === 'consensus' ? r.rraQ : r.methods[c.id as MethodId].q;
                const sig = c.id === 'consensus' ? r.call !== 'ns' : q < st.alpha;
                return (
                  <g key={c.id} onMouseMove={(ev) => showTip(ev, `<b>${esc(r.taxon)}</b><br>${c.name}: log2FC ${e.toFixed(2)}, q ${fmtP(q)}`)} onMouseLeave={hideTip}>
                    <rect x={m.l + k * cw + (c.id === 'consensus' ? 6 : 0)} y={yy} width={cw - 1.5} height={rh - 1.5} fill={diverging(e / lim)} />
                    {sig && <circle cx={m.l + k * cw + cw / 2 + (c.id === 'consensus' ? 3 : 0)} cy={yy + rh / 2} r={2.6} fill="#0F172A" />}
                  </g>
                );
              })}
              <text x={m.l + cols.length * cw + 14} y={yy + rh * 0.75} fontSize={10} style={{ fill: 'var(--muted)' }}>{r.nSig}/{ctx.methods.length} · {r.call === 'ns' ? '' : r.call === 'up' ? '↑ ' + trunc(ctx.contrast.b, 10) : '↓ ' + trunc(ctx.contrast.b, 10)}</text>
            </g>
          );
        })}
        <defs><linearGradient id="mx-grad">{Array.from({ length: 11 }, (_, k) => <stop key={k} offset={`${k * 10}%`} stopColor={diverging(k / 5 - 1)} />)}</linearGradient></defs>
        <rect x={m.l} y={H - 26} width={160} height={9} fill="url(#mx-grad)" />
        <text x={m.l} y={H - 4} fontSize={10}>−{lim.toFixed(1)}</text>
        <text x={m.l + 80} y={H - 4} fontSize={10} textAnchor="middle">0</text>
        <text x={m.l + 160} y={H - 4} fontSize={10} textAnchor="end">+{lim.toFixed(1)} log2FC</text>
      </svg>
    </Figure>
  );
}

type SortKey = 'taxon' | 'consensusEffect' | 'rra' | 'nSig' | 'meanA' | 'meanB' | MethodId;

function ResultsTable({ ctx, da }: { ctx: Ctx; da: DARow[] }) {
  const { st, selected } = ctx;
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'rra', dir: 1 });
  const [onlyHits, setOnlyHits] = useState(false);
  const val = (r: DARow, k: SortKey) => (k in r.methods ? r.methods[k as MethodId].q : (r as unknown as Record<string, number | string>)[k]);
  const rows = [...da].filter((r) => !onlyHits || r.call !== 'ns').sort((a, b) => {
    const x = val(a, sort.k), y = val(b, sort.k);
    return (typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number)) * sort.dir;
  });
  const th = (k: SortKey, label: string) => <th onClick={() => setSort({ k, dir: sort.k === k ? (-sort.dir as 1 | -1) : 1 })}>{label}{sort.k === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}</th>;
  const exportAll = () => download(`differential_${ctx.contrast.b}_vs_${ctx.contrast.a}.tsv`, toTsv(
    ['taxon', 'lineage', `mean_${ctx.contrast.a}`, `mean_${ctx.contrast.b}`, 'prevalence', ...ctx.methods.flatMap((m) => [`${m.short}_log2FC`, `${m.short}_p`, `${m.short}_q`]), 'consensus_log2FC', 'n_methods_sig', 'RRA_rho', 'RRA_q', 'call'],
    da.map((r) => [r.taxon, r.lineage.join(';'), r.meanA, r.meanB, r.prevalence, ...ctx.methods.flatMap((m) => [r.methods[m.id].effect, r.methods[m.id].p, r.methods[m.id].q]), r.consensusEffect, r.nSig, r.rra, r.rraQ, r.call])));
  return (
    <>
      <div className="figure-head">
        <div><h2>All results</h2><p className="lede" style={{ margin: 0 }}>q = Benjamini–Hochberg FDR per method. Click a row to select the taxon.</p></div>
        <div className="figure-tools">
          <label className="small"><input type="checkbox" checked={onlyHits} onChange={(e) => setOnlyHits(e.target.checked)} /> consensus hits only</label>
          <button className="btn small" onClick={exportAll}>Download TSV</button>
        </div>
      </div>
      <div className="scroll">
        <table className="data" data-nosort>
          <thead><tr>{th('taxon', 'Taxon')}{th('meanA', ctx.contrast.a)}{th('meanB', ctx.contrast.b)}{th('consensusEffect', 'log2FC')}{ctx.methods.map((m) => <th key={m.id} onClick={() => setSort({ k: m.id, dir: sort.k === m.id ? (-sort.dir as 1 | -1) : 1 })} title={m.desc}>{m.short} q</th>)}{th('nSig', 'agree')}{th('rra', 'RRA q')}<th>call</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.taxon} className={selected.has(r.taxon) ? 'sel' : ''} onClick={() => ctx.toggle(r.taxon)} style={{ cursor: 'pointer' }}>
                <td title={r.lineage.join(' › ')}><b>{trunc(r.taxon, 36)}</b></td>
                <td>{fmtPct(r.meanA)}</td><td>{fmtPct(r.meanB)}</td>
                <td style={{ color: r.consensusEffect > 0 ? 'var(--coral)' : 'var(--teal)' }}>{r.consensusEffect.toFixed(2)}</td>
                {ctx.methods.map((m) => <td key={m.id} style={{ fontWeight: r.methods[m.id].q < st.alpha ? 700 : 400 }}>{fmtP(r.methods[m.id].q)}</td>)}
                <td>{r.nSig}/{ctx.methods.length}</td><td>{fmtP(r.rraQ)}</td>
                <td>{r.call !== 'ns' && <span className={'pill ' + r.call}>{r.call === 'up' ? '↑' : '↓'} {trunc(ctx.contrast.b, 12)}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="note info" style={{ marginTop: 12 }}>
        <button className="btn small" onClick={()=>ctx.goto('enrichment')}>Explore taxon sets</button>{' '}
        <button className="btn small" onClick={()=>ctx.goto('code')}>Review methods and export</button>
      </div>
    </>
  );
}

/** Validation of the browser methods against their reference R implementations (numbers from validation/REPORT.md). */
function Validation() {
  const v = validation;
  const ald = v.methods.find((m) => m.method.startsWith('ALDEx2'))!;
  return (
    <>
      <h2>Validated against the reference R packages</h2>
      <p className="lede">Each browser method was run on the same count tables as its R reference: {v.datasets.length} datasets ({v.datasets.join(', ')}), {v.reference}. Worst case over all datasets shown. Reproduce with <code>validation/run_all.sh</code>; full report in <code>validation/REPORT.md</code> ({v.generated}).</p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>MADAME method vs reference</th><th>min effect r</th><th>min −log10 p ρ</th><th>min κ (FDR &lt; 0.05 calls)</th></tr></thead>
          <tbody>{v.methods.map((m) => <tr key={m.method}><td>{m.method}</td><td>{m.minEffectR.toFixed(4)}</td><td>{m.minLogpRho.toFixed(4)}</td><td>{m.minKappa.toFixed(3)}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="small muted">ALDEx2 is stochastic: two runs of ALDEx2 itself agree with κ ≥ {v.aldexSeedNoise.minKappa.toFixed(3)} and effect r ≥ {v.aldexSeedNoise.minEffectR.toFixed(4)} (median over 5 seeds), so the ALDEx2-like gap (κ ≥ {ald.minKappa.toFixed(3)}) is Monte Carlo noise. CLR-t, Wilcoxon and LinDA-like are numerically identical to R.</p>
      <h3>Accuracy on the simulated IBD example (known truth)</h3>
      <div className="row small">{v.simulation.filter((x) => x.method.startsWith('MADAME') || x.method.includes('ANCOM')).map((x) => <span key={x.method} className="pill">{x.method.replace('MADAME ', '')}: sensitivity {x.sensitivity.toFixed(2)}, FDR {x.fdr.toFixed(2)}</span>)}</div>
      <p className="small muted">The browser methods share a known weakness of CLR- and proportion-based tests: when some taxa collapse, others appear to rise in relative terms (6 false &ldquo;up&rdquo; calls in the simulation, the same in R). ANCOM-BC2, which estimates sample-specific bias, avoided them; run it from the generated R script when this matters.</p>
    </>
  );
}

/** Validation of the design-formula methods (numbers from validation/design/agreement.tsv). */
function DesignValidation() {
  const v = validationDesign;
  return (
    <>
      <h2>Validated against R</h2>
      <p className="lede">Each design method was compared with its R reference on {v.designs.length} designs: {v.designs.join('; ')}. Worst case over the designs shown ({v.generated}; <code>validation/design/</code>).</p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>MADAME method vs reference</th><th>min effect r</th><th>max |Δ effect|</th><th>min −log10 p ρ</th><th>min κ (FDR &lt; 0.05)</th></tr></thead>
          <tbody>{v.methods.map((m) => <tr key={m.method}><td>{m.method}</td><td>{m.minEffectR.toFixed(4)}</td><td>{m.maxEffectDiff.toExponential(1)}</td><td>{m.minLogpRho.toFixed(4)}</td><td>{m.minKappa.toFixed(3)}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="small muted">CLR linear model, prevalence logistic and LinDA match lm(), glm(binomial) and MicrobiomeStat::linda(formula) to numerical precision. ALDEx2-glm-like is stochastic (Monte Carlo), as aldex.glm itself: {v.aldexNote}</p>
    </>
  );
}
