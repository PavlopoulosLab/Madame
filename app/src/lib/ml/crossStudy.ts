// Prediction across studies: cross-validation inside each study, one study tested on another, and each study tested by a model of all
// the others. The taxa of a model are chosen on its training samples alone. What the table of the test study does not say about a
// taxon is counted and reported, never turned into a zero in silence.
import { groupsOf, processDataset } from '../core/process';
import { notRecorded } from '../core/missing';
import { repeatedSubjects } from '../core/repeats';
import { ONE, type SplitKind } from '../core/studyIdentity';
import { labelAt } from '../core/taxonomy';
import { RANKS, type Settings } from '../core/types';
import { harmonise, type Study, type StudyEffects } from '../methods/meta';
import { mulberry32 } from '../stats/stats';
import { reportProgress, subProgress } from '../progress';
import { evaluate, judge, shuffled, svmRemarks, type EvaluateOptions } from './evaluate';
import { differences, estimate, interval, METRICS, noEstimate, resamples, scorer, type Scored } from './metrics';
import { innerSplits, makePlan } from './plan';
import { basisOf, foldRanks, TOP } from './stability';
import type { Difference, Estimate, Learner, MetricId, ModelId, ModelRun, PrepOptions } from './types';

/** What the table of one study says about a taxon. measured: reads in some sample; zero: a row without a read in any sample;
 * absent: no row (never seen, another profiler, or removed before the table was published); unclear: several rows share the name. */
export type Row = 'measured' | 'zero' | 'absent' | 'unclear';
export interface StudyTable {
  name: string; a: string; b: string; samples: string[]; y: number[];
  /** samples × taxa of CrossData, shares of the sample's own total; 0 where `row` says absent or unclear */ rows: Float64Array[];
  row: Row[];
  /** one ID per sample; samples of one subject share it */ subjects: string[]; subjectField: string; repeated: boolean;
}
/** The same sample or person in two studies. `sure`: the same measurements, or one ID in two parts of one table. IDs alone can agree by
 * chance between two tables, so they are only mentioned. */
export interface Overlap { a: number; b: number; kind: 'profile' | 'sample' | 'subject'; /** places in study a and in study b */ inA: number[]; inB: number[]; sure: boolean; /** every sample of one of the two */ whole: boolean }
export interface CrossData { rank: string; taxa: string[]; studies: StudyTable[]; overlaps: Overlap[] }

/** The rows of a study's file at the rank, with the rows that processing drops because no sample has a read. */
function fileRows(s: Study, st: Settings) {
  const at = RANKS.indexOf(st.rank), named = s.ds.features.some((f) => s.ds.taxonomy[f]?.some(Boolean));
  const p = processDataset(s.ds, { ...st, design: undefined, minPrevalence: 0, minRelAbundance: 0, minCount: 0, varDrop: 0, normalisation: 'relative' });
  const inFile = new Map<string, { label: string; place: number }>();
  s.ds.features.forEach((f, i) => {
    const lineage = s.ds.taxonomy[f] ?? [], { label, path } = lineage.some(Boolean) || named ? labelAt(lineage, at) : { label: f, path: [...Array(at).fill('Unassigned'), f] }; // as processDataset
    if (!inFile.has(path.join('|'))) inFile.set(path.join('|'), { label, place: i });
  });
  const keys = p.lineage.map((l) => l.join('|')), kept = new Set(keys), empty = [...inFile].filter(([k]) => !kept.has(k)).map(([, v]) => v);
  return {
    p, taxa: [...p.taxa, ...empty.map((e) => e.label)], place: [...keys.map((k) => inFile.get(k)?.place ?? 0), ...empty.map((e) => e.place)],
    rel: [...p.rel, ...empty.map(() => new Array<number>(p.samples.length).fill(0))],
  };
}

