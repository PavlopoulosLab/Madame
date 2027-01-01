// "Biomarkers": which taxa the compared models rely on, under one rule that is said in words; how far the models agree; and how much
// the choice of a model depends on the samples that trained it. Uses the run of "Compare models": nothing here trains again.
import { useMemo, useState } from 'react';
import { oneOf, useKept } from '../../../app/kept';
import type { Ctx } from '../../../app/context';
import { announce } from '../../../lib/announce';
import { hitDirection, voteText } from '../../../lib/methods/da';
import { download } from '../../../lib/io/export';
import { figureTable, type Note } from '../../../lib/io/figureTable';
import { foldRanks, runAgreement, stability } from '../../../lib/ml/stability';
import type { Evaluation } from '../../../lib/ml/types';
import { About, Empty, Field, Hint, NumberField, RowButton, RunButton, Seg, TaskProgress, Figure, fmtPct, useRowCap } from '../../../ui';
import { Overlap } from '../../overlap/Overlap';
import { addList } from '../../overlap/addList';
import { checkTaxon } from '../Evidence';
import { hitSide, rowsNoun } from '../wording';
import { criterionOf, knownRule, MEASURES, measureFor, modelSets, ruleText, START, type Measure, type ModelSet, type Rule } from './agreement';
import { notesOf } from './CompareModels';
import { inkOf } from './figures';
import { LEARNS_FEW, modelInfo } from './models';
import { RankMap, StabilityBars } from './rankFigures';
import { listed, num, times } from './sentences';
import { passingTaxa, workload, type Base, type Comparison } from './setup';

export default function Biomarkers({ ctx, base, cmp }: { ctx: Ctx; base: Base; cmp: Comparison }) {
  const { run, task, models, check, setup, stale } = cmp, ready = run && run.runs.some((r) => !r.error), passing = useMemo(() => passingTaxa(base, setup), [base, setup.minMax, setup.minPrevalence, setup.top]), load = workload(check.plan, models.map((x) => x.id), passing, setup);
  if (ready) return <Found ctx={ctx} base={base} cmp={cmp} e={run} />;
  return (
    <div className="card">
      <h2>Which taxa do the models rely on?</h2>
      <p className="lede">Trains {listed(models.map((m) => m.name)) || 'the chosen models'} on the same samples, as on the tab Compare models, and shows which taxa several of them use. If you ran the comparison there, its result appears here at once.</p>
      {cmp.problem && <p className="note" role="status">{cmp.problem} Correct it on the tab Compare models.</p>}
      {check.error && <p className="note" role="status">{check.error}</p>}
      <div className="row ml-start"><RunButton task={task} disabled={!cmp.ready} className={task.busy ? 'btn' : 'btn primary'}>Compare selected models</RunButton>{!task.busy && check.plan && !cmp.problem && <span className="small muted">{models.length ? <>{times(load.fits, 'fit')}, {load.text}. The models and their settings are chosen on the tab Compare models.</> : 'Choose at least one model on the tab Compare models.'}</span>}</div>
      {task.busy && <TaskProgress label={`Training ${times(models.length, 'model')}`} progress={task.progress} />}
      {task.error && <p className="note" role="alert">The comparison failed: {task.error}</p>}
      {stale && <p className="small muted" role="status">The choices on the tab Compare models changed since the last run, so its taxa are not shown any more.</p>}
    </div>
  );
}

