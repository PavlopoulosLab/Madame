// How robust is each finding? One row per taxon, one column per kind of evidence. The columns are never combined into a score:
// most of them use the same samples, so agreement between them does not add up.
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { keptNow, oneOf, useKept } from '../../app/kept';
import { useStudyIdentity } from '../../app/studyIdentity';
import { leaveFor } from './place';
import { undoBatch } from '../../lib/core/edits';
import { repeatedSubjects, repeatsNote } from '../../lib/core/repeats';
import { CAVEAT, comparesNumbers, kindOfLoaded, MANY, NO_STUDIES, ONE, sayer, splitLevels, type SplitKind } from '../../lib/core/studyIdentity';
import { subsetDataset } from '../../lib/core/subset';
import { direction, hitDirection, type DARow } from '../../lib/methods/da';
import { CHANGE, comparedData, covariatesFor, covariatesKept, filterVariants, filtersKept, heterogeneity, lostWith, percentChange, sameGroups, studiesLeftOut, suspects, usableStudies, usualCovariates,
  type Count, type Evidence as Matrix, type EvidenceRow, type Kept, type Unpooled } from '../../lib/methods/evidence';
import type { PoolTest } from '../../lib/methods/meta';
import { download } from '../../lib/io/export';
import { splitTable } from '../../lib/io/figureTable';
import { About, AllNone, Empty, Explain, Field, Lede, Pending, RowButton, RunButton, TaskProgress, fixed, fmtP, fmtPct, useNarrow, useRowCap } from '../../ui';
import { idOf, useTask } from '../../workers/useTask';
import { Changes } from '../changes/Changes';
import { StudyField } from '../studies/StudyField';
import { useSeen } from './ml/seen';
import { answer, hitSide, rowsNoun, twoGroups } from './wording';
import './compare.css';

const ModelSupport = lazy(() => import('./ModelSupport'));
const TaxonInModels = lazy(() => import('./ml/TaxonInModels')); // opened by few, and the models' code is large
interface MoreColumns { head: string[]; cells: string[][] }
const LOADED = '\0loaded', NONE = '\0none'; // no metadata field has these names
/** what was chosen for these data, so that a calculation that went on in the background is found again. `source`: LOADED, or '' for no studies;
 * files of older versions have a field here, which app/studyIdentity reads */
interface Chosen { fields?: string[]; source?: string }
const isChosen = (v: Chosen) => (v.fields === undefined || (Array.isArray(v.fields) && v.fields.every((f) => typeof f === 'string'))) && ['string', 'undefined'].includes(typeof v.source);

const WORD: Record<Kept, string> = { kept: 'found', lost: 'not found', turned: 'opposite direction', gone: 'removed by the filter' };
const signed = (x: number) => { const t = fixed(x, 2); return Number.isFinite(x) ? (Number(t) > 0 ? `+${t}` : t) : '–'; };
const changed = (c: number) => (!Number.isFinite(c) ? '' : Math.abs(c) < 0.005 ? 'no change' : c < -1 ? 'effect turns round' : `effect ${percentChange(c)}% ${c < 0 ? 'smaller' : 'larger'}`);
const share = ([k, n]: Count) => (n ? k / n : NaN);
/** why a taxon has no pooled effect: short for the table, and as a sentence */
const UNPOOLED: Record<Unpooled, [string, string]> = {
  unnamed: ['unclassified groups are not pooled', 'an unclassified group can hold different taxa in each study, so it is not pooled.'],
  shared: ['the name fits several taxa', 'the name fits several taxa, here or in a study, so it is not clear which one to compare.'],
  few: ['in too few studies', 'fewer than two studies have this taxon in at least 10% of their samples.'],
};
const unpooled = (r: EvidenceRow, e: Matrix) => r.unpooled && sayer(e.unit)(UNPOOLED[r.unpooled][0]);
/** the pooled effect of all studies beside those with one left out, which are not corrected for the number of taxa */
const allStudies = (r: EvidenceRow, e: Matrix) => `all ${MANY[e.unit]}: FDR\u00a0${fmtP(r.pooled!.q)}${r.pooled!.est > 0 === (r.dir === 'up') ? '' : ', opposite direction'}`;
const few = (names: string[]) => `${names.slice(0, 8).join(', ')}${names.length > 8 ? ` and ${names.length - 8} more` : ''}`;

/** One mark per check: filled = found again, empty = not found, crossed = opposite, dotted = not tested. The count beside it says it in words. */
const Strip = ({ marks }: { marks: Kept[] }) => (marks.length > 12 ? null : <span className="ev-strip" aria-hidden>{marks.map((m, i) => <i key={i} className={m} />)}</span>);
const NotAssessed = ({ why }: { why?: string | null }) => <span className="muted">not assessed{why && <small>{why}</small>}</span>;
const Tally = ({ count: [k, n], marks, children }: { count: Count; marks: Kept[]; children?: ReactNode }) => <><span className="ev-count"><Strip marks={marks} />{k} of {n}</span>{children && <small>{children}</small>}</>;

const marksOf = {
  methods: (r: EvidenceRow, e: Matrix): Kept[] => e.methods.map((m) => { const x = r.methods[m.id], way = x && x.q < e.alpha ? direction(x) : 0; return !way ? 'lost' : way > 0 === (r.dir === 'up') ? 'kept' : 'turned'; }),
  direction: (r: EvidenceRow, e: Matrix): Kept[] => e.methods.map((m) => { const way = r.methods[m.id] ? direction(r.methods[m.id]) : 0; return !way ? 'gone' : way > 0 === (r.dir === 'up') ? 'kept' : 'turned'; }),
  studies: (r: EvidenceRow): Kept[] => r.pooled!.effects.map((x) => (x === null ? 'gone' : x > 0 === (r.dir === 'up') ? 'kept' : 'turned')),
};

