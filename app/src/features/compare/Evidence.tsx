// How robust is each finding? One row per taxon, one column per kind of evidence. The columns are never combined into a score:
// most of them use the same samples, so agreement between them does not add up.
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { oneOf, useKept } from '../../app/kept';
import { undoBatch } from '../../lib/core/edits';
import { repeatedSubjects, repeatsNote } from '../../lib/core/repeats';
import { subsetDataset } from '../../lib/core/subset';
import { direction, hitDirection, voteText, type DARow } from '../../lib/methods/da';
import { CHANGE, comparedData, comparesNumbers, covariatesFor, covariatesKept, filterVariants, filtersKept, heterogeneity, likelyStudyField, lostWith, percentChange, sameGroups, studiesLeftOut, studyFields, studyLevels, suspects, usableStudies, usualCovariates,
  type Count, type Evidence as Matrix, type EvidenceRow, type Kept, type Unpooled } from '../../lib/methods/evidence';
import type { PoolTest } from '../../lib/methods/meta';
import { download, toTsv } from '../../lib/io/export';
import { About, AllNone, Empty, Field, Pending, RowButton, fixed, fmtP, fmtPct, useRowCap } from '../../ui';
import { idOf, useTask } from '../../workers/useTask';
import { Changes } from '../changes/Changes';
import { useSeen } from './ml/seen';
import { answer, hitSide, rowsNoun, twoGroups } from './wording';

const TaxonInModels = lazy(() => import('./ml/TaxonInModels')); // opened by few, and the models' code is large
interface MoreColumns { head: string[]; cells: string[][] }
const LOADED = '\0loaded'; // no metadata field has this name
/** what was chosen for these data, so that a calculation that went on in the background is found again */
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
const unpooled = (r: EvidenceRow) => r.unpooled && UNPOOLED[r.unpooled][0];
/** the pooled effect of all studies beside those with one left out, which are not corrected for the number of taxa */
const allStudies = (r: EvidenceRow) => `all studies: FDR\u00a0${fmtP(r.pooled!.q)}${r.pooled!.est > 0 === (r.dir === 'up') ? '' : ', opposite direction'}`;
const few = (names: string[]) => `${names.slice(0, 8).join(', ')}${names.length > 8 ? ` and ${names.length - 8} more` : ''}`;

/** One mark per check: filled = found again, empty = not found, crossed = opposite, dotted = not tested. The count beside it says it in words. */
const Strip = ({ marks }: { marks: Kept[] }) => (marks.length > 12 ? null : <span className="ev-strip" aria-hidden>{marks.map((m, i) => <i key={i} className={m} />)}</span>);
const NotAssessed = ({ why }: { why?: string | null }) => <span className="muted">not assessed{why && <small>{why}</small>}</span>;
const Tally = ({ count: [k, n], marks, children }: { count: Count; marks: Kept[]; children?: ReactNode }) => <><Strip marks={marks} />{k} of {n}{children && <small>{children}</small>}</>;

const marksOf = {
  methods: (r: EvidenceRow, e: Matrix): Kept[] => e.methods.map((m) => { const x = r.methods[m.id], way = x && x.q < e.alpha ? direction(x) : 0; return !way ? 'lost' : way > 0 === (r.dir === 'up') ? 'kept' : 'turned'; }),
  direction: (r: EvidenceRow, e: Matrix): Kept[] => e.methods.map((m) => { const way = r.methods[m.id] ? direction(r.methods[m.id]) : 0; return !way ? 'gone' : way > 0 === (r.dir === 'up') ? 'kept' : 'turned'; }),
  studies: (r: EvidenceRow): Kept[] => r.pooled!.effects.map((x) => (x === null ? 'gone' : x > 0 === (r.dir === 'up') ? 'kept' : 'turned')),
};