/** The studies side by side: taxa matched by name as in the meta-analysis, without any filter on features. */
export function crossData(studies: Study[], st: Settings): CrossData {
  const files = studies.map((s) => fileRows(s, st));
  const groups = harmonise(files.map((f, s) => ({ study: studies[s].name, taxa: f.taxa, proc: { rel: f.rel } }) as unknown as StudyEffects), st.rank);
  // the order of the first file that has the taxon: it must not depend on which study is left out
  const order = groups.map((g) => { const s = g.matched.findIndex((m) => m.length); return [s, Math.min(...g.matched[s].map((i) => files[s].place[i]))]; });
  const sorted = groups.map((_, k) => k).sort((x, y) => order[x][0] - order[y][0] || order[x][1] - order[y][1]).map((k) => groups[k]);
  const tables = studies.map((s, k): StudyTable => {
    const { p, taxa, rel } = files[k], g = groupsOf(s.ds, p.samples, s.field), a = s.a === s.b ? [] : g.get(s.a) ?? [], b = g.get(s.b) ?? [];
    if (!a.length || !b.length) throw Error(`${s.name} has no usable samples in ${s.a === s.b ? 'two different groups' : a.length ? s.b : s.a}.`);
    const idx = [...a, ...b], samples = idx.map((j) => p.samples[j]), again = repeatedSubjects(s.ds, samples, s.field), at = sorted.map((t) => t.members[k]);
    return {
      name: s.name, a: s.a, b: s.b, samples, y: idx.map((_, i) => Number(i >= a.length)),
      rows: idx.map((j) => Float64Array.from(at, (i) => (i === null ? 0 : rel[i][j]))),
      row: at.map((i, t) => (i === null ? (sorted[t].matched[k].length ? 'unclear' : 'absent') : i < p.taxa.length && taxa[i] ? 'measured' : 'zero')),
      // a sample without an ID is a subject of its own
      subjects: samples.map((x) => { const id = again && s.ds.metadata[x]?.[again.field]; return id && !notRecorded(id) ? `id ${id.trim()}` : `sample ${x}`; }),
      subjectField: again?.field ?? '', repeated: !!again,
    };
  });
  return { rank: st.rank, taxa: sorted.map((g) => g.name), studies: tables, overlaps: overlapsOf(studies, tables) };
}

/** fewer taxa than this can agree in two samples by chance */
const MIN_TAXA = 5;
function overlapsOf(studies: Study[], t: StudyTable[]): Overlap[] {
  const out: Overlap[] = [];
  for (let b = 1; b < t.length; b++) for (let a = 0; a < b; a++) {
    const both = t[a].row.flatMap((r, j) => (r === 'measured' && t[b].row[j] === 'measured' ? [j] : []));
    // shares of the taxa that both tables have, so that a table with fewer rows is still recognised
    const profile = (x: Float64Array) => { const v = both.map((j) => x[j]), sum = v.reduce((p, q) => p + q, 0); return v.filter((q) => q > 0).length < MIN_TAXA ? null : v.map((q) => (q / sum).toPrecision(6)).join(); };
    const add = (kind: Overlap['kind'], ka: (string | null)[], kb: (string | null)[], sure: boolean) => {
      const inBoth = new Set(ka.filter((x) => x !== null && kb.includes(x)));
      if (!inBoth.size) return;
      const inA = ka.flatMap((x, i) => (inBoth.has(x) ? [i] : [])), inB = kb.flatMap((x, i) => (inBoth.has(x) ? [i] : []));
      out.push({ a, b, kind, inA, inB, sure, whole: inA.length === ka.length || inB.length === kb.length });
    };
    add('profile', t[a].rows.map(profile), t[b].rows.map(profile), true);
    const oneTable = studies[a].ds.metaFields === studies[b].ds.metaFields; // parts of one data set: an ID means one thing
    add('sample', t[a].samples.map((x) => x.trim()), t[b].samples.map((x) => x.trim()), oneTable);
    for (const f of subjectFields(studies[a], studies[b], t[a].samples, t[b].samples)) {
      const ids = (s: Study, x: string[]) => x.map((i) => { const v = s.ds.metadata[i]?.[f]; return notRecorded(v) ? null : v!.trim(); });
      add('subject', ids(studies[a], t[a].samples), ids(studies[b], t[b].samples), oneTable);
    }
  }
  return out;
}
/** The field that names subjects when both studies are read as one table. */
function subjectFields(a: Study, b: Study, inA: string[], inB: string[]): string[] {
  const samples = [...inA.map((s) => `a ${s}`), ...inB.map((s) => `b ${s}`)];
  const metadata = Object.fromEntries([...inA.map((s) => [`a ${s}`, a.ds.metadata[s] ?? {}]), ...inB.map((s) => [`b ${s}`, b.ds.metadata[s] ?? {}])]);
  const r = repeatedSubjects({ ...a.ds, metaFields: a.ds.metaFields.filter((f) => b.ds.metaFields.includes(f) && f !== a.field && f !== b.field), metadata }, samples);
  return r ? [r.field] : [];
}

