// Opens what session.ts wrote: checks a file, or a copy of the browser, before anything of it is used. Apart from the writing, because
// this arrives only when something is opened; saving has to work at any moment, also without a network.
import type { RResults } from '../../app/context';
import type { TabId } from '../../app/navigation';
import type { Workspace } from '../../app/workspace/types';
import { defaultSettings } from '../core/defaults';
import { checkFields, checkSettings } from '../core/settings';
import { SPLIT_KINDS, type SplitKind, type StudyChoice } from '../core/studyIdentity';
import { MEASURES, RANKS, type Dataset, type Settings } from '../core/types';
import type { MethodDef, MethodResult } from '../methods/da';
import type { Study } from '../methods/meta';
import { cleanProvenance } from './provenance';
import { cleanColors, cleanLists, cleanRef, cleanStyles, settingsOver, type SessionFile } from './session';
import { analysed, cleanMade, cleanScales, cleanTexts, cleanWords, fingerprint, isObj, isStrArr, isText, MADE, migrate, RESTORED, same, SESSION_VERSION, sortKept, type Column, type Obj } from './sessionParts';
import type { SharedList } from './share';

/** A file as it was read: studies and results are whole again, and `notes` says in sentences what could not be used. */
export interface OpenedSession extends SessionFile { opened: Pick<Workspace, 'studies' | 'rResults'>; notes: string[] }

// optional parts that whole pages are built on, by field: what it holds and the shape its page needs
const isTable = (x: unknown, rows: number) => Array.isArray(x) && x.length === rows && x.every(Array.isArray);
const each = (ok: (v: any) => boolean) => (x: unknown) => isObj(x) && Object.values(x).every(ok), eachObj = each(isObj);
const list = (ok: (v: any) => boolean) => (x: unknown) => Array.isArray(x) && x.every(ok);
const maybe = (x: unknown, ok: (v: any) => boolean) => x == null || ok(x);
const withTexts = (...fields: string[]) => (x: unknown) => isObj(x) && fields.every((f) => isText(x[f]));
const isLineage = (x: unknown) => maybe(x, isStrArr);
/** a change belongs to a cell that the data have */
const isEdit = (d: Dataset) => {
  const features = new Set(d.features), samples = new Set(d.samples), ranks: readonly string[] = RANKS;
  return (e: any) => isObj(e) && isText(e.column) && (e.kind === 'field' || (isText(e.row) && (
    e.kind === 'value' ? Number.isFinite(e.from) && Number.isFinite(e.to) && maybe(e.uncorrected, Number.isFinite) && features.has(e.row) && samples.has(e.column)
      : typeof e.from === 'string' && typeof e.to === 'string' && (e.kind === 'metadata' ? samples.has(e.row) : e.kind === 'taxonomy' && features.has(e.row) && ranks.includes(e.column)))));
};
const PARTS: [keyof Dataset, string, (x: any, d: Dataset) => boolean][] = [
  ['rankNames', 'names of the levels', isStrArr],
  ['omics', 'second table', (x) => Array.isArray(x) && x.every((l) => isObj(l) && isText(l.name) && isStrArr(l.features) && isStrArr(l.samples) && isTable(l.values, l.features.length))],
  ['growth', 'growth rates', (x) => isObj(x) && isStrArr(x.samples) && each(Array.isArray)(x.values)],
  ['mags', 'genome quality', each((m) => isObj(m) && isLineage(m.lineage))],
  ['magFunctions', 'functions of the genomes', (x) => isObj(x) && isStrArr(x.names) && each(Array.isArray)(x.values)],
  ['assembly', 'assembly statistics', eachObj],
  ['copyNumbers', 'copy numbers', (x, d) => isObj(x) && d.features.every((f) => { const c = x[f]; return isObj(c) && Number(c.cn) > 0 && isText(c.rank) && isText(c.name); })],
  ['copyNumberTable', 'release of the copy numbers', (x) => isObj(x) && isText(x.release) && /^\d+(\.\d+)+$/.test(x.release)],
  ['resistome', 'resistance genes', (x) => isObj(x) && list(withTexts('gene', 'drugClass', 'owner'))(x.hits) && maybe(x.plasmids, isStrArr)],
  ['strains', 'strain comparisons', (x) => isObj(x) && each(list(withTexts('a', 'b')))(x.species)],
  ['virome', 'annotation of the viruses', each((v) => isObj(v) && isLineage(v.taxonomy) && isLineage(v.host) && maybe(v.hosts, list((h) => isObj(h) && isStrArr(h.lineage))))],
  ['contrib', 'contributions to the functions', (x) => isObj(x) && isStrArr(x.taxa) && isStrArr(x.samples) && each(list((c) => isObj(c) && Number.isInteger(c.t) && Array.isArray(c.v)))(x.rows)],
  ['mapping', 'mapping statistics', eachObj],
  ['activity', 'RNA profile', (x) => isObj(x) && isStrArr(x.samples) && isStrArr(x.features) && isTable(x.counts, x.features.length) && maybe(x.rnaTotals, Array.isArray)],
  ['crispr', 'CRISPR arrays', (x) => isObj(x) && list((a) => withTexts('id', 'contig', 'host')(a) && isStrArr(a.spacers))(x.arrays) && list(withTexts('contig', 'host', 'subtype'))(x.cas) && each(isStrArr)(x.hostLineage)],
  ['prophageActivity', 'activity of the prophages', eachObj],
  ['bgcs', 'biosynthetic gene clusters', list(withTexts('genome', 'id', 'product', 'cls'))],
  ['loadShare', 'share of the reads that were kept', each((v) => v >= 0 && v <= 1)],
  ['sequences', 'sequences', each((s) => typeof s === 'string')],
  ['taxConfidence', 'confidence of the taxonomy', each(Number.isFinite)],
  ['newick', 'tree', (x) => typeof x === 'string'],
  ['coverage', 'breadth of coverage', (x) => isObj(x) && (x.breadth == null || (Array.isArray(x.breadth) && x.breadth.every(Array.isArray))) && (x.lengths == null || isObj(x.lengths))],
  ['edits', 'changes by hand', (x, d) => list(isEdit(d))(x)],
  ['batchCorrection', 'batch correction', (x, d) => isObj(x) && isText(x.field) && isStrArr(x.covariates) && isTable(x.original, d.features.length) && (x.original as unknown[][]).every((r) => r.length === d.samples.length && r.every(Number.isFinite))],
];