interface Column { id: string; label: string; what: string; value: (r: EvidenceRow, e: Matrix) => number | string; cell: (r: EvidenceRow, e: Matrix) => ReactNode }
const COLUMNS: Column[] = [
  { id: 'methods', label: '1 Methods', what: 'How many methods find the taxon in this direction, and how many find the opposite.', value: (r) => r.votes.for / r.votes.of,
    cell: (r, e) => <Tally count={[r.votes.for, r.votes.of]} marks={marksOf.methods(r, e)}>{r.votes.against > 0 && `${r.votes.against} find the opposite`}</Tally> },
  { id: 'direction', label: '2 Direction', what: 'How many methods see a change this way, significant or not, and whether the plain group averages agree. Log-ratio methods can differ from the averages.', value: (r) => share([r.sameSign, r.signs]),
    cell: (r, e) => <Tally count={[r.sameSign, r.signs]} marks={marksOf.direction(r, e)}>{r.averages === null ? '' : r.averages ? 'averages agree' : 'averages differ'}</Tally> },
  { id: 'filters', label: '3 Filters', what: 'In how many filter settings the taxon is found, yours included. One filter is changed at a time, and settings that leave the same table count once.', value: (r) => share(filtersKept(r)),
    cell: (r, e) => (e.filters.length < 2 ? <NotAssessed why="no filter changes the table" /> : <Tally count={filtersKept(r)} marks={r.filters}>{r.filters.includes('gone') && `removed in ${r.filters.filter((f) => f === 'gone').length}`}</Tally>) },
  { id: 'covariates', label: '4 Covariates', what: 'How often the taxon is still found when one other field enters the model. Only fields for which the same model finds it without them, on the same samples, are counted.', value: (r) => share(covariatesKept(r)),
    cell: (r, e) => { const n = covariatesKept(r), lost = lostWith(r, e.covariates); return !n[1] ? <NotAssessed why={r.covariates.some(Boolean) ? 'this model does not find it' : undefined} />
      : <Tally count={n} marks={r.covariates.filter((c) => c?.before).map((c) => c!.state)}>{lost.length > 0 && `lost with ${lost.join(', ')}`}</Tally>; } },
  { id: 'confounders', label: '5 Possible confounders', what: `Fields that change the effect in the CLR linear model by ${CHANGE * 100}% or more, or with which the finding is lost. A field that lies between the groups and the taxon, such as a drug given for the disease, looks the same.`,
    value: (r, e) => (r.covariates.some(Boolean) ? suspects(r, e.covariates).length : NaN),
    cell: (r, e) => { const s = suspects(r, e.covariates); return !r.covariates.some(Boolean) ? <NotAssessed /> : !s.length ? 'none seen'
      : <>{s.slice(0, 2).map((x) => <span className="ev-line" key={x.field}>possible {x.field} effect<small>{x.before && x.state !== 'kept' && 'lost, '}{changed(x.change)}</small></span>)}{s.length > 2 && <small>and {s.length - 2} more</small>}</>; } },
  { id: 'studies', label: '6 Studies', what: 'In how many studies the change goes the same way, significant or not.', value: (r) => (r.pooled ? share([r.pooled.same, r.pooled.k]) : NaN),
    cell: (r) => (r.pooled ? <Tally count={[r.pooled.same, r.pooled.k]} marks={marksOf.studies(r)} /> : <NotAssessed why={unpooled(r)} />) },
  { id: 'leftout', label: '7 Leave one study out', what: 'How often the pooled effect keeps this direction with P < 0.05 when one study is left out. This P is not corrected for the number of taxa, so the FDR of all studies together stands below it. Needs three studies.', value: (r) => share(studiesLeftOut(r)),
    cell: (r) => (r.pooled?.leftOut.length ? <Tally count={studiesLeftOut(r)} marks={r.pooled.leftOut.map((l) => (l.kept ? 'kept' : 'lost'))}>{allStudies(r)}</Tally> : <NotAssessed why={r.pooled ? 'needs three studies' : unpooled(r)} />) },
  { id: 'i2', label: '8 Heterogeneity', what: 'I²: the share of the variation between studies that is more than chance. Below 25% low, below 50% moderate, below 75% substantial, else high. With few studies it is uncertain.', value: (r) => r.pooled?.I2 ?? NaN,
    cell: (r) => (r.pooled ? <><span className="bar-mini" aria-hidden><i style={{ width: `${r.pooled.I2}%` }} /></span>{r.pooled.I2.toFixed(0)}% <small>{heterogeneity(r.pooled.I2)}</small></> : <NotAssessed why={unpooled(r)} />) },
];

