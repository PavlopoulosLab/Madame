// Pattern search: which taxa follow a chosen taxon, a numeric variable, or a trend across the groups (the
// "pattern hunter" of MicrobiomeAnalyst). One correlation per taxon, Benjamini–Hochberg across taxa.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { corTest } from '../../lib/methods/integration';
import { download, toTsv } from '../../lib/io/export';
import { bh } from '../../lib/stats/stats';
import { Figure, Seg, esc, fmtP, hideTip, lin, showTip, trunc } from '../../ui';

type Target = { kind: 'taxon'; name: string } | { kind: 'field'; f: string } | { kind: 'trend' };
type Resolved = { kind: 'taxon'; i: number } | { kind: 'field'; f: string } | { kind: 'trend' };

export default function Patterns({ ctx }: { ctx: Ctx }) {
  const { proc, dsAll, levels, st } = ctx;
  const numeric = useMemo(() => dsAll.metaFields.filter((f) => {
    const v = proc.samples.map((s) => dsAll.metadata[s]?.[f]).filter((x) => x !== undefined && x !== '' && x !== 'NA');
    return v.length >= 4 && v.every((x) => Number.isFinite(Number(x))) && new Set(v).size > 2;
  }), [dsAll, proc]);
  // the target taxon is kept by name, so it stays the same taxon when the rank or filters change the list
  const [target, setTarget] = useState<Target>({ kind: 'taxon', name: '' });
  const [method, setMethod] = useState<'spearman' | 'pearson'>('spearman');
  const [scale, setScale] = useState<'clr' | 'rel'>('clr');
  const [order, setOrder] = useState<string[]>(levels);
  // missing values ('NA', empty) are not a step of the trend
  const lv = useMemo(() => { const ok = levels.filter((l) => l !== '' && !/^(na|nan|none)$/i.test(l)); return order.filter((l) => ok.includes(l)).concat(ok.filter((l) => !order.includes(l))); }, [order, levels]);
  const ti = target.kind === 'taxon' ? Math.max(0, proc.taxa.indexOf(target.name)) : -1;
  const t = useMemo<Resolved>(() => target.kind === 'taxon' ? { kind: 'taxon', i: ti } : target, [target, ti]);
  const X = scale === 'clr' ? proc.clr : proc.rel;
  const y = useMemo(() => {
    if (t.kind === 'taxon') return X[t.i];
    if (t.kind === 'field') return proc.samples.map((s) => { const v = dsAll.metadata[s]?.[t.f]; return v === undefined || v === '' ? NaN : Number(v); });
    return proc.samples.map((s) => { const k = lv.indexOf(dsAll.metadata[s]?.[st.groupField] ?? ''); return k >= 0 ? k : NaN; });
  }, [t, X, proc, dsAll, lv, st.groupField]);
  const res = useMemo(() => {
    const rows = X.map((x, i) => ({ i, ...corTest(x, y, method) })).filter((r) => !(t.kind === 'taxon' && r.i === t.i) && Number.isFinite(r.r));
    const q = bh(rows.map((r) => r.p));
    return rows.map((r, k) => ({ ...r, q: q[k] })).sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
  }, [X, y, method, t]);
  const top = res.slice(0, 25);
  const W = 620, rh = 18, ml = 240, H = top.length * rh + 34;
  const x = lin(-1, 1, ml, W - 16);
  const name = t.kind === 'taxon' ? proc.taxa[t.i] : t.kind === 'field' ? t.f : `${st.groupField}: ${lv.join(' → ')}`;
  const sig = res.filter((r) => r.q < st.alpha);
  const value = t.kind === 'taxon' ? `t:${t.i}` : t.kind === 'field' ? `f:${t.f}` : 'trend';
  return (
    <div className="card">
      <h2>Pattern search</h2>
      <p className="lede">Find the taxa that rise and fall with a taxon of interest, with a numeric variable (age, BMI, a metabolite), or with a trend across the groups in an order you set (e.g. healthy → mild → severe). One correlation per taxon, Benjamini–Hochberg across taxa. Correlations of relative data can be spurious; CLR values reduce, but do not remove, that problem.</p>
      <div className="row" style={{ alignItems: 'center', marginBottom: 8 }}>
        <label className="small">Pattern&nbsp;
          <select value={value} onChange={(e) => { const v = e.target.value; setTarget(v === 'trend' ? { kind: 'trend' } : v.startsWith('f:') ? { kind: 'field', f: v.slice(2) } : { kind: 'taxon', name: proc.taxa[+v.slice(2)] ?? '' }); }}>
            <optgroup label="Taxon">{proc.taxa.map((n, i) => <option key={n} value={`t:${i}`}>{trunc(n, 50)}</option>)}</optgroup>
            {numeric.length > 0 && <optgroup label="Numeric variable">{numeric.map((f) => <option key={f} value={`f:${f}`}>{f}</option>)}</optgroup>}
            {levels.length > 1 && <optgroup label="Groups"><option value="trend">Trend across {st.groupField} groups</option></optgroup>}
          </select>
        </label>
        <Seg value={method} options={[{ value: 'spearman', label: 'Spearman' }, { value: 'pearson', label: 'Pearson' }]} onChange={setMethod} />
        <Seg value={scale} options={[{ value: 'clr', label: 'CLR' }, { value: 'rel', label: 'Relative' }]} onChange={setScale} />
      </div>
      {t.kind === 'trend' && (
        <div className="row small" style={{ alignItems: 'center', marginBottom: 8 }}>Order:&nbsp;
          {lv.map((l, k) => <span key={l} className="pill" style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>{k + 1}. {l}
            <button className="btn small" disabled={k === 0} aria-label={`Move ${l} earlier`} onClick={() => { const o = [...lv]; [o[k - 1], o[k]] = [o[k], o[k - 1]]; setOrder(o); }}>↑</button></span>)}
        </div>
      )}
      <Figure title={`Correlated with ${trunc(name, 50)}`} name="pattern_search"
        subtitle={<>{res.length} taxa tested; {sig.length} with q &lt; {st.alpha} ({sig.filter((r) => r.r > 0).length} positive, {sig.filter((r) => r.r < 0).length} negative). The 25 strongest are shown; bold = significant.</>}
        onCsv={() => download('pattern_search.tsv', toTsv(['taxon', method, 'p', 'q', 'n'], res.map((r) => [proc.taxa[r.i], r.r, r.p, r.q, r.n])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Correlation of each taxon with the chosen pattern" style={{ maxWidth: W }}>
          {[-1, -0.5, 0, 0.5, 1].map((v) => <g key={v} className="axis"><line className="gridline" x1={x(v)} x2={x(v)} y1={6} y2={H - 26} /><text x={x(v)} y={H - 12} textAnchor="middle">{v}</text></g>)}
          {top.map((r, k) => (
            <g key={r.i} onMouseMove={(e) => showTip(e, `<b>${esc(proc.taxa[r.i])}</b><br>${method} r = ${r.r.toFixed(3)}<br>p = ${fmtP(r.p)} · q = ${fmtP(r.q)} · n = ${r.n}`)} onMouseLeave={hideTip} onClick={() => ctx.toggle(proc.taxa[r.i])} style={{ cursor: 'pointer' }}>
              <text x={ml - 6} y={10 + k * rh + rh * 0.55} textAnchor="end" fontSize={10.5} fontWeight={r.q < st.alpha ? 700 : 400}>{trunc(proc.taxa[r.i], 36)}</text>
              <rect x={Math.min(x(0), x(r.r))} y={10 + k * rh} width={Math.abs(x(r.r) - x(0))} height={rh - 4} rx={2} fill={r.r > 0 ? 'var(--coral)' : 'var(--teal)'} fillOpacity={r.q < st.alpha ? 0.9 : 0.4} />
            </g>
          ))}
          <text x={(ml + W) / 2} y={H - 1} textAnchor="middle" fontSize={11}>{method === 'spearman' ? 'Spearman ρ' : 'Pearson r'}</text>
        </svg>
      </Figure>
    </div>
  );
}