interface Column { id: string; label: string; what: string; value: (r: EvidenceRow, e: Matrix) => number | string; cell: (r: EvidenceRow, e: Matrix) => ReactNode }
const COLUMNS: Column[] = [
  { id: 'methods', label: 'Methods', what: 'How many methods find the taxon in this direction, and how many find the opposite.', value: (r) => r.votes.for / r.votes.of,
    cell: (r, e) => <Tally count={[r.votes.for, r.votes.of]} marks={marksOf.methods(r, e)}>{r.votes.against > 0 && `${r.votes.against} find the opposite`}</Tally> },
  { id: 'direction', label: 'Direction', what: 'How many methods see a change this way, significant or not, and whether the plain group averages agree. Log-ratio methods can differ from the averages.', value: (r) => share([r.sameSign, r.signs]),
    cell: (r, e) => <Tally count={[r.sameSign, r.signs]} marks={marksOf.direction(r, e)}>{r.averages === null ? '' : r.averages ? 'averages agree' : 'averages differ'}</Tally> },
  { id: 'filters', label: 'Filters', what: 'In how many filter settings the taxon is found, yours included. One filter is changed at a time, and settings that leave the same table count once.', value: (r) => share(filtersKept(r)),
    cell: (r, e) => (e.filters.length < 2 ? <NotAssessed why="no filter changes the table" /> : <Tally count={filtersKept(r)} marks={r.filters}>{r.filters.includes('gone') && `removed in ${r.filters.filter((f) => f === 'gone').length}`}</Tally>) },
  { id: 'covariates', label: 'Covariates', what: 'How often the taxon is still found when one other field enters the model. Only fields for which the same model finds it without them, on the same samples, are counted.', value: (r) => share(covariatesKept(r)),
    cell: (r, e) => { const n = covariatesKept(r), lost = lostWith(r, e.covariates); return !n[1] ? <NotAssessed why={r.covariates.some(Boolean) ? 'this model does not find it' : undefined} />
      : <Tally count={n} marks={r.covariates.filter((c) => c?.before).map((c) => c!.state)}>{lost.length > 0 && `lost with ${lost.join(', ')}`}</Tally>; } },
  { id: 'confounders', label: 'Possible confounders', what: `Fields that change the effect in the CLR linear model by ${CHANGE * 100}% or more, or with which the finding is lost. A field that lies between the groups and the taxon, such as a drug given for the disease, looks the same.`,
    value: (r, e) => (r.covariates.some(Boolean) ? suspects(r, e.covariates).length : NaN),
    cell: (r, e) => { const s = suspects(r, e.covariates); return !r.covariates.some(Boolean) ? <NotAssessed /> : !s.length ? 'none seen'
      : <>{s.slice(0, 2).map((x) => <span className="ev-line" key={x.field}>possible {x.field} effect<small>{x.before && x.state !== 'kept' && 'lost, '}{changed(x.change)}</small></span>)}{s.length > 2 && <small>and {s.length - 2} more</small>}</>; } },
  { id: 'studies', label: 'Studies', what: 'In how many studies the change goes the same way, significant or not.', value: (r) => (r.pooled ? share([r.pooled.same, r.pooled.k]) : NaN),
    cell: (r, e) => (r.pooled ? <Tally count={[r.pooled.same, r.pooled.k]} marks={marksOf.studies(r)} /> : <NotAssessed why={unpooled(r, e)} />) },
  { id: 'leftout', label: 'Leave one study out', what: 'How often the pooled effect keeps this direction with P < 0.05 when one study is left out. This P is not corrected for the number of taxa, so the FDR of all studies together stands below it. Needs three studies.', value: (r) => share(studiesLeftOut(r)),
    cell: (r, e) => (r.pooled?.leftOut.length ? <Tally count={studiesLeftOut(r)} marks={r.pooled.leftOut.map((l) => (l.kept ? 'kept' : 'lost'))}>{allStudies(r, e)}</Tally> : <NotAssessed why={r.pooled ? sayer(e.unit)('needs three studies') : unpooled(r, e)} />) },
  { id: 'i2', label: 'Heterogeneity', what: 'I²: the share of the variation between studies that is more than chance. Below 25% low, below 50% moderate, below 75% substantial, else high. With few studies it is uncertain.', value: (r) => r.pooled?.I2 ?? NaN,
    cell: (r, e) => (r.pooled ? <><span className="bar-mini" aria-hidden><i style={{ width: `${r.pooled.I2}%` }} /></span>{r.pooled.I2.toFixed(0)}% <small>{heterogeneity(r.pooled.I2)}</small></> : <NotAssessed why={unpooled(r, e)} />) },
];

/** The columns in the words of what the data are split by. */
const columnsFor = (unit: SplitKind = 'study'): Column[] => { const say = sayer(unit); return COLUMNS.map((c) => ({ ...c, label: say(c.label), what: say(c.what) })); };

/** Sorted copy; what was not assessed goes last in both directions. */
function sorted(e: Matrix, id: string, dir: 1 | -1): EvidenceRow[] {
  const column = COLUMNS.find((c) => c.id === id);
  if (!column) return dir === 1 ? e.rows : [...e.rows].reverse();
  return e.rows.map((r) => [r, Number(column.value(r, e))] as const).sort(([, x], [, y]) => (Number.isFinite(x) && Number.isFinite(y) ? (x - y) * dir : Number(Number.isFinite(y)) - Number(Number.isFinite(x)))).map(([r]) => r);
}

/** `more`: columns that stand at the end, apart from the evidence */
const evidenceTsv = (e: Matrix, more: MoreColumns) => splitTable(e.unit,
  ['taxon', 'lineage', 'direction', 'median_log2FC', 'votes_for', 'votes_against', 'methods', 'methods_same_direction', 'methods_with_direction', 'averages_agree', 'filters_found', 'filters_tested', 'covariates_kept', 'covariates_assessed', 'possible_confounders',
    'studies_same_direction', 'studies', 'pooled_log2FC', 'pooled_low', 'pooled_high', 'pooled_q', 'leave_one_out_kept', 'leave_one_out', 'I2',
    ...e.filters.map((f) => `filter: ${f.label}`), ...e.covariates.flatMap((c) => [`${c.field}: result`, `${c.field}: found_without`, `${c.field}: effect_without`, `${c.field}: effect_with`, `${c.field}: change`]), ...e.studies.map((s) => `study ${s.name}: log2FC`), ...e.studies.map((s) => `without study ${s.name}: P<0.05 and same direction`), ...more.head],
  e.rows.map((r, n) => [r.taxon, r.lineage.join(';'), r.dir, r.effect, r.votes.for, r.votes.against, r.votes.of, r.sameSign, r.signs, r.averages === null ? '' : r.averages ? 'yes' : 'no', ...filtersKept(r), ...covariatesKept(r), suspects(r, e.covariates).map((s) => s.field).join('; '),
    ...(r.pooled ? [r.pooled.same, r.pooled.k, r.pooled.est, ...r.pooled.ci, r.pooled.q, ...studiesLeftOut(r), r.pooled.I2] : Array(9).fill('')),
    ...r.filters.map((f) => WORD[f]), ...r.covariates.flatMap((c) => (c ? [WORD[c.state], c.before ? 'yes' : 'no', c.without, c.effect, Number.isFinite(c.change) ? c.change : ''] : ['', '', '', '', ''])),
    ...e.studies.map((_, i) => r.pooled?.effects[i] ?? ''), ...e.studies.map((_, i) => { const l = r.pooled?.leftOut.find((x) => x.study === i); return l ? (l.kept ? 'yes' : 'no') : ''; }), ...more.cells[n]]));

