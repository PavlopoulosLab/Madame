// The taxa behind the predictions: the most important ones of one model, and how often the models of the left-out studies agree on a taxon.
import { useMemo, type ReactNode } from 'react';
import type { Ctx } from '../../../app/context';
import { oneOf, useKept } from '../../../app/kept';
import { download } from '../../../lib/io/export';
import { figureTable, type Note } from '../../../lib/io/figureTable';
import { SELECTION_RULE, crossSelection, type CrossOutput } from '../../../lib/ml/crossStudy';
import { TOP, basisOf, stability } from '../../../lib/ml/stability';
import type { ModelId, ModelRun } from '../../../lib/ml/types';
import { Figure, Hint, PHONE_W, Seg, esc, phoneName, trunc, useNarrow } from '../../../ui';
import { useRoving } from '../../overlap/roving';
import { choiceText, crossNotes, shortTaxon, wordsOf } from './CrossText';
import { modelInfo } from './models';
import { num } from './sentences';

const BASIS = { weight: 'weight on the standardised scale', native: 'share of the gain of all splits (impurity), from training', permutation: 'fall of the AUROC in the test study when the taxon is shuffled there' };

/** Most important taxa of the model of one square. */
export function CrossTop({ ctx, out, run, groups, notes, repeated }: { ctx: Ctx; out: CrossOutput; run: ModelRun; groups: [string, string]; notes: Note[]; repeated: boolean }) {
  const narrow = useNarrow(), rows = useMemo(() => stability(run), [run]), by = basisOf(run), basis = by ? wordsOf(out)(BASIS[by]) : 'none', top = rows.filter((r) => r.selected > 0 && r.median !== 0).slice(0, 15), box = useRoving<SVGSVGElement>(top.length, '.cross-row', 'y');
  const W = narrow ? PHONE_W : 420, L = narrow ? 118 : 200, rh = 22, H = 8 + top.length * rh + 8, lim = Math.max(1e-9, ...top.map((r) => Math.abs(r.median)));
  const ink = (s: number) => (by !== 'weight' ? 'var(--violet)' : s > 0 ? 'var(--coral)' : 'var(--teal)'), toward = (s: number) => (by === 'weight' ? `, points to ${groups[s > 0 ? 1 : 0]}` : '');
  const save = () => download('ml_cross_taxa.tsv', figureTable([['figure', 'Most important taxa'], ...notes, ['importance', basis], ['rank', '1 is the most important; median over the fitted models']], ['taxon', 'median_rank', 'importance', 'share_of_models_that_use_it', 'direction'], rows.map((r) => [r.feature, r.medianRank, r.median, r.selected, by === 'weight' ? (r.median > 0 ? groups[1] : r.median < 0 ? groups[0] : 'none') : 'no direction'])));
  return (
    <Figure title="Most important taxa" name="ml_cross_taxa" onCsv={save} subtitle={<>{by === 'weight' ? <>Coral points to {groups[1]}, teal to {groups[0]}. </> : 'This model gives no direction. '}Click a taxon to select it. <Hint>Length: {basis}{repeated ? ', median over the models of the folds' : ''}. Only the order can be compared between models, not the values. Taxa that rise and fall together share their importance, so a taxon further down can carry the same information.</Hint></>}>
      {top.length ? <svg ref={box.box} viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`${top.length} most important taxa`} className="small-plot" style={{ maxWidth: 480 }}>
        {top.map((r, i) => <g key={r.feature} className="roving cross-row" {...box.mark(i, () => ctx.toggle(r.feature), () => `<b>${esc(r.feature)}</b><br>rank ${+r.medianRank.toFixed(1)}, ${by ? basis : ''} ${num(r.median)}${esc(toward(r.median))}${repeated ? `<br>used by ${Math.round(100 * r.selected)}% of the models` : ''}`)} aria-pressed={ctx.selected.has(r.feature)} aria-label={`${r.feature}, rank ${i + 1}${toward(r.median)}`}>
          <rect className="roving-hit" x={0} y={8 + i * rh} width={W} height={rh} rx={4} fill="transparent" />
          <text x={L - 8} y={8 + i * rh + 15} textAnchor="end" fontSize={12} fontWeight={ctx.selected.has(r.feature) ? 700 : 400}>{narrow ? phoneName(shortTaxon(r.feature)) : trunc(r.feature, 30)}</text>
          <rect x={L} y={8 + i * rh + 4} width={Math.max(1.5, ((W - L - 30) * Math.abs(r.median)) / lim)} height={rh - 8} rx={2} fill={ink(r.median)} />
          {by === 'weight' && <text x={L + Math.max(1.5, ((W - L - 30) * Math.abs(r.median)) / lim) + 5} y={8 + i * rh + 15} fontSize={12} style={{ fill: 'var(--muted)' }}>{r.median > 0 ? '+' : '−'}</text>}
        </g>)}
      </svg> : <p className="small">The model uses no taxon: it found nothing that helps in training, and gives every sample the same probability.</p>}
    </Figure>
  );
}

