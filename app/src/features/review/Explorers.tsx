import { MEASURES, measureOf } from '../../lib/core/types';
import { direction } from '../../lib/methods/da';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { oneOf, useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import type { NetworkOptions, Variant } from '../../lib/methods/explorers';
import { ASSOC_LABEL } from '../../lib/methods/network';
import { useTask, idOf } from '../../workers/useTask';
import { announce } from '../../lib/announce';
import { download, toTsv } from '../../lib/io/export';
import { levelWord, rankLabel } from '../../lib/core/process';
import { About, Empty, Field, Lede, Pending, RowButton, RunButton, TaskProgress, fixed, fmtPct } from '../../ui';
import Evidence from '../compare/Evidence';
import NoGroups from '../compare/NoGroups';
import { rowsNoun, twoGroups } from '../compare/wording';

const METHODS = { consensus: 'Consensus', clr_t: 'CLR Welch', wilcox: 'Wilcoxon', aldex: 'ALDEx2-like', linda: 'LinDA-like' };
const COUNT_METHODS = ['aldex', 'linda'];
/** tables up to this many values (taxa × samples) are refitted without asking; larger ones take more than a moment */
const QUICK = 20000;
const SHOWN = 200;

/** The robustness page: what can be checked, and after it has run one section per kind of evidence. */
export const Robustness = ({ ctx }: { ctx: Ctx }) => <Evidence ctx={ctx} filters={(inside) => <OtherFilters ctx={ctx}>{inside}</OtherFilters>} />;

const Maybe = ({ fold, children }: { fold: boolean; children: ReactNode }) => (fold ? <details className="choices"><summary><b>See the effects</b></summary>{children}</details> : <>{children}</>);

/** Every threshold of one filter in full. `children` stand at its end. */
function OtherFilters({ ctx, children }: { ctx: Ctx; children?: ReactNode }) {
  const { st, ds, proc } = ctx;
  const [query, search] = useState('');
  const [axis, setAxis] = useKept('robustness filter', 'prevalence', oneOf('prevalence', 'detection', 'depth'));
  const [choice, setMetric] = useKept('robustness method', 'consensus', oneOf(...Object.keys(METHODS)));
  const metric = ds.isRelative && COUNT_METHODS.includes(choice) ? 'consensus' : choice;
  const base = { prevalence: st.minPrevalence, detection: st.minRelAbundance, depth: st.minDepth };
  const values = axis === 'depth' ? [0, 500, 1000, 5000] : axis === 'detection' ? [0, .0001, .001, .005] : [.05, .1, .2, .3, .5];
  const field = axis as keyof typeof base;
  const variants: Variant[] = [...new Set([...values, base[field]])].sort((a, b) => a - b).map((v) => ({
    ...base, [axis]: v, label: (axis === 'depth' ? String(v) : Number((100 * v).toFixed(5)) + '%') + (v === base[field] ? ' *' : ''),
  }));
  const possible = !st.design?.enabled && twoGroups(ctx), quick = possible && proc.taxa.length * proc.samples.length <= QUICK;
  const task = useTask('robustness', () => (possible ? { ds, st, variants } : null), JSON.stringify([idOf(ds), ctx.analysisKey, variants]), { auto: quick, cache: true });
  const result = task.data;
  const rows = useMemo(() => {
    if (!result) return [];
    const maps = result.map((s) => new Map(s.rows.map((r) => [r.key, r])));
    const names = new Map(result.flatMap((s) => s.rows.map((r) => [r.key, r.taxon] as const)));
    return [...names].map(([key, name]) => {
      const cells = maps.map((m) => {
        const row = m.get(key);
        if (!row) return null;
        if (metric === 'consensus') return row;
        const t = row.methods[metric];
        if (!Number.isFinite(t?.q)) return null;
        return { effect: t.effect, call: t.q < st.alpha && direction(t) ? (direction(t) > 0 ? 'up' : 'down') : 'ns' };
      });
      const up = cells.filter((c) => c?.call === 'up').length, down = cells.filter((c) => c?.call === 'down').length;
      return { key, name, cells, up, down, support: Math.max(up, down) };
    }).sort((a, b) => b.support - a.support || a.name.localeCompare(b.name));
  }, [result, metric, st.alpha]);
  // a filter that removes nothing repeats the same test: how many of the runs differ
  const different = useMemo(() => new Set(result?.filter((s) => s.valid).map((s) => JSON.stringify([s.a, s.b, s.rows]))).size, [result]);
  if (!possible) return (
    <section className="card">
      <h2>{st.design?.enabled || children ? 'Filter sensitivity' : 'Choose two groups first'}</h2>
      {!st.design?.enabled ? <NoGroups ctx={ctx} /> : <p className="lede">Every threshold can be listed for two independent groups, not for a design formula. <button type="button" className="link-btn" onClick={() => ctx.openSettings('compare')}>Change the comparison</button></p>}
      {children}
    </section>
  );
  const now = ctx.focused.taxa; // the taxon looked at last comes first
  const shown = rows.filter((r) => r.name.toLowerCase().includes(query.toLowerCase())).sort((a, b) => Number(b.name === now) - Number(a.name === now));
  const own = variants.findIndex((v) => v.label.endsWith(' *')), run = result?.filter((s) => s.valid) ?? [], valid = run.length, same = valid > 1 && different === 1;
  const found = rows.filter((r) => ['up', 'down'].includes(r.cells[own]?.call ?? ''));
  const hold = found.filter((r) => r.support === valid && r.up * r.down === 0).length;
  const vary = <Field label="Filter to vary">
    <select value={axis} onChange={(e) => setAxis(e.target.value)}>
      <option value="prevalence">Minimum prevalence</option>
      <option value="detection">Detection threshold</option>
      {!ds.isRelative && <option value="depth">Minimum reads per sample</option>}
    </select>
  </Field>;
  return (
    <section className="card">
      <h2>Filter sensitivity</h2>
      <Lede title="How the thresholds are tested" more={<>
        <p>{ctx.contrast.title} at {levelWord(ds, proc)} level, tested again with one filter changed at a time. Your own settings stay as they are.</p>
        <p>Every method that suits these data and runs in the browser is refitted at each threshold. "Found in" counts the more frequent direction across all valid runs, including runs where the taxon disappears.</p>
        <p>Thresholds that leave fewer than two taxa or fewer than two samples per group are skipped.{result && ` Samples per group (${ctx.contrast.a} and ${ctx.contrast.b}): ${result.map((s) => `${s.a} and ${s.b} at ${s.label.replace(' *', '')}`).join(', ')}.`}</p>
        <p>Exploratory only: these repeats share the same samples, so they are not independent validation.</p>
      </>}>{!result ? 'The same comparison at other thresholds.'
        : valid < 2 ? 'The other thresholds leave too few taxa or samples, so this does not test robustness. Vary another filter.'
        : same ? `All ${valid} thresholds keep the same ${run[0].taxa} ${rowsNoun(ds, proc, run[0].taxa)} and ${run[0].a + run[0].b} samples, so this does not test robustness. Vary another filter.`
        : `${found.length ? `${hold} of ${found.length} findings hold at every threshold.` : 'No finding to check at your current threshold.'}${different < valid ? ` The ${valid} thresholds give only ${different} different tables.` : ''}`}</Lede>
      {!result ? <>
        <div className="fields">{vary}</div>
        <Pending task={task} label={task.busy ? 'Repeating the tests' : `Repeat all tests at ${variants.length} thresholds`} action="Test the thresholds" />
      </> : <>
        <div className="fields">
          {vary}
          <Field label="Findings of"><select value={metric} onChange={(e) => setMetric(e.target.value)}>
            {Object.entries(METHODS).filter(([v]) => !ds.isRelative || !COUNT_METHODS.includes(v)).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select></Field>
          <Field label="Find a taxon"><input className="input" type="search" value={query} onChange={(e) => search(e.target.value)} /></Field>
          <button className="btn" onClick={() => download('sensitivity.json', JSON.stringify({ settings: st, axis, seed: 11, result }))}>Export all refits</button>
        </div>
        <Maybe fold={same}><div className="scroll"><table className="data" data-nosort>
          <thead><tr><th>{rankLabel(ds, proc)}</th>{result.map((s, i) => <th key={s.label}>{s.label.replace(' *', '')}{i === own && ' (yours)'}<br />{s.valid ? `${s.taxa} ${rowsNoun(ds, proc, s.taxa)}` : 'skipped'}</th>)}<th>Found in</th></tr></thead>
          <tbody>{shown.slice(0, SHOWN).map((r) => <tr key={r.key} className={ctx.selected.has(r.name) || r.name === now ? 'sel' : ''}>
            <td><RowButton pressed={ctx.selected.has(r.name)} onClick={() => ctx.toggle(r.name)} title="Select this taxon on every page">{r.name}</RowButton></td>
            {r.cells.map((c, i) => <td key={i} style={{ background: c?.call === 'up' ? 'var(--coral-soft)' : c?.call === 'down' ? 'var(--teal-soft)' : undefined }}>
              {c ? <>{c.call === 'up' ? '↑ ' : c.call === 'down' ? '↓ ' : ''}<span className={c.call === 'ns' ? 'muted' : ''}>{fixed(c.effect, 2)}</span></> : <span className="muted">not tested</span>}</td>)}
            <td>{r.support} of {valid}{r.up * r.down > 0 && ', direction changes'}</td></tr>)}</tbody>
        </table></div>
        <p className="small muted">Numbers are log2 changes in {ctx.contrast.b}. A coloured cell with an arrow is a finding at FDR {st.alpha}. {shown.length > SHOWN ? `The first ${SHOWN} of ${shown.length} taxa are shown.` : `${shown.length} ${shown.length === 1 ? 'taxon' : 'taxa'}.`}</p></Maybe>
      </>}
      {ds.isRelative && <p className="note">These data hold {MEASURES[measureOf(ds)].plural}, so only CLR Welch and Wilcoxon can run, and both must agree.</p>}
      {children}
    </section>
  );
}

const REPEATS = [25, 50, 100, 200], SUPPORT = [0, .5, .75, .9];
export function Stability({ ctx, samples, options }: { ctx: Ctx; samples: number[]; options: NetworkOptions }) {
  const [runs, setRuns] = useKept('stability repeats', 25, (v) => REPEATS.includes(v));
  const [cut, setCut] = useKept('stability support', 0, (v) => SUPPORT.includes(v));
  const task = useTask('stability', () => ({ proc: ctx.proc, samples, options, runs }), JSON.stringify([idOf(ctx.proc), samples, options, runs]), { auto: false, cache: true });
  const result = task.data;
  const edges = result?.edges.filter((e) => e.same / runs >= cut) ?? [];
  const few = samples.length < 10;
  const title = result ? `${edges.length} of ${result.edges.length} edges reach the minimum support` : 'Which edges are stable?';
  // the start button makes way for the results: the answer is read out and the keyboard focus moves to the first new control
  const support = useRef<HTMLSelectElement>(null), waiting = useRef(false);
  useEffect(() => {
    if (task.busy) waiting.current = true;
    else if (waiting.current) { waiting.current = false; if (result) announce(title); if (document.activeElement === document.body) support.current?.focus({ preventScroll: true }); }
  }, [task.busy]);
  return (
    <section className="card">
      <h2>{title}</h2>
      <p className="lede">The network is drawn again from resampled samples. Support is the share of repeats that find an edge again with the same sign.</p>
      {few ? <p className="note info">This check needs at least 10 samples.</p> : (
        <div className="fields">
          <Field label="Repeats"><select value={runs} onChange={(e) => setRuns(+e.target.value)}>{REPEATS.map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
          {result && <Field label="Minimum support"><select ref={support} value={cut} onChange={(e) => setCut(+e.target.value)}>{SUPPORT.map((v) => <option key={v} value={v}>{v ? `${v * 100}%` : 'any'}</option>)}</select></Field>}
          {result ? <>
            <button className="btn" onClick={() => download('edge-stability.tsv', toTsv(['source', 'target', 'association', 'same_sign', 'opposite_sign', 'same_module', 'repeats'], edges.map((e) => [e.source, e.target, e.weight, e.same / runs, e.opposite / runs, e.together / runs, runs])))}>Export edges</button>
            <button className="btn" onClick={() => download('node-stability.tsv', toTsv(['feature', 'present', 'mean_degree', 'hub_fraction'], result.nodes.map((n) => [n.id, n.present / runs, n.totalDegree / runs, n.hub / runs])))}>Export nodes</button>
          </> : <RunButton task={task} className="btn primary">Test the edges</RunButton>}
        </div>
      )}
      {task.busy && <TaskProgress label="Resampling the network" progress={task.progress} />}
      {task.error && <p className="note" role="alert">{task.error}</p>}
      {result && <>
        <div className="scroll"><table className="data" {...(edges.length > 100 ? { 'data-nosort': true } : {})}><thead><tr><th>Taxon</th><th>Taxon</th><th>Weight</th><th>Same sign</th><th>Opposite sign</th><th>Same module</th></tr></thead><tbody>
          {edges.slice(0, 100).map((e, i) => <tr key={i}><td>{e.source}</td><td>{e.target}</td><td>{fixed(e.weight, 2)}</td><td><span className="bar-mini" aria-hidden><i style={{ width: `${100 * e.same / runs}%` }} /></span>{fmtPct(e.same / runs)}</td><td>{fmtPct(e.opposite / runs)}</td><td>{fmtPct(e.together / runs)}</td></tr>)}
        </tbody></table></div>
        {edges.length > 100 && <p className="small muted">The first 100 edges are shown. Export them for the full list.</p>}
        <h3>Most frequent hubs</h3>
        <p className="small muted">How often a taxon is a hub: in the top tenth by number of edges, ties included. Choose one to select it on every page.</p>
        <div className="taglist">{result.nodes.filter((n) => n.hub).slice(0, 10).map((n) => <button className={'chip' + (ctx.selected.has(n.id) ? ' on' : '')} aria-pressed={ctx.selected.has(n.id)} key={n.id} onClick={() => ctx.toggle(n.id)}>{n.id} ({fmtPct(n.hub / runs)})</button>)}</div>
      </>}
      <About>
        <p>Independent samples are drawn with replacement and {ASSOC_LABEL[options.method]} is refitted at the current thresholds (seed 753). Missing nodes count as absent. "Same module" measures how often both taxa fall in the same module of the positive-edge partition.</p>
        <p>This measures sensitivity, not causation or significance.</p>
      </About>
    </section>
  );
}