function Found({ ctx, base, cmp, e }: { ctx: Ctx; base: Base; cmp: Comparison; e: Evaluation }) {
  const [rule, set] = useKept<Rule>('view ml rule', START, knownRule), change = (p: Partial<Rule>) => set((r) => ({ ...r, ...p })), c = criterionOf(rule), fits = e.plan.repeats.flat().length;
  const ok = useMemo(() => e.runs.filter((r) => !r.error), [e]), noun = (n: number) => rowsNoun(ctx.ds, base.proc, n), shuffled = ok.some((r) => r.folds.some((f) => f.permutation));
  const { sets, without } = useMemo(() => modelSets(ok, c, rule.measure, e.taxa, (id) => inkOf(modelInfo(id)!)), [ok, rule, e.taxa, ctx.palette]);
  const text = ruleText(c, fits, noun), notes: Note[] = [...notesOf(ctx, base, cmp, e), ['rule', `a taxon counts for a model when ${text}`], ['importance', sets.map((s) => `${s.name}: ${s.by ? MEASURES[s.by] : 'not used'}`).join('; ')]];
  const shared = useMemo(() => { const n = new Map<string, number>(); sets.forEach((s) => s.members.forEach((t) => n.set(t, (n.get(t) ?? 0) + 1))); return [...n]; }, [sets]), all = shared.filter(([, n]) => n === sets.length).map(([t]) => t);
  // a taxon of another rank or table is none of these
  const [opened, setTaxon] = useKept<string>('view ml taxon', ''), taxon = base.proc.taxa.includes(opened) ? opened : '', [saved, setSaved] = useState('');
  const choose = (t: string) => { const on = t !== taxon; setTaxon(on ? t : ''); if (on) { if (!ctx.selected.has(t)) ctx.toggle(t); ctx.focus('taxa', t, true); announce(`${t} selected in every view`); } };
  return <>
    <div className="card">
      <h2>{sets.length < 2 ? `${shared.length} ${noun(shared.length)} ${shared.length === 1 ? 'is' : 'are'} important under this rule` : all.length ? <>{all.length} {noun(all.length)} {all.length === 1 ? 'is' : 'are'} important for all {sets.length} models</> : <>No {noun(1)} is important for all {sets.length} models</>}</h2>
      <p className="lede"><b>The rule:</b> a {noun(1)} counts for a model when {text}.</p>
      <div className="fields">
        <Field label="Rule"><select value={rule.kind} onChange={(ev) => change({ kind: ev.target.value as Rule['kind'] })}><option value="top">The most important</option><option value="percent">The most important percent</option><option value="frequency">Kept by the model in most training sets</option><option value="permutation" disabled={!shuffled}>Shuffling it harms the prediction</option></select></Field>
        {rule.kind === 'top' && <Field label={`Number of ${noun(2)}`} size="narrow"><NumberField label={`Number of ${noun(2)}`} value={rule.n} min={1} max={500} step={5} onCommit={(n) => change({ n: Math.round(n) })} /></Field>}
        {rule.kind === 'percent' && <Field label="Percent" size="narrow"><NumberField label="Percent" value={rule.percent} min={1} max={100} step={5} onCommit={(percent) => change({ percent })} /></Field>}
        {rule.kind === 'frequency' && <Field label="In at least"><select value={rule.frequency} onChange={(ev) => change({ frequency: +ev.target.value })}>{[0.5, 0.6, 0.7, 0.8, 0.9, 1].map((v) => <option key={v} value={v}>{100 * v}% of the training sets</option>)}</select></Field>}
        {rule.kind === 'permutation' && <Field label="AUROC falls by more than" size="narrow"><NumberField label="AUROC falls by more than" value={rule.fall} min={0} max={0.5} step={0.001} onCommit={(fall) => change({ fall })} /></Field>}
        {(rule.kind === 'top' || rule.kind === 'percent') && <Field label="Importance"><select value={rule.measure} onChange={(ev) => change({ measure: ev.target.value as Measure })}><option value="own">What suits each model</option><option value="shuffle" disabled={!shuffled}>Shuffling, the same for every model</option></select></Field>}
      </div>
      {without.length > 0 && <ul className="ml-reasons small">{without.map((w) => <li key={w.name}><b>{w.name}</b> is left out: it {w.why}.</li>)}</ul>}
      {stillFilters(ctx, shared.map(([t]) => t), noun)}
      <div className="cautions"><h3>What agreement does and does not say</h3><ul>
        <li>The models saw the same samples, so their agreement is not independent evidence. Another study is.</li>
        <li>Taxa that rise and fall together share their importance: one may take the place of another, and a taxon that is missing here can still differ between the groups.</li>
        <li>A taxon that returns in most fits is steady in these samples. That does not prove that it matters: in tests with nothing to find, the LASSO used about four of 150 taxa in at least 80% of its fits.</li>
        <li>A short panel chosen on this page has seen every sample. Testing it on the same samples is too favourable: choose it again inside the training sets (“At most” under Settings of all models), or test it on new samples.</li></ul></div>
      <About title="How importance is measured">
        <p>Linear models: the size of the weight on the standardised abundance. Random forest, RBF SVM and boosting: how much the AUROC of the test samples falls when the values of one taxon are shuffled among them ({setup(cmp)}). “Shuffling” uses that fall for every model. Values of different models have no common scale, so only their ranks are compared.</p>
        <p>Ridge, the SVMs, the forest and boosting do not choose taxa: they use all that pass the filter, and only the order says something. Taxa that a training set did not offer, or that got no weight, share the last ranks.</p>
        <p>Abundances are shares of a whole: when one taxon rises the others fall. Shuffling one taxon ignores this and makes samples that could not exist, so read small falls with care.</p>
      </About>
    </div>
    {taxon && <TaxonPanel ctx={ctx} taxon={taxon} sets={sets} e={e} close={() => setTaxon('')} />}
    <div className="card">
      <Overlap ctx={ctx} name="ml_biomarkers" title="Taxa that the models share" subtitle="Which models find the same taxa important?" sets={sets} noun={noun} notes={notes} empty="No taxon fits the rule for any model. Choose a wider rule."
        aside={<><h3>Save for later</h3><div className="row">{sets.length > 1 && <button type="button" className="btn small" disabled={!all.length} onClick={() => setSaved(addList(ctx, { name: `Important for all ${sets.length} models`, taxa: all, source: 'machine learning' }))}>In all models ({all.length})</button>}{sets.map((s) => <button key={s.id} type="button" className="btn small" disabled={!s.members.size} onClick={() => setSaved(addList(ctx, { name: `Important for ${s.name}`, taxa: [...s.members], source: 'machine learning' }))}>{s.name} ({s.members.size})</button>)}</div>
          {saved && <p className="small" role="status">{saved}. <button type="button" className="link-btn" onClick={() => ctx.goto('lists')}>Compare lists</button></p>}</>} />
    </div>
    {sets.length > 0 && <>
      <div className="card"><RankMap ctx={ctx} sets={sets} taxon={taxon} onPick={choose} notes={notes} /></div>
      <Steadiness ctx={ctx} e={e} sets={sets} rule={rule} taxon={taxon} onPick={choose} notes={notes} />
    </>}
  </>;
}
const setup = (cmp: Comparison) => (cmp.setup.shuffles ? `${times(cmp.setup.shuffles, 'shuffle')} per test set` : 'off in the model settings');
function stillFilters(ctx: Ctx, taxa: string[], noun: (n: number) => string) {
  const have = new Set(ctx.proc.taxa), gone = taxa.filter((t) => !have.has(t));
  return gone.length > 0 && <p className="small muted">{gone.length} of these {noun(taxa.length)} {gone.length === 1 ? 'is' : 'are'} filtered out on the other pages by your feature filters. The models choose among all taxa inside their training samples.</p>;
}

