// Several groups at once: global test per taxon with all pairwise contrasts, global and pairwise PERMANOVA, and a
// group × time comparison of per-subject trends.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { groupByTime, multiGroup } from '../../lib/methods/multigroup';
import { categoricalFields, groupsOf } from '../../lib/core/process';
import type { BasicDistance } from '../../lib/stats/diversity';
import { download, toTsv } from '../../lib/io/export';
import { idOf, useTask } from '../../workers/useTask';
import { Field, Figure, TaskProgress, diverging, esc, fmtP, hideTip, showTip, trunc } from '../../ui';
import IndicatorSpecies from './IndicatorSpecies';

export default function Groups({ ctx }: { ctx: Ctx }) {
  const { ds, proc, st } = ctx;
  const cats = categoricalFields(ds);
  const [field, setField] = useState(st.groupField || cats[0] || '');
  const groups = useMemo(() => { const g = groupsOf(ds, proc.samples, field); return Object.fromEntries([...g.entries()].filter(([l, v]) => l && !/^(na|nan)$/i.test(l) && v.length >= 2)); }, [ds, proc, field]);
  const res = useMemo(() => (Object.keys(groups).length >= 2 ? multiGroup(proc.clr, proc.rel, groups) : null), [proc, groups]);
  const [showAll, setShowAll] = useState(false);
  if (!res) return <div className="card"><h2>Several groups</h2><p className="muted">Choose a metadata field with at least two groups of two or more samples.</p></div>;
  const order = proc.taxa.map((_, i) => i).sort((a, b) => res.pGlobal[a] - res.pGlobal[b]);
  const hits = order.filter((i) => res.qGlobal[i] < st.alpha);
  const shown = (showAll ? order : hits.length ? hits : order).slice(0, 40);
  // heatmap of group means, z-scored per taxon (CLR means)
  const z = (i: number) => { const v = res.levels.map((l) => groups[l].reduce((s, j) => s + proc.clr[i][j], 0) / groups[l].length); const m = v.reduce((a, b) => a + b, 0) / v.length; const sd = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length) || 1; return v.map((x) => (x - m) / sd); };
  const cw = 44, rh = 18, lw = 230, W = lw + res.levels.length * cw + 70, H = 60 + shown.length * rh;
  return (
    <>
      <div className="card">
        <h2>Several groups at once</h2>
        <p className="lede">A global test per {proc.rank.toLowerCase()} across all groups (Kruskal–Wallis on CLR values, FDR across taxa), then every pair of groups (Wilcoxon, FDR within each pair). Use it for more than two groups, such as several diets, disease stages or sites; for adjusted models use a design formula under Compare ▾.</p>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <Field label="Groups from"><select value={field} onChange={(e) => setField(e.target.value)}>{cats.map((f) => <option key={f}>{f}</option>)}</select></Field>
          <span className="small muted">{res.levels.map((l) => `${l} (${groups[l].length})`).join(' · ')} · <b>{hits.length}</b> of {proc.taxa.length} taxa differ (FDR &lt; {st.alpha})</span>
        </div>
      </div>
      <div className="card">
        <Figure title="Taxa that differ between groups" name="multigroup_heatmap" subtitle={`${showAll || !hits.length ? 'Taxa ranked by the global test' : 'Taxa with a global FDR below ' + st.alpha}; colour = group mean CLR, standardised per taxon (coral above, teal below the taxon's average). Hover for pairwise results.`}
          tools={<label className="small"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> all taxa</label>}
          onCsv={() => download('multigroup_tests.tsv', toTsv(['taxon', 'p_global', 'q_global', ...res.levels.map((l) => `mean_${l}`), ...res.pairs.flatMap((p) => [`log2FC_${p.b}_vs_${p.a}`, `q_${p.b}_vs_${p.a}`])], order.map((i) => [proc.taxa[i], res.pGlobal[i], res.qGlobal[i], ...res.means[i], ...res.pairs.flatMap((p) => [p.fc[i], p.q[i]])])))}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Group means heatmap" style={{ maxWidth: W }}>
            {res.levels.map((l, k) => <text key={l} transform={`translate(${lw + k * cw + cw / 2},50) rotate(-40)`} fontSize={11} fontWeight={600} style={{ fill: ctx.groupColor(l) }}>{trunc(l, 16)}</text>)}
            {shown.map((i, r) => { const zz = z(i); return <g key={i} transform={`translate(0 ${56 + r * rh})`}>
              <text x={lw - 8} y={rh * 0.7} textAnchor="end" fontSize={11}>{trunc(proc.taxa[i], 34)}</text>
              {zz.map((v, k) => <rect key={k} x={lw + k * cw} y={1} width={cw - 2} height={rh - 2} rx={2} fill={diverging(v / 2)}
                onMouseMove={(e) => showTip(e, `<b>${esc(proc.taxa[i])}</b> · ${esc(res.levels[k])}<br>global q ${fmtP(res.qGlobal[i])}<br>${res.pairs.filter((p) => p.a === res.levels[k] || p.b === res.levels[k]).map((p) => `${esc(p.b)} vs ${esc(p.a)}: log2FC ${p.fc[i].toFixed(2)}, q ${fmtP(p.q[i])}`).join('<br>')}`)} onMouseLeave={hideTip} />)}
              <text x={lw + zz.length * cw + 6} y={rh * 0.7} fontSize={10.5} style={{ fill: 'var(--muted)' }}>{fmtP(res.qGlobal[i])}</text>
            </g>; })}
          </svg>
        </Figure>
        <div className="scroll" style={{ maxHeight: 320, marginTop: 8 }}>
          <table className="data"><thead><tr><th>{proc.rank.toLowerCase()}</th><th>global q</th>{res.pairs.map((p) => <th key={p.a + p.b}>{trunc(p.b, 10)} vs {trunc(p.a, 10)}</th>)}</tr></thead>
            <tbody>{order.slice(0, 300).map((i) => <tr key={i}><td>{trunc(proc.taxa[i], 30)}</td><td>{fmtP(res.qGlobal[i])}</td>{res.pairs.map((p) => <td key={p.a + p.b} style={{ color: p.q[i] < st.alpha ? (p.fc[i] > 0 ? 'var(--coral)' : 'var(--teal)') : undefined }}>{p.fc[i].toFixed(2)}{p.q[i] < st.alpha ? ' *' : ''}</td>)}</tr>)}</tbody></table>
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>Pairwise cells: log2 fold change of mean relative abundance; * = FDR &lt; {st.alpha}.</p>
      </div>
      <PairwisePermanova ctx={ctx} field={field} groups={groups} />
      <GroupTime ctx={ctx} field={field} />
      <IndicatorSpecies ctx={ctx} field={field} />
    </>
  );
}