const damaged = (what: string) => new Error(`The session file is damaged: ${what}.`);
// JSON has no "not a number": a missing value of these tables is written as null
const gaps = (r: unknown[]) => r.map((v) => v ?? NaN) as number[];
const named = <T>(o: Record<string, unknown>, f: (v: any) => T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));
/** The second tables with their missing values as they were before they were saved. */
function withGaps(d: Dataset): Pick<Dataset, 'omics' | 'coverage' | 'growth'> {
  const { omics, coverage: c, growth: g } = d;
  return {
    ...(omics ? { omics: omics.map((l) => ({ ...l, values: l.values.map(gaps) })) } : {}),
    ...(c ? { coverage: { ...c, ...(c.breadth ? { breadth: c.breadth.map(gaps) } : {}), ...(c.lengths ? { lengths: named(c.lengths, (v) => v ?? NaN) } : {}) } } : {}),
    ...(g ? { growth: { ...g, values: named(g.values, (v) => (Array.isArray(v) ? gaps(v) : v)) } } : {}),
  };
}

/** The dataset of a file (throws a readable error). Checks every field the app reads and fills safe defaults for missing optional parts. */
export function readDataset(raw: unknown): Dataset {
  const d = raw as Dataset & Record<string, unknown>;
  if (!isObj(d) || !isStrArr(d.samples) || !isStrArr(d.features) || !Array.isArray(d.counts) || d.counts.length !== d.features.length) throw damaged('the data table is incomplete');
  if (!d.counts.every((r) => Array.isArray(r) && r.length === d.samples.length)) throw damaged('rows have the wrong number of samples');
  if (!d.counts.every((r) => r.every((v) => Number.isFinite(v)))) throw damaged('the data table holds values that are not numbers');
  if (new Set(d.samples).size !== d.samples.length || d.samples.some(s=>!s.trim())) throw damaged('sample names must be distinct and nonempty');
  if (new Set(d.features).size !== d.features.length) throw damaged('two rows of the data table have the same name');
  if (d.isRelative !== undefined && typeof d.isRelative !== 'boolean') throw damaged('invalid measurement type');
  if (d.measure !== undefined && !(Object.keys(MEASURES).includes(d.measure) && (d.measure === 'counts') === !d.isRelative)) throw damaged('invalid measurement type');
  if (d.counts.some(r=>r.some(v=>v<0))) throw damaged('negative abundances');
  const fractional = d.counts.some(r=>r.some(v=>!Number.isInteger(v)));
  if (d.isRelative === false && fractional) throw damaged('fractional values cannot be restored as raw counts');
  if (d.taxonomy !== undefined && !isObj(d.taxonomy)) throw damaged('the taxonomy is not a table');
  if (d.metadata !== undefined && !isObj(d.metadata)) throw damaged('the sample metadata is not a table');
  if (d.metaFields !== undefined && !isStrArr(d.metaFields)) throw damaged('the metadata variables are not a list of names');
  if (d.notes !== undefined && !isStrArr(d.notes)) throw damaged('the notes are not a list of text');
  for (const [field, name, ok] of PARTS) if (d[field] != null && !ok(d[field], d)) throw damaged(`the part with the ${name} is incomplete`);
  // keep only well-formed lineages and metadata rows (processDataset and the metadata views index them directly)
  const taxonomy: Record<string, string[]> = Object.create(null);
  for (const [k, v] of Object.entries(d.taxonomy ?? {})) {
    if (!Array.isArray(v) || !v.every((x) => x === null || typeof x === 'string')) throw damaged(`the lineage of ${k.slice(0, 60)} is not a list of names`);
    taxonomy[k] = v.map((x) => x ?? ''); // JSON writes null for a rank that was never filled in
  }
  const metadata: Record<string, Record<string, string>> = Object.create(null);
  for (const [k, v] of Object.entries(d.metadata ?? {})) if (isObj(v)) metadata[k] = Object.fromEntries(Object.entries(v).map(([f, x]) => [f, x == null ? '' : String(x)]));
  const metaFields = d.metaFields ?? [...new Set(Object.values(metadata).flatMap((r) => Object.keys(r)))];
  const { hostOf: _h, ...rest } = d; // never part of a saved file (see buildSession)
  return {
    ...rest, ...withGaps(d), name: typeof d.name === 'string' && d.name ? d.name : 'Session', source: typeof d.source === 'string' ? d.source : '',
    taxonomy, metadata, metaFields, notes: d.notes ?? [], isRelative: d.isRelative ?? fractional, ref: cleanRef(d.ref), provenance: cleanProvenance(d.provenance),
  };
}