/** What is known about one taxon, and the ways to its evidence and abundance. */
function TaxonPanel({ ctx, taxon, sets, e, close }: { ctx: Ctx; taxon: string; sets: ModelSet[]; e: Evaluation; close: () => void }) {
  const here = ctx.proc.taxa.includes(taxon), da = ctx.da?.find((r) => r.taxon === taxon), way = da ? hitDirection(da, ctx.methods, ctx.st.alpha) : 'ns', { a, b } = ctx.contrast, lineage = da?.lineage ?? [], votes = da && ctx.methods.length > 1 ? `methods that find it: ${voteText(da, ctx.methods.length)}` : ctx.methods[0]?.short;
  return (
    <section className="card ml-taxon" aria-label={taxon}>
      <div className="row"><h2>{taxon}</h2><button type="button" className="btn small" onClick={close}>Close</button></div>
      {lineage.length > 1 && <p className="small muted">{lineage.join(' › ')}</p>}
      <div className="scroll"><table className="data" data-nosort><thead><tr><th>Model</th><th>Median rank</th><th>Points to</th><th>Under the rule</th></tr></thead>
        <tbody>{sets.map((s) => { const r = s.rows.find((x) => x.feature === taxon); return <tr key={s.id}><td>{s.name}</td><td>{r ? <>{rank(r.medianRank)} <small>of {s.rows.length}</small></> : 'never offered: the filters removed it in every training set'}</td><td>{r ? pointsTo(r.sign, r.direction, a, b) : '–'}</td><td>{s.members.has(taxon) ? 'important' : r ? 'not among them' : '–'}</td></tr>; })}</tbody></table></div>
      <p>{!here ? 'Your feature filters leave this taxon out of the other pages, so it was not tested there. Change them in Settings to see its evidence.'
        : !da ? 'Differential abundance was not run for the current settings.'
          : way === 'ns' ? `Differential abundance: not among the findings (${votes}).` : <>Differential abundance: {hitSide(way, ctx)} ({votes}). This uses the same {e.y.length} samples, so it does not confirm the models.</>}</p>
      <div className="row"><button type="button" className="btn small" disabled={!here} onClick={() => checkTaxon(ctx, taxon)}>Its evidence</button><button type="button" className="btn small" disabled={!here} onClick={() => { ctx.focus('taxa', taxon, true); ctx.goto('taxon'); }}>Its abundance</button>{!here && <button type="button" className="btn small" onClick={() => ctx.openSettings('features')}>Feature filters</button>}</div>
    </section>
  );
}
const rank = (r: number) => (Number.isFinite(r) ? +r.toFixed(1) : '–');
const pointsTo = (sign: number, share: number, a: string, b: string) => (sign ? <>{sign > 0 ? b : a} <small>{share === 1 ? 'in every fit with a weight' : `in ${fmtPct(share)} of the fits with a weight`}</small></> : 'no direction');