// ---------- the runs ----------
export type Scheme = 'within' | 'transfer' | 'loso';
export interface CrossOptions extends Pick<EvaluateOptions, 'classWeight' | 'threshold' | 'calibration' | 'tuneBy' | 'params' | 'draws'> {
  /** what the tables are; it travels with the result, so that the words always fit it. No number depends on it */ unit: SplitKind; /** the field whose values they are; '' for tables of their own */ splitBy: string;
  schemes: Scheme[];
  /** training: found in `minPrevalence` of the training samples, and with a row in the table of every training study. shared: with reads in
   * every loaded study, the test study included, as in the first version of this card. */ panel: 'training' | 'shared'; minPrevalence: number;
  norm: PrepOptions['norm']; /** smallest maximum abundance in the training samples */ minMax: number; /** at most so many taxa, chosen in every training set; 0: all */ top: number;
  /** shuffles per taxon, for the models that say nothing about their taxa themselves */ shuffles: number;
  /** cross-validation inside a study */ folds: number; repeats: number; innerFolds: number; seed: number;
}
export const CROSS_DEFAULTS: CrossOptions = { unit: 'study', splitBy: '', schemes: ['within', 'transfer', 'loso'], panel: 'training', minPrevalence: 0.1, norm: 'log.std', minMax: 0.001, top: 0, classWeight: 'none', threshold: 'half', calibration: 'auto', tuneBy: 'auroc', shuffles: 1, folds: 5, repeats: 2, innerFolds: 5, seed: 1, draws: 1000 };

/** Places in CrossData.taxa. */
export interface Panel {
  taxa: number[];
  /** not offered: in the tables of all training studies, but in too few of their samples or never abundant enough */ rare: number[]; /** not offered: no usable row in the table of a training study */ untrained: number[];
  /** offered, and what the test study's table says about them: no read in any sample, no row, several rows with the name */ zero: number[]; absent: number[]; unclear: number[];
}
export interface CrossCell {
  id: string; scheme: Scheme; /** places of the training studies */ train: number[]; test: number;
  /** [reference, compared] */ nTrain: [number, number]; nTest: [number, number];
  panel: Panel; /** training samples left out because the test study has the same sample or subject */ removed: number;
  runs: ModelRun[]; metrics: Partial<Record<ModelId, Record<MetricId, Estimate>>>; warnings: string[]; /** why nothing was calculated */ error: string;
}
export interface CrossOutput { taxa: string[]; rank: string; options: CrossOptions; studies: Omit<StudyTable, 'rows'>[]; overlaps: Overlap[]; cells: CrossCell[];
  /** mean over the left-out studies, every study with the same weight (`repeats`: its values), and the differences of the models; for the models that worked in all of them */
  loso: { metrics: Partial<Record<ModelId, Record<MetricId, Estimate>>>; differences: Difference[] } | null;
}

