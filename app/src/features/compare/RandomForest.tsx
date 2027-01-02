// Random forest with out-of-bag error and feature importance (MicrobiomeAnalyst / randomForest-style), for two or
// more groups. Complements the cross-validated logistic models: the OOB error is an honest error estimate without
// a separate test set, and the importance ranks taxa by how much the forest relies on them. It starts with its button.
import type { ReactNode } from 'react';
import { oneOf, useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { TREES } from '../../lib/ml/params';
import { isMissing } from '../../lib/core/missing';
import { idOf, useTask } from '../../workers/useTask';
import { download, toTsv } from '../../lib/io/export';
import { Field, Figure, Hint, esc, fmtPct, lin, trunc, PHONE_W, phoneName, useNarrow } from '../../ui';
import { useRoving } from '../overlap/roving';
import { changedText, readParams, type Typed } from './ml/choices';
import { ParamPanel } from './ml/Parameters';
import type { Base } from './ml/setup';
import { Classify, list, Run, TwoGroups, useStale } from './ml/Task';
import { leftOutText, rowsName, usableGroups } from './wording';

export default function RandomForest({ ctx, base, pick, keep, confounders }: { ctx: Ctx; base: Base; /** the list of algorithms */ pick: ReactNode; /** where the block is chosen */ keep: ReactNode; /** of the two groups */ confounders: ReactNode }) {
  const narrow = useNarrow(), { block } = base;
  const { proc, levels, groups, st } = ctx;
  const [typed, setTyped] = useKept<Typed>('forest parameters', {}), { params, problem } = readParams(typed, 'forest'), trees = params.trees?.[0] ?? TREES, mtry = params.mtry?.[0], minLeaf = params.minLeaf?.[0];
  const [scope, setScope] = useKept<'all' | 'ab'>('forest scope', 'all', oneOf('all', 'ab'));
  const [scale, setScale] = useKept<'rel' | 'clr'>('forest scale', 'rel', oneOf('rel', 'clr'));
  const lv = scope === 'ab' ? [st.groupA, st.groupB].filter((l) => !isMissing(l) && levels.includes(l)) : levels.filter((l) => !isMissing(l) && (groups.get(l)?.length ?? 0) >= 2);
  const { missing, small } = usableGroups(ctx.ds, proc.samples, st.groupField);
  const idx = lv.flatMap((l) => groups.get(l) ?? []);
  const M = scale === 'clr' ? proc.clr : proc.rel;
  const labels = idx.map((j) => ctx.sampleGroup(j));
  // the key carries the group field and which samples are in each group: another field can have the same level names
  const blocks = block ? idx.map(j=>ctx.ds.metadata[proc.samples[j]]?.[block] ?? '') : undefined;
  const key = JSON.stringify([idOf(proc), st.groupField, idx, labels, trees, mtry, minLeaf, problem, scale, block, blocks]);
  const task = useTask('randomForest', () => (lv.length >= 2 && !problem ? { X: idx.map((j) => M.map((r) => r[j])), labels, trees, mtry: mtry && Math.min(mtry, proc.taxa.length), minLeaf, blocks } : null), key, { auto: false, cache: true });
  const r = task.data, stale = useStale(task, key), pair = scope === 'ab' || levels.length < 3;
  const chance = Math.max(...lv.map((l) => (groups.get(l)?.length ?? 0))) / Math.max(1, idx.length);
  const top = r ? r.mda.slice(0, 15) : [];
  const W = narrow ? PHONE_W : 620, rh = 20, ml = narrow ? 118 : 220, H = top.length * rh + 38;
  const mx = Math.max(1e-6, ...top.map((x) => x.mda)), { box, mark } = useRoving<SVGSVGElement>(top.length, '.roving', 'y');
  const x = lin(Math.min(0, ...top.map((t) => t.mda)), mx, ml, W - 50);
  const taxa = rowsName(ctx.ds, proc), leftOut = st.groupField ? leftOutText(missing, st.groupField, scope === 'all' ? small : []) : '';
  return <>
    <Classify algorithm="forest" pick={pick}
      target={levels.length > 2 ? <Field label="Prediction target"><select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}><option value="all">All {lv.length && scope === 'all' ? `${lv.length} ` : ''}groups of {trunc(st.groupField, 20)}</option><option value="ab">{trunc(st.groupB, 14)} vs {trunc(st.groupA, 14)}</option></select></Field> : <TwoGroups ctx={ctx} />}
      tested={<>Out-of-bag samples of {trees} trees{block && `, ${block} kept together`}</>} samples={`${idx.length}: ${lv.slice(0, 4).map((l) => `${groups.get(l)?.length ?? 0} ${trunc(l, 14)}`).join(', ')}${lv.length > 4 ? ` and ${lv.length - 4} more groups` : ''}`}
      more={<>
        <p>Classifies samples into {lv.length} groups of <b>{st.groupField}</b> ({idx.length} samples) from {proc.taxa.length} {taxa}, as they are after the filters of the settings.</p>
        <p>Out of bag (OOB) predictions use only trees trained without {block ? <>any observations from the same <b>{block}</b></> : 'that sample'}. The forest uses {trees} trees and {scale === 'rel' ? 'relative' : 'CLR'} abundances. Importance = mean decrease in OOB accuracy when the taxon's values are permuted (Breiman 2001).</p>
        <p>The out-of-bag samples judge this forest, so trying values here until they look best makes them look too good. Compare models can search values inside the training samples.</p>
      </>}
      notes={<>{leftOut && <p className="note info" role="status">{leftOut}</p>}{lv.length < 2 && <p className="note" role="status">Set a group field with at least two groups of two or more samples.</p>}{problem && <p className="note" role="status">{problem}</p>}</>}
      changed={list([scale === 'clr' && 'CLR abundances', changedText(typed, 'forest'), base.blockNote])}
      settings={<>
        <Field label="Abundances"><select value={scale} onChange={(e) => setScale(e.target.value as typeof scale)}><option value="rel">Relative</option><option value="clr">CLR</option></select></Field>{keep}
        <ParamPanel id="forest" typed={typed} onTyped={setTyped} search={false} />
      </>}
      run={<Run task={task} name="Train and evaluate" disabled={lv.length < 2 || !!problem} busy={`Growing ${trees} trees`} failed="Training failed" stale={stale} />} />
    {r && (
      <div className="card">
        <h2>A random forest places {fmtPct(1 - r.oobError)} of samples in the right group</h2>
        <p className="lede">Always guessing the largest group is right for {fmtPct(chance)}.</p>
        <div className="beside sub">
          <Figure title="Taxa the forest relies on" name="random_forest" subtitle={<>How much accuracy drops when a taxon is shuffled. Click a taxon to select it. <Hint>The values of one taxon are permuted among the out-of-bag samples. 0 means that the forest does without it.</Hint></>}
            onCsv={() => download('random_forest_importance.tsv', toTsv(['taxon', 'gini_importance', 'mean_decrease_accuracy'], proc.taxa.map((t, f) => [t, r.gini[f], r.mda.find((m) => m.f === f)?.mda ?? ''])))}>
            <svg viewBox={`0 0 ${W} ${H}`} ref={box} role="group" aria-label="Random forest feature importance" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
              {top.map((t, k) => (
                <g key={t.f} className="roving" {...mark(k, () => ctx.toggle(proc.taxa[t.f]), () => `<b>${esc(proc.taxa[t.f])}</b><br>mean decrease in accuracy ${(t.mda * 100).toFixed(2)}%<br>Gini importance ${(r.gini[t.f] * 100).toFixed(1)}%`)} aria-pressed={ctx.selected.has(proc.taxa[t.f])} aria-label={`${proc.taxa[t.f]}: mean decrease in accuracy ${(t.mda * 100).toFixed(1)}%`}>
                  <rect className="roving-hit" x={0} y={6 + k * rh} width={W} height={rh} rx={4} fill="transparent" />
                  <text x={ml - 6} y={8 + k * rh + rh * 0.6} textAnchor="end" fontSize={12} fontWeight={ctx.selected.has(proc.taxa[t.f]) ? 700 : 400}>{narrow ? phoneName(proc.taxa[t.f]) : trunc(proc.taxa[t.f], 32)}</text>
                  <rect x={Math.min(x(0), x(t.mda))} y={8 + k * rh} width={Math.abs(x(t.mda) - x(0))} height={rh - 5} rx={2} fill="var(--accent, var(--teal))" />
                  <text x={Math.max(x(0), x(t.mda)) + 4} y={8 + k * rh + rh * 0.55} fontSize={11} style={{ fill: 'var(--muted)' }}>{(t.mda * 100).toFixed(1)}%</text>
                </g>
              ))}
              <text x={(ml + W - 50) / 2} y={H - 4} textAnchor="middle" fontSize={12}>mean decrease in accuracy (out of bag)</text>
            </svg>
          </Figure>
          <div>
            <h3>True and predicted groups</h3>
            <p className="small muted">Rows: the true group. Columns: the predicted group.</p>
            <div className="scroll"><table className="data" data-nosort>
              <thead><tr><th>True group</th>{r.classes.map((c) => <th key={c}>{trunc(c, 12)}</th>)}<th>Error</th></tr></thead>
              <tbody>{r.classes.map((c, k) => <tr key={c}><td><i className="dot" style={{ background: ctx.groupColor(c) }} />{trunc(c, 16)}</td>{r.confusion[k].map((v, q) => <td key={q} style={{ fontWeight: q === k ? 700 : 400 }}>{v}</td>)}<td>{fmtPct(r.classError[k])}</td></tr>)}</tbody>
            </table></div>
            <p className="small muted">Out-of-bag error {fmtPct(r.oobError)}, chance ≈ {fmtPct(1 - chance)} ({r.trees} trees, {r.mtry} taxa tried per split{minLeaf && minLeaf > 1 ? `, groups of ${minLeaf} or fewer not split` : ''}).</p>
          </div>
        </div>
      </div>
    )}
    {pair && confounders}
  </>;
}