const SHARES = [0, 0.25, 0.5, 0.75, 0.9, 1];
/** One model: in how many of its training sets each taxon was kept, or was among the most important, with the full ranking below. */
function Steadiness({ ctx, e, sets, rule, taxon, onPick, notes }: { ctx: Ctx; e: Evaluation; sets: ModelSet[]; rule: Rule; taxon: string; onPick: (t: string) => void; notes: Note[] }) {
  const [picked, setPicked] = useKept<string>('view ml steady', ''), [least, setLeast] = useKept<number>('view ml least', 0.5, oneOf(...SHARES)), [view, setView] = useKept<'bars' | 'fits'>('view ml fits', 'bars', oneOf('bars', 'fits'));
  const s = sets.find((x) => x.id === picked) ?? sets[0], run = e.runs.find((r) => r.id === s.id)!, few = LEARNS_FEW.includes(run.id), n = rule.kind === 'top' ? rule.n : 20, by = s.by ?? measureFor(run, rule.measure);
  const rows = useMemo(() => stability(run, { by, top: n }), [run, by, n]), share = (r: (typeof rows)[number]) => (few ? r.selected : r.inTop), kept = rows.filter((r) => share(r) >= least - 1e-12 && share(r) > 0).sort((a, b) => share(b) - share(a) || a.medianRank - b.medianRank);
  const what = few ? 'kept with a weight' : `among the ${n} most important`, index = useMemo(() => runAgreement(run, e.taxa, { by, top: n }), [run, by, n, e.taxa]), steady = few ? index.used : index.top, { a, b } = ctx.contrast;
  const { shown, note, nosort } = useRowCap(rows, { first: 25, keep: (r) => r.feature === taxon }), fits = run.folds.length, mine: Note[] = [['model', s.name], ...notes, ['share', `of ${fits} training sets in which the taxon was ${what}`]];
  const signed = run.folds.every((f) => f.weights), perFit = useMemo(() => foldRanks(run, by), [run, by]);
  const save = () => download('ml_ranking.tsv', figureTable([['table', `Ranking of the taxa by ${s.name}`], ...mine, ['ranked by', by ? MEASURES[by] : 'nothing']], ['taxon', 'median_rank', 'rank_quartile_1', 'rank_quartile_3', 'share_used', `share_in_top_${n}`, 'points_to', 'share_with_that_sign', 'median_weight_or_importance'], rows.map((r) => [r.feature, r.medianRank, r.rankQ1, r.rankQ3, r.selected, r.inTop, r.sign ? (r.sign > 0 ? b : a) : 'no direction', r.direction, r.median])));
  return <>
    <div className="card">
      <div className="fields"><Field label="Model"><select value={s.id} onChange={(ev) => setPicked(ev.target.value)}>{sets.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <Field label="Show taxa from"><select value={least} onChange={(ev) => setLeast(+ev.target.value)}>{SHARES.map((v) => <option key={v} value={v}>{v ? `${100 * v}% of the training sets` : 'any training set'}</option>)}</select></Field></div>
      {kept.length ? <StabilityBars ctx={ctx} name={s.name} rows={kept.map((r) => ({ taxon: r.feature, share: share(r), sign: r.sign, rank: r.medianRank }))} perFit={view === 'fits' ? perFit : null} taxon={taxon} onPick={onPick} notes={mine} what={what} fits={fits}
        tools={<Seg value={view} options={[{ value: 'bars', label: 'Share' }, { value: 'fits', label: 'Every training set' }]} onChange={setView} />} /> : <Empty text={`No taxon was ${what} in that many training sets of ${s.name}.`} />}
      <p className="small">{Number.isFinite(steady) ? <>Agreement between the training sets: <b>{num(steady, 2)}</b>. 1 means the same taxa every time, 0 as much as sets drawn independently at random. <Hint>Stability index of Nogueira, Sechidis and Brown (2018) for the taxa that were {what}, out of the {e.taxa} taxa in the table. The training sets share many samples, so this is higher than it would be between new studies: values of 0.2 to 0.45 occur even when there is nothing to find.</Hint></> : 'The agreement between the training sets cannot be calculated here.'}</p>
    </div>
    <div className="card">
      <Figure title={`Ranking of the taxa by ${s.name}`} name="ml_ranking" onCsv={save} subtitle={<>Ranked by {by ? MEASURES[by] : 'nothing'}, over {fits} training sets. {run.id === 'ridge' && 'Ridge keeps every taxon, so its order matters and not that a taxon is used. '}{!signed && 'This model gives no direction: see the abundance of the taxon. '}Choose a name for its details.</>}>
        <div className="scroll"><table className="data ml-ranking" {...nosort}><thead><tr><th>Taxon</th><th>Median rank</th><th>Middle half of the ranks</th><th>{few ? 'Kept in' : `In the top ${n}`}</th><th>Points to</th><th>{by === 'weight' ? 'Median weight' : by === 'permutation' ? 'Median fall of the AUROC' : 'Median importance'}</th></tr></thead>
          <tbody>{shown.map((r) => <tr key={r.feature} className={r.feature === taxon ? 'sel' : undefined}><td><RowButton pressed={r.feature === taxon} onClick={() => onPick(r.feature)}>{r.feature}</RowButton></td><td>{rank(r.medianRank)}</td><td>{rank(r.rankQ1)} to {rank(r.rankQ3)}</td><td>{fmtPct(share(r))}</td><td>{pointsTo(r.sign, r.direction, a, b)}</td><td>{num(r.median)}</td></tr>)}</tbody></table></div>
        {note}
      </Figure>
    </div>
  </>;
}