const count = (y: number[]): [number, number] => { const n = y.filter(Boolean).length; return [y.length - n, n]; };
const at = <T,>(v: T[], i: number[]) => i.map((k) => v[k]);
const columnsOf = (rows: Float64Array[], j: number[]) => rows.map((r) => Float64Array.from(j, (k) => r[k]));

/** The taxa of one model. Nothing of the test study is looked at, except under the rule "shared"; what its table lacks is only counted. */
export function panelFor(d: CrossData, train: number[], rows: Float64Array[], test: number, o: Pick<CrossOptions, 'panel' | 'minPrevalence'> & { /** the screen of the models, which would drop these taxa anyway */ minMax?: number }): Panel {
  const p: Panel = { taxa: [], rare: [], untrained: [], zero: [], absent: [], unclear: [] };
  d.taxa.forEach((_, j) => {
    const known = train.every((s) => d.studies[s].row[j] === 'measured' || d.studies[s].row[j] === 'zero'), n = rows.filter((r) => r[j] > 0).length;
    if (!known) p.untrained.push(j);
    else if (!rows.some((r) => r[j] >= (o.minMax ?? 0)) || (o.panel === 'shared' ? !d.studies.every((s) => s.row[j] === 'measured') : !n || n / rows.length < o.minPrevalence)) p.rare.push(j);
    else { p.taxa.push(j); const there = d.studies[test].row[j]; if (there !== 'measured') p[there].push(j); }
  });
  return p;
}

/** One model trained on some samples and tested on others that no model has seen: one split of `evaluate`, without the demand that every sample is tested. */
function trainAndTest(learner: Learner, x: { rows: Float64Array[]; y: number[]; blocks?: string[] }, test: { rows: Float64Array[]; y: number[] }, names: string[], o: CrossOptions): ModelRun {
  const run: ModelRun = { id: learner.id, name: learner.name, scale: 'probability', score: [], prob: [], calibrated: 'none', call: [], folds: [], fitMs: 0, predictMs: 0, error: '' };
  try {
    const started = performance.now(), prep = { norm: o.norm, minMax: o.minMax, minPrevalence: 0, top: o.top }; // the panel is chosen already, on all training samples
    const f = learner.fit(x.rows, x.y, names.length, { blocks: x.blocks, inner: innerSplits(x.y, o.innerFolds, mulberry32(o.seed), x.blocks), prep, seed: 122 + o.seed, classWeight: o.classWeight, params: o.params?.[learner.id], tuneBy: o.tuneBy }); // the seeds of evaluate
    const fitted = performance.now(), score = f.score(test.rows), predicted = performance.now();
    const { prob, call, calibrated, ...judged } = judge(f, score, x.y, o);
    return {
      ...run, scale: f.scale, score: [score], prob: [prob], calibrated, call: [call], fitMs: fitted - started, predictMs: predicted - fitted,
      folds: [{ repeat: 0, split: 0, features: f.columns.map((j) => names[j]), weights: f.weights, native: f.native, tuned: f.tuned, searched: f.searched, ...judged, ...(f.weights || f.native || !o.shuffles ? {} : { permutation: permuted(f, test, o.seed, o.shuffles) }) }],
    };
  } catch (e) { return { ...run, error: (e as Error).message }; }
}
/** For a model that says nothing about its features: how much the AUROC in the test study falls when a feature is shuffled there. */
function permuted(f: { columns: number[]; score(rows: Float64Array[]): number[] }, { rows, y }: { rows: Float64Array[]; y: number[] }, seed: number, shuffles: number): number[] {
  const auroc = (s: number[]) => scorer(s, y, y)().auroc, whole = auroc(f.score(rows)), rng = mulberry32(seed), orders = Array.from({ length: shuffles }, () => shuffled(rows.map((_, i) => i), rng));
  return f.columns.map((j) => (rows.every((r) => r[j] === rows[0][j]) ? 0 : orders.reduce((s, order) => s + whole - auroc(f.score(rows.map((r, i) => { const x = Float64Array.from(r); x[j] = rows[order[i]][j]; return x; }))), 0) / shuffles));
}