/** Parse and check a session file (throws a readable error) before anything is loaded. A bad dataset or bad settings refuse the file;
 *  any other part that is not right is left out, with a sentence in `notes`. */
export function parseSession(text: string): OpenedSession {
  let raw: Record<string, unknown>;
  try { raw = JSON.parse(text); } catch { throw new Error('This is not a MADAME session file (not JSON).'); }
  if (raw?.madame !== 'session') throw new Error('This JSON file is not a MADAME session (saved with “Save session”).');
  if (raw.version !== 1 && raw.version !== SESSION_VERSION) throw new Error(`Session format version ${String(raw.version).slice(0, 20)} is not supported by this MADAME.${Number(raw.version) > SESSION_VERSION ? ' The file comes from a newer version: reload this page, or update MADAME.' : ''}`);
  const j = migrate(raw) as unknown as OpenedSession;
  j.dataset = readDataset(j.dataset);
  checkSettings(j.settings, j.dataset);
  checkFields(j.dataset, j.settings);
  if (j.snapshots !== undefined) {
    if (!Array.isArray(j.snapshots) || j.snapshots.length > 20) throw damaged('invalid branch list');
    const names = new Set<string>();
    for (const branch of j.snapshots) {
      if (!branch || typeof branch.name !== 'string' || !branch.name.trim() ||
          names.has(branch.name.trim()) || typeof branch.summary !== 'string') throw damaged('invalid branch');
      names.add(branch.name.trim());
      checkSettings(branch.settings, j.dataset);
      checkFields(j.dataset, branch.settings);
    }
  }
  j.selected = isStrArr(j.selected) ? j.selected : [];
  j.lists = cleanLists(j.lists);
  if (typeof j.palette !== 'string') j.palette = '';
  if (typeof j.tab !== 'string') j.tab = 'data';
  if (typeof j.created !== 'string') j.created = '';
  const { kept, left } = sortKept(j.kept), words = cleanTexts(j.texts);
  const meta = readStudies(j.studies, j.dataset, readDataset), r = readResults(j.results, j.dataset, j.settings);
  const { studies: _s, results: _r, ...rest } = j; // as they stand in the file; what can be used of them is in `opened`
  return {
    ...rest, kept, texts: words.texts, scales: cleanScales(j.scales), leftOut: cleanWords(j.leftOut), made: cleanMade(j.made),
    figureStyles: j.figureStyles && cleanStyles(j.figureStyles), figureColors: j.figureColors && cleanColors(j.figureColors),
    opened: { studies: meta.studies, rResults: r.rResults },
    notes: [...(left.length || (j.kept !== undefined && !isObj(j.kept)) ? ['Some choices made on pages could not be read; those pages start as usual.'] : []), ...words.notes, ...meta.notes, ...r.notes],
  };
}