/** One row per taxon, one mark per left-out study. */
export function CrossAgreement({ ctx, out, model, models }: { ctx: Ctx; out: CrossOutput; model: ModelId; models: ReactNode }) {
  const say = wordsOf(out), narrow = useNarrow(), k = out.cells.filter((c) => c.scheme === 'loso' && c.runs.some((r) => r.id === model && !r.error)).length, [min, setMin] = useKept<'all' | 'most' | 'any'>('view ml cross agree', 'most', oneOf('all', 'most', 'any')), all = useMemo(() => crossSelection(out, model), [out, model]);
  const sparse = model === 'lasso' || model === 'enet', rule = sparse ? SELECTION_RULE.sparse : SELECTION_RULE.other(TOP), mean = (t: (typeof all)[number]) => { const r = t.studies.map((s) => s.rank).filter(Number.isFinite); return r.reduce((a, b) => a + b, 0) / r.length; };
  const need = min === 'all' ? k : min === 'most' ? Math.floor(k / 2) + 1 : 1, rows = all.filter((t) => t.selected >= need).sort((a, b) => b.selected - a.selected || mean(a) - mean(b)), shown = rows.slice(0, 30), names = all[0]?.studies.map((s) => s.leftOut) ?? [];
  const box = useRoving<SVGSVGElement>(shown.length, '.cross-row', 'y'), L = narrow ? 118 : 230, w = narrow ? Math.max(26, Math.floor((PHONE_W - L - 46) / Math.max(1, k))) : 62, rh = 24, top = narrow ? 78 : 84, W = L + k * w + 46, H = top + shown.length * rh + 34;
  const save = () => download('ml_cross_selection.tsv', figureTable([['table', say('Taxa selected when one study is left out')], ['model', modelInfo(model)!.name], ['selected', rule], ...crossNotes(out)], ['taxon', 'selected_in', 'offered_in', ...names.flatMap((n) => [`without ${n}`, `rank without ${n}`, `${sparse || model === 'ridge' || model === 'svm_linear' ? 'weight' : 'importance'} without ${n}`])],
    [...all].sort((a, b) => b.selected - a.selected || mean(a) - mean(b)).map((t) => [t.taxon, t.selected, t.of, ...t.studies.flatMap((s) => [choiceText(out, s.status), ...[s.rank, s.value].map((v) => (Number.isFinite(v) ? v : 'none'))])])));
  if (k < 2) return null;
  return (
    <div className="card"><Figure title={say('Which taxa are chosen whichever study is left out?')} name="ml_cross_selection" onCsv={save}
      tools={<>{models}<Seg value={min} options={[{ value: 'all', label: 'In all' }, { value: 'most', label: 'In most' }, { value: 'any', label: 'In any' }]} onChange={setMin} /></>}
      subtitle={<>{rows.length} {rows.length === 1 ? 'taxon' : 'taxa'} with {rule} in {min === 'all' ? `all ${k}` : min === 'most' ? `at least ${need} of ${k}` : 'at least one'} {say('models, each trained without one study.')} <Hint>The models share most of their training samples, so the marks of a row are not independent votes. A taxon can predict without being different in abundance on its own, and the other way round. It is not evidence for a cause.</Hint></>}>
      {shown.length ? <svg ref={box.box} viewBox={`0 0 ${W} ${H}`} role="group" aria-label={say`Taxa selected by ${modelInfo(model)!.name} when one study is left out`} className={narrow && W <= PHONE_W + 30 ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.15 }}>
        <text x={L - 8} y={top - 10} textAnchor="end" fontSize={11} style={{ fill: 'var(--muted)' }}>left out →</text>
        {names.map((n, c) => <text key={c} transform={`translate(${L + c * w + w / 2 - 3},${top - 8}) rotate(${narrow ? -55 : -30})`} fontSize={11}>{trunc(n, narrow ? 11 : 16)}<title>{n}</title></text>)}
        {shown.map((t, i) => { const y = top + i * rh + rh / 2; return <g key={t.taxon} className="roving cross-row" {...box.mark(i, () => ctx.toggle(t.taxon), () => `<b>${esc(t.taxon)}</b><br>${t.studies.map((s) => `without ${esc(s.leftOut)}: ${choiceText(out, s.status)}${Number.isFinite(s.rank) ? `, rank ${s.rank}` : ''}`).join('<br>')}`)} aria-pressed={ctx.selected.has(t.taxon)} aria-label={`${t.taxon}: selected in ${t.selected} of ${t.of} models`}>
          <rect className="roving-hit" x={0} y={y - rh / 2} width={W} height={rh} rx={4} fill="transparent" />
          <text x={L - 8} y={y + 4} textAnchor="end" fontSize={12} fontWeight={ctx.selected.has(t.taxon) ? 700 : 400}>{narrow ? phoneName(shortTaxon(t.taxon)) : trunc(t.taxon, 34)}</text>
          {t.studies.map((s, c) => { const x = L + c * w + w / 2; return s.status === 'selected' ? <circle key={c} cx={x} cy={y} r={6.5} fill="var(--violet)" /> : s.status === 'not selected' ? <circle key={c} cx={x} cy={y} r={5.5} fill="none" stroke="var(--muted)" strokeWidth={1.4} /> : <text key={c} x={x} y={y + 4} textAnchor="middle" fontSize={12} style={{ fill: 'var(--muted)' }}>{s.status === 'no row' ? '?' : '×'}</text>; })}
          <text x={L + k * w + 8} y={y + 4} fontSize={12}>{t.selected}/{t.of}</text>
        </g>; })}
        <g transform={`translate(${narrow ? 8 : 40},${H - 10})`} fontSize={11}><circle cx={6} cy={-4} r={5.5} fill="var(--violet)" /><text x={16}>selected</text><circle cx={74} cy={-4} r={4.5} fill="none" stroke="var(--muted)" strokeWidth={1.4} /><text x={84}>not selected</text><text x={158}>× filtered</text><text x={222}>? no row in a table</text></g>
      </svg> : <p className="small">No taxon meets this rule. Choose a weaker one above.</p>}
      {rows.length > shown.length && <p className="small muted">The first {shown.length} of {rows.length} are drawn. The TSV has all.</p>}
    </Figure></div>
  );
}