const few = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
/** groups below this size make every measure of a test, or every model of a training set, very uncertain */
const SMALL = 15;

function cellWarnings(d: CrossData, c: CrossCell, unit: SplitKind): string[] {
  const out: string[] = [], test = d.studies[c.test], within = c.scheme === 'within', where = within ? `This ${ONE[unit]}` : `The test ${ONE[unit]}`;
  if (c.removed) out.push(`${few(c.removed, 'training sample')} ${c.removed === 1 ? 'was' : 'were'} left out of training, because ${test.name} has the same samples or subjects.`);
  const own = d.overlaps.filter((v) => !v.sure && ((v.a === c.test && c.train.includes(v.b)) || (v.b === c.test && c.train.includes(v.a))));
  for (const v of own) { const [other, n] = v.a === c.test ? [v.b, v.inA.length] : [v.a, v.inB.length]; out.push(`${few(n, `${v.kind} ID`)} of ${test.name} also ${n === 1 ? 'occurs' : 'occur'} in ${d.studies[other].name}. If they are the same ${v.kind === 'sample' ? 'samples' : 'people'}, this result is too good.`); }
  if (c.panel.absent.length) out.push(`${few(c.panel.absent.length, 'taxon', 'taxa')} of the model ${c.panel.absent.length === 1 ? 'has' : 'have'} no row in the table of ${test.name}. ${c.panel.absent.length === 1 ? 'It is' : 'They are'} taken as zero there, although ${c.panel.absent.length === 1 ? 'it was' : 'they were'} not measured or were removed before the table was published.`);
  if (c.panel.unclear.length) out.push(`${few(c.panel.unclear.length, 'taxon', 'taxa')} of the model cannot be told apart in the table of ${test.name}, where several rows have the same name. ${c.panel.unclear.length === 1 ? 'It is' : 'They are'} taken as zero there.`);
  if (Math.min(...c.nTest) < SMALL) out.push(`${where} is small (${c.nTest[1]} ${test.b}, ${c.nTest[0]} ${test.a}), so the result is very uncertain.`);
  if (!within && Math.min(...c.nTrain) < SMALL) out.push(`There are few training samples (${c.nTrain[1]} and ${c.nTrain[0]} in the two groups).`);
  const names = c.train.map((s) => d.studies[s]).filter((s) => s.a !== test.a || s.b !== test.b);
  if (names.length) out.push(`The groups have other names in ${names.map((s) => `${s.name} (${s.b} or ${s.a})`).join(', ')}. Check that they mean the same as ${test.b} or ${test.a}.`);
  return out;
}

/** The cells in the order of the page: by training study, then the left-out studies. Leaving one of two studies out is the same as a transfer. */
export function cellList(k: number, schemes: Scheme[]): { scheme: Scheme; train: number[]; test: number }[] {
  const all = Array.from({ length: k }, (_, i) => i);
  return [
    ...all.flatMap((a) => all.flatMap((b) => (schemes.includes(a === b ? 'within' : 'transfer') ? [{ scheme: a === b ? 'within' as const : 'transfer' as const, train: [a], test: b }] : []))),
    ...(k > 2 && schemes.includes('loso') ? all.map((b) => ({ scheme: 'loso' as const, train: all.filter((a) => a !== b), test: b })) : []),
  ];
}