/** Sorted copy; what was not assessed goes last in both directions. */
function sorted(e: Matrix, id: string, dir: 1 | -1): EvidenceRow[] {
  const column = COLUMNS.find((c) => c.id === id);
  if (!column) return dir === 1 ? e.rows : [...e.rows].reverse();
  return e.rows.map((r) => [r, Number(column.value(r, e))] as const).sort(([, x], [, y]) => (Number.isFinite(x) && Number.isFinite(y) ? (x - y) * dir : Number(Number.isFinite(y)) - Number(Number.isFinite(x)))).map(([r]) => r);
}

/** `more`: columns that stand at the end, apart from the evidence */
const evidenceTsv = (e: Matrix, more: MoreColumns) => toTsv(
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
  const splits = useMemo(() => (possible ? studyFields(data, st) : []), [possible, data, ctx.analysisKey]);
  const ready = useMemo(() => (numeric ? [] : usableStudies(loaded, st.groupA, st.groupB)), [loaded, numeric, st.groupA, st.groupB]);
  const [own, setOwn] = useKept<Chosen>('evidence choices', {}, isChosen), [test, setTest] = useKept<PoolTest>('meta test', 'z', oneOf('z', 'knha')); // the same as on the Meta-analysis page
  const choose = (patch: Chosen) => setOwn((old) => ({ ...old, ...patch }));
  const usable = offered.filter((c) => !c.why && !c.tied), tied = offered.filter((c) => c.tied), unusable = offered.filter((c) => c.why);
  const fields = own.fields ? usable.map((c) => c.field).filter((f) => own.fields!.includes(f)) : usualCovariates(offered);
  const sources = [...splits, ...(ready.length >= 2 ? [LOADED] : [])], source = own.source === '' || (own.source && sources.includes(own.source)) ? own.source : likelyStudyField(splits) || (ready.length >= 2 && ready.every((s) => sameGroups(s, st.groupA, st.groupB)) ? LOADED : ''); // other group names may mean another question
  const studies = source === LOADED ? ready : source;
  // the same samples and features as `ds`, from the table that the correction can be undone to
  const task = useTask('evidence', () => (possible ? { ds, st, variants: filterVariants(st, ds.isRelative), covariates: fields, studies, test, uncorrected: dsAll.batchCorrection && subsetDataset(undoBatch(dsAll), st) } : null),
    JSON.stringify([idOf(ds), ctx.analysisKey, st.minPrevalence, st.minRelAbundance, st.minDepth, fields, source === LOADED ? ready.map((s) => [idOf(s.ds), s.name, s.field, s.a, s.b]) : source, test]), { auto, cache: true });
  return { possible, numeric, data, splits, ready, choose, usable, tied, unusable, fields, source, test, setTest, task };
}
/** The calculation in words, for the line beside its button. */
const repeatText = ({ task, fields, source }: Pick<ReturnType<typeof useEvidence>, 'task' | 'fields' | 'source'>) => (task.busy ? 'Repeating the comparison'
  : `Repeat the comparison with other filters${fields.length ? `, ${fields.length} other ${fields.length === 1 ? 'field' : 'fields'}` : ''}${source ? ' and by study' : ''}`);

/** What was done, for the line above the summary: a filter that leaves the same table, or a field that is not there, was not tried. */
export function repeatedText({ filters, covariates, studies }: Pick<Matrix, 'filters' | 'covariates' | 'studies'>): string {
  const ways = [filters.length > 1 && 'with other filters', covariates.length > 0 && (covariates.length === 1 ? 'with one other field in the model' : 'with one other field at a time in the model'), studies.length > 0 && 'by study'].filter(Boolean) as string[];
  if (!ways.length) return 'Nothing could be varied: no other filter changes the table, no other field is in the model and no studies are included.';
  return `The comparison was repeated ${ways.length > 1 ? `${ways.slice(0, -1).join(', ')} and ${ways[ways.length - 1]}` : ways[0]}.`;
}

