// Several groups at once: global test per taxon with all pairwise contrasts, global and pairwise PERMANOVA, and a
// group × time comparison of per-subject trends.
import { useMemo, useState } from 'react';
import { useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { permutationsFor } from '../../lib/stats/permanova';
import { groupByTime, multiGroup } from '../../lib/methods/multigroup';
import { categoricalFields, levelWord, rankLabel } from '../../lib/core/process';
import { isMissing } from '../../lib/core/missing';
import { repeatedSubjects, repeatsNote } from '../../lib/core/repeats';
import type { BasicDistance } from '../../lib/stats/diversity';
import { download, toTsv } from '../../lib/io/export';
import { LARGE, idOf, useQuickTask, useTask } from '../../workers/useTask';
import { Hint, About, Field, Figure, Pending, diverging, esc, fitName, fixed, fmtP, hideTip, showTip, trunc, PHONE_W, phoneName, useNarrow, SubTabs } from '../../ui';
import IndicatorSpecies from './IndicatorSpecies';
import NoGroups from './NoGroups';
import { widest } from '../explore/chart';
import { leftOutText, rowsNoun, usableGroups } from './wording';
import './compare.css';

const DISTANCES: BasicDistance[] = ['Bray–Curtis', 'Jaccard', 'Aitchison'];
/** "A and B", "A, B and C", or "the 7 groups of site" when there are too many to name */
const between = (levels: string[], field: string) => (levels.length > 4 ? `the ${levels.length} groups of ${field}` : `${levels.slice(0, -1).join(', ')} and ${levels[levels.length - 1]}`);

export default function Groups({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { ds, proc, st } = ctx;
  const cats = categoricalFields(ds);
  const [chosen, setField] = useKept<string | null>('groups field', null); // null = the field of the comparison
  // a sample filter can leave one level of a field: use the next one, which the menu then shows
  const field = [chosen, st.groupField].find((f): f is string => cats.includes(f!)) ?? cats[0] ?? '';
  const { groups, missing, small } = useMemo(() => usableGroups(ds, proc.samples, field), [ds, proc, field]);
  const row = levelWord(ds, proc);
  const enough = Object.keys(groups).length >= 2;
  const { data: res, task } = useQuickTask('multiGroup', () => (enough ? { clr: proc.clr, rel: proc.rel, groups } : null), JSON.stringify([idOf(proc), idOf(groups)]), proc.taxa.length > LARGE ? null : (a) => multiGroup(a.clr, a.rel, a.groups));
  const repeats = useMemo(() => repeatedSubjects(ds, Object.values(groups).flat().map((j) => proc.samples[j]), field), [ds, proc, groups, field]);
  const [showAll, setShowAll] = useState(false);
  const leftOut = leftOutText(missing, field, small);
  const pick = <div className="fields"><Field label="Groups from"><select value={field} onChange={(e) => setField(e.target.value)}>{cats.map((f) => <option key={f} value={f}>{f}</option>)}</select></Field></div>;
  if (!cats.length) return <div className="card"><h2>Choose the groups</h2><NoGroups ctx={ctx} /></div>;
  if (!enough) return <div className="card"><h2>Choose the groups</h2><p className="lede">Choose a metadata field with at least two groups of two or more samples. {leftOut}</p>{pick}</div>;
  if (!res) return <><div className="group-choice">{pick}</div><div className="card"><h2>{`Comparing ${between(Object.keys(groups), field)}`}</h2><Pending task={task} label={`Testing ${proc.taxa.length.toLocaleString('en')} ${rowsNoun(ds, proc, proc.taxa.length)}`} /></div></>;
  const order = proc.taxa.map((_, i) => i).sort((a, b) => res.pGlobal[a] - res.pGlobal[b]);
  const hits = order.filter((i) => res.qGlobal[i] < st.alpha);
  const listed = showAll || !hits.length ? order : hits, shown = listed.slice(0, 40);
  // heatmap of group means, z-scored per taxon (CLR means)
  const z = (i: number) => { const v = res.levels.map((l) => groups[l].reduce((s, j) => s + proc.clr[i][j], 0) / groups[l].length); const m = v.reduce((a, b) => a + b, 0) / v.length; const sd = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length) || 1; return v.map((x) => (x - m) / sd); };
  const lw = narrow ? 118 : 220, cw = narrow ? Math.max(28, (PHONE_W - lw - 52) / res.levels.length) : Math.max(48, Math.min(96, 260 / res.levels.length)), rh = 19, flat = res.levels.length <= (narrow ? 2 : 3);
  // slanted names: the last one needs room at the right, the longest one above
  const heads = res.levels.map((l) => flat ? trunc(l, 13) : fitName(l, narrow ? (52 + cw / 2) / 9.3 : 14)), W = lw + res.levels.length * cw + (narrow ? 52 : Math.max(70, flat ? 0 : Math.ceil(widest(heads, 12) * 0.77 + 8 - cw / 2))), top = flat ? 26 : Math.ceil(Math.max(60, widest(heads, 12) * 0.65 + 20)), H = top + 4 + shown.length * rh;
  const n = proc.taxa.length;
  return (
    <>
      <div className="group-choice">
        {pick}
        {repeats && <p className="note">{repeatsNote(repeats)} <button type="button" className="link-btn" onClick={() => ctx.openSettings('data')}>Choose the samples to keep</button></p>}
        {leftOut && <p className="note info" role="status">{leftOut}</p>}
      </div>
      <SubTabs name="groups" label="Questions" tabs={[{ id: 'taxa', label: 'Which taxa differ', content: <div className="card">
        <h2>{n === 1 ? `The only ${rowsNoun(ds, proc, 1)} ${hits.length ? 'differs' : 'does not differ'}` : `${hits.length || 'None'} of ${n} ${rowsNoun(ds, proc, n)} ${hits.length === 1 ? 'differs' : 'differ'}`} between {between(res.levels, field)}</h2>
        <p className="lede">Groups: {res.levels.map((l) => `${l} (${groups[l].length})`).join(', ')}.</p>
        {res.levels.length === 2 && <p>These are only two groups. <button type="button" className="link-btn" onClick={() => ctx.goto('differential')}>Differential abundance</button> compares two groups with several methods.</p>}
        <About>
          <p>The global test (FDR below {st.alpha}) finds taxa that differ in any group; the pairs then show which groups differ.</p>
          <p>A global test per {row} across all groups (Kruskal–Wallis on CLR values, FDR across taxa), then every pair of groups (Wilcoxon, FDR within each pair). Use it for more than two groups, such as several diets, disease stages or sites; for adjusted models <button type="button" className="link-btn" onClick={() => ctx.openSettings('compare')}>use a design formula</button>.</p>
          <p>Heatmap: group mean CLR, standardised per taxon. Pair columns of the table: log2 fold change of mean relative abundance; * marks FDR below {st.alpha}.</p>
        </About>
        <div className="beside sub">
          <Figure title={showAll || !hits.length ? 'Taxa ranked by the global test' : 'Where each taxon is higher or lower'} name="multigroup_heatmap" subtitle={<>Coral is above the taxon's average, teal below it. <Hint>The average is over the groups. Colours are scaled for each taxon, so a strong colour does not mean a large difference. The number is the global FDR.</Hint>{listed.length > shown.length && ` The ${shown.length} of ${listed.length} taxa with the smallest p are drawn.`}</>}
            tools={hits.length > 0 && <label className="small"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Include taxa that do not differ</label>}
            onCsv={() => download('multigroup_tests.tsv', toTsv(['taxon', 'p_global', 'q_global', ...res.levels.map((l) => `mean_${l}`), ...res.pairs.flatMap((p) => [`log2FC_${p.b}_vs_${p.a}`, `q_${p.b}_vs_${p.a}`])], order.map((i) => [proc.taxa[i], res.pGlobal[i], res.qGlobal[i], ...res.means[i], ...res.pairs.flatMap((p) => [p.fc[i], p.q[i]])])))}>
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Group means heatmap" className={narrow && W <= PHONE_W ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
              {res.levels.map((l, k) => (flat
                ? <text key={l} x={lw + k * cw + cw / 2} y={top - 9} textAnchor="middle" fontSize={12} fontWeight={600} style={{ fill: 'var(--ink)' }}>{heads[k]}</text>
                : <text key={l} transform={`translate(${lw + k * cw + cw / 2},${top - 8}) rotate(-40)`} fontSize={12} fontWeight={600} style={{ fill: 'var(--ink)' }}>{heads[k]}</text>))}
              <text x={lw + res.levels.length * cw + 6} y={top - 9} fontSize={11} style={{ fill: 'var(--muted)' }}>FDR</text>
              {shown.map((i, r) => { const zz = z(i); return <g key={i} transform={`translate(0 ${top + r * rh})`}>
                <text x={lw - 8} y={rh * 0.7} textAnchor="end" fontSize={12}>{narrow ? phoneName(proc.taxa[i]) : trunc(proc.taxa[i], 32)}</text>
                {zz.map((v, k) => <rect key={k} x={lw + k * cw} y={1} width={cw - 2} height={rh - 2} rx={2} fill={diverging(v / 2)}
                  onMouseMove={(e) => showTip(e, `<b>${esc(proc.taxa[i])}</b>, ${esc(res.levels[k])}<br>global q ${fmtP(res.qGlobal[i])}<br>${res.pairs.filter((p) => p.a === res.levels[k] || p.b === res.levels[k]).map((p) => `${esc(p.b)} vs ${esc(p.a)}: log2FC ${fixed(p.fc[i], 2)}, q ${fmtP(p.q[i])}`).join('<br>')}`)} onMouseLeave={hideTip} />)}
                <text x={lw + zz.length * cw + 6} y={rh * 0.7} fontSize={11} style={{ fill: 'var(--muted)' }}>{fmtP(res.qGlobal[i])}</text>
              </g>; })}
            </svg>
          </Figure>
          <div className={res.pairs.length > 2 ? 'beside-end' : undefined}>
            <h3>All pairs</h3>
            <p className="small muted">log2 fold change between two groups; * marks FDR below {st.alpha}.{order.length > 300 && ` The 300 taxa with the smallest p of ${order.length} are listed; the TSV has all.`}</p>
            <div className="scroll tall">
              <table className="data" {...(order.length > 300 ? { 'data-nosort': true } : {})}><thead><tr><th>{rankLabel(ds, proc)}</th><th>Global q</th>{res.pairs.map((p) => <th key={p.a + p.b}>{trunc(p.b, 10)} vs {trunc(p.a, 10)}</th>)}</tr></thead>
                <tbody>{order.slice(0, 300).map((i) => <tr key={i}><td>{trunc(proc.taxa[i], 30)}</td><td>{fmtP(res.qGlobal[i])}</td>{res.pairs.map((p) => <td key={p.a + p.b} style={{ color: p.q[i] < st.alpha ? (p.fc[i] > 0 ? 'var(--coral-ink)' : 'var(--teal)') : undefined }}>{fixed(p.fc[i], 2)}{p.q[i] < st.alpha ? ' *' : ''}</td>)}</tr>)}</tbody></table>
            </div>
          </div>
        </div>
      </div> },
        { id: 'markers', label: 'Indicator taxa', content: <IndicatorSpecies ctx={ctx} field={field} /> },
        { id: 'communities', label: 'Whole communities', content: <PairwisePermanova ctx={ctx} field={field} groups={groups} /> },
        { id: 'time', label: 'Over time', content: <GroupTime ctx={ctx} field={field} /> }]} />
    </>
  );
}

function PairwisePermanova({ ctx, field, groups }: { ctx: Ctx; field: string; groups: Record<string, number[]> }) {
  const { proc } = ctx;
  const [dist, setDist] = useKept<BasicDistance>('groups distance', 'Bray–Curtis', (v) => DISTANCES.includes(v));
  const labels = useMemo(() => { const l = new Array(proc.samples.length).fill(''); Object.entries(groups).forEach(([g, idx]) => idx.forEach((j) => (l[j] = g))); return l; }, [groups, proc]);
  const keep = labels.map((l, j) => (l ? j : -1)).filter((j) => j >= 0);
  const perms = permutationsFor(ctx.st, 'groups', proc.samples.length);
  const quick = keep.length <= 200 && Object.keys(groups).length <= 6 && perms <= 999; // starts by itself; larger studies start with a button
  const task = useTask('pairwisePermanova', () => { return { src: ctx.div.source(dist), kind: dist, keep, labels: keep.map((j) => labels[j]), perms }; }, JSON.stringify([idOf(proc), dist, field, labels, perms]), { auto: quick, cache: true });
  const r = task.data;
  return (
    <div className="card">
      <h2>Do whole communities differ between the groups?</h2>
      <p className="lede">{r && !Number.isFinite(r.global.R2) ? 'All samples have the same profile, so there is no variation for the groups to explain.' : r ? <>The groups explain <b>{(r.global.R2 * 100).toFixed(1)}%</b> of the variation between samples, {r.global.p < 0.05 ? 'more than expected by chance' : 'which is no more than expected by chance'} (PERMANOVA: R² = {(r.global.R2 * 100).toPrecision(4)}%, F = {r.global.F.toPrecision(4)}, p = {r.global.p.toFixed(4)}, {perms} permutations).</> : 'PERMANOVA tells how much of the variation between samples the groups explain.'}</p>
      <div className="fields">
        <Field label="Distance"><select value={dist} onChange={(e) => setDist(e.target.value as BasicDistance)}>{DISTANCES.map((d) => <option key={d} value={d}>{d}</option>)}</select></Field>
      </div>
      {!r && <Pending task={task} label="Pairwise PERMANOVA" />}
      {r && r.pairs.length > 1 && <div className="scroll narrow-table"><table className="data"><thead><tr><th>Pair</th><th>R²</th><th>F</th><th>p</th><th>q</th></tr></thead>
        <tbody>{r.pairs.map((p) => <tr key={p.a + p.b}><td>{p.b} vs {p.a}</td><td>{Number.isFinite(p.R2) ? `${(p.R2 * 100).toPrecision(4)}%` : '–'}</td><td>{Number.isFinite(p.F) ? p.F.toPrecision(4) : '–'}</td><td>{Number.isNaN(p.p) ? '–' : p.p.toFixed(4)}</td><td style={{ fontWeight: p.q < 0.05 ? 700 : 400 }}>{fmtP(p.q)}</td></tr>)}</tbody></table></div>}
      <About><p>Global PERMANOVA across all groups, then every pair ({perms} permutations, FDR across pairs). The number of permutations is the one chosen on the Beta diversity page.</p></About>
    </div>
  );
}

function GroupTime({ ctx, field }: { ctx: Ctx; field: string }) {
  const { ds, proc, st } = ctx;
  const fields = ds.metaFields;
  // null = not chosen: the field whose name fits; '' = the user chose none
  const [ownSubject, setSubject] = useKept<string | null>('groups subject', null), [ownTime, setTime] = useKept<string | null>('groups time', null);
  const pick = (own: string | null, likely: RegExp) => (own === '' || fields.includes(own!) ? own! : fields.find((f) => likely.test(f)) ?? '');
  const subject = pick(ownSubject, /^(subject|individual|participant|patient|host_?id|person)/i), time = pick(ownTime, /^(time|day|week|month|visit|timepoint)/i);
  const res = useMemo(() => {
    if (!subject || !time) return null;
    // samples without a subject or without a group take no part
    const value = (s: string, f: string) => { const v = ds.metadata[s]?.[f]; return isMissing(v) ? '' : v; };
    const g = proc.samples.map((s) => value(s, field));
    const subj = proc.samples.map((s, j) => (g[j] ? value(s, subject) : ''));
    const t = proc.samples.map((s) => { const v = (ds.metadata[s]?.[time] ?? '').trim(); return v === '' ? NaN : Number(v); }); // blank = missing, not 0
    return groupByTime(proc.clr, subj, t, g, proc.rel);
  }, [ds, proc, subject, time, field]);
  const order = res ? proc.taxa.map((_, i) => i).filter((i) => Number.isFinite(res.rows[i].p)).sort((a, b) => res.rows[a].p - res.rows[b].p) : [];
  const enough = !!res && res.nSubjects >= 4;
  const hits = res ? order.filter((i) => res.rows[i].q < st.alpha).length : 0;
  return (
    <div className="card">
      <h2>Do the groups change differently over time?</h2>
      <p className="lede">{enough ? <><b>{hits}</b> of {order.length} {rowsNoun(ds, proc, order.length)} {hits === 1 ? 'follows' : 'follow'} a different trend in at least one group (FDR below {st.alpha}). {res.nSubjects} subjects have two or more time points; groups: {res.levels.join(', ')}.</>
        : 'For studies that sampled the same subjects more than once. Choose the fields that hold the subject and the time.'}</p>
      <div className="fields">
        <Field label="Subject field"><select value={subject} onChange={(e) => setSubject(e.target.value)}><option value="">choose…</option>{fields.map((f) => <option key={f} value={f}>{f}</option>)}</select></Field>
        <Field label="Time field (numeric)"><select value={time} onChange={(e) => setTime(e.target.value)}><option value="">choose…</option>{fields.map((f) => <option key={f} value={f}>{f}</option>)}</select></Field>
      </div>
      {enough && (
        <div className="scroll">
          <table className="data" {...(order.length > 300 ? { 'data-nosort': true } : {})}><thead><tr><th>{rankLabel(ds, proc)}</th>{res.levels.map((l) => <th key={l}>Slope, {trunc(l, 12)}</th>)}<th>p</th><th>q</th></tr></thead>
            <tbody>{order.slice(0, 300).map((i) => <tr key={i}><td>{trunc(proc.taxa[i], 30)}</td>{res.rows[i].mean.map((m, k) => <td key={k}>{Number.isFinite(m) ? fixed(m, 3) : '–'}</td>)}<td>{fmtP(res.rows[i].p)}</td><td style={{ fontWeight: res.rows[i].q < st.alpha ? 700 : 400 }}>{fmtP(res.rows[i].q)}</td></tr>)}</tbody></table>
          {order.length > 300 && <p className="small muted">The 300 taxa with the smallest p of {order.length} are listed; the TSV has all.</p>}
        </div>
      )}
      {res && !enough && <p className="note">Fewer than four subjects have repeated samples with a numeric time.</p>}
      {res && <div className="row"><button className="btn small" onClick={() => download('group_by_time.tsv', toTsv(['taxon', ...res.levels.map((l) => `mean_slope_${l}`), 'p', 'q'], order.map((i) => [proc.taxa[i], ...res.rows[i].mean, res.rows[i].p, res.rows[i].q])))}>Download TSV</button></div>}
      <About><p>Each subject's trend is the slope of each {levelWord(ds, proc)}'s CLR abundance against time; the slopes are compared between groups (Kruskal–Wallis, FDR across taxa). A significant result means the groups change differently over time.</p></About>
    </div>
  );
}