/** tables up to this many values (taxa × samples) are checked without asking; larger ones take more than a moment */
const QUICK = 20000;

/** What is varied, and the calculation. The robustness page and the summary beside the results share both. */
function useEvidence(ctx: Ctx, auto: boolean) {
  const { ds, dsAll, st, proc, contrast, studies: loaded } = ctx;
  const possible = proc.taxa.length > 1 && (st.design?.enabled ? !!ctx.design : twoGroups(ctx)), numeric = possible && comparesNumbers(ds, st);
  const data = useMemo(() => comparedData(ds, st), [ds, ctx.analysisKey]);
  const offered = useMemo(() => (possible ? covariatesFor(data, proc, st) : []), [possible, data, ctx.analysisKey]);
  const identity = useStudyIdentity(data, st, possible);
  const ready = useMemo(() => (numeric ? [] : usableStudies(loaded, st.groupA, st.groupB)), [loaded, numeric, st.groupA, st.groupB]);
  const [own, setOwn] = useKept<Chosen>('evidence choices', {}, isChosen), [test, setTest] = useKept<PoolTest>('meta test', 'z', oneOf('z', 'knha')); // the same as on the Meta-analysis page
  const choose = (patch: Chosen) => setOwn((old) => ({ ...old, ...patch }));
  const usable = offered.filter((c) => !c.why && !c.tied), tied = offered.filter((c) => c.tied), unusable = offered.filter((c) => c.why);
  const fields = own.fields ? usable.map((c) => c.field).filter((f) => own.fields!.includes(f)) : usualCovariates(offered);
  // the studies of the Meta-analysis page: when asked for, or when the open data name none; other group names may mean another question
  const source = own.source === '' ? '' : ready.length >= 2 && (own.source === LOADED || (!identity.now && ready.every((s) => sameGroups(s, st.groupA, st.groupB)))) ? LOADED : identity.now?.field ?? '';
  const unit = source === LOADED ? kindOfLoaded(ready, identity.chosen, data.name) : identity.now?.kind ?? 'study';
  const studies = source === LOADED ? ready : source;
  // the same samples and features as `ds`, from the table that the correction can be undone to
  const task = useTask('evidence', () => (possible ? { ds, st, variants: filterVariants(st, ds.isRelative), covariates: fields, studies, unit, test, uncorrected: dsAll.batchCorrection && subsetDataset(undoBatch(dsAll), st) } : null),
    JSON.stringify([idOf(ds), ctx.analysisKey, st.minPrevalence, st.minRelAbundance, st.minDepth, fields, source === LOADED ? ready.map((s) => [idOf(s.ds), s.name, s.field, s.a, s.b]) : source, unit, test]), { auto, cache: true });
  return { possible, numeric, data, identity, ready, choose, usable, tied, unusable, fields, own: own.source, source, unit, test, setTest, task };
}
/** The calculation in words, for the line beside its button. */
const repeatText = ({ task, fields, source, unit }: Pick<ReturnType<typeof useEvidence>, 'task' | 'fields' | 'source' | 'unit'>) => (task.busy ? 'Repeating the comparison'
  : `Repeat the comparison with other filters${fields.length ? `, ${fields.length} other ${fields.length === 1 ? 'field' : 'fields'}` : ''}${source ? ` and by ${ONE[unit]}` : ''}`);

/** What was done, for the line above the summary: a filter that leaves the same table, or a field that is not there, was not tried. */
export function repeatedText({ filters, covariates, studies, unit = 'study' }: Pick<Matrix, 'filters' | 'covariates' | 'studies'> & { unit?: SplitKind }): string {
  const ways = [filters.length > 1 && 'with other filters', covariates.length > 0 && (covariates.length === 1 ? 'with one other field in the model' : 'with one other field at a time in the model'), studies.length > 0 && `by ${ONE[unit]}`].filter(Boolean) as string[];
  if (!ways.length) return 'Nothing could be varied: no other filter changes the table, no other field is in the model and no studies are included.';
  return `The comparison was repeated ${ways.length > 1 ? `${ways.slice(0, -1).join(', ')} and ${ways[ways.length - 1]}` : ways[0]}.`;
}