/** the taxon whose row a link on another page asked for */
let asked = '';
/** Opens the robustness page at one taxon: its check starts there by itself, and its numbers are opened. */
export function checkTaxon(ctx: Ctx, taxon: string) {
  asked = taxon;
  ctx.focus('taxa', taxon, true);
  ctx.goto('robustness');
}

export default function Evidence({ ctx }: { ctx: Ctx }) {
  const { ds, st, proc, contrast, studies: loaded } = ctx;
  const [wanted] = useState(asked);
  useEffect(() => { asked = ''; }, []);
  const plan = useEvidence(ctx, !!wanted), { possible, numeric, data, splits, ready, choose, usable, tied, unusable, fields, source, test, setTest, task } = plan;
  const e = task.data;
  // the start button makes way for the table: the keyboard focus moves to the first control there
  const save = useRef<HTMLButtonElement>(null), waiting = useRef(false);
  useEffect(() => {
    if (task.busy) waiting.current = true;
    else if (waiting.current) { waiting.current = false; if (document.activeElement === document.body) save.current?.focus({ preventScroll: true }); }
  }, [task.busy]);
  const small = useMemo(() => (!possible ? [] : source === LOADED ? loaded.filter((s) => !ready.some((r) => r.id === s.id)).map((s) => s.name) : source ? studyLevels(data, st, source).small : []), [possible, source, loaded, ready, data, ctx.analysisKey]);
  if (!possible) return null; // the card below says what is missing

  const repeats = st.design?.enabled && st.design.block ? null : repeatedSubjects(ds, proc.samples, st.groupField);
  const what = numeric ? `the change with ${st.design!.main || st.groupField}` : contrast.title;
  const others = source === LOADED ? ready.filter((s) => s.a !== st.groupA || s.b !== st.groupB) : [];
  return (<>
    <section className="card">
      <h2>How robust is each finding?</h2>
      <p className="lede">Every {rowsNoun(ds, proc, 1)} found in {what}, looked at in eight ways. Read each column by itself: there is no overall score.</p>
      <ul className="ev-notes">
        <li>Columns 1 to 5 use the same samples, so they are not independent confirmations.</li>
        <li>Studies that contain your current data are not independent of it either.</li>
        <li>A lost finding may only mean less power, for example fewer samples. It does not show that the finding is wrong.</li>
        {repeats && <li>{repeatsNote(repeats)}</li>}
      </ul>
      <div className="fields">
        <Field size="wide" label={st.design?.enabled ? 'Adjust also for, one at a time' : 'Adjust for, one at a time'}>
          <div className="ev-covs">
            {usable.map((c) => <label key={c.field}>
              <input type="checkbox" checked={fields.includes(c.field)} onChange={(ev) => choose({ fields: ev.target.checked ? [...fields, c.field] : fields.filter((f) => f !== c.field) })} />
              <span>{c.field} <span className="muted">({c.numeric ? 'number' : `${c.levels} groups`})</span></span>
            </label>)}
            {usable.length > 2 && <AllNone onAll={() => choose({ fields: usable.map((c) => c.field) })} onNone={() => choose({ fields: [] })} />}
            {!usable.length && <span className="small muted">No other field can be used. Add metadata to assess columns 4 and 5. <button type="button" className="link-btn" onClick={() => ctx.goto('data')}>Add metadata</button></span>}
          </div>
        </Field>
        {!numeric && <Field label="Studies"><select value={source} onChange={(ev) => choose({ source: ev.target.value })}>
          <option value="">Not included</option>
          {splits.map((f) => <option key={f} value={f}>Each value of {f}</option>)}
          {ready.length >= 2 && <option value={LOADED}>{ready.length} from Meta-analysis</option>}
        </select></Field>}
        {source && <Field label="Test of the pooled effect"><select value={test} onChange={(ev) => setTest(ev.target.value as PoolTest)}><option value="z">z-test</option><option value="knha">Hartung–Knapp</option></select></Field>}
      </div>
      {usable.length > 0 && <p className="small muted">Leave out fields that are a result of the groups, such as the stage of the disease.</p>}
      {tied.length > 0 && <p className="small">Cannot be separated from the groups{st.design?.enabled && ' or from another field of your design'}: <b>{tied.map((c) => c.field).join(', ')}</b>. If {tied.length === 1 ? 'it matters' : 'they matter'}, no test on these samples can tell {tied.length === 1 ? 'its' : 'their'} effect from yours.</p>}
      {unusable.length > 0 && <p className="small muted">Not usable: {unusable.slice(0, 8).map((c) => `${c.field} (${c.why})`).join(', ')}{unusable.length > 8 && ` and ${unusable.length - 8} more`}.</p>}
      {others.length > 0 && <p className="small">Check that these mean {contrast.title}: {others.map((s) => `${s.b} vs ${s.a} in ${s.name}`).join('; ')}.</p>}
      {small.length > 0 && <p className="small">Studies left out: {few(small)}. Each needs at least {source === LOADED ? 'two' : 'three'} samples in both groups.</p>}
      {!source && <p className="small">Columns 6 to 8 are not assessed. {numeric ? 'They need two groups, and you compare along a number.' : <>{splits.length ? 'Choose the field that names the study, or add ' : 'Add '}<button type="button" className="link-btn" onClick={() => ctx.goto('meta')}>studies on the Meta-analysis page</button>.</>}</p>}
      {!e ? <Pending task={task} label={wanted && task.busy ? `Checking ${wanted}` : repeatText(plan)} />
        : !e.rows.length ? <Empty text={`No ${rowsNoun(ds, proc, 1)} is found in ${what} at FDR ${st.alpha}, so there is nothing to check here.`}><button className="btn" onClick={() => ctx.goto('differential')}>See the comparison</button></Empty>
        : <Table ctx={ctx} e={e} save={save} wanted={wanted} />}
      <About title="What the columns mean">
        <dl className="ev-terms">{COLUMNS.map((c) => <div key={c.id}><dt>{c.label}</dt><dd>{c.what}</dd></div>)}</dl>
        <p>A covariate enters a linear model beside your comparison, on the samples that have a value for it. With read counts the four methods of the design formula vote again; with proportions the CLR linear model decides alone. The model without the covariate is fitted on the same samples, so that a change is due to the covariate and not to missing values.</p>
        <p>Studies are analysed one by one, without covariates, and pooled as on the Meta-analysis page: LinDA-corrected effects, random effects (REML), taxa in at least 10% of the samples of a study. Unclassified groups are left out, because they can hold different taxa in each study. Studies split from your data are matched by lineage, loaded studies by name.</p>
        <p>Whole numbers in a field named like a batch, plate, centre or study are taken as groups, not as a measurement.</p>
      </About>
    </section>
    {e && e.changes.length > 0 && <section className="card"><OneChange ctx={ctx} e={e} /></section>}
  </>);
}