function PairwisePermanova({ ctx, field, groups }: { ctx: Ctx; field: string; groups: Record<string, number[]> }) {
  const { proc } = ctx;
  const [dist, setDist] = useState<BasicDistance>('Bray–Curtis');
  const labels = useMemo(() => { const l = new Array(proc.samples.length).fill(''); Object.entries(groups).forEach(([g, idx]) => idx.forEach((j) => (l[j] = g))); return l; }, [groups, proc]);
  const keep = labels.map((l, j) => (l ? j : -1)).filter((j) => j >= 0);
  const task = useTask('pairwisePermanova', () => { const D = ctx.div.dist(dist); return { D: keep.map((i) => keep.map((j) => D[i][j])), labels: keep.map((j) => labels[j]), perms: 999 }; }, JSON.stringify([idOf(proc), dist, field, labels]), { auto: false });
  const r = task.data;
  return (
    <div className="card">
      <h2>Community differences between groups (PERMANOVA)</h2>
      <p className="lede">Global PERMANOVA across all groups, then every pair (999 permutations, FDR across pairs).</p>
      <div className="row" style={{ alignItems: 'center' }}>
        <select className="input" style={{ width: 'auto' }} value={dist} onChange={(e) => setDist(e.target.value as BasicDistance)}>{(['Bray–Curtis', 'Jaccard', 'Aitchison'] as BasicDistance[]).map((d) => <option key={d}>{d}</option>)}</select>
        <button className="btn small primary" disabled={task.busy} onClick={task.run}>Run PERMANOVA</button>
        {task.busy && <TaskProgress label="Pairwise PERMANOVA" progress={task.progress} onCancel={task.cancel} compact />}
      </div>
      {r && <>
        <p className="small" style={{ marginTop: 10 }}>Global: R² = {(r.global.R2 * 100).toFixed(1)}%, F = {r.global.F.toFixed(2)}, p = {fmtP(r.global.p)}.</p>
        <table className="data"><thead><tr><th>pair</th><th>R²</th><th>F</th><th>p</th><th>q</th></tr></thead>
          <tbody>{r.pairs.map((p) => <tr key={p.a + p.b}><td>{p.b} vs {p.a}</td><td>{(p.R2 * 100).toFixed(1)}%</td><td>{p.F.toFixed(2)}</td><td>{fmtP(p.p)}</td><td style={{ fontWeight: p.q < 0.05 ? 700 : 400 }}>{fmtP(p.q)}</td></tr>)}</tbody></table>
      </>}
    </div>
  );
}