/** the taxon whose row a link on another page asked for */
let asked = '';
/** Opens the robustness page at one taxon: its check starts there by itself, and its numbers are opened. */
export function checkTaxon(ctx: Ctx, taxon: string) {
  asked = taxon;
  if (/^#differential\b/.test(location.hash)) leaveFor(ctx, 'robustness');
  ctx.focus('taxa', taxon, true);
  ctx.goto('robustness');
}

const count = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
/** k of the n findings that could be checked this way keep to it in every setting; '' when none could be */
const allOf = (rows: EvidenceRow[], tally: (r: EvidenceRow) => Count, say: (k: number, n: string) => string) => { const could = rows.map(tally).filter(([, n]) => n > 0); return could.length ? say(could.filter(([k, n]) => k === n).length, `${could.length}${could.length < rows.length ? ' testable' : ''} findings`) : ''; };
interface Check { name: string; ready: boolean; text: string; action?: ReactNode }

/** `filters`: every threshold of one filter in full, with what is put into it at its end. `filters` also says what is missing when nothing can be compared. */
export default function Evidence({ ctx, filters }: { ctx: Ctx; filters: (inside?: ReactNode) => ReactNode }) {
  const { ds, st, proc, contrast, studies: loaded } = ctx;
  const [wanted] = useState(asked);
  useEffect(() => { asked = ''; }, []);
  const plan = useEvidence(ctx, !!wanted), { possible, numeric, data, identity, ready, choose, usable, tied, unusable, fields, own, source, unit, test, setTest, task } = plan;
  const e = task.data, seen = useSeen(ctx), advanced = useRef<HTMLDetailsElement>(null);
  // the start button makes way for the table: the keyboard focus moves to the first control there
  const save = useRef<HTMLButtonElement>(null), waiting = useRef(false);
  useEffect(() => {
    if (task.busy) waiting.current = true;
    else if (waiting.current) { waiting.current = false; if (document.activeElement === document.body) save.current?.focus({ preventScroll: true }); }
  }, [task.busy]);
  const levels = useMemo(() => (!possible || !source || source === LOADED ? null : splitLevels(data, st, source)), [possible, source, data, ctx.analysisKey]);
  if (!possible) return <>{filters()}</>;
  const small = source === LOADED ? loaded.filter((s) => !ready.some((r) => r.id === s.id)).map((s) => s.name) : levels?.small ?? [];

  const repeats = st.design?.enabled && st.design.block ? null : repeatedSubjects(ds, proc.samples, st.groupField);
  const what = numeric ? `the change with ${st.design!.main || st.groupField}` : contrast.title;
  const others = source === LOADED ? ready.filter((s) => s.a !== st.groupA || s.b !== st.groupB) : [];
  const say = sayer(unit), parts = source === LOADED ? ready.length : levels?.used.length ?? 0, found = e?.rows ?? [], modelled = !!(seen.comparison || seen.cross);
  const load = <button type="button" className="link-btn" onClick={() => ctx.goto('meta')}>Load additional studies</button>;
  const identify = () => { const d = advanced.current; if (!d) return; d.open = true; d.scrollIntoView({ block: 'nearest' }); (d.querySelector<HTMLElement>('.study-field select') ?? d.querySelector('summary'))?.focus({ preventScroll: true }); };
  // the sections of the result have these buttons too, so the list has them only before
  const below = !!e?.rows.length;
  const checks: Check[] = [
    { name: 'Sensitivity to filtering', ready: !e || e.filters.length > 1, text: !e ? 'available' : e.filters.length < 2 ? 'no other filter changes the table' : allOf(found, filtersKept, (k, n) => `${k} of ${n} hold in ${e.filters.length === 2 ? 'both' : `all ${e.filters.length}`} settings`) || 'nothing to check' },
    { name: 'Metadata adjustment', ready: fields.length > 0, text: e && e.covariates.length ? allOf(found, covariatesKept, (k, n) => `${k} of ${n} hold with ${e.covariates.length === 1 ? 'the one field tested' : `each of ${e.covariates.length} fields`}`) || 'no finding could be checked'
      : usable.length ? `${count(usable.length, 'eligible field', 'eligible fields')}${fields.length < usable.length ? `, ${fields.length || 'none'} chosen` : ''}` : 'no eligible field', action: usable.length ? undefined : <button type="button" className="link-btn" onClick={() => ctx.goto('data')}>Add metadata</button> },
    numeric ? { name: 'Independent study validation', ready: false, text: 'needs two groups, and you compare along a number' }
      // studies that hold the samples of the finding itself can agree with it, but do not validate it
      : { name: unit === 'study' && (!source || (source === LOADED && !ready.some((s) => s.ds.name === data.name))) ? 'Independent study validation' : say('Study consistency'), ready: !!source,
        text: source ? (e?.studies.length ? allOf(found, (r) => [r.pooled?.same ?? 0, r.pooled?.k ?? 0], (k, n) => `${k} of ${n} go the same way in all ${MANY[unit]} that have it`) || 'no finding could be checked' : count(parts, ONE[unit], MANY[unit])) : own === '' ? 'not included' : identity.suggestion ? `does ${identity.suggestion} stand for independent studies?` : 'additional studies required',
        action: source || own === '' ? undefined : identity.suggestion ? <button type="button" className="link-btn" onClick={() => { choose({ source: undefined }); identity.choose(identity.suggestion); }}>Yes, use {identity.suggestion}</button> : below ? undefined : load },
    ...(numeric || !twoGroups(ctx) ? [] : [{ name: 'Predictive evidence', ready: modelled, text: modelled ? 'available' : 'not calculated', action: modelled || below ? undefined : <button type="button" className="link-btn" onClick={() => ctx.goto('ml')}>Open Prediction</button> }]),
  ];
  return (<>
    <section className="card">
      <h2>How robust are your findings?</h2>
      <Lede title="Five kinds of evidence" more={<>
        <dl className="ev-terms">
          <div><dt>Statistical significance</dt><dd>The difference is larger than chance would often give in these samples.</dd></div>
          <div><dt>Method agreement</dt><dd>Several tests find the same change in the same samples.</dd></div>
          <div><dt>Robustness</dt><dd>The finding stays when a filter changes, or when another field enters the model.</dd></div>
          <div><dt>Predictive importance</dt><dd>A model uses the taxon to tell the groups apart. A taxon can differ without being used, and the reverse.</dd></div>
          <div><dt>Replication</dt><dd>Another study, with other participants, shows the same change. Only this adds new samples.</dd></div>
        </dl>
        <p>They answer different questions, so they are never combined into one score.</p>
      </>}>The comparison is repeated with one thing changed at a time. There is no overall score.</Lede>
      <ul className="ev-ready" aria-label={e ? 'What came out' : 'What can be checked'}>{checks.map((c) => <li key={c.name}><span aria-hidden className={c.ready ? 'yes' : ''}>{c.ready ? '✓' : '○'}</span><span><b>{c.name}:</b> {c.text} {c.action}</span></li>)}</ul>
      {repeats && <p className="note info">{repeatsNote(repeats)}</p>}
      {others.length > 0 && <p className="small">Check that these mean {contrast.title}: {others.map((s) => `${s.b} vs ${s.a} in ${s.name}`).join('; ')}.</p>}
      {!e && <div className="row ev-run"><RunButton task={task} className={task.busy ? 'btn' : 'btn primary'}>Run robustness analysis</RunButton>{task.busy && <TaskProgress label={wanted ? `Checking ${wanted}` : repeatText(plan)} progress={task.progress} />}</div>}
      {task.error && <div className="note" role="alert">{task.error}</div>}
      {e && !e.rows.length && <Empty text={`No ${rowsNoun(ds, proc, 1)} is found in ${what} at FDR ${st.alpha}, so there is nothing to check here.`}><button className="btn" onClick={() => ctx.goto('differential')}>See the comparison</button></Empty>}
      <details className="choices" ref={advanced}><summary><b>Advanced settings</b></summary>
        <div className="fields">
          <Field size="wide" label={st.design?.enabled ? 'Adjust also for, one at a time' : 'Adjust for, one at a time'}>
            <div className="ev-covs">
              {usable.map((c) => <label key={c.field}>
                <input type="checkbox" checked={fields.includes(c.field)} onChange={(ev) => choose({ fields: ev.target.checked ? [...fields, c.field] : fields.filter((f) => f !== c.field) })} />
                <span>{c.field} <span className="muted">({c.numeric ? 'number' : `${c.levels} groups`})</span></span>
              </label>)}
              {usable.length > 2 && <AllNone onAll={() => choose({ fields: usable.map((c) => c.field) })} onNone={() => choose({ fields: [] })} />}
              {!usable.length && <span className="small muted">No other field can be used.</span>}
            </div>
          </Field>
          {source && <Field label="Test of the pooled effect"><select value={test} onChange={(ev) => setTest(ev.target.value as PoolTest)}><option value="z">z-test</option><option value="knha">Hartung–Knapp</option></select></Field>}
        </div>
        {usable.length > 0 && <p className="small muted">Leave out fields that are a result of the groups, such as the stage of the disease.</p>}
        {tied.length > 0 && <p className="small">Cannot be separated from the groups{st.design?.enabled && ' or from another field of your design'}: <b>{tied.map((c) => c.field).join(', ')}</b>. If {tied.length === 1 ? 'it matters' : 'they matter'}, no test on these samples can tell {tied.length === 1 ? 'its' : 'their'} effect from yours.</p>}
        {unusable.length > 0 && <p className="small muted">Not usable: {unusable.slice(0, 8).map((c) => `${c.field} (${c.why})`).join(', ')}{unusable.length > 8 && ` and ${unusable.length - 8} more`}.</p>}
        {!numeric && <StudyField id={identity} kind={source ? unit : 'study'} other={source === LOADED ? LOADED : own === '' ? NONE : ''} onOther={(v) => choose({ source: v === NONE ? '' : v || undefined })}
          others={[...(ready.length >= 2 ? [{ value: LOADED, label: `${ready.length} ${MANY[kindOfLoaded(ready, identity.chosen, data.name)]} of Meta-analysis` }] : []), { value: NONE, label: 'Not included' }]} />}
        {small.length > 0 && <p className="small">{sayer(unit)('Studies left out:')} {few(small)}. Each needs at least {source === LOADED ? 'two' : 'three'} samples in both groups.</p>}
      </details>
    </section>
    {e && e.rows.length > 0 && <section className="card"><h2>Evidence matrix</h2><Table ctx={ctx} e={e} save={save} wanted={wanted} what={what} /></section>}
    {e && filters(<OneFilter ctx={ctx} e={e} />)}
    {e && e.rows.length > 0 && <>
      <section className="card"><Covariates ctx={ctx} e={e} choose={identify} /></section>
      <section className="card"><Studies e={e} load={load} numeric={numeric} identify={identify} /></section>
      {twoGroups(ctx) && !numeric && <section className="card"><h2>Predictive evidence</h2>{modelled ? <Suspense fallback={<p className="small muted" role="status">Opening…</p>}><ModelSupport ctx={ctx} rows={e.rows} /></Suspense>
        : <p className="lede">No model was calculated for these data and settings. <button type="button" className="link-btn" onClick={() => ctx.goto('ml')}>Open Prediction</button></p>}</section>}
    </>}
    {e && !e.rows.length && e.changes.length > 0 && <section className="card"><Covariates ctx={ctx} e={e} choose={identify} /></section>}
  </>);
}

type Change = Matrix['changes'][number];
const isFilter = (c: Change) => c.id.startsWith('filter_'), isBatch = (c: Change) => c.id === 'batch_correction';
const filterNotes = ({ st }: Ctx): [string, string][] => [['filters', `prevalence ${st.minPrevalence}, detection ${st.minRelAbundance}, reads ${st.minDepth}`]];

/** One other filter as a slopegraph, for those who want to see every taxon move. */
function OneFilter({ ctx, e }: { ctx: Ctx; e: Matrix }) {
  const list = e.changes.filter(isFilter), older = String(keptNow()['view changes evidence comparison'] ?? ''); // files of older versions have both kinds in one choice
  const [id, choose] = useKept('view changes evidence filter', older.startsWith('filter_') ? older : ''), [open, setOpen] = useState(false), now = list.find((c) => c.id === id) ?? list[0];
  if (!now) return null;
  return <details className="choices" open={open} onToggle={(ev) => setOpen(ev.currentTarget.open)}><summary><b>Before and after one filter</b></summary>
    {open && <Changes ctx={ctx} name="changes" title="How does a filter change the result?" comparison={now} notes={filterNotes(ctx)}
      tools={<select className="input" aria-label="Which filter" value={now.id} onChange={(ev) => choose(ev.target.value)}>{list.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>} />}</details>;
}

/** What another field in the model does to the findings, and one field or a batch correction at a time as a slopegraph. */
function Covariates({ ctx, e, choose: pick }: { ctx: Ctx; e: Matrix; choose: () => void }) {
  const list = e.changes.filter((c) => !isFilter(c)), batch = list.filter(isBatch), fields = list.filter((c) => !isBatch(c)), corrected = ctx.ds.batchCorrection;
  const [id, choose] = useKept('view changes evidence comparison', ''), now = list.find((c) => c.id === id) ?? list[0];
  // on a phone a menu has room for about 32 characters; the names of all fields stand under it, in the key of the chart
  const narrow = useNarrow(), brief = (c: Change) => { const one = e.covariates.find((v) => c.id === `with_${v.field}`); return !narrow || c.label.length <= 32 ? c.label : c.id.startsWith('design_') ? 'Without and with your design' : one ? `With ${one.field}` : 'Without and with all fields'; };
  const options = (of: Change[]) => of.map((c) => <option key={c.id} value={c.id}>{brief(c)}</option>), page = <button type="button" className="link-btn" onClick={() => ctx.goto('batch')}>Batch correction page</button>;
  const rows = e.covariates.map((c, i) => { const own = e.rows.filter((r) => r.covariates[i]?.before), lost = own.filter((r) => r.covariates[i]!.state !== 'kept'); return { ...c, own, lost }; });
  return <>
    <h2>Covariate sensitivity</h2>
    <p className="lede">{rows.length ? 'Each field enters the model on its own, beside your groups.' : <>No other field was in the model. <button type="button" className="link-btn" onClick={pick}>Choose fields</button></>}</p>
    {rows.length > 0 && e.rows.length > 0 && <div className="scroll"><table className="data ev-lost" data-nosort><thead><tr><th scope="col">Field</th><th scope="col">Samples</th><th scope="col">Findings kept</th><th scope="col">Lost</th></tr></thead>
      <tbody>{rows.map((c) => <tr key={c.field}><td>{c.field}</td>{c.error ? <td colSpan={3}>could not be fitted: {c.error.replace(/^./, (x) => x.toLowerCase())}</td> : <><td>{c.samples}</td><td>{c.own.length - c.lost.length} of {c.own.length}</td><td>{c.lost.length ? few(c.lost.map((r) => r.taxon)) : 'none'}</td></>}</tr>)}</tbody></table></div>}
    {now && <Changes ctx={ctx} name="changes" title="How does the result change?" comparison={now} notes={filterNotes(ctx)}
      tools={<select className="input" aria-label="What is changed" value={now.id} onChange={(ev) => choose(ev.target.value)}>
        {fields.length > 0 && <optgroup label="Adjust for other fields">{options(fields)}</optgroup>}
        {batch.length > 0 && <optgroup label="Batch correction">{options(batch)}</optgroup>}
      </select>} />}
    {e.together && <p className="small muted">There is no comparison with all ticked fields together: {e.together.replace(/^./, (c) => c.toLowerCase())}</p>}
    {corrected && e.uncorrected && <p className="small">The table before the correction for {corrected.field} could not be compared: {e.uncorrected.replace(/^./, (c) => c.toLowerCase())}</p>}
    <About title="Before and after a batch correction">
      {corrected ? <p>Your table was corrected for {corrected.field}. {!e.uncorrected && '“Before and after the correction” shows what that changed. '}A model that has the batch beside the groups is the safer test, because it also counts what the correction costs: undo the correction on the {page}, tick {corrected.field} in Advanced settings and choose it here.</p>
        : <><p>Tick the field that names the batch or the study in Advanced settings and choose it here. The correction is made inside the model, which also counts what it costs.</p>
          <p>A table that was corrected on the {page} can be compared here with the one before; its test does not count that cost.</p></>}
    </About>
  </>;
}

/** What each study says about the findings. */
function Studies({ e, load, numeric, identify }: { e: Matrix; load: ReactNode; numeric: boolean; identify: () => void }) {
  const say = sayer(e.unit);
  if (!e.studies.length) return <><h2>Study consistency</h2>{numeric ? <p className="lede">This needs two groups, and you compare along a number.</p>
    : <><p className="lede">{NO_STUDIES}</p><p className="row"><button type="button" className="link-btn" onClick={identify}>Select a study identifier</button>{load}</p></>}</>;
  return <><h2>{say('Study consistency')}</h2>
    <p className="lede">{say('Every study is analysed on its own.')} {CAVEAT[e.unit]}</p>
    <div className="scroll"><table className="data" data-nosort><thead><tr><th scope="col">{say('Study')}</th><th scope="col">Samples</th><th scope="col">Findings in the same direction</th></tr></thead>
      <tbody>{e.studies.map((s, i) => { const own = e.rows.filter((r) => r.pooled && r.pooled.effects[i] !== null); return <tr key={i}><td>{s.name}</td><td>{s.nA + s.nB}</td><td>{own.length ? `${own.filter((r) => r.pooled!.effects[i]! > 0 === (r.dir === 'up')).length} of ${own.length}` : 'none could be tested'}</td></tr>; })}</tbody></table></div></>;
}

/** The same numbers as in the tables below it, in words: why to believe a finding, what would change it, and what is not known. */
function verdict(r: EvidenceRow, e: Matrix, modelled: boolean): [string, string[]][] {
  const [f, nf] = filtersKept(r), say = sayer(e.unit), fits = e.covariates.flatMap((c, i) => (r.covariates[i] ? [{ field: c.field, ...r.covariates[i]! }] : [])), kept = fits.filter((c) => c.before && c.state === 'kept'), lost = fits.filter((c) => c.before && c.state !== 'kept');
  const moved = suspects(r, e.covariates).filter((x) => !lost.some((l) => l.field === x.field)), other = e.studies.filter((_, i) => { const x = r.pooled?.effects[i]; return x != null && x > 0 !== (r.dir === 'up'); });
  return [
    ['Supported by', [`${r.votes.for} of ${count(r.votes.of, 'method', 'methods')}`, nf > 1 && f > 1 && `${f} of ${nf} filter settings`, kept.length > 0 && `the model with ${few(kept.map((c) => c.field))}`, r.pooled && r.pooled.same > 0 && say`the same direction in ${r.pooled.same} of ${r.pooled.k} studies`]],
    ['Changes with', [r.votes.against > 0 && `${count(r.votes.against, 'method that finds', 'methods that find')} the opposite`, ...e.filters.map((x, i) => r.filters[i] !== 'kept' && `the filter “${x.label}” (${WORD[r.filters[i]]})`), ...lost.map((c) => `${c.field} in the model (${WORD[c.state]})`), ...moved.map((c) => `${c.field} in the model (${changed(c.change)})`), other.length > 0 && say`the opposite direction in ${few(other.map((s) => s.name))}`]],
    ['Not assessed', [nf < 2 && 'other filters', !fits.length ? 'other fields' : !kept.length && !lost.length && 'other fields, because this model does not find it', !r.pooled && (e.studies.length ? unpooled(r, e) && say`studies: ${unpooled(r, e)}` : 'independent studies'), !modelled && 'predictive models']],
  ].map(([head, list]) => [head, (list as (string | false | null)[]).filter((x): x is string => !!x)] as [string, string[]]).filter(([, list]) => list.length);
}

function Table({ ctx, e, save, wanted, what }: { ctx: Ctx; e: Matrix; save: React.RefObject<HTMLButtonElement>; /** opened, and brought into view */ wanted: string; /** the comparison in words */ what: string }) {
  const { ds, proc, st } = ctx, seen = useSeen(ctx);
  // the numbers of the models have columns of their own; their code is large, so it is read when the file is made
  const saveTable = async () => {
    const more = await import('./ml/evidenceColumns').then((m) => m.modelColumns(ctx, e.rows, seen), (): MoreColumns => ({ head: ['machine learning: status'], cells: e.rows.map(() => ['this part of MADAME could not be loaded; reload the page and save again']) }));
    download(`evidence_${ctx.contrast.b}_vs_${ctx.contrast.a}.tsv`, evidenceTsv(e, more));
  };
  const [{ id, dir }, setSort] = useState<{ id: string; dir: 1 | -1 }>({ id: 'taxon', dir: 1 });
  // the taxon looked at on another page is open here too
  const at = e.rows.find((r) => r.taxon === (wanted || ctx.focused.taxa));
  const [open, setOpen] = useState<string | null>(at?.key ?? null);
  const [only, setOnly] = useKept('view evidence selected', false), chosenHere = e.rows.filter((r) => ctx.selected.has(r.taxon)).length, picked = only && chosenHere > 0;
  const rows = useMemo(() => sorted(e, id, dir).filter((r) => !picked || ctx.selected.has(r.taxon)), [e, id, dir, picked, ctx.selected]), { shown, note } = useRowCap(rows, { first: 100 });
  const row = e.rows.find((r) => r.key === open), detail = useRef<HTMLDivElement>(null), opener = useRef<HTMLElement | null>(null);
  // the numbers stand below the whole table: the keyboard focus goes there with them, and back to the row when they are closed
  const shownFirst = useRef(!wanted); // a row that was open already does not move the page
  useEffect(() => { if (shownFirst.current) { shownFirst.current = false; return; } if (!open) return; detail.current?.querySelector('h3')?.focus({ preventScroll: true }); detail.current?.scrollIntoView({ block: 'nearest' }); }, [open]);
  const toggle = (key: string, tr: HTMLElement) => { opener.current = tr.querySelector('button'); setOpen(open === key ? null : key); if (open !== key) ctx.focus('taxa', e.rows.find((r) => r.key === key)!.taxon, true); };
  const close = () => { setOpen(null); (opener.current?.isConnected ? opener.current : save.current)?.focus(); };
  const th = (key: string, label: string, title?: string) => <th key={key} scope="col" title={title} aria-sort={id === key ? (dir === 1 ? 'ascending' : 'descending') : 'none'}>
    <button type="button" className="row-btn" onClick={() => setSort({ id: key, dir: id === key ? (-dir as 1 | -1) : key === 'taxon' ? 1 : -1 })}>{label}<span aria-hidden>{id === key ? (dir === 1 ? ' ▲' : ' ▼') : ''}</span></button></th>;
  const repeated = e.skipped.filter((s) => /same table/.test(s.why)).length, small = e.skipped.length - repeated;
  return (
    <>
      <div className="figure-head">
        <p className="lede">{wanted && !at && <><b>{wanted} is not among the findings</b> with these settings, so it has no row. Filter sensitivity below shows its effect at each threshold. </>}Choose a {rowsNoun(ds, proc, 1)} to see why it is supported and what is missing.{' '}
          <Explain title="How to read the columns" label="More">
            <p>{e.rows.length} {rowsNoun(ds, proc, e.rows.length)} found in {what}, listed by name and looked at in eight ways. Read each column by itself: there is no overall score.</p>
            <ul>
              <li>The first five columns use the same samples, so they are not independent confirmations.</li>
              <li>Studies that contain your current data are not independent of it either.</li>
              <li>A lost finding may only mean less power, for example fewer samples. It does not show that the finding is wrong.</li>
              <li>A finding needs FDR below {st.alpha}. No correction is made for looking at it in several ways.</li>
              {(repeated > 0 || small > 0) && <li>{repeated > 0 && `${repeated} filter ${repeated === 1 ? 'setting leaves' : 'settings leave'} the same table as another one and ${repeated === 1 ? 'is' : 'are'} not counted. `}{small > 0 && `${small} ${small === 1 ? 'leaves' : 'leave'} too little to test.`}</li>}
            </ul>
            <dl className="ev-terms">{columnsFor(e.unit).map((c) => <div key={c.id}><dt>{c.label}</dt><dd>{c.what}</dd></div>)}</dl>
            <p>A covariate enters a linear model beside your comparison, on the samples that have a value for it. With read counts the four methods of the design formula vote again; with proportions the CLR linear model decides alone. The model without the covariate is fitted on the same samples, so that a change is due to the covariate and not to missing values.</p>
            <p>Studies are analysed one by one, without covariates, and pooled as on the Meta-analysis page: LinDA-corrected effects, random effects (REML), taxa in at least 10% of the samples of a study. Unclassified groups are left out, because they can hold different taxa in each study. Studies split from your data are matched by lineage, loaded studies by name.</p>
            <p>Whole numbers in a field named like a batch, plate, centre or study are taken as groups, not as a measurement.</p>
          </Explain></p>
        <div className="figure-tools">{chosenHere > 0 && <label className="small"><input type="checkbox" checked={picked} onChange={(ev) => setOnly(ev.target.checked)} /> Selected only ({chosenHere})</label>}<button ref={save} className="btn small" onClick={saveTable}>Download TSV</button></div>
      </div>
      <div className="scroll tall"><table className="data ev-table" data-nosort>
        <thead>
          <tr className="ev-groups"><td /><th scope="colgroup" colSpan={5}>Same samples</th><th scope="colgroup" colSpan={3}>{sayer(e.unit)('Across studies')}</th></tr>
          <tr>{th('taxon', rowsNoun(ds, proc, 1).replace(/^./, (c) => c.toUpperCase()))}{columnsFor(e.unit).map((c) => th(c.id, c.label, c.what))}</tr>
        </thead>
        <tbody>{shown.map((r) => <tr key={r.key} className={open === r.key ? 'sel' : ''} onClick={(ev) => toggle(r.key, ev.currentTarget)}>
          <td title={r.lineage.join(' › ')}><button type="button" className="row-btn" aria-expanded={open === r.key} aria-controls={open === r.key ? 'ev-detail' : undefined}><b>{r.taxon}</b></button><small>{r.dir === 'up' ? '↑' : '↓'} {hitSide(r.dir, ctx)}</small></td>
          {COLUMNS.map((c) => <td key={c.id}>{c.cell(r, e)}</td>)}
        </tr>)}</tbody>
      </table></div>
      {note}
      <p className="small muted ev-key"><span><Strip marks={['kept']} />found again, or same direction</span><span><Strip marks={['lost']} />not found, or not with P &lt; 0.05</span><span><Strip marks={['turned']} />opposite direction</span><span><Strip marks={['gone']} />not tested</span></p>
      <div ref={detail} id="ev-detail" className="ev-detail">{row && <Detail ctx={ctx} e={e} r={row} close={close} modelled={!!(seen.comparison || seen.cross)} />}</div>
      {/* without a design formula, Filter sensitivity below says it */}
      {ds.isRelative && st.design?.enabled && <p className="small muted">These data hold proportions, so {e.methods.length === 1 ? 'one method runs' : 'two methods run, and both must agree'}. Covariates are tested with the CLR linear model alone.</p>}
      {ctx.methods.length > e.methods.length && <p className="small muted">Your comparison also includes methods from R. They are not repeated here, so the list of findings can differ.</p>}
    </>
  );
}

function Detail({ ctx, e, r, close, modelled }: { ctx: Ctx; e: Matrix; r: EvidenceRow; close: () => void; modelled: boolean }) {
  const [models, setModels] = useKept('view evidence models', false); // stays open from one taxon to the next
  const say = sayer(e.unit), on = ctx.selected.has(r.taxon), up = r.dir === 'up', fits = e.covariates.map((c, i) => ({ ...c, x: r.covariates[i] })).filter((c) => c.x);
  const table = (head: string[], body: ReactNode[][]) => <div className="ev-wide"><table className="data" data-nosort><thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{body.map((cells, i) => <tr key={i}>{cells.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody></table></div>;
  return (
    <section aria-label={`Evidence for ${r.taxon}`}>
      <div className="figure-head">
        <h3 tabIndex={-1}>{r.taxon}, {hitSide(r.dir, ctx)}</h3>
        <div className="figure-tools">
          <button className="btn small" aria-pressed={on} title="Select this taxon on every page" onClick={() => ctx.toggle(r.taxon)}>{on ? 'Selected' : 'Select'}</button>
          <button className="btn small" onClick={close}>Close</button>
        </div>
      </div>
      <dl className="ev-why">{verdict(r, e, modelled).map(([head, list]) => <div key={head}><dt>{head}</dt><dd>{list.join('; ')}</dd></div>)}</dl>
      <p className="small muted">Effects are log2 changes{ctx.contrast.numeric ? '' : ` in ${ctx.contrast.b}`}. Average share: {fmtPct(r.meanA)} in {ctx.contrast.a}, {fmtPct(r.meanB)} in {ctx.contrast.b}.</p>
      <div className="ev-parts">
        <div><h4>Methods</h4>{table(['Method', 'Effect', 'FDR', 'Result'], e.methods.map((m, i) => [m.short, signed(r.methods[m.id].effect), fmtP(r.methods[m.id].q), WORD[marksOf.methods(r, e)[i]]]))}
          {e.methods.some((m) => m.inEffect === false) && <p className="small muted">Prev: a change in the odds of finding the taxon, not in its amount.</p>}</div>
        <div><h4>Filters</h4>{table(['Setting', 'Tested', 'Result'], e.filters.map((f, i) => [f.label, `${f.taxa} ${rowsNoun(ctx.ds, ctx.proc, f.taxa)}, ${f.samples} samples`, WORD[r.filters[i]]]))}</div>
        <div><h4>Covariates</h4>{fits.length ? <>{table(['Field', 'Samples', 'Effect without', 'Effect with', 'Result'], fits.map(({ field, samples, x }) => [field, samples, signed(x!.without), <>{signed(x!.effect)}<small>{changed(x!.change).replace('effect ', '')}</small></>, x!.before ? WORD[x!.state] : <>{WORD[x!.state]}<small>{x!.state === 'kept' ? 'but not found without it' : 'nor without it, so not counted'}</small></>]))}
          <p className="small muted">Effects of the CLR linear model. The result is that of {e.model.length > 1 ? `the vote of ${e.model.join(', ')}` : e.model[0]}.</p></> : <p className="small muted">Not assessed. Choose at least one field in Advanced settings.</p>}</div>
        <div><h4>{say('Studies')}</h4>{r.pooled ? <>{table([say('Study'), 'Samples', 'Effect', 'Direction', 'Pooled without it'], e.studies.map((s, i) => { const x = r.pooled!.effects[i], l = r.pooled!.leftOut.find((y) => y.study === i); return [s.name, s.nA + s.nB, x === null ? '–' : signed(x), x === null ? 'not tested' : x > 0 === up ? 'same' : 'opposite', l ? (l.kept ? 'P < 0.05, same direction' : 'does not hold') : '–']; }))}
          <p className="small muted">Pooled effect {signed(r.pooled.est)} (95% interval {signed(r.pooled.ci[0])} to {signed(r.pooled.ci[1])}), FDR {fmtP(r.pooled.q)}, I² {r.pooled.I2.toFixed(0)}%.{r.pooled.leftOut.length > 0 && ' The P of the last column is not corrected for the number of taxa; the FDR is.'}</p></>
          : <p className="small muted">{r.unpooled ? `Not assessed: ${say(UNPOOLED[r.unpooled][1])}` : <>Not assessed. Choose what identifies the study, or add <button type="button" className="link-btn" onClick={() => ctx.goto('meta')}>studies on the Meta-analysis page</button>.</>}</p>}</div>
      </div>
      {twoGroups(ctx) && !ctx.contrast.numeric && <details className="choices ev-models" open={models} onToggle={(ev) => setModels(ev.currentTarget.open)}><summary><b>Predictive evidence</b> <span className="muted">what the models of this visit say about it</span></summary>
        {models && <Suspense fallback={<p className="small muted" role="status">Opening…</p>}><TaxonInModels ctx={ctx} r={r} /></Suspense>}</details>}
    </section>
  );
}

const FIRST = 5, BRIEF = ['filters', 'covariates', 'confounders', 'studies'];
/** Beside the results: the same evidence in short, for the strongest findings. A name opens its row on the robustness page. */
export function RobustSummary({ ctx, da }: { ctx: Ctx; da: DARow[] }) {
  const { ds, proc, st, methods } = ctx, plan = useEvidence(ctx, proc.taxa.length * proc.samples.length <= QUICK), { task } = plan, e = task.data;
  const found = useMemo(() => { const a = answer({ ...ctx, da }); return [...a.up, ...a.down].sort((x, y) => y.nSig - x.nSig || Math.abs(y.consensusEffect) - Math.abs(x.consensusEffect)); }, [da, methods, st.alpha]);
  const narrow = useNarrow(), title = useRef<HTMLHeadingElement>(null), waiting = useRef(false);
  useEffect(() => { // the start button goes away when the results come
    if (task.busy) waiting.current = !!title.current?.closest('.card')?.contains(document.activeElement);
    else if (waiting.current) { waiting.current = false; if (document.activeElement === document.body) title.current?.focus({ preventScroll: true }); }
  }, [task.busy]);
  if (!plan.possible || !found.length) return null;
  const rows = new Map(e?.rows.map((r) => [r.taxon, r]));
  const columns = columnsFor(e?.unit).filter((c) => BRIEF.includes(c.id) && (c.id !== 'studies' || e?.studies.length));
  const row = (r: DARow) => {
    const x = rows.get(r.taxon), dir = hitDirection(r, methods, st.alpha) as 'up' | 'down';
    const inspect = <button type="button" className="link-btn" aria-label={`Inspect robustness of ${r.taxon}`} onClick={() => checkTaxon(ctx, r.taxon)}>Inspect robustness</button>;
    return <tr key={r.taxon}>
      <td title={r.lineage.join(' › ')}><RowButton pressed={ctx.selected.has(r.taxon)} title="Select in every view" onClick={() => ctx.toggle(r.taxon)}><b>{r.taxon}</b></RowButton><small>{dir === 'up' ? '↑' : '↓'} {hitSide(dir, ctx)}</small>{narrow && inspect}</td>
      {e && columns.map((c) => <td key={c.id}>{x ? c.cell(x, e) : <NotAssessed why="found with R only" />}</td>)}
      {!narrow && <td>{inspect}</td>}
    </tr>;
  };
  return (
    <section className="card">
      <h2 ref={title} tabIndex={-1}>How robust is each finding?</h2>
      <Lede title="What is checked" more={<>
        {e && <p>{repeatedText(e)}</p>}
        <p>A lost finding may only mean less power. These checks use the same samples, so they are not independent confirmations.</p>
      </>}>Does it hold with other filters, with another field in the model, and in each study?</Lede>
      {!e && <Pending task={task} label={repeatText(plan)} action="Run robustness analysis" />}
      <div className="scroll ev-short"><table className="data ev-table ev-brief" data-nosort>
        <thead><tr><th scope="col">{rowsNoun(ds, proc, 1).replace(/^./, (c) => c.toUpperCase())}</th>{e && columns.map((c) => <th key={c.id} scope="col" title={c.what}>{c.label}</th>)}{!narrow && <td />}</tr></thead>
        <tbody>{found.slice(0, FIRST).map(row)}</tbody>
      </table></div>
      <p className="small"><button type="button" className="link-btn" onClick={() => { leaveFor(ctx, 'robustness'); ctx.goto('robustness'); }}>{found.length > FIRST ? `See all ${found.length} findings` : 'Choose what is varied'}</button></p>
    </section>
  );
}