/** One decision at a time as a slopegraph: a covariate, or another filter. */
function OneChange({ ctx, e }: { ctx: Ctx; e: Matrix }) {
  const [id, choose] = useKept('view changes evidence comparison', ''), now = e.changes.find((c) => c.id === id) ?? e.changes[0];
  const batch = e.changes.filter((c) => c.id === 'batch_correction'), filters = e.changes.filter((c) => c.id.startsWith('filter_')), fields = e.changes.filter((c) => !filters.includes(c) && !batch.includes(c)), corrected = ctx.ds.batchCorrection;
  const options = (list: typeof e.changes) => list.map((c) => <option key={c.id} value={c.id}>{c.label}</option>);
  return (
    <>
      <Changes ctx={ctx} name="changes" title="How does the result change?" comparison={now} notes={[['filters', `prevalence ${ctx.st.minPrevalence}, detection ${ctx.st.minRelAbundance}, reads ${ctx.st.minDepth}`]]}
        tools={<select className="input" aria-label="What is changed" value={now.id} onChange={(ev) => choose(ev.target.value)}>
          {fields.length > 0 && <optgroup label="Adjust for other fields">{options(fields)}</optgroup>}
          {batch.length > 0 && <optgroup label="Batch correction">{options(batch)}</optgroup>}
          {filters.length > 0 && <optgroup label="Another filter">{options(filters)}</optgroup>}
        </select>} />
      <p className="small muted">{corrected ? <>Your table was corrected for {corrected.field}. {e.uncorrected ? `The table before the correction could not be compared: ${e.uncorrected.replace(/^./, (c) => c.toLowerCase())}` : '“Before and after the correction” shows what that changed.'} A model that has the batch beside the groups is the safer test, because it also counts what the correction costs: undo the correction on the <button type="button" className="link-btn" onClick={() => ctx.goto('batch')}>Batch correction page</button>, tick {corrected.field} above and choose it here.</>
        : <>To see the result before and after a batch correction, tick the field that names the batch or the study above and choose it here. The correction is made inside the model, which also counts what it costs. A table that was corrected on the <button type="button" className="link-btn" onClick={() => ctx.goto('batch')}>Batch correction page</button> can be compared here with the one before; its test does not count that cost.</>}</p>
      {e.together && <p className="small muted">There is no comparison with all ticked fields together: {e.together.replace(/^./, (c) => c.toLowerCase())}</p>}
    </>
  );
}

