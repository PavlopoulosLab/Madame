// Random forest with out-of-bag error and feature importance (MicrobiomeAnalyst / randomForest-style), for two or
// more groups. Complements the cross-validated elastic net above: the OOB error is an honest error estimate without
// a separate test set, and the importance ranks taxa by how much the forest relies on them.
import { useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { isMissing } from '../../lib/core/missing';
import { idOf, useTask } from '../../workers/useTask';
import { download, toTsv } from '../../lib/io/export';
import { About, Field, Figure, Pending, Seg, esc, fmtPct, hideTip, lin, showTip, trunc, PHONE_W, phoneName, useNarrow } from '../../ui';
import { leftOutText, rowsName, usableGroups } from './wording';

export default function RandomForest({ ctx, block }: { ctx: Ctx; block: string }) {
  const narrow = useNarrow();
  const { proc, levels, groups, st } = ctx;
  const [trees, setTrees] = useKept('forest trees', 500);
  const [scope, setScope] = useKept<'all' | 'ab'>('forest scope', 'all');
  const [scale, setScale] = useKept<'rel' | 'clr'>('forest scale', 'rel');
  const lv = scope === 'ab' ? [st.groupA, st.groupB].filter((l) => !isMissing(l) && levels.includes(l)) : levels.filter((l) => !isMissing(l) && (groups.get(l)?.length ?? 0) >= 2);
  const { missing, small } = usableGroups(ctx.ds, proc.samples, st.groupField);
  const idx = lv.flatMap((l) => groups.get(l) ?? []);
  const M = scale === 'clr' ? proc.clr : proc.rel;
  const labels = idx.map((j) => ctx.sampleGroup(j));
  // the key carries the group field and which samples are in each group: another field can have the same level names
  const blocks = block ? idx.map(j=>ctx.ds.metadata[proc.samples[j]]?.[block] ?? '') : undefined;
  const quick = idx.length * proc.taxa.length <= 60_000; // starts by itself; larger tables start with a button
  const task = useTask('randomForest', () => (lv.length >= 2 ? { X: idx.map((j) => M.map((r) => r[j])), labels, trees, blocks } : null),
    JSON.stringify([idOf(proc), st.groupField, idx, labels, trees, scale, block, blocks]), { auto: quick, cache: true });
  const r = task.data;
  const chance = Math.max(...lv.map((l) => (groups.get(l)?.length ?? 0))) / Math.max(1, idx.length);
  const top = r ? r.mda.slice(0, 15) : [];
  const W = narrow ? PHONE_W : 620, rh = 20, ml = narrow ? 118 : 220, H = top.length * rh + 38;
  const mx = Math.max(1e-6, ...top.map((x) => x.mda));
  const x = lin(Math.min(0, ...top.map((t) => t.mda)), mx, ml, W - 50);
  return (
    <div className="card">
      <h2>{r ? <>A random forest places {fmtPct(1 - r.oobError)} of samples in the right group</> : 'Random forest'}</h2>
      <p className="lede">{r ? <>Always guessing the largest group is right for {fmtPct(chance)}. </> : null}Classifies samples into {lv.length} groups of <b>{st.groupField}</b> ({idx.length} samples) from {proc.taxa.length} {rowsName(ctx.ds, proc)}. {st.groupField && leftOutText(missing, st.groupField, scope === 'all' ? small : [])}</p>
      {lv.length < 2 ? <p className="muted">Set a group field with at least two groups of two or more samples.</p> : <>
        <div className="fields">
          {levels.length > 2 && <Field label="Groups"><Seg value={scope} options={[{ value: 'all', label: 'All groups' }, { value: 'ab', label: `${trunc(st.groupB, 10)} vs ${trunc(st.groupA, 10)}` }]} onChange={setScope} /></Field>}
          <Field label="Abundances"><Seg value={scale} options={[{ value: 'rel', label: 'Relative' }, { value: 'clr', label: 'CLR' }]} onChange={setScale} /></Field>
          <Field label="Trees"><select value={trees} onChange={(e) => setTrees(+e.target.value)}>{[100, 300, 500, 1000].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
        </div>
        {!r && <Pending task={task} label={`Growing ${trees} trees`} />}
      </>}
      {r && (
        <div className="beside sub">
          <Figure title="Taxa the forest relies on" name="random_forest" subtitle="How much accuracy drops when the taxon's values are shuffled. Click a taxon to select it."
            onCsv={() => download('random_forest_importance.tsv', toTsv(['taxon', 'gini_importance', 'mean_decrease_accuracy'], proc.taxa.map((t, f) => [t, r.gini[f], r.mda.find((m) => m.f === f)?.mda ?? ''])))}>
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Random forest feature importance" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
              {top.map((t, k) => (
                <g key={t.f} onMouseMove={(e) => showTip(e, `<b>${esc(proc.taxa[t.f])}</b><br>mean decrease in accuracy ${(t.mda * 100).toFixed(2)}%<br>Gini importance ${(r.gini[t.f] * 100).toFixed(1)}%`)} onMouseLeave={hideTip} onClick={() => ctx.toggle(proc.taxa[t.f])} style={{ cursor: 'pointer' }}>
                  <text x={ml - 6} y={8 + k * rh + rh * 0.6} textAnchor="end" fontSize={12}>{narrow ? phoneName(proc.taxa[t.f]) : trunc(proc.taxa[t.f], 32)}</text>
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
            <p className="small muted">Out-of-bag error {fmtPct(r.oobError)}, chance ≈ {fmtPct(1 - chance)} ({r.trees} trees, {r.mtry} taxa tried per split).</p>
          </div>
        </div>
      )}
      <About><p>Out of bag (OOB) predictions use only trees trained without {block ? <>any observations from the same <b>{block}</b></> : 'that sample'}. The forest uses {trees} trees and {scale === 'rel' ? 'relative' : 'CLR'} abundances. Importance = mean decrease in OOB accuracy when the taxon's values are permuted (Breiman 2001).</p></About>
    </div>
  );
}