export async function crossStudyML(d: CrossData, models: Learner[], options: Partial<CrossOptions> = {}): Promise<CrossOutput> {
  const o = { ...CROSS_DEFAULTS, ...options }, cells: CrossCell[] = [], left = new Map<ModelId, Scored[]>(), list = cellList(d.studies.length, o.schemes);
  const size = list.map((c) => c.train.reduce((s, t) => s + d.studies[t].y.length, 0) * (c.scheme === 'within' ? o.folds * o.repeats * 0.8 : 1)), total = size.reduce((a, b) => a + b, 0);
  let done = 0;
  for (const [k, { scheme, train, test }] of list.entries()) {
    const T = d.studies[test], from = done / total, to = (done += size[k]) / total;
    // a sample or a subject of the test study must not train the model that is tested there
    const gone = train.map((s) => new Set(d.overlaps.flatMap((v) => (!v.sure ? [] : v.a === s && v.b === test ? v.inA : v.b === s && v.a === test ? v.inB : []))));
    const kept = train.map((s, t) => d.studies[s].y.flatMap((_, i) => (gone[t].has(i) ? [] : [i])));
    const rows = train.flatMap((s, t) => at(d.studies[s].rows, kept[t])), y = train.flatMap((s, t) => at(d.studies[s].y, kept[t])), again = train.some((s) => d.studies[s].repeated);
    // without repeated subjects there is nothing to keep together
    const blocks = again ? train.flatMap((s, t) => at(d.studies[s].subjects, kept[t]).map((id) => (train.length > 1 ? `${s} ${id}` : id))) : undefined;
    const panel = panelFor(d, train, rows, test, o), names = at(d.taxa, panel.taxa), draws = resamples(T.y, T.repeated ? T.subjects : undefined, o.draws, 1000 * o.seed + test); // other draws in every study
    const cell: CrossCell = { id: `${scheme} ${train.join('+')} ${test}`, scheme, train, test, nTrain: count(y), nTest: count(T.y), panel, removed: gone.reduce((s, g) => s + g.size, 0), runs: [], metrics: {}, warnings: [], error: '' };
    cells.push(cell);
    cell.warnings = cellWarnings(d, cell, o.unit);
    try {
      if (Math.min(...cell.nTrain) < 2) throw Error(cell.removed ? `Nearly all training samples are also in ${T.name}.` : 'The training samples are too few.');
      if (!names.length) throw Error('No taxon is left for the model. Lower the share of samples in which a taxon must be found.');
      if (scheme === 'within') {
        // here the training folds choose the taxa: the panel above describes the whole study and is not used
        const all = o.panel === 'shared' ? panel.taxa : d.taxa.flatMap((_, j) => (T.row[j] === 'measured' ? [j] : []));
        const e = await subProgress(from, to, () => evaluate({ rows: columnsOf(rows, all), names: at(d.taxa, all), taxa: all.length }, y, T.samples, makePlan(y, { scheme: 'kfold', folds: o.folds, repeats: o.repeats, innerFolds: o.innerFolds, seed: o.seed, blocks }), models,
          { ...o, prep: { norm: o.norm, minMax: o.minMax, minPrevalence: o.panel === 'shared' ? 0 : o.minPrevalence, top: o.top }, blocks, shuffles: 0 }));
        cell.runs = e.runs; cell.metrics = e.metrics; cell.warnings.push(...e.warnings.filter((w) => !e.runs.some((r) => r.error && w.includes(r.error)))); // a model that failed is named by the page
      } else for (const [m, learner] of models.entries()) {
        const run = subProgress(from + ((to - from) * m) / models.length, from + ((to - from) * (m + 1)) / models.length, () => trainAndTest(learner, { rows: columnsOf(rows, panel.taxa), y, blocks }, { rows: columnsOf(T.rows, panel.taxa), y: T.y }, names, o));
        cell.runs.push(run); cell.warnings.push(...svmRemarks(run.name, run, Math.min(...[0, 1].map((g) => new Set(y.flatMap((v, i) => (v === g ? [blocks ? blocks[i] : i] : []))).size))));
        const scored = run.error ? null : estimate(run.prob, run.call, T.y, draws);
        cell.metrics[learner.id] = scored?.metrics ?? Object.fromEntries(METRICS.map((id) => [id, noEstimate()])) as Record<MetricId, Estimate>;
        if (scored && scheme === 'loso') left.set(learner.id, [...left.get(learner.id) ?? [], scored]);
        await new Promise((r) => { setTimeout(r, 0); }); // a cancelled run can stop here where there is no worker
      }
    } catch (e) { cell.error = (e as Error).message; }
    reportProgress(to);
  }
  return { taxa: d.taxa, rank: d.rank, options: o, studies: d.studies.map(({ rows: _, ...s }) => s), overlaps: d.overlaps, cells, loso: meanOver(left, d.studies.length) };
}

