import { groupsAmong, levelsOf } from '../../lib/core/defaults';
import { useMemo, useState } from 'react';
import { oneOf, useKept, within } from '../../app/kept';
import { useStudyIdentity } from '../../app/studyIdentity';
import type { Ctx } from '../../app/context';
import { harmonise, leftOutNames, metaAnalyse, pooledMatrix, studyEffects, type EffectKind, type MetaRow, type PoolTest, type Study, type StudyEffects } from '../../lib/methods/meta';
import { predictionInterval } from '../../lib/methods/explorers';
import { moveFocus, useFocusResults } from '../integrate/AddFiles';
import { RequiredFormat } from '../integrate/MissingInput';
import { Replication } from '../review/Profiles';
import { splitStudies } from '../../lib/methods/evidence';
import { CAVEAT, kindOfLoaded, MANY, sayer, splitLevels, type SplitKind } from '../../lib/core/studyIdentity';
import { StudyField } from './StudyField';
import { Parts, useParts, useWords } from './words';
import { CrossStudy } from './CrossStudy';
import { PoolChanges } from './PoolChanges';
import { cohortDataset, COHORT_COUNT } from '../../data/multicohort';
import { categoricalFields, levelWord } from '../../lib/core/process';
import { download } from '../../lib/io/export';
import { splitTable } from '../../lib/io/figureTable';
import { About, CopyButton, Empty, Field, Figure, GROUP_COLORS, Hint, Lede, RowButton, Seg, diverging, esc, fmtP, hideTip, lin, niceTicks, showTip, trunc, Pending, useRowCap, PHONE_W, phoneName, useNarrow, Covers, CoverPick, DimsPick, Space3D, TurnButtons, coverText, useTurn, type Cover, type Dims } from '../../ui';
import { idOf, useTask } from '../../workers/useTask';

let nextId = 1;

/** Two studies can carry one name, for example two countries of the same dataset. Results are grouped by name, so the second becomes "name (2)". */
const distinct = (names: string[]) => {
  const seen = new Set<string>();
  return names.map((name) => { let own = name; for (let n = 2; seen.has(own); n++) own = `${name} (${n})`; seen.add(own); return own; });
};

/** The first two studies that compare the same samples of one dataset, for example the whole of it and a part. */
function countedTwice(studies: Study[]): { a: string; b: string; n: number } | undefined {
  const compared = studies.map((s) => new Set(s.ds.samples.filter((x) => [s.a, s.b].includes(s.ds.metadata[x]?.[s.field] ?? ''))));
  for (let i = 0; i < studies.length; i++) for (let k = i + 1; k < studies.length; k++) {
    const n = studies[i].ds.name === studies[k].ds.name ? [...compared[i]].filter((x) => compared[k].has(x)).length : 0;
    if (n) return { a: studies[i].name, b: studies[k].name, n };
  }
}

