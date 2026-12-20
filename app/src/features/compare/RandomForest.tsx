// Random forest with out-of-bag error and feature importance (MicrobiomeAnalyst / randomForest-style), for two or
// more groups. Complements the cross-validated elastic net above: the OOB error is an honest error estimate without
// a separate test set, and the importance ranks taxa by how much the forest relies on them.
import { useState } from 'react';
import type { Ctx } from '../../app/context';
import { idOf, useTask } from '../../workers/useTask';
import { download, toTsv } from '../../lib/io/export';
import { Figure, Seg, TaskProgress, esc, fmtPct, hideTip, lin, showTip, trunc } from '../../ui';

export default function RandomForest({ ctx, block }: { ctx: Ctx; block: string }) {
  const { proc, levels, groups, st } = ctx;
  const [trees, setTrees] = useState(500);
  const [scope, setScope] = useState<'all' | 'ab'>('all');
  const [scale, setScale] = useState<'rel' | 'clr'>('rel');
  const lv = scope === 'ab' ? [st.groupA, st.groupB].filter((l) => levels.includes(l)) : levels.filter((l) => (groups.get(l)?.length ?? 0) >= 2);
  const idx = lv.flatMap((l) => groups.get(l) ?? []);
  const M = scale === 'clr' ? proc.clr : proc.rel;
  const labels = idx.map((j) => ctx.sampleGroup(j));
  // the key carries the group field and which samples are in each group: another field can have the same level names
  const blocks = block ? idx.map(j=>ctx.ds.metadata[proc.samples[j]]?.[block] ?? '') : undefined;
  const task = useTask('randomForest', () => (lv.length >= 2 ? { X: idx.map((j) => M.map((r) => r[j])), labels, trees, blocks } : null),
    JSON.stringify([idOf(proc), st.groupField, idx, labels, trees, scale, block, blocks]), { auto: false });
  const r = task.data;
  const top = r ? r.mda.slice(0, 15) : [];
  const W = 560, rh = 18, ml = 240, H = top.length * rh + 34;
  const mx = Math.max(1e-6, ...top.map((x) => x.mda));
  const x = lin(Math.min(0, ...top.map((t) => t.mda)), mx, ml, W - 50);
  return (
    <div className="card">
      <Figure title="Random forest" name="random_forest"
        subtitle={<>Classifies samples into {lv.length} groups of <b>{st.groupField}</b> ({idx.length} samples) from {proc.taxa.length} {proc.rank.toLowerCase()}-level taxa. Out of bag predictions use only trees trained without {block ? <>any observations from the same <b>{block}</b></> : 'that sample'}. The forest uses {trees} trees and {scale === 'rel' ? 'relative' : 'CLR'} abundances. Importance = mean decrease in OOB accuracy when the taxon's values are permuted (Breiman 2001).</>}
        tools={<>
          {levels.length > 2 && <Seg value={scope} options={[{ value: 'all', label: 'All groups' }, { value: 'ab', label: `${trunc(st.groupB, 10)} vs ${trunc(st.groupA, 10)}` }]} onChange={setScope} />}
          <Seg value={scale} options={[{ value: 'rel', label: 'Relative' }, { value: 'clr', label: 'CLR' }]} onChange={setScale} />
          <label className="small">Trees <select value={trees} onChange={(e) => setTrees(+e.target.value)}>{[100, 300, 500, 1000].map((v) => <option key={v}>{v}</option>)}</select></label>
          <button className="btn small primary" disabled={task.busy || lv.length < 2} onClick={task.run}>{r ? 'Run again' : 'Grow the forest'}</button>
        </>}
        onCsv={r ? () => download('random_forest_importance.tsv', toTsv(['taxon', 'gini_importance', 'mean_decrease_accuracy'], proc.taxa.map((t, f) => [t, r.gini[f], r.mda.find((m) => m.f === f)?.mda ?? '']))) : undefined}>
        {task.busy && <TaskProgress label={`Growing ${trees} trees`} progress={task.progress} />}
        {task.error && <div className="note">{task.error}</div>}
        {lv.length < 2 && <p className="muted">Set a group field with at least two groups of two or more samples.</p>}
        {r && (
          <div className="split">
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Random forest feature importance" style={{ maxWidth: W }}>
              {top.map((t, k) => (
                <g key={t.f} onMouseMove={(e) => showTip(e, `<b>${esc(proc.taxa[t.f])}</b><br>mean decrease in accuracy ${(t.mda * 100).toFixed(2)}%<br>Gini importance ${(r.gini[t.f] * 100).toFixed(1)}%`)} onMouseLeave={hideTip} onClick={() => ctx.toggle(proc.taxa[t.f])} style={{ cursor: 'pointer' }}>
                  <text x={ml - 6} y={8 + k * rh + rh * 0.6} textAnchor="end" fontSize={10.5}>{trunc(proc.taxa[t.f], 34)}</text>
                  <rect x={Math.min(x(0), x(t.mda))} y={8 + k * rh} width={Math.abs(x(t.mda) - x(0))} height={rh - 5} rx={2} fill="var(--accent, var(--teal))" />
                  <text x={Math.max(x(0), x(t.mda)) + 4} y={8 + k * rh + rh * 0.55} fontSize={9.5} fill="var(--muted)">{(t.mda * 100).toFixed(1)}%</text>
                </g>
              ))}
              <text x={(ml + W - 50) / 2} y={H - 4} textAnchor="middle" fontSize={11}>mean decrease in OOB accuracy</text>
            </svg>
            <div>
              <div className="stat" style={{ marginBottom: 10 }}><b>{fmtPct(r.oobError)}</b><span>OOB error ({r.trees} trees, {r.mtry} taxa tried per split); chance ≈ {fmtPct(1 - Math.max(...lv.map((l) => (groups.get(l)?.length ?? 0))) / Math.max(1, idx.length))}</span></div>
              <table className="data" data-nosort>
                <thead><tr><th>true ↓ / predicted →</th>{r.classes.map((c) => <th key={c}>{trunc(c, 12)}</th>)}<th>class error</th></tr></thead>
                <tbody>{r.classes.map((c, k) => <tr key={c}><td><span style={{ color: ctx.groupColor(c) }}>●</span> {trunc(c, 16)}</td>{r.confusion[k].map((v, q) => <td key={q} style={{ fontWeight: q === k ? 700 : 400 }}>{v}</td>)}<td>{fmtPct(r.classError[k])}</td></tr>)}</tbody>
              </table>
            </div>
          </div>
        )}
      </Figure>
    </div>
  );
}