function Table({ ctx, e, save, wanted }: { ctx: Ctx; e: Matrix; save: React.RefObject<HTMLButtonElement>; /** opened, and brought into view */ wanted: string }) {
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
  const failed = e.covariates.filter((c) => c.error), repeated = e.skipped.filter((s) => /same table/.test(s.why)).length, small = e.skipped.length - repeated;
  return (
    <>
      <div className="figure-head">
        <p className="lede">{wanted && !at && <><b>{wanted} is not among the findings</b> with these settings, so it has no row. The table of filters below shows its effect at each threshold. </>}{e.rows.length} {rowsNoun(ds, proc, e.rows.length)} found, listed by name. Choose one to see the numbers behind its row.</p>
        <div className="figure-tools">{chosenHere > 0 && <label className="small"><input type="checkbox" checked={picked} onChange={(ev) => setOnly(ev.target.checked)} /> Selected only ({chosenHere})</label>}<button ref={save} className="btn small" onClick={saveTable}>Download TSV</button></div>
      </div>
      <div className="scroll tall"><table className="data ev-table" data-nosort>
        <thead>
          <tr className="ev-groups"><td /><th scope="colgroup" colSpan={5}>Same samples</th><th scope="colgroup" colSpan={3}>Across studies</th></tr>
          <tr>{th('taxon', rowsNoun(ds, proc, 1).replace(/^./, (c) => c.toUpperCase()))}{COLUMNS.map((c) => th(c.id, c.label.replace(' ', '\u00a0'), c.what))}</tr>
        </thead>
        <tbody>{shown.map((r) => <tr key={r.key} className={open === r.key ? 'sel' : ''} onClick={(ev) => toggle(r.key, ev.currentTarget)}>
          <td title={r.lineage.join(' › ')}><button type="button" className="row-btn" aria-expanded={open === r.key} aria-controls={open === r.key ? 'ev-detail' : undefined}><b>{r.taxon}</b></button><small>{r.dir === 'up' ? '↑' : '↓'} {hitSide(r.dir, ctx)}</small></td>
          {COLUMNS.map((c) => <td key={c.id}>{c.cell(r, e)}</td>)}
        </tr>)}</tbody>
      </table></div>
      {note}
      <p className="small muted ev-key"><span><Strip marks={['kept']} />found again, or same direction</span><span><Strip marks={['lost']} />not found, or not with P &lt; 0.05</span><span><Strip marks={['turned']} />opposite direction</span><span><Strip marks={['gone']} />not tested</span></p>
      <div ref={detail} id="ev-detail" className="ev-detail">{row && <Detail ctx={ctx} e={e} r={row} close={close} />}</div>
      {(repeated > 0 || small > 0) && <p className="small muted">{repeated > 0 && `${repeated} filter ${repeated === 1 ? 'setting leaves' : 'settings leave'} the same table as another one and ${repeated === 1 ? 'is' : 'are'} not counted. `}{small > 0 && `${small} ${small === 1 ? 'leaves' : 'leave'} too little to test.`}</p>}
      {failed.length > 0 && <p className="small muted">Could not be fitted: {failed.map((c) => `${c.field} (${c.error.replace(/\.$/, '')})`).join(', ')}.</p>}
      {ds.isRelative && <p className="small muted">These data hold proportions, so {e.methods.length === 1 ? 'one method runs' : 'two methods run, and both must agree'}. Covariates are tested with the CLR linear model alone.</p>}
      {ctx.methods.length > e.methods.length && <p className="small muted">Your comparison also includes methods from R. They are not repeated here, so the list of findings can differ.</p>}
      <p className="small muted">A finding needs FDR below {st.alpha}. No correction is made for looking at it in several ways.</p>
    </>
  );
}