export default function Meta({ ctx }: { ctx: Ctx }) {
  const { studies, setStudies, st } = ctx;
  const [kind, setKind] = useKept<EffectKind>('meta effect', 'linda', oneOf('linda', 'clr'));
  const [method, setMethod] = useKept<'REML' | 'DL'>('meta method', 'REML', oneOf('REML', 'DL'));
  const [test, setTest] = useKept<PoolTest>('meta test', 'z', oneOf('z', 'knha'));
  const [minStudies, setMinStudies] = useKept('meta studies', 2, (v) => Number.isInteger(v) && v >= 2 && v < 1000);
  const [minPrev, setMinPrev] = useKept('meta prevalence', 0.1, within(0, 0.5));
  const [picked, setPicked] = useState<string | null>(ctx.focused.taxa || null);

  const add = (list: Study[]) => { const names = distinct([...studies, ...list].map((s) => s.name)); setStudies([...studies, ...list.map((s, k) => ({ ...s, name: names[studies.length + k] }))]); };
  const addCurrent = () => {
    const ds = ctx.ds;
    add([{ id: `s${nextId++}`, name: ds.name.replace(/^Example: /, '').slice(0, 60), ds, field: st.groupField, a: st.groupA, b: st.groupB }]);
  };
  const addExample = () => {
    const list: Study[] = Array.from({ length: COHORT_COUNT }, (_, k) => { const ds = cohortDataset(k); return { id: `s${nextId++}`, name: ds.name.replace(' (simulated)', ''), ds, field: 'diagnosis', a: 'Control', b: 'IBD' }; });
    add(list);
  };
  const identity = useStudyIdentity(ctx.ds, st), split = identity.now;
  const addSplit = () => split && add(splitStudies(ctx.ds, st, split.field).map((s) => ({ ...s, id: `s${nextId++}`, split: { field: split.field, kind: split.kind } })));
  const parts = split ? splitLevels(ctx.ds, st, split.field) : { used: [], small: [] };
  // the same samples must not count twice
  const offered = identity.fields.length > 0 && !studies.some((s) => s.ds.name === ctx.ds.name && s.ds.samples.some((x) => ctx.ds.samples.includes(x)));
  const canSplit = offered && !!split;
  const update = (id: string, patch: Partial<Study>) => setStudies(studies.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  const ready = useMemo(() => studies.filter((s) => { const l = levelsOf(s.ds, s.field); return l.includes(s.a) && l.includes(s.b) && s.a !== s.b; }), [studies]);
  const named = useMemo(() => { const names = distinct(ready.map((s) => s.name)); return ready.map((s, k) => ({ ...s, name: names[k] })); }, [ready]);
  const twice = useMemo(() => countedTwice(named), [named]);
  const eff = useMemo(() => named.map((s) => studyEffects(s, { ...st, minPrevalence: 0, minRelAbundance: 0 }, kind)), [named, st, kind]);
  const rows = useMemo(() => (eff.length >= 2 ? metaAnalyse(eff, st.rank, method, Math.min(minStudies, eff.length), minPrev, test) : []), [eff, method, test, minStudies, minPrev, st.rank]);
  const sig = rows.filter((r) => r.q < st.alpha);
  // studies without a taxonomy have features, not taxa at a rank
  const ranked = eff.findIndex((e) => !e.proc.unranked);
  const level = ranked < 0 ? 'feature' : levelWord(ready[ranked].ds, eff[ranked].proc);
  const pick = (t: string) => { setPicked(t); ctx.focus('taxa', t, true); };
  const pickedRow = rows.find((r) => r.taxon === picked) ?? sig[0] ?? rows[0];

  const names = eff.map((e) => e.study), pooled = eff.length >= 2;
  // only studies are pooled as independent: parts of one table are called what they are
  const unit = useMemo(() => kindOfLoaded(named, identity.chosen, ctx.ds.name), [named, identity.chosen]), say = useMemo(() => sayer(unit), [unit]);
  useFocusResults(pooled);

  return (
    <Parts.Provider value={unit}>
      {pooled && (
        <div className="card">
          <h2>{unit === 'study' ? 'Which taxa differ across the studies?' : `Analysis across ${MANY[unit]}: which taxa differ?`}</h2>
          {CAVEAT[unit] && <p className="note">{CAVEAT[unit]}</p>}
          {twice && <p className="note" role="status">{twice.a} and {twice.b} share {twice.n} {twice.n === 1 ? 'sample, which counts' : 'samples, which count'} twice here, so the p values are too small. Remove one of them, or compare groups without common samples.</p>}
          <div className="fields">
            <Field label={say('Effect in each study')} hint={say("LinDA-corrected removes each study's compositional bias before pooling (recommended)")}><select value={kind} onChange={(e) => setKind(e.target.value as EffectKind)}><option value="linda">LinDA-corrected</option><option value="clr">CLR difference</option></select></Field>
            <Field label={say('Between-study variance')}><select value={method} onChange={(e) => setMethod(e.target.value as 'REML' | 'DL')}><option value="REML">REML</option><option value="DL">DerSimonian–Laird</option></select></Field>
            <Field label="Test of the pooled effect"><select value={test} onChange={(e) => setTest(e.target.value as PoolTest)}><option value="z">z-test</option><option value="knha">Hartung–Knapp</option></select></Field>
            <Field label={say`Taxa in ≥ ${Math.min(minStudies, eff.length)} studies`}><input type="range" min={2} max={eff.length} value={Math.min(minStudies, eff.length)} onChange={(e) => setMinStudies(+e.target.value)} /></Field>
            <Field label={say`In ≥ ${Math.round(minPrev * 100)}% of a study's samples`}><input type="range" min={0} max={0.5} step={0.05} value={minPrev} onChange={(e) => setMinPrev(+e.target.value)} /></Field>
          </div>
          {test === 'z' && eff.length < 10 && <p className="small">{say('Fewer than 10 studies: the Hartung–Knapp test is recommended. ')}<Hint label="About the Hartung–Knapp test">{say('With few studies that differ, the z-test gives too many false positives. Hartung–Knapp scales the standard error by the observed spread and uses a t distribution with k − 1 degrees of freedom. With two or three studies it finds little. If the effects are very similar, its P can be smaller than that of the z-test.')}</Hint></p>}
          {pickedRow ? (
            <div className="grid2" style={{ marginTop: 22 }}>
              <div><SummaryForest ctx={ctx} rows={rows} picked={pickedRow.taxon} onPick={pick} /></div>
              <div id="meta-forest" className="meta-part"><TaxonForest ctx={ctx} row={pickedRow} studies={names} names={usedNames(pickedRow, eff)} /></div>
            </div>
          ) : <Empty text={say('No taxon is found in enough studies. Allow fewer studies or a lower share of samples.')} />}
          <div className="grid3" style={{ marginTop: 18 }}>
            <div className="stat"><b>{sig.length}</b><span>taxa with FDR &lt; {st.alpha} ({sig.filter((r) => r.fit.est > 0).length} higher, {sig.filter((r) => r.fit.est < 0).length} lower)</span></div>
            <div className="stat">{sig.some((r) => r.robust !== null) ? <><b>{sig.filter((r) => r.robust).length} of {sig.filter((r) => r.robust !== null).length}</b><span>{say('of them hold when any one study is left out')}</span></> : <><b>–</b><span>{say('hold when any one study is left out (needs three studies)')}</span></>}</div>
            <div className="stat"><b>{sig.filter((r) => r.fit.I2 > 50).length}</b><span>{say('significant, but differ between studies (I² > 50%)')}</span></div>
            <div className="stat"><b>{rows.length}</b><span>{level === 'feature' ? 'features' : `${level}-level taxa`} pooled</span></div>
            <div className="stat"><b>{eff.length}</b><span>{say('studies, ')}{eff.reduce((a, e) => a + e.nA + e.nB, 0)} samples compared</span></div>
          </div>
          <About>
            <p>{say('Each estimate requires at least two observations per group. Leave-one-out requires three contributing studies and checks direction and raw P < 0.05, with the test chosen above.')}</p>
          </About>
        </div>
      )}
      <div className="card">
        <h2>{pooled ? say('The studies') : studies.length ? 'One more study is missing' : 'Studies are missing'}</h2>
        <Lede title="How studies are combined" more={<>
          <p>Combine studies of the same question to see which taxa differ in all of them, and which in only one.</p>
          <p>Load each study on the Load data page (your files, a published study or a public repository), choose the groups to compare, then add it here. Studies stay in this tab until you close it. A session saved with computed results keeps them. The example adds four simulated cohorts of inflammatory bowel disease.</p>
          <p>Each study is analysed on its own (same rank and filters), taxa are matched across studies by harmonised names, and per-study effects are pooled with a random-effects model (as metafor::rma; the approach of MMUPHin and of cross-cohort meta-analyses such as Wirbel et al. 2019). Heterogeneity (I², τ²) and leave-one-study-out checks show how consistent a signal is.</p>
        </>}>{pooled ? 'Each one is analysed on its own, then the effects are pooled.' : 'This analysis compares at least two studies, each with two groups. Add the open data, then the next study.'}</Lede>
        {studies.length > 0 && (
        <div className="scroll">
          <table className="data meta-list">
            <thead><tr><th>{say('Study')}</th><th>Samples</th><th>Compare by</th><th>Reference (A)</th><th>Compared (B)</th><th>n A / n B</th><th>Remove</th></tr></thead>
            <tbody>{studies.map((s) => {
              const fields = categoricalFields(s.ds), lv = levelsOf(s.ds, s.field);
              const k = ready.indexOf(s), e = eff[k]; // the figures colour the studies that are ready
              return (
                <tr key={s.id}>
                  <td><span style={{ color: k < 0 ? 'var(--muted)' : GROUP_COLORS[k % GROUP_COLORS.length] }} aria-hidden>■</span> <input className="list-name" aria-label="Study name" value={s.name} onChange={(ev) => update(s.id, { name: ev.target.value })} /></td>
                  <td>{s.ds.samples.length}</td>
                  <td><select className="input" aria-label={`Compare by, ${s.name}`} value={fields.includes(s.field) ? s.field : ''} onChange={(ev) => { const g = groupsAmong(levelsOf(s.ds, ev.target.value), { groupA: '', groupB: '' }); update(s.id, { field: ev.target.value, a: g.groupA, b: g.groupB }); /* the control group is the reference, as in the other studies */ }}>{!fields.includes(s.field) && <option value="" disabled>choose…</option>}{fields.map((f) => <option key={f} value={f}>{f}</option>)}</select></td>
                  <td><select className="input" aria-label={`Reference (A), ${s.name}`} value={s.a} onChange={(ev) => update(s.id, { a: ev.target.value,b:ev.target.value===s.b?s.a:s.b })}>{lv.map((l) => <option key={l} value={l}>{l}</option>)}</select></td>
                  <td><select className="input" aria-label={`Compared (B), ${s.name}`} value={s.b} onChange={(ev) => update(s.id, { b: ev.target.value,a:ev.target.value===s.a?s.b:s.a })}>{lv.map((l) => <option key={l} value={l}>{l}</option>)}</select></td>
                  <td>{e ? `${e.nA} / ${e.nB}` : <span className="muted">not ready</span>}</td>
                  <td><button className="link-btn" aria-label={`Remove ${s.name}`} onClick={(e) => { setStudies(studies.filter((x) => x.id !== s.id)); moveFocus(e.currentTarget, 'td .link-btn, .row .btn'); }}>Remove</button></td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
        )}
        {studies.length > ready.length && <p className="note">{studies.length - ready.length === 1 ? 'One study needs' : `${studies.length - ready.length} studies need`} two different groups to compare. Choose them in the table.</p>}
        <div className="row" style={{ marginTop: 14 }}>
          <button className={'btn' + (pooled ? '' : ' primary')} disabled={!ctx.dsAll.metaFields.length} title={ctx.dsAll.metaFields.length ? undefined : 'These data have no sample metadata, so there are no groups to compare'} onClick={addCurrent}>Add the current dataset</button>
          {canSplit && <button className="btn" onClick={addSplit}>Split the current data by {split.field}</button>}
          <button className="btn" onClick={() => ctx.goto('data')}>Load another study</button>
          <button className="btn" onClick={addExample}>Try an example</button>
          {!pooled && <RequiredFormat places={['table', 'meta']} />}
          {studies.length > 0 && <button className="btn" onClick={(e) => { setStudies([]); moveFocus(e.currentTarget, '.row .btn'); }}>Clear all</button>}
        </div>
        {ctx.dsAll.metaFields.length > 0 && <p className="small">{st.groupA && st.groupB && st.groupA !== st.groupB ? `The current dataset is added with its comparison, ${st.groupB} vs ${st.groupA}.` : 'The current data have no two groups to compare yet.'} <button className="link-btn" onClick={() => ctx.openSettings('compare')}>Change the comparison</button></p>}
        {offered && <details className="choices" open={!!split || !!identity.suggestion}>
          <summary><b>Split the current data</b> <span className="muted">if they hold several studies</span></summary>
          <StudyField id={identity} />
          {split && <p className="small">{sayer(split.kind)`${parts.used.length} studies with both groups, by ${split.field}.`}{parts.small.length > 0 && ` Left out, with fewer than three samples in a group: ${parts.small.join(', ')}.`}</p>}
        </details>}
      </div>
      {pooled && <CrossStudy ctx={ctx} studies={named} eff={eff} rows={rows} level={level} taxon={picked ?? pickedRow?.taxon ?? null} pick={pick} minPrev={minPrev} />}
      {rows.length > 0 && (
        <>
          <div className="card" id="meta-effects"><StudyHeatmap ctx={ctx} rows={rows} picked={pickedRow?.taxon} studies={names} onPick={pick} /></div>
          <div className="card" data-closed><PoolChanges ctx={ctx} eff={eff} rows={rows} groups={[...new Set(named.map((s) => `${s.b} vs ${s.a}`))].join('; ')} method={method} test={test} minStudies={Math.min(minStudies, eff.length)} minPrev={minPrev} /></div>
          <div className="card" data-closed><BatchCheck eff={eff} rows={rows} /></div>
          <Replication rows={rows} names={names} pick={pick} />
          <div className="card" data-closed><MetaTable ctx={ctx} unit={unit} rows={rows} level={level} eff={eff} method={method} test={test} kind={kind} minStudies={Math.min(minStudies, eff.length)} minPrev={minPrev} onPick={pick} /></div>
          <MatchedNames eff={eff} rank={st.rank} rows={rows} />
        </>
      )}
    </Parts.Provider>
  );
}

/** The names a pooled taxon has in the studies that contribute to it. */
const usedNames = (r: MetaRow, eff: StudyEffects[]) => [...new Set(r.members.flatMap((i, s) => (i === null ? [] : [eff[s].taxa[i]])))];

/** Which taxa were paired across studies under different names, and which look-alike rows of a study were left out. */
function MatchedNames({ eff, rank, rows }: { eff: StudyEffects[]; rank: string; rows: MetaRow[] }) {
  const say = useWords(), unit = useParts();
  // only names that could be pooled: found in at least two studies, and not a placeholder
  const leftOut = useMemo(() => leftOutNames(harmonise(eff, rank).filter((g) => g.matched.filter((m) => m.length).length > 1 && !/^(unassigned|unclassified)/i.test(g.name)), eff), [eff, rank]);
  const renamed = rows.map((r) => ({ taxon: r.taxon, others: usedNames(r, eff).filter((l) => l !== r.taxon) })).filter((r) => r.others.length);
  if (!renamed.length && !leftOut.length) return <p className="small muted">{say('Every taxon has the same name in all studies, and no study lists one twice.')}</p>;
  const save = () => download('meta_name_matching.tsv', splitTable(unit, ['taxon', 'study', 'name_in_study', 'status'], [
    ...renamed.flatMap((r) => r.others.map((l) => [r.taxon, eff.filter((e) => e.taxa.includes(l)).map((e) => e.study).join('; '), l, 'matched by name'])),
    ...leftOut.flatMap((x) => x.labels.map((l) => [x.used ?? '', x.study, l, x.used ? 'left out: another row holds at least 90% of the reads' : 'left out: no row holds at least 90% of the reads'])),
  ]));
  return (
    <div className="card" data-closed>
    <h2>{say('Taxon names across studies')}</h2>
    <details className="about" open={leftOut.some((x) => x.used === null)}>
      <summary>{renamed.length} matched under different names, {leftOut.reduce((n, x) => n + x.labels.length, 0)} left out</summary>
      {leftOut.length > 0 && <>
        <p className="small">{say('Left out, because the study has several rows for the same name:')}</p>
        <ul className="small scroll" style={{ maxHeight: 200 }}>{leftOut.map((x) => <li key={x.study + x.labels.join('|')}><b>{x.study}</b>: {x.labels.join(', ')} ({x.used ? `${x.used} is used, it holds at least 90% of their reads` : say('none of them holds at least 90% of their reads, so this study does not count for this taxon')})</li>)}</ul>
      </>}
      {renamed.length > 0 && <>
        <p className="small">Matched by name (synonyms, split genera or spelling):</p>
        <ul className="small scroll" style={{ maxHeight: 200 }}>{renamed.map((r) => <li key={r.taxon}><b>{r.taxon}</b> = {r.others.join(', ')}</li>)}</ul>
      </>}
      <button type="button" className="btn small" onClick={save}>TSV</button>
    </details>
    </div>
  );
}

/** Does a finding hold when any one study is left out? A taxon that is not significant has nothing to lose. */
const holds = (r: MetaRow, alpha: number) => (r.robust === null ? 'not assessed' : r.q >= alpha ? 'not significant' : r.robust ? 'yes' : 'no');

function SummaryForest({ ctx, rows, picked, onPick }: { ctx: Ctx; rows: MetaRow[]; picked?: string; onPick: (t: string) => void }) {
  const say = useWords(), narrow = useNarrow();
  const top = [...rows].slice(0, 30).sort((a, b) => b.fit.est - a.fit.est);
  const W = narrow ? PHONE_W : 560, rh = 20, m = narrow ? { l: 124, r: 62, t: 24, b: 50 } : { l: 200, r: 84, t: 24, b: 36 };
  const H = m.t + top.length * rh + m.b;
  const ex = Math.max(0.5, ...top.map((r) => Math.max(Math.abs(r.fit.ci[0]), Math.abs(r.fit.ci[1])))) * 1.05;
  const x = lin(-ex, ex, m.l, W - m.r);
  return (
    <Figure title="Pooled effects" name="meta_summary_forest"
      subtitle={<>The {top.length} taxa with the smallest p: right of zero means higher in the compared group. Filled = FDR &lt; {ctx.st.alpha}{say('. Click a taxon to see each study.')}</>}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Pooled effects" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.15 }}>
        {niceTicks(-ex, ex).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{t}</text></g>)}
        <line x1={x(0)} x2={x(0)} y1={m.t} y2={H - m.b} stroke="var(--ink)" />
        <text x={W - m.r + 24} y={m.t - 8} fontSize={11} textAnchor="middle" style={{ fill: 'var(--muted)' }}>{say('studies')}</text><text x={W - 4} y={m.t - 8} fontSize={11} textAnchor="end" style={{ fill: 'var(--muted)' }}>I²</text>
        {top.map((r, i) => {
          const y = m.t + i * rh + rh / 2, sig = r.q < ctx.st.alpha, col = r.fit.est > 0 ? 'var(--coral)' : 'var(--teal)';
          return (
            <g key={r.taxon} style={{ cursor: 'pointer' }} onClick={() => onPick(r.taxon)}
              onMouseMove={(e) => showTip(e, say`<b>${esc(r.taxon)}</b><br>pooled log2FC ${r.fit.est.toFixed(2)} [${r.fit.ci[0].toFixed(2)}, ${r.fit.ci[1].toFixed(2)}]<br>p ${fmtP(r.fit.p)}, FDR ${fmtP(r.q)}, ${r.k} studies<br>I² ${r.fit.I2.toFixed(0)}%, τ² ${r.fit.tau2.toFixed(3)}${r.robust===null?say('<br>Leave-one-out requires three studies'):holds(r, ctx.st.alpha) === 'no' ? say('<br><i>not robust to leaving out a study</i>') : ''}`)} onMouseLeave={hideTip}>
              {r.taxon === picked && <rect x={4} y={y - rh / 2} width={W - 8} height={rh} rx={4} fill="var(--teal-soft)" />}
              <text x={m.l - 8} y={y + 4} textAnchor="end" fontSize={11.5} fontWeight={sig ? 700 : 400}>{narrow ? phoneName(r.taxon) : trunc(r.taxon, 28)}{holds(r, ctx.st.alpha) === 'no' ? ' †' : r.robust === null ? ' –' : ''}</text>
              <line x1={x(r.fit.ci[0])} x2={x(r.fit.ci[1])} y1={y} y2={y} stroke={col} strokeWidth={1.6} />
              <rect x={x(r.fit.est) - 4} y={y - 4} width={8} height={8} transform={`rotate(45 ${x(r.fit.est)} ${y})`} fill={sig ? col : 'var(--panel)'} stroke={col} strokeWidth={1.5} />
              <text x={W - m.r + 24} y={y + 4} fontSize={11} textAnchor="middle" style={{ fill: 'var(--muted)' }}>{r.k}</text><text x={W - 4} y={y + 4} fontSize={11} textAnchor="end" style={{ fill: r.fit.I2 > 50 ? 'var(--amber-ink)' : 'var(--muted)' }}>{r.fit.I2.toFixed(0)}%</text>
            </g>
          );
        })}
        {narrow && <text x={(m.l + W - m.r) / 2} y={H - 20} textAnchor="middle" fontSize={11}>pooled log2FC (95% CI)</text>}
        <text x={narrow ? W / 2 : (m.l + W - m.r) / 2} y={H - 4} textAnchor="middle" fontSize={11}>{narrow ? say`† changes when a study is left out${top.some((r) => r.robust === null) ? say('; – too few studies') : ''}` : top.some((r) => r.robust === null) ? say('pooled log2FC (95% CI); † changes when a study is left out; – too few studies') : say('pooled log2 fold change (95% CI); † changes when a study is left out')}</text>
      </svg>
    </Figure>
  );
}

function TaxonForest({ ctx, row, studies, names }: { ctx: Ctx; row: MetaRow; studies: string[]; names: string[] }) {
  const say = useWords(), unit = useParts(), narrow = useNarrow();
  const items = row.perStudy.map((p, s) => ({ p, s })).filter((x) => x.p !== null) as { p: { effect: number; se: number; n: number }; s: number }[];
  const W = narrow ? PHONE_W : 540, rh = 28, m = { l: narrow ? 118 : 150, r: narrow ? 94 : 170, t: 28, b: 40 };
  const H = m.t + (items.length + 1.6) * rh + m.b;
  const lo = Math.min(row.fit.ci[0], ...items.map((x) => x.p.effect - 1.96 * x.p.se)), hi = Math.max(row.fit.ci[1], ...items.map((x) => x.p.effect + 1.96 * x.p.se));
  const pad = (hi - lo) * 0.08 || 0.5;
  const x = lin(Math.min(lo, 0) - pad, Math.max(hi, 0) + pad, m.l, W - m.r);
  const wts = items.map((x2) => 1 / (x2.p.se ** 2 + row.fit.tau2)), wsum = wts.reduce((a, b) => a + b, 0);
  const yP = m.t + (items.length + 0.6) * rh;
  return (
    <>
    <Figure title={say`${trunc(row.taxon, 40)} in each study`} name={`forest_${row.taxon.replace(/\W+/g, '_')}`}
      subtitle={<>{say('Log2 fold change ± 95% CI per study (larger box = more weight) and the pooled estimate (diamond).')}{names.length > 1 ? ` Matched names: ${names.join(', ')}.` : ''}</>}
      tools={<button className="btn small" onClick={() => ctx.toggle(row.taxon)}>{ctx.selected.has(row.taxon) ? 'Deselect' : 'Select'}</button>}
      onCsv={() => download(`forest_${row.taxon}.tsv`, splitTable(unit, ['study', 'log2FC', 'SE', 'n', 'weight_pct'], [...items.map((it, k) => [studies[it.s], it.p.effect, it.p.se, it.p.n, (100 * wts[k]) / wsum]), ['pooled (RE)', row.fit.est, row.fit.se, '', 100]]))}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Forest plot" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.15 }}>
        {niceTicks(Math.min(lo, 0) - pad, Math.max(hi, 0) + pad, 5).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t - 6} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{t}</text></g>)}
        <line x1={x(0)} x2={x(0)} y1={m.t - 6} y2={H - m.b} stroke="var(--ink)" />
        <text x={W - m.r + 10} y={m.t - 10} fontSize={11} style={{ fill: 'var(--muted)' }}>{narrow ? 'log2FC (weight)' : 'log2FC [95% CI]  weight'}</text>
        {items.map((it, k) => {
          const y = m.t + k * rh + rh / 2, e = it.p.effect, c0 = e - 1.96 * it.p.se, c1 = e + 1.96 * it.p.se, w = wts[k] / wsum, sz = 4 + 10 * Math.sqrt(w);
          return (
            <g key={it.s} {...(narrow && { onMouseMove: (ev: React.MouseEvent) => showTip(ev, `<b>${esc(studies[it.s])}</b><br>log2FC ${e.toFixed(2)} [${c0.toFixed(2)}, ${c1.toFixed(2)}]`), onMouseLeave: hideTip })}>
              <text x={m.l - 8} y={y + 4} textAnchor="end" fontSize={11}><tspan style={{ fill: GROUP_COLORS[it.s % GROUP_COLORS.length] }}>■ </tspan>{trunc(studies[it.s], narrow ? 14 : 19)}</text>
              <line x1={x(c0)} x2={x(c1)} y1={y} y2={y} stroke="var(--ink)" strokeWidth={1.3} />
              <rect x={x(e) - sz / 2} y={y - sz / 2} width={sz} height={sz} fill={e > 0 ? 'var(--coral)' : 'var(--teal)'} />
              <text x={W - m.r + 10} y={y + 4} fontSize={11}>{narrow ? `${e.toFixed(2)} (${(w * 100).toFixed(0)}%)` : <>{e.toFixed(2)} [{c0.toFixed(2)}, {c1.toFixed(2)}]  {(w * 100).toFixed(0)}%</>}</text>
            </g>
          );
        })}
        <path d={`M${x(row.fit.ci[0])},${yP}L${x(row.fit.est)},${yP - 8}L${x(row.fit.ci[1])},${yP}L${x(row.fit.est)},${yP + 8}Z`} fill={row.q < ctx.st.alpha ? (row.fit.est > 0 ? 'var(--coral)' : 'var(--teal)') : 'var(--line-strong)'} stroke="var(--ink)" />
        <text x={m.l - 8} y={yP + 4} textAnchor="end" fontSize={11.5} fontWeight={700}>{narrow ? 'Pooled' : 'Random effects'} ({row.k})</text>
        <text x={W - m.r + 10} y={yP + 4} fontSize={11} fontWeight={700}>{row.fit.est.toFixed(2)}{narrow ? null : <> [{row.fit.ci[0].toFixed(2)}, {row.fit.ci[1].toFixed(2)}]</>}</text>
        <text x={narrow ? W / 2 : (m.l + W - m.r) / 2} y={H - 4} textAnchor="middle" fontSize={11}>log2 fold change; p {fmtP(row.fit.p)}, FDR {fmtP(row.q)}</text>
      </svg>
    </Figure>
      <p className="small muted">Heterogeneity: Q = {row.fit.Q.toFixed(2)} (p {fmtP(row.fit.Qp)}), I² = {row.fit.I2.toFixed(0)}%, τ² = {row.fit.tau2.toFixed(3)}.</p>
      {row.loo.length > 0 && <details className="about"><summary>{say('Leave one study out')}</summary><p className="small">{row.loo.map((l) => `Without ${l.study}: ${l.est.toFixed(2)} (p ${fmtP(l.p)})`).join('; ')}.</p></details>}
    </>
  );
}

function StudyHeatmap({ ctx, rows, picked, studies, onPick }: { ctx: Ctx; rows: MetaRow[]; picked?: string; studies: string[]; onPick: (t: string) => void }) {
  const say = useWords(), narrow = useNarrow();
  const own = rows.filter((r) => ctx.selected.has(r.taxon)), [which, setWhich] = useKept<'top' | 'own'>('view meta heatmap', 'top'), mine = which === 'own' && own.length > 0;
  const top = (mine ? own : rows).slice(0, 40).sort((a, b) => b.fit.est - a.fit.est);
  const m = narrow ? { l: 118, t: 118, r: 34 } : { l: 210, t: 90, r: 60 };
  const cw = narrow ? Math.max(26, (PHONE_W - m.l - m.r - 8) / (studies.length + 1)) : 100, rh = 18, gap = narrow ? 8 : 20;
  const W = m.l + (studies.length + 1) * cw + gap + m.r, H = m.t + top.length * rh + 40;
  const lim = Math.max(0.5, ...top.flatMap((r) => r.perStudy.map((p) => Math.abs(p?.effect ?? 0))));
  return (
    <Figure title={say('Effects per study')} name="meta_heatmap" subtitle={<>A row of one colour is a signal that repeats. <Hint label="Colours">Red is higher, teal lower in the compared group. Blank means not present, or below the prevalence cut-off.</Hint>{mine ? ` Your selected taxa are shown${own.length > 40 ? `, the 40 of ${own.length} with the smallest p` : ''}.` : rows.length > 40 ? ` The 40 of ${rows.length} taxa with the smallest p are shown.` : ''}</>}
      tools={own.length > 0 ? <Seg value={mine ? 'own' : 'top'} options={[{ value: 'top', label: 'Strongest' }, { value: 'own', label: `Selected (${own.length})` }]} onChange={setWhich} /> : undefined}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={say('Effects per study heatmap')} className={narrow && W <= PHONE_W ? 'fit-plot' : W > 1140 ? 'fixed' : ''} width={W > 1140 ? W : undefined} style={{ maxWidth: W * 1.1 }}>
        {[...studies, 'Pooled'].map((s, k) => <text key={s} transform={`translate(${m.l + k * cw + (k === studies.length ? gap : 0) + cw / 2},${m.t - 6}) rotate(${narrow ? -60 : -30})`} fontSize={11.5} fontWeight={k === studies.length ? 700 : 400}>{trunc(s, narrow ? 18 : 22)}</text>)}
        {top.map((r, i) => (
          <g key={r.taxon} style={{ cursor: 'pointer' }} onClick={() => onPick(r.taxon)}>
            {r.taxon === picked && <rect x={2} y={m.t + i * rh - 1} width={W - 4} height={rh} rx={4} fill="var(--teal-soft)" />}
            <text x={m.l - 6} y={m.t + i * rh + rh * 0.75} textAnchor="end" fontSize={11.5} fontWeight={r.q < ctx.st.alpha ? 700 : 400}
              {...(narrow && { onMouseMove: (e: React.MouseEvent) => showTip(e, `<b>${esc(r.taxon)}</b>`), onMouseLeave: hideTip })}>{narrow ? phoneName(r.taxon) : trunc(r.taxon, 30)}</text>
            {r.perStudy.map((p, k) => p && <rect key={k} x={m.l + k * cw} y={m.t + i * rh} width={cw - 2} height={rh - 2} fill={diverging(p.effect / lim)} onMouseMove={(e) => showTip(e, `<b>${esc(r.taxon)}</b><br>${esc(studies[k])}: ${p.effect.toFixed(2)} ± ${(1.96 * p.se).toFixed(2)}`)} onMouseLeave={hideTip} />)}
            <rect x={m.l + studies.length * cw + gap} y={m.t + i * rh} width={cw - 2} height={rh - 2} fill={diverging(r.fit.est / lim)} stroke={r.q < ctx.st.alpha ? 'var(--ink)' : 'none'} />
          </g>
        ))}
      </svg>
    </Figure>
  );
}

function BatchCheck({ eff, rows }: { eff: StudyEffects[]; rows: MetaRow[] }) {
  const say = useWords(), narrow = useNarrow();
  const prep = useMemo(() => {
    const pm = pooledMatrix(eff, rows);
    const n = pm.study.length;
    const D = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) { let num = 0, den = 0; for (let t = 0; t < rows.length; t++) { num += Math.abs(pm.rel[t][a] - pm.rel[t][b]); den += pm.rel[t][a] + pm.rel[t][b]; } D[a][b] = D[b][a] = den ? num / den : 0; }
    const perms = n > 250 ? 99 : 199;
    return { D, perms, labels: pm };
  }, [eff, rows]);
  const [dims, setDims] = useKept<Dims>('view meta dims', '2d', (v) => ['2d', '3d'].includes(v)), [cover, setCover] = useKept<Cover>('view meta cover', 'none', (v) => ['hulls', 'fog', 'none'].includes(v)), turn = useTurn();
  const task = useTask('metaPermanova', () => ({ D: prep.D, study: prep.labels.study, condition: prep.labels.condition, perms: prep.perms }), String(idOf(prep)));
  if (!task.data) return <><h2>{say('Do samples group by study or by condition?')}</h2><Pending task={task} label={say('PCoA and PERMANOVA across studies')} /></>;
  const res = { ...task.data, labels: prep.labels };
  const W = narrow ? PHONE_W : 560, H = narrow ? 300 : 360, m = { l: 40, r: 10, t: 10, b: 30 };
  const xs = res.pc.coords.map((c) => c[0]), ys = res.pc.coords.map((c) => c[1]);
  const x = lin(Math.min(...xs), Math.max(...xs), m.l, W - m.r), y = lin(Math.min(...ys), Math.max(...ys), H - m.b, m.t);
  const studies = [...new Set(res.labels.study)];
  const has3 = res.pc.explained.length >= 3;
  const color = (j: number) => GROUP_COLORS[studies.indexOf(res.labels.study[j]) % GROUP_COLORS.length];
  const mark = (j: number, px: number, py: number, k: number, opacity: number) => res.labels.condition[j] === 'reference'
    ? <circle key={j} cx={px} cy={py} r={3.6 * k} fill={color(j)} fillOpacity={opacity} />
    : <path key={j} d={`M${px},${py - 4.5 * k}l${4 * k},${7.5 * k}h${-8 * k}z`} fill={color(j)} fillOpacity={opacity} />;
  const sets = studies.map((s, i) => ({ name: s, color: GROUP_COLORS[i % GROUP_COLORS.length], idx: res.labels.study.flatMap((v, j) => (v === s ? [j] : [])) }));
  const ratio = res.study.R2 / Math.max(1e-9, res.cond.R2);
  const share = (t: { R2: number; p: number }) => (Number.isNaN(t.p) ? 'cannot be computed (identical profiles or no replicates)' : <><b>{(t.R2 * 100).toFixed(1)}%</b> (p {fmtP(t.p)})</>);
  return (
    <div className="split">
    <Figure title={say('Do samples group by study or by condition?')} name="meta_batch"
      subtitle={<>PCoA of all samples (Bray–Curtis on the harmonised taxa). Circles are the reference group, triangles the compared one.{cover !== 'none' && say(' An area is one study.')}{coverText(cover)}</>}
      tools={<>{has3 && <DimsPick value={dims} onChange={setDims} />}<CoverPick value={cover} onChange={setCover} /></>}>
      {dims === '3d' && has3 ? <>
        <Space3D label="Batch check PCoA in 3D" W={W} H={H} narrow={narrow} pts={res.pc.coords} axes={res.pc.explained.slice(0, 3).map((v, d) => `PCo${d + 1} (${(v * 100).toFixed(1)}%)`)} turn={turn} cover={cover} sets={sets}
          dot={(j, p) => mark(j, p.x, p.y, p.k, 0.4 + 0.5 * p.near)} />
        <TurnButtons turn={turn} />
      </> :
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Batch check PCoA" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.2 }}>
        <Covers kind={cover} frame={{ x0: m.l, x1: W - m.r, y0: m.t, y1: H - m.b }} sets={sets.map((s) => ({ ...s, pts: s.idx.map((j) => [x(res.pc.coords[j][0]), y(res.pc.coords[j][1])] as [number, number]) }))} />
        {res.pc.coords.map((c, j) => mark(j, x(c[0]), y(c[1]), 1, 0.75))}
        <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={11}>PCo1 ({(res.pc.explained[0] * 100).toFixed(1)}%)</text>
        <text transform={`translate(14,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11}>PCo2 ({(res.pc.explained[1] * 100).toFixed(1)}%)</text>
      </svg>}
    </Figure>
      <div>
        <p>{say('Variation explained (PERMANOVA): study ')}{share(res.study)}, condition {share(res.cond)}.{ratio > 2 ? say(' Study effects dominate: pool per-study effect sizes (as here) rather than raw abundances.') : ''}</p>
        <div className="legend">{studies.map((s, k) => <span key={s}><i style={{ background: GROUP_COLORS[k % GROUP_COLORS.length] }} />{s}</span>)}</div>
      </div>
    </div>
  );
}

function MetaTable({ ctx, unit, rows, level, eff, method, test, kind, minStudies, minPrev, onPick }: { ctx: Ctx; /** what is pooled */ unit: SplitKind; rows: MetaRow[]; level: string; eff: StudyEffects[]; method: string; test: PoolTest; kind: string; minStudies: number; minPrev: number; onPick: (t: string) => void }) {
  const say = useWords();
  const sig = rows.filter((r) => r.q < ctx.st.alpha);
  const studies = eff.map((e) => e.study), three = rows.some((r) => r.robust !== null), assessed = sig.filter((r) => r.robust !== null); // leave-one-out needs three studies
  const table = useRowCap(rows, { keep: (r) => ctx.selected.has(r.taxon) });
  const methodsText = say`Per-study differential abundance (${kind === 'linda' ? 'difference of mean CLR, corrected for compositional bias as in LinDA' : 'difference of mean CLR'}, log2 scale, Welch standard errors) was estimated for each of ${studies.length} studies at ${level} level. Taxa were matched across studies by harmonised names and ${unit === 'study' ? 'meta-analysed' : `pooled across ${MANY[unit]} (not a meta-analysis of independent studies)`} when present in ≥ ${minStudies} studies${minPrev > 0 ? ` (each time in ≥ ${Math.round(minPrev * 100)}% of the compared samples)` : ''}, with a random-effects model (${method === 'REML' ? 'restricted maximum likelihood' : 'DerSimonian–Laird'} estimate of τ², ${test === 'knha' ? 'Hartung–Knapp–Sidik–Jonkman standard errors, t-test with k − 1 degrees of freedom; as metafor::rma with test = "knha"' : 'z-test; as metafor::rma'}). P-values were adjusted with Benjamini–Hochberg; heterogeneity was summarised by Cochran's Q, I² and τ²${three ? say(' and, for taxa in at least three studies, a 95% prediction interval (t distribution with k − 2 degrees of freedom), and robustness by leave-one-study-out analysis') : ''}. ${sig.length} of ${rows.length} taxa were significant at FDR < ${ctx.st.alpha}${assessed.length ? say` (${assessed.filter((r) => r.robust).length} of the ${assessed.length} found in at least three studies were robust to omitting any single study)` : ''}.`;
  return (
    <>
      <div className="figure-head">
        <div><h2>Every pooled taxon</h2><p className="lede">Click a row for its forest plot.</p></div>
        <div className="figure-tools">
          <button className="btn small" onClick={() => ctx.setSelected(new Set(sig.map((r) => r.taxon)))}>Select significant ({sig.length})</button>
          <CopyButton className="btn small" text={methodsText}>Copy methods text</CopyButton>
          <button className="btn small" onClick={() => download('meta_analysis.tsv', splitTable(unit, ['taxon', 'names_matched', 'k', 'pooled_log2FC', 'CI_low', 'CI_high', 'PI_low', 'PI_high', 'SE', 'test', 'p', 'FDR', 'tau2', 'I2', 'Q', 'Q_p', 'consistent_sign', 'robust_LOO', ...studies.flatMap((s) => [`${s}_log2FC`, `${s}_SE`])], rows.map((r) => [r.taxon, usedNames(r, eff).join(';'), r.k, r.fit.est, r.fit.ci[0], r.fit.ci[1], ...(predictionInterval(r.fit) ?? ['NA', 'NA']), r.fit.se, r.fit.test === 'knha' ? `Hartung-Knapp t(${r.k - 1})` : 'z', r.fit.p, r.q, r.fit.tau2, r.fit.I2, r.fit.Q, r.fit.Qp, `${r.consistent}/${r.k}`, r.robust === null ? 'NA' : holds(r, ctx.st.alpha), ...r.perStudy.flatMap((p): (string | number)[] => (p ? [p.effect, p.se] : ['', '']))] as (string | number)[])))}>TSV</button>
        </div>
      </div>
      <div className="scroll">
        <table className="data" {...table.nosort}>
          <thead><tr><th>Taxon</th><th>{say('Studies')}</th><th>Pooled log2FC [95% CI]</th><th title={say('Where the effect in a new, similar study is expected')}>95% prediction interval</th><th>p</th><th>FDR</th><th>I²</th><th>τ²</th><th>Same sign</th><th>{say('Holds without any one study')}</th></tr></thead>
          <tbody>{table.shown.map((r) => {
            const names = usedNames(r, eff), pi = predictionInterval(r.fit);
            return <tr key={r.taxon} className={ctx.selected.has(r.taxon) ? 'sel' : ''} onClick={() => onPick(r.taxon)} style={{ cursor: 'pointer' }}>
              <td title={names.join(', ')}><RowButton onClick={() => onPick(r.taxon)}><b>{trunc(r.taxon, 32)}</b></RowButton>{names.length > 1 && <span className="muted small"> ({names.length} names)</span>}</td>
              <td>{r.k}</td>
              <td style={{ color: r.fit.est > 0 ? 'var(--coral-ink)' : 'var(--teal)' }}>{r.fit.est.toFixed(2)} [{r.fit.ci[0].toFixed(2)}, {r.fit.ci[1].toFixed(2)}]</td>
              <td>{pi ? `${pi[0].toFixed(2)} to ${pi[1].toFixed(2)}` : <span className="muted">{say('needs 3 studies')}</span>}</td>
              <td>{fmtP(r.fit.p)}</td><td style={{ fontWeight: r.q < ctx.st.alpha ? 700 : 400 }}>{fmtP(r.q)}</td>
              <td style={{ color: r.fit.I2 > 50 ? 'var(--amber-ink)' : undefined }}>{r.fit.I2.toFixed(0)}%</td><td>{r.fit.tau2.toFixed(3)}</td>
              <td>{r.consistent} of {r.k}</td><td>{holds(r, ctx.st.alpha)}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      {table.note}
      <About title="Methods text for your paper"><p>{methodsText}</p></About>
    </>
  );
}