/** The workspace of an opened file, complete and checked; nothing is changed yet. `known` gives the page for the one that was open. */
export function workspaceOf(j: OpenedSession, known: (tab: string) => TabId): Workspace {
  const defaults = defaultSettings(j.dataset), whole = (s: Settings) => { const st = settingsOver(defaults, s); checkSettings(st, j.dataset); return st; };
  return {
    dataset: j.dataset, settings: whole(j.settings), tab: known(j.tab), selected: j.selected, branches: (j.snapshots ?? []).map((b) => ({ ...b, settings: whole(b.settings) })),
    lists: j.lists as SharedList[], palette: j.palette, kept: j.kept ?? {}, figureStyles: j.figureStyles, figureColors: j.figureColors, texts: j.texts ?? {}, ...(j.scales ? { scales: j.scales } : {}), ...j.opened,
  };
}

// ---------- results of the R packages, studies of the meta-analysis ----------
/** The results again, if they belong to this dataset and these settings and have one row for each taxon; else a sentence why not. */
export function readResults(raw: unknown, ds: Dataset, st: Settings): { rResults: RResults | null; notes: string[] } {
  const none = (why: string) => ({ rResults: null, notes: [`The results of the R packages in the file ${why}, so they were left out. Run the packages again to have them.`] });
  if (raw === undefined) return { rResults: null, notes: [] };
  const made = isObj(raw) ? cleanMade(raw.made) : undefined;
  if (!isObj(raw) || !isObj(raw.r) || !made) return none('could not be read');
  const { r } = raw;
  if (raw.dataset !== fingerprint(ds)) return none('belong to other data');
  if (!same(raw.settings, st)) return none('belong to other settings');
  let now: ReturnType<typeof analysed>;
  try { now = analysed(ds, st); } catch { return none('do not fit these settings'); }
  if (raw.rows !== now.rows) return none('belong to other samples or taxa than this MADAME analyses');
  const defs = (Array.isArray(r.defs) ? r.defs : []).filter((d): d is Obj => isObj(d) && isText(d.id) && /^r_\w{1,40}$/.test(d.id) && [d.name, d.short, d.desc].every((x) => isText(x, 2000)))
    .map((d): MethodDef => ({ id: d.id as string, name: d.name as string, short: d.short as string, desc: d.desc as string, ...(typeof d.inEffect === 'boolean' ? { inEffect: d.inEffect } : {}) }));
  const column = (x: unknown, ok: (v: number) => boolean) => Array.isArray(x) && x.length === now.taxa && x.every((v) => v === null || (Number.isFinite(v) && ok(v)));
  const share = (v: number) => v >= 0 && v <= 1, res: Record<string, MethodResult[]> = {};
  for (const { id } of defs) {
    const c = isObj(r.res) ? r.res[id] : undefined;
    if (!isObj(c) || !column(c.effect, () => true) || !column(c.p, share) || !column(c.q, share)) return none('could not be read');
    res[id] = (c.effect as Column).map((e, i) => ({ effect: e ?? NaN, p: (c.p as Column)[i] ?? NaN, q: (c.q as Column)[i] ?? NaN }));
  }
  if (!defs.length || new Set(defs.map((d) => d.id)).size < defs.length || defs.length > 20) return none('could not be read');
  const other = made.version !== MADE.version || made.revision !== MADE.revision;
  return {
    rResults: { key: RESTORED, defs, res, include: r.include === true, ran: isText(r.ran, 60) ? r.ran : 'an earlier session' },
    notes: other ? [`The results of the R packages were saved by another version of MADAME (${made.version}, ${made.revision}). They were calculated with the same data, settings, samples and taxa.`] : [],
  };
}

// ---------- studies of the meta-analysis ----------
/** the field that cut a study out of a larger table */
const isSplit = (x: unknown): x is StudyChoice => isObj(x) && isText(x.field, 1000) && SPLIT_KINDS.includes(x.kind as SplitKind);
/** `check` is the same check that the open dataset passes. New ids: the page counts from s1 and would give one of these a second time. */
export function readStudies(raw: unknown, open: Dataset, check: (ds: unknown) => Dataset): { studies: Study[]; notes: string[] } {
  const all = raw === undefined ? [] : Array.isArray(raw) ? raw.slice(0, 200) : [null], studies: Study[] = [], lost: string[] = [];
  all.forEach((s: unknown, i) => {
    const o = isObj(s) ? s : {};
    try {
      if (![o.name, o.field, o.a, o.b].every((x) => isText(x, 1000))) throw Error();
      studies.push({ id: `f${i + 1}`, name: o.name as string, field: o.field as string, a: o.a as string, b: o.b as string, ...(isSplit(o.split) && { split: { field: o.split.field, kind: o.split.kind } }), ds: o.ds === 'open' ? open : check(o.ds) });
    } catch { lost.push(isText(o.name) && o.name ? o.name.slice(0, 60) : `study ${i + 1}`); }
  });
  return { studies, notes: lost.length ? [`Left out of the meta-analysis, because the file is damaged there: ${lost.slice(0, 5).join(', ')}${lost.length > 5 ? ` and ${lost.length - 5} more` : ''}.`] : [] };
}