function Detail({ ctx, e, r, close }: { ctx: Ctx; e: Matrix; r: EvidenceRow; close: () => void }) {
  const [models, setModels] = useKept('view evidence models', false); // stays open from one taxon to the next
  const on = ctx.selected.has(r.taxon), up = r.dir === 'up', fits = e.covariates.map((c, i) => ({ ...c, x: r.covariates[i] })).filter((c) => c.x);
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
      <p className="small muted">Effects are log2 changes{ctx.contrast.numeric ? '' : ` in ${ctx.contrast.b}`}. Average share: {fmtPct(r.meanA)} in {ctx.contrast.a}, {fmtPct(r.meanB)} in {ctx.contrast.b}.</p>
      <div className="ev-parts">
        <div><h4>Methods</h4>{table(['Method', 'Effect', 'FDR', 'Result'], e.methods.map((m, i) => [m.short, signed(r.methods[m.id].effect), fmtP(r.methods[m.id].q), WORD[marksOf.methods(r, e)[i]]]))}
          {e.methods.some((m) => m.inEffect === false) && <p className="small muted">Prev: a change in the odds of finding the taxon, not in its amount.</p>}</div>
        <div><h4>Filters</h4>{table(['Setting', 'Tested', 'Result'], e.filters.map((f, i) => [f.label, `${f.taxa} ${rowsNoun(ctx.ds, ctx.proc, f.taxa)}, ${f.samples} samples`, WORD[r.filters[i]]]))}</div>
        <div><h4>Covariates</h4>{fits.length ? <>{table(['Field', 'Samples', 'Effect without', 'Effect with', 'Result'], fits.map(({ field, samples, x }) => [field, samples, signed(x!.without), <>{signed(x!.effect)}<small>{changed(x!.change).replace('effect ', '')}</small></>, x!.before ? WORD[x!.state] : <>{WORD[x!.state]}<small>{x!.state === 'kept' ? 'but not found without it' : 'nor without it, so not counted'}</small></>]))}
          <p className="small muted">Effects of the CLR linear model. The result is that of {e.model.length > 1 ? `the vote of ${e.model.join(', ')}` : e.model[0]}.</p></> : <p className="small muted">Not assessed. Choose at least one field above.</p>}</div>
        <div><h4>Studies</h4>{r.pooled ? <>{table(['Study', 'Samples', 'Effect', 'Direction', 'Pooled without it'], e.studies.map((s, i) => { const x = r.pooled!.effects[i], l = r.pooled!.leftOut.find((y) => y.study === i); return [s.name, s.nA + s.nB, x === null ? '–' : signed(x), x === null ? 'not tested' : x > 0 === up ? 'same' : 'opposite', l ? (l.kept ? 'P < 0.05, same direction' : 'does not hold') : '–']; }))}
          <p className="small muted">Pooled effect {signed(r.pooled.est)} (95% interval {signed(r.pooled.ci[0])} to {signed(r.pooled.ci[1])}), FDR {fmtP(r.pooled.q)}, I² {r.pooled.I2.toFixed(0)}%.{r.pooled.leftOut.length > 0 && ' The P of the last column is not corrected for the number of taxa; the FDR is.'}</p></>
          : <p className="small muted">{r.unpooled ? `Not assessed: ${UNPOOLED[r.unpooled][1]}` : <>Not assessed. Choose the field that names the study, or add <button type="button" className="link-btn" onClick={() => ctx.goto('meta')}>studies on the Meta-analysis page</button>.</>}</p>}</div>
      </div>
      {twoGroups(ctx) && !ctx.contrast.numeric && <details className="choices ev-models" open={models} onToggle={(ev) => setModels(ev.currentTarget.open)}><summary><b>Machine learning</b> <span className="muted">what the models of this visit say about it</span></summary>
        {models && <Suspense fallback={<p className="small muted" role="status">Opening…</p>}><TaxonInModels ctx={ctx} r={r} /></Suspense>}</details>}
    </section>
  );
}

