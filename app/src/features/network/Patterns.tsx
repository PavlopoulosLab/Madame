// Pattern search: which taxa follow a chosen taxon, a numeric variable, or a trend across the groups (the
// "pattern hunter" of MicrobiomeAnalyst). One correlation per taxon, Benjamini–Hochberg across taxa.
import { useMemo } from 'react';
import { oneOf, useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { sortLevels } from '../../lib/core/defaults';
import { isMissing } from '../../lib/core/missing';
import { correlateAll } from '../../lib/methods/patterns';
import { download, toTsv } from '../../lib/io/export';
import { LARGE, idOf, useQuickTask } from '../../workers/useTask';
import { About, Empty, Field, Figure, Pending, Seg, esc, fmtP, hideTip, lin, showTip, trunc, PHONE_W, phoneName, useNarrow } from '../../ui';
import { moveFocus } from '../integrate/AddFiles';
import FigureFields from './FigureFields';

type Target = { kind: 'taxon'; name: string } | { kind: 'field'; f: string } | { kind: 'trend' };
type Resolved = { kind: 'taxon'; i: number } | { kind: 'field'; f: string } | { kind: 'trend' };

/** for a variable or a trend that the data do not have any more */
const FIRST: Target = { kind: 'taxon', name: '' };

export default function Patterns({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { proc, dsAll, levels, st } = ctx;
  const numeric = useMemo(() => dsAll.metaFields.filter((f) => {
    const v = proc.samples.map((s) => dsAll.metadata[s]?.[f]).filter((x) => !isMissing(x));
    return v.length >= 4 && v.every((x) => Number.isFinite(Number(x))) && new Set(v).size > 2;
  }), [dsAll, proc]);
  // the target taxon is kept by name, so it stays the same taxon when the rank or filters change the list
  const [chosen, setTarget] = useKept<Target>('patterns target', { kind: 'taxon', name: ctx.focused.taxa }, (v) => ['taxon', 'field', 'trend'].includes(v.kind));
  const [method, setMethod] = useKept<'spearman' | 'pearson'>('patterns method', 'spearman', oneOf('spearman', 'pearson'));
  const [scale, setScale] = useKept<'clr' | 'rel'>('patterns scale', 'clr', oneOf('clr', 'rel'));
  const [order, setOrder] = useKept<string[]>('patterns groups', []); // as moved by the user; other groups follow in their own order
  // missing values are not a step of the trend; groups that differ by a number only (day 0, day 14) have an order of their own, others start with the two compared ones
  const lv = useMemo(() => { const named = levels.filter((l) => !isMissing(l)), ok = new Set(named.map((l) => l.replace(/-?[\d.]+/g, '#'))).size === 1 ? sortLevels(named) : named; return order.filter((l) => ok.includes(l)).concat(ok.filter((l) => !order.includes(l))); }, [order, levels]);
  const target = (chosen.kind === 'field' && !numeric.includes(chosen.f)) || (chosen.kind === 'trend' && lv.length < 2) ? FIRST : chosen;
  const ti = target.kind === 'taxon' ? Math.max(0, proc.taxa.indexOf(target.name)) : -1;
  const t = useMemo<Resolved>(() => target.kind === 'taxon' ? { kind: 'taxon', i: ti } : target, [target, ti]);
  const X = scale === 'clr' ? proc.clr : proc.rel;
  const y = useMemo(() => {
    if (t.kind === 'taxon') return X[t.i];
    if (t.kind === 'field') return proc.samples.map((s) => { const v = dsAll.metadata[s]?.[t.f]; return isMissing(v) ? NaN : Number(v); });
    return proc.samples.map((s) => { const k = lv.indexOf(dsAll.metadata[s]?.[st.groupField] ?? ''); return k >= 0 ? k : NaN; });
  }, [t, X, proc, dsAll, lv, st.groupField]);
  const { data, task } = useQuickTask('correlateAll', () => ({ X, y, method, skip: t.kind === 'taxon' ? t.i : -1 }), JSON.stringify([idOf(X), idOf(y), method, t.kind === 'taxon' ? t.i : -1]), proc.taxa.length > LARGE ? null : correlateAll);
  const res = data ?? [];
  const top = res.slice(0, 25);
  const W = narrow ? PHONE_W : 760, rh = 19, ml = narrow ? 118 : 250, H = top.length * rh + 40;
  const x = lin(-1, 1, ml, W - 16);
  const name = t.kind === 'taxon' ? proc.taxa[t.i] : t.kind === 'field' ? t.f : `${st.groupField}: ${lv.join(', ')}`;
  const sig = res.filter((r) => r.q < st.alpha);
  const value = t.kind === 'taxon' ? `t:${t.i}` : t.kind === 'field' ? `f:${t.f}` : 'trend';
  return (
    <div className="card">
      <Figure title={`Correlated with ${trunc(name, 50)}`} name="pattern_search"
        subtitle={data && <>{sig.length} of {res.length} taxa tested have q &lt; {st.alpha} ({sig.filter((r) => r.r > 0).length} positive, {sig.filter((r) => r.r < 0).length} negative). {res.length > top.length ? `The ${top.length} strongest are shown; bold` : 'Bold'} = significant.</>}
        tools={<>
        <FigureFields>
          <Field label="Find taxa that follow">
            <select value={value} onChange={(e) => { const v = e.target.value; if (v.startsWith('t:')) ctx.focus('taxa', proc.taxa[+v.slice(2)] ?? '', true); setTarget(v === 'trend' ? { kind: 'trend' } : v.startsWith('f:') ? { kind: 'field', f: v.slice(2) } : { kind: 'taxon', name: proc.taxa[+v.slice(2)] ?? '' }); }}>
              {lv.length > 1 && <optgroup label="Groups"><option value="trend">Trend over {trunc(st.groupField, 18)}</option></optgroup>}
              {numeric.length > 0 && <optgroup label="Numeric variable">{numeric.map((f) => <option key={f} value={`f:${f}`}>{f}</option>)}</optgroup>}
              <optgroup label="Taxon">{proc.taxa.map((n, i) => <option key={n} value={`t:${i}`}>{trunc(n, 50)}</option>)}</optgroup>
            </select>
          </Field>
          <Field label="Correlation"><Seg value={method} options={[{ value: 'spearman', label: 'Spearman' }, { value: 'pearson', label: 'Pearson' }]} onChange={setMethod} /></Field>
          <Field label="Abundance"><Seg value={scale} options={[{ value: 'clr', label: 'CLR' }, { value: 'rel', label: 'Relative' }]} onChange={setScale} /></Field>
        </FigureFields>
        {t.kind === 'trend' && (
          <div className="row small" style={{ flex: '1 1 100%' }} role="group" aria-label="Order of the groups">
            <span className="lbl">Order of the groups</span>
            {lv.map((l, k) => <span key={l} className="pill">{k + 1}. {l}
              {k > 0 && <button type="button" className="link-btn" aria-label={`Move ${l} earlier`} onClick={(e) => { const o = [...lv]; [o[k - 1], o[k]] = [o[k], o[k - 1]]; setOrder(o); if (k === 1) moveFocus(e.currentTarget, '[aria-label="Order of the groups"] button'); }}>move up</button>}</span>)}
          </div>
        )}
        </>}
        onCsv={!data ? undefined : () => download('pattern_search.tsv', toTsv(['taxon', method, 'p', 'q', 'n'], res.map((r) => [proc.taxa[r.i], r.r, r.p, r.q, r.n])))}>
        {!data ? <Pending task={task} label="Comparing every taxon with the pattern" /> : !res.length ? <Empty text="No taxon can be tested here: a correlation needs at least four samples with a value, and values that differ between them." /> : <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Correlation of each taxon with the chosen pattern" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.15 }}>
          {[-1, -0.5, 0, 0.5, 1].map((v) => <g key={v} className="axis"><line className="gridline" x1={x(v)} x2={x(v)} y1={6} y2={H - 32} /><text x={x(v)} y={H - 18} textAnchor="middle">{v}</text></g>)}
          {top.map((r, k) => (
            <g key={r.i} onMouseMove={(e) => showTip(e, `<b>${esc(proc.taxa[r.i])}</b><br>${method} r = ${r.r.toFixed(3)}<br>p = ${fmtP(r.p)}, q = ${fmtP(r.q)}, n = ${r.n}`)} onMouseLeave={hideTip} onClick={() => ctx.toggle(proc.taxa[r.i])} style={{ cursor: 'pointer' }}>
              <text x={ml - 6} y={10 + k * rh + rh * 0.55} textAnchor="end" fontSize={11.5} fontWeight={r.q < st.alpha ? 700 : 400}>{narrow ? phoneName(proc.taxa[r.i]) : trunc(proc.taxa[r.i], 36)}</text>
              <rect x={Math.min(x(0), x(r.r))} y={10 + k * rh} width={Math.abs(x(r.r) - x(0))} height={rh - 4} rx={2} fill={r.r > 0 ? '#0EA5E9' : '#E11D48'} fillOpacity={r.q < st.alpha ? 0.9 : 0.4} />
            </g>
          ))}
          <text x={(ml + W) / 2} y={H - 2} textAnchor="middle" fontSize={11}>{method === 'spearman' ? 'Spearman ρ' : 'Pearson r'}</text>
        </svg>}
      </Figure>
      <About>
        <p>Finds the taxa that rise and fall with a taxon of interest, with a numeric variable (age, BMI, a metabolite), or with a trend across the groups in an order you set (e.g. healthy, mild, severe). One correlation per taxon, Benjamini–Hochberg across taxa.</p>
        <p>Correlations of relative data can be spurious; CLR values reduce, but do not remove, that problem.</p>
      </About>
    </div>
  );
}