/** The mean over the left-out studies in every draw. The studies are taken as given: how much a new study would differ is not in these intervals. */
function meanOver(left: Map<ModelId, Scored[]>, studies: number): CrossOutput['loso'] {
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const all = [...left].filter(([, s]) => s.length === studies).map(([id, s]): [ModelId, Scored] => {
    const draws = Object.fromEntries(METRICS.map((m) => [m, s[0].draws[m].map((_, k) => mean(s.map((x) => x.draws[m][k])))])) as Scored['draws'];
    return [id, { draws, metrics: Object.fromEntries(METRICS.map((m) => { const repeats = s.map((x) => x.metrics[m].value), value = mean(repeats); return [m, { value, ci: Number.isFinite(value) ? interval(draws[m]) : [NaN, NaN], repeats }]; })) as Scored['metrics'] }];
  });
  return all.length ? { metrics: Object.fromEntries(all.map(([id, s]) => [id, s.metrics])), differences: differences(all) } : null;
}

// ---------- for the robustness page ----------
/** What the model that left one study out says about a taxon. not selected: also where only the n best taxa were kept and it was not among
 * them; not offered: too rare or too scarce in the training samples; no row: not in the table of a
 * training study, so it could not be judged. */
export type Choice = 'selected' | 'not selected' | 'not offered' | 'no row';
export interface TaxonSelection { taxon: string; /** one per left-out study, in their order */ studies: { leftOut: string; status: Choice; rank: number; /** signed for linear models */ value: number }[]; selected: number; /** studies whose model was offered it */ of: number }
export const SELECTION_RULE = { sparse: 'a weight that is not zero', other: (n: number) => `among the ${n} most important taxa of the model` };
/** In how many left-out studies a model selected each taxon. The models share most of their training samples, so the studies are not independent votes. */
export function crossSelection(out: CrossOutput, model: ModelId, { sparse = model === 'lasso' || model === 'enet', top = TOP } = {}): TaxonSelection[] {
  const fits = out.cells.filter((c) => c.scheme === 'loso').flatMap((c) => { const run = c.runs.find((r) => r.id === model && !r.error); return run ? [{ c, r: foldRanks(run), by: basisOf(run), place: new Map<string, number>() }] : []; });
  for (const f of fits) f.r.features.forEach((t, i) => f.place.set(t, i));
  return out.taxa.map((taxon, j): TaxonSelection => {
    const studies = fits.map(({ c, r, by, place }) => {
      const i = place.get(taxon), leftOut = out.studies[c.test].name;
      if (i === undefined) return { leftOut, status: (c.panel.untrained.includes(j) ? 'no row' : c.panel.rare.includes(j) ? 'not offered' : 'not selected') as Choice, rank: NaN, value: NaN };
      const rank = r.rank[i][0], value = r.value[i][0], yes = sparse ? value !== 0 : rank <= top && (by === 'weight' ? value !== 0 : value > 0);
      return { leftOut, status: (yes ? 'selected' : 'not selected') as Choice, rank, value };
    });
    return { taxon, studies, selected: studies.filter((s) => s.status === 'selected').length, of: studies.filter((s) => s.status === 'selected' || s.status === 'not selected').length };
  }).filter((t) => t.of > 0);
}