function GroupTime({ ctx, field }: { ctx: Ctx; field: string }) {
  const { ds, proc, st } = ctx;
  const fields = ds.metaFields;
  const [subject, setSubject] = useState(fields.find((f) => /^(subject|individual|participant|patient|host_?id|person)/i.test(f)) ?? '');
  const [time, setTime] = useState(fields.find((f) => /^(time|day|week|month|visit|timepoint)/i.test(f)) ?? '');
  const res = useMemo(() => {
    if (!subject || !time) return null;
    const subj = proc.samples.map((s) => ds.metadata[s]?.[subject] ?? '');
    const t = proc.samples.map((s) => { const v = (ds.metadata[s]?.[time] ?? '').trim(); return v === '' ? NaN : Number(v); }); // blank = missing, not 0
    const g = proc.samples.map((s) => ds.metadata[s]?.[field] ?? '');
    return groupByTime(proc.clr, subj, t, g);
  }, [ds, proc, subject, time, field]);
  const order = res ? proc.taxa.map((_, i) => i).filter((i) => Number.isFinite(res.rows[i].p)).sort((a, b) => res.rows[a].p - res.rows[b].p) : [];
  return (
    <div className="card">
      <h2>Group × time: do trends differ between groups?</h2>
      <p className="lede">For repeated samples: each subject's trend in a {proc.rank.toLowerCase()} is its slope of CLR abundance against time; the slopes are compared between groups (Kruskal–Wallis, FDR across taxa). A significant result means the groups change differently over time.</p>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <Field label="Subject field"><select value={subject} onChange={(e) => setSubject(e.target.value)}><option value="">choose…</option>{fields.map((f) => <option key={f}>{f}</option>)}</select></Field>
        <Field label="Time field (numeric)"><select value={time} onChange={(e) => setTime(e.target.value)}><option value="">choose…</option>{fields.map((f) => <option key={f}>{f}</option>)}</select></Field>
        {res && <span className="small muted">{res.nSubjects} subjects with two or more time points · groups: {res.levels.join(', ')}</span>}
      </div>
      {res && res.nSubjects >= 4 && (
        <div className="scroll" style={{ maxHeight: 320, marginTop: 10 }}>
          <table className="data"><thead><tr><th>{proc.rank.toLowerCase()}</th>{res.levels.map((l) => <th key={l}>slope, {trunc(l, 12)}</th>)}<th>p</th><th>q</th></tr></thead>
            <tbody>{order.slice(0, 300).map((i) => <tr key={i}><td>{trunc(proc.taxa[i], 30)}</td>{res.rows[i].mean.map((m, k) => <td key={k}>{Number.isFinite(m) ? m.toFixed(3) : '—'}</td>)}<td>{fmtP(res.rows[i].p)}</td><td style={{ fontWeight: res.rows[i].q < st.alpha ? 700 : 400 }}>{fmtP(res.rows[i].q)}</td></tr>)}</tbody></table>
        </div>
      )}
      {res && res.nSubjects < 4 && <div className="note">Fewer than four subjects have repeated samples with a numeric time.</div>}
      {res && <button className="btn small" style={{ marginTop: 8 }} onClick={() => download('group_by_time.tsv', toTsv(['taxon', ...res.levels.map((l) => `mean_slope_${l}`), 'p', 'q'], order.map((i) => [proc.taxa[i], ...res.rows[i].mean, res.rows[i].p, res.rows[i].q])))}>TSV</button>}
    </div>
  );
}