const FIRST = 8, BRIEF = ['filters', 'covariates', 'confounders', 'studies'];
/** Beside the results: the same evidence in short, for the strongest findings. A name opens its row on the robustness page. */
export function RobustSummary({ ctx, da }: { ctx: Ctx; da: DARow[] }) {
  const { ds, proc, st, methods } = ctx, plan = useEvidence(ctx, proc.taxa.length * proc.samples.length <= QUICK), { task } = plan, e = task.data;
  const found = useMemo(() => { const a = answer({ ...ctx, da }); return [...a.up, ...a.down].sort((x, y) => y.nSig - x.nSig || Math.abs(y.consensusEffect) - Math.abs(x.consensusEffect)); }, [da, methods, st.alpha]);
  const title = useRef<HTMLHeadingElement>(null), waiting = useRef(false);
  useEffect(() => { // the start button goes away when the results come
    if (task.busy) waiting.current = true;
    else if (waiting.current) { waiting.current = false; if (document.activeElement === document.body) title.current?.focus({ preventScroll: true }); }
  }, [task.busy]);
  if (!plan.possible || !found.length) return null;
  const rows = new Map(e?.rows.map((r) => [r.taxon, r]));
  const columns = COLUMNS.filter((c) => BRIEF.includes(c.id) && (c.id !== 'studies' || e?.studies.length));
  const row = (r: DARow) => {
    const x = rows.get(r.taxon), dir = hitDirection(r, methods, st.alpha) as 'up' | 'down';
    return <tr key={r.taxon}>
      <td title={r.lineage.join(' › ')}><RowButton title={`See what supports ${r.taxon}, and what does not`} onClick={() => checkTaxon(ctx, r.taxon)}><b>{r.taxon}</b></RowButton><small>{dir === 'up' ? '↑' : '↓'} {hitSide(dir, ctx)}</small></td>
      {methods.length > 1 && <td>{voteText(r, methods.length)}</td>}
      {e && columns.map((c) => <td key={c.id}>{x ? c.cell(x, e) : <NotAssessed why="found with R only" />}</td>)}
    </tr>;
  };
  return (
    <section className="card">
      <h2 ref={title} tabIndex={-1}>How robust is each finding?</h2>
          <p className="lede">{e ? repeatedText(e) : 'Does it hold with other filters, when another field is in the model, and in each study?'} Choose a name for the numbers.</p>
      {!e && <Pending task={task} label={repeatText(plan)} />}
      <div className="scroll ev-short"><table className="data ev-table ev-brief" data-nosort>
        <thead><tr><th scope="col">{rowsNoun(ds, proc, 1).replace(/^./, (c) => c.toUpperCase())}</th>{methods.length > 1 && <th scope="col">Methods</th>}{e && columns.map((c) => <th key={c.id} scope="col" title={c.what}>{c.label.slice(2)}</th>)}</tr></thead>
        <tbody>{found.slice(0, FIRST).map(row)}</tbody>
      </table></div>
      <p className="small muted">{found.length > FIRST && `The ${FIRST} best supported of ${found.length} findings. `}A lost finding may only mean less power. These checks use the same samples, so they are not independent confirmations. <button type="button" className="link-btn" onClick={() => ctx.goto('robustness')}>{found.length > FIRST ? `See all ${found.length}, and choose what is varied` : 'Choose what is varied'}</button></p>
    </section>
  );
}
