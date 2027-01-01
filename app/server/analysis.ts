import { ApiError } from './errors';
import { designSpec, resolveDesign, termOf } from '../src/lib/core/design';
import { runDesignDA, designMethods } from '../src/lib/methods/designDA';
import { diagnostics } from '../src/lib/core/diagnostics';
import { checkSettings, checkFields, assertContrast } from '../src/lib/core/settings';
// REST analysis layer: turns a request (files + settings) into JSON results.
// It reuses exactly the same code as the web app (src/lib), so API and UI give identical numbers.
import { exampleDataset, makeExample } from '../src/data/example';
import { defaultSettings, levelsOf, referenceOf, sortLevels } from '../src/lib/core/defaults';
import { categoricalFields, groupsOf, processDataset } from '../src/lib/core/process';
import { parseAnyAbundance, parseMetadata, parseTaxonomyConfidence, parseTaxonomyFile } from '../src/lib/core/parse';
import { dataChecks, inputChecks, leftOut, openPoints, studyDesign, worst } from '../src/lib/core/checks';
import { ALPHA_METRICS, DISTANCES, alphaDiversity, distanceMatrix, pcoa, permanova, type BasicDistance } from '../src/lib/stats/diversity';
import { buildDesign } from '../src/lib/stats/lm';
import { PERMANOVA_SEED, permanovaDesign, permutationsFor } from '../src/lib/stats/permanova';
import { permdisp } from '../src/lib/stats/permdisp';
import { multiGroup, pairwisePermanova } from '../src/lib/methods/multigroup';
import { hitDirection, twoGroupMethods, requiredVotes, runDA, treeStats } from '../src/lib/methods/da';
import { kruskalWallis, mannWhitney, maxOf, mean, minOf } from '../src/lib/stats/stats';
import { MEASURES, RANKS, measured, measureOf, type Dataset, type Measure, type Processed, type Settings } from '../src/lib/core/types';
import { subsetDataset } from '../src/lib/core/subset';
import { isMissing } from '../src/lib/core/missing';
import { TableTooLargeError } from '../src/lib/core/large';
import { tsvText } from '../src/lib/io/export';
import { openapi, type Schema } from './openapi';

export { ApiError };

export interface AnalysisInput {
  table?: string;
  tableName?: string;
  relativeInput?: boolean;
  /** what the numbers of the table are; found from the values when left out */
  measure?: Measure;
  taxonomy?: string;
  metadata?: string;
  example?: boolean;
  settings?: Partial<Settings> & { distance?: string; permutations?: number };
}

export interface Context {
  /** the data as sent, before filters and exclusions; absent in tests that build their own context */
  full?: Dataset;
  ds: Dataset;
  st: Settings;
  proc: Processed;
  groups: Map<string, number[]>;
  idxA: number[];
  idxB: number[];
  /** permutations: undefined when the request leaves the number to MADAME */
  extra: { distance: BasicDistance; permutations?: number };
}

// the OpenAPI document is the one list of settings: what is accepted here is what is documented
const SETTINGS: Record<string, Schema> = openapi.components.schemas.Settings.properties;
export const SETTING_NAMES = Object.keys(SETTINGS);
const WEB_APP_ONLY = ['magQuality', 'viralFilter'];
const isNumber = (k: string) => SETTINGS[k].type === 'number' || SETTINGS[k].type === 'integer';
const isNested = (k: string) => ['array', 'object', 'boolean'].includes(SETTINGS[k].type as string);

/** What is wrong with a setting, in words: its allowed values. */
function notValid(k: string): string {
  const s = SETTINGS[k];
  if (s.enum) return `${k} must be one of ${s.enum.join(', ')}.`;
  if (isNested(k)) return `${k} is not valid. ${s.description}`;
  if (!isNumber(k)) return `${k} must be text.`;
  const kind = s.type === 'integer' ? 'a whole number' : 'a number', low = s.minimum ?? s.exclusiveMinimum, high = s.maximum ?? s.exclusiveMaximum;
  return `${k} must be ${kind}${high === undefined ? ` of at least ${low}` : s.exclusiveMinimum !== undefined ? ` above ${low} and below ${high}` : ` from ${low} to ${high}`}.`;
}
/** The messages of the shared code speak to users of the web app; a script needs the allowed values. */
function inApiWords(e: unknown, fields: string[] = []): ApiError {
  const { message } = e as Error, setting = message.match(/^Invalid analysis setting “(.+?)”/)?.[1], field = message.match(/^Missing metadata field “(.*?)”/)?.[1];
  return new ApiError(400, setting && SETTINGS[setting] ? notValid(setting) : field !== undefined ? `The metadata have no field "${field}". Fields: ${some(fields) || 'none'}.` : message);
}
const some = (names: string[], n = 20) => names.slice(0, n).join(', ') + (names.length > n ? ` and ${names.length - n} more` : '');

// lower than in the browser: the server shares its memory between visitors
export const MAX_CELLS = Number(process.env.MADAME_API_MAX_CELLS) || 5_000_000;

const readable = <T>(what: string, read: () => T): T => {
  try { return read(); } catch (e) { throw new ApiError(e instanceof TableTooLargeError ? 413 : 422, `Could not read the ${what}: ${(e as Error).message}`); }
};

export function loadDataset(input: AnalysisInput): Dataset {
  if (input.example || !input.table) {
    if (!input.example) throw new ApiError(400, 'Send an abundance table in "table" (TSV/CSV, BIOM-JSON, MetaPhlAn, …) or set "example": true.');
    return exampleDataset();
  }
  const { table, taxonomy, metadata } = input;
  const ds: Dataset = readable('table', () => parseAnyAbundance(table, input.tableName || 'table', { maxCells: MAX_CELLS }));
  if (input.relativeInput === true) ds.isRelative = true;
  if (input.measure !== undefined) {
    if (!Object.keys(MEASURES).includes(input.measure)) throw new ApiError(400, `measure must be one of ${Object.keys(MEASURES).join(', ')}.`);
    if (input.measure === 'counts' && input.relativeInput === true) throw new ApiError(400, 'relativeInput true and measure "counts" contradict each other. Send only one of them.');
    if (input.measure === 'counts' && ds.isRelative) throw new ApiError(400, 'measure "counts" needs whole numbers, and this table has fractions.');
    Object.assign(ds, measured(ds, input.measure));
  }
  if (!ds.samples.length || !ds.features.length) throw new ApiError(422, 'The table has no samples or no features.');
  if (taxonomy) {
    const tax = readable('taxonomy file', () => parseTaxonomyFile(taxonomy));
    let hit = 0;
    ds.features.forEach((f) => { if (tax[f]) { ds.taxonomy[f] = tax[f]; hit++; } });
    if (hit) ds.notes = ds.notes.filter((n) => !n.startsWith('No taxonomy'));
    // the lineages are still useful without the confidence
    try { ds.taxConfidence = parseTaxonomyConfidence(taxonomy) ?? undefined; } catch (e) { ds.notes.push(`The classification confidence was left out. ${(e as Error).message}`); }
    ds.notes.push(`Taxonomy file matched ${hit} of ${ds.features.length} features.`);
  }
  if (metadata) {
    const md = readable('metadata', () => parseMetadata(metadata));
    if (!ds.samples.some((s) => md.metadata[s])) throw new ApiError(422, `No sample name of the metadata occurs in the table. The table has "${ds.samples[0]}", the metadata have "${Object.keys(md.metadata)[0] ?? ''}" in their first column. Use the same names in both.`);
    ds.notes.push(...md.notes);
    // fields that the table already carried (BIOM) are kept; rows for samples that are not in the table are not
    const merged: Dataset['metadata'] = Object.create(null);
    for (const s of ds.samples) merged[s] = Object.assign(Object.create(null), ds.metadata[s], md.metadata[s]);
    ds.metadata = merged;
    ds.metaFields = [...new Set([...ds.metaFields, ...md.fields])];
    const miss = ds.samples.filter((s) => !md.metadata[s]);
    if (miss.length) ds.notes.push(`${miss.length} sample(s) have no metadata row.`);
  }
  // letters of another encoding all become the same sign, so two names can become one
  for (const [what, file] of [['table', table], ['taxonomy file', taxonomy], ['metadata', metadata]] as const)
    if (file?.includes('\uFFFD')) ds.notes.push(`Some letters of the ${what} cannot be read and are shown as \uFFFD, because it is not saved as UTF-8. Names that differ only in such letters count as one. Save it again as UTF-8.`);
  return ds;
}

export function buildContext(input: AnalysisInput): Context {
  if(input.settings!==undefined && (!input.settings || typeof input.settings!=='object' || Array.isArray(input.settings))) throw new ApiError(400,'Settings must be an object.');
  const raw = { ...(input.settings || {}) } as Record<string, unknown>;
  for (const k of Object.keys(raw)) {
    if (WEB_APP_ONLY.includes(k)) throw new ApiError(400, `${k} needs annotated data and works in the web app only.`);
    if (!SETTING_NAMES.includes(k)) throw new ApiError(400, `There is no setting "${k}". Settings: ${SETTING_NAMES.join(', ')}.`);
    if (isNested(k) && typeof raw[k] === 'string') { try { raw[k] = JSON.parse(raw[k] as string); } catch { throw new ApiError(400, `${k} must be JSON. ${SETTINGS[k].description}`); } }
    if (isNumber(k)) {
      const v = raw[k];
      if (typeof v !== 'number' && !(typeof v === 'string' && v.trim())) throw new ApiError(400, notValid(k));
      raw[k] = Number(v);
    }
  }
  const { distance = 'braycurtis', permutations, ...options } = raw as Record<string, unknown> & { permutations?: number };
  if (permutations !== undefined && (!Number.isInteger(permutations) || permutations < 9 || permutations > 9999)) throw new ApiError(400, notValid('permutations'));
  const plain = (d: unknown) => (typeof d === 'string' ? d : '').toLowerCase().replace(/[^a-z]/g, ''); // "Bray–Curtis" is braycurtis here
  const dist = DISTANCES.find((d) => plain(d) === plain(distance));
  if (!dist) throw new ApiError(400, notValid('distance'));
  try { checkSettings(options); } catch (e) { throw inApiWords(e); }
  const full = loadDataset(input);
  const st: Settings = { ...defaultSettings(full), ...options };
  // the formula names the groups to compare, unless groupField does
  const main = st.design?.enabled && designSpec(full, st, st.design).main;
  if (main && main.type === 'categorical' && raw.groupField === undefined) st.groupField = main.name;
  try {
    checkFields(full, st);
    const features = new Set(full.features);
    if (st.removedFeatures?.some(f=>!features.has(f))) throw Error('Unknown feature in removedFeatures.');
    if (st.excluded?.some(s=>!full.samples.includes(s))) throw Error('Unknown sample in excluded.');
    if (st.minBreadth && !full.coverage?.breadth) throw Error('Minimum breadth requires measured coverage.');
    if (st.lengthNorm && !full.coverage?.lengths) throw Error('Length normalisation requires feature lengths.');
    if (st.marker?.copyNumber && !full.copyNumbers) throw Error('Copy number adjustment requires an annotated dataset.');
    if (st.marker?.minConfidence && !full.taxConfidence) throw Error('Taxonomic confidence scores are unavailable.');
    if (st.minCount && full.isRelative) throw Error('Minimum read count requires original counts.');
  } catch (e) { throw inApiWords(e, full.metaFields); }
  const ds = subsetDataset(full, st);
  if (!ds.samples.length) throw new ApiError(422, 'No samples left after applying filters / excluded.');
  const levels = st.groupField ? levelsOf(ds, st.groupField) : []; // in the order of the pages, so that both choose the same comparison
  for (const k of ['groupA', 'groupB'] as const) if (raw[k] && !levels.includes(st[k])) throw new ApiError(400, !st.groupField ? `${k} needs metadata with a field that sorts the samples into groups.`
    : full.samples.some((s) => full.metadata[s]?.[st.groupField] === st[k]) && !isMissing(st[k]) ? `The filters leave no sample with ${st.groupField} "${st[k]}".`
      : `${k} "${st[k]}" is not a value of ${st.groupField}. Values: ${some(levels)}.`);
  if (main && main.type === 'categorical' && main.name !== st.groupField && [raw.groupA ?? levels[0], raw.groupB ?? levels[1]].some((g) => !ds.samples.some((s) => ds.metadata[s]?.[main.name] === g)))
    throw new ApiError(400, `The design compares groups of ${main.name}, but groupField is ${st.groupField}. Send "${main.name}" as groupField too, or leave groupField out.`);
  if (raw.groupA === undefined) st.groupA = referenceOf(levels.filter(x => x !== raw.groupB));
  if (raw.groupB === undefined) st.groupB = levels.find(x => x !== st.groupA) ?? '';
  try { checkSettings(st, ds); } catch (e) { throw inApiWords(e); }

  const proc = processDataset(ds, st);
  if (!proc.samples.length) throw new ApiError(422, 'No samples left. Check depth, feature filters and any required microbial loads.');
  const groups = st.groupField ? groupsOf(ds, proc.samples, st.groupField) : new Map([['All', proc.samples.map((_, j) => j)]]);
  return { full, ds, st, proc, groups, idxA: st.groupA ? groups.get(st.groupA) ?? [] : [], idxB: st.groupB ? groups.get(st.groupB) ?? [] : [], extra: { distance: dist, permutations } };
}

const r6 = (x: number) => (Number.isFinite(x) ? Number(x.toPrecision(6)) : null);

export function summary(c: Context) {
  const { ds, proc, st, groups } = c;
  const imported = (c.full ?? ds).samples;
  const kept = new Set(proc.samples);
  return {
    dataset: ds.name, source: ds.source, isRelative: ds.isRelative, measure: measureOf(ds), notes: ds.notes,
    samples: { imported: imported.length, kept: proc.samples.length, dropped: imported.filter(s=>!kept.has(s)) },
    features: ds.features.length,
    taxa: { rank: proc.rank, kept: proc.taxa.length, filteredOut: proc.dropped.taxa },
    depth: ds.isRelative ? null : { min: minOf(proc.depth), mean: r6(mean(proc.depth)), max: maxOf(proc.depth) },
    taxonomyCoverage: Object.fromEntries(RANKS.map((r, i) => [r, r6(ds.features.filter((f) => ds.taxonomy[f]?.[i]).length / ds.features.length)])),
    metadataFields: ds.metaFields, groupingFields: categoricalFields(ds),
    groups: Object.fromEntries([...groups.entries()].map(([k, v]) => [k, v.length])),
    settings: { ...st, distance: c.extra.distance, permutations: permutationsFor(c.extra, 'groups', proc.samples.length) },
  };
}

export function composition(c: Context, all = false) {
  const { proc, st, groups } = c;
  const order = proc.rel.map((r, i) => [mean(r), i] as [number, number]).sort((a, b) => b[0] - a[0]);
  const keep = (all ? order : order.slice(0, st.topN)).map(([, i]) => i);
  return {
    rank: proc.rank, samples: proc.samples, scale: st.normalisation,
    taxa: keep.map((i) => ({
      taxon: proc.taxa[i], lineage: proc.lineage[i], meanRelAbundance: r6(mean(proc.rel[i])),
      groupMeans: Object.fromEntries([...groups.entries()].map(([g, idx]) => [g, r6(mean(idx.map((j) => proc.rel[i][j])))])),
      relAbundance: proc.rel[i].map(r6), values: proc.norm[i].map(r6),
    })),
    other: all ? undefined : proc.samples.map((_, j) => { const rest = 1 - keep.reduce((s, i) => s + proc.rel[i][j], 0); return rest > 1e-12 ? r6(rest) : 0; }), // no remainder of rounding
  };
}

/** Samples without a value for the grouping field are described like the others but take no part in the group tests. */
function groupTest(c: Context) {
  const levels = [...c.groups].filter(([level]) => !isMissing(level));
  const labels: (string | undefined)[] = c.proc.samples.map(() => undefined);
  for (const [level, idx] of levels) for (const j of idx) labels[j] = level;
  const kept = labels.flatMap((l, j) => (l === undefined ? [] : [j]));
  return {
    levels, kept, keptLabels: kept.map((j) => labels[j]!),
    possible: levels.length > 1 && levels.length < kept.length,
    samplesWithoutGroup: c.proc.samples.filter((_, j) => labels[j] === undefined),
  };
}

export function alpha(c: Context) {
  const { proc, groups, idxA, idxB, st } = c;
  const test = groupTest(c);
  const a = alphaDiversity(proc);
  const metrics = ALPHA_METRICS.filter((m) => !(m === 'Chao1' && proc.isRelative));
  const levels = [...groups.keys()];
  return {
    rank: proc.rank, samplesWithoutGroup: test.samplesWithoutGroup,
    samples: proc.samples.map((s, j) => ({ sample: s, group: levels.find((l) => groups.get(l)!.includes(j)), ...Object.fromEntries(metrics.map((m) => [m, r6(a[m][j])])) })),
    tests: Object.fromEntries(metrics.map((m) => {
      const gs = test.levels.map(([, idx]) => idx.map((j) => a[m][j]));
      return [m, {
        kruskalWallis: test.possible ? { H: r6(kruskalWallis(gs).stat), p: r6(kruskalWallis(gs).p) } : null,
        wilcoxon: idxA.length && idxB.length ? { comparison: `${st.groupB} vs ${st.groupA}`, p: r6(mannWhitney(idxA.map((j) => a[m][j]), idxB.map((j) => a[m][j])).p) } : null,
      }];
    })),
  };
}

const part = (D: number[][], rows: number[]) => rows.map((i) => rows.map((j) => D[i][j]));

export function beta(c: Context) {
  const { proc, groups, extra, st } = c;
  if (proc.samples.length < 2) throw new ApiError(422, 'Distances need at least two samples.');
  const D = distanceMatrix(proc, extra.distance), permutations = permutationsFor(extra, 'groups', proc.samples.length);
  const pc = pcoa(D, 3);
  const labels = proc.samples.map((_, j) => [...groups.entries()].find(([, v]) => v.includes(j))?.[0] ?? '');
  const { levels, possible, kept, keptLabels, samplesWithoutGroup } = groupTest(c);
  const own = part(D, kept);
  const pm = possible ? permanova(own, keptLabels, permutations) : null;
  // the groups in the order of the web app: reference, compared, then the others
  const order = sortLevels(levels.map(([l]) => l)).sort((a, b) => Number(b === st.groupA) - Number(a === st.groupA) || Number(b === st.groupB) - Number(a === st.groupB));
  const spread = kept.length ? permdisp(own, keptLabels, possible ? permutations : 0, PERMANOVA_SEED, { groups: order }) : null;
  return {
    distance: extra.distance, rank: proc.rank, samplesWithoutGroup,
    pcoa: { explained: pc.explained.map(r6), coordinates: proc.samples.map((s, j) => ({ sample: s, group: labels[j], PCo1: r6(pc.coords[j][0]), PCo2: r6(pc.coords[j][1]), PCo3: r6(pc.coords[j][2]) })) },
    permanova: pm && { field: st.groupField, pseudoF: r6(pm.F), R2: r6(pm.R2), p: r6(pm.p), permutations },
    dispersion: Object.fromEntries(order.map((l, k) => [l, r6(spread!.groupMean[k])])),
    permdisp: possible && spread && Number.isFinite(spread.pPerm) ? {
      field: st.groupField, F: r6(spread.F), df: [spread.df1, spread.df2], p: r6(spread.pPerm), pParametric: r6(spread.pParam), permutations,
      groups: order.map((l, k) => ({ group: l, samples: spread.n[k], meanDistance: r6(spread.groupMean[k]), medianDistance: r6(spread.groupMedian[k]) })),
      pairs: spread.pairwise.map((x) => ({ a: x.a, b: x.b, t: r6(x.t), p: r6(x.pPerm) })),
    } : null,
  };
}

const MAX_GROUPS = 12; // as in the web app, whose menus offer fields with 2 to 12 values
/** Several groups at once, as the page "Multiple groups": one test per taxon and PERMANOVA, each also for every pair of groups. */
export function groupsTest(c: Context) {
  const { proc, st, extra } = c, { levels: all, samplesWithoutGroup } = groupTest(c);
  const levels = all.filter(([, idx]) => idx.length >= 2);
  if (!st.groupField || levels.length < 2) throw new ApiError(422, 'This needs a groupField with at least two groups of two or more samples.');
  if (all.length > MAX_GROUPS) throw new ApiError(422, `${st.groupField} has ${all.length} values. At most ${MAX_GROUPS} groups can be compared.`);
  const permutations = permutationsFor(extra, 'groups', proc.samples.length), r = multiGroup(proc.clr, proc.rel, Object.fromEntries(levels));
  const group = new Map(levels.flatMap(([l, idx]) => idx.map((j) => [j, l] as const))), kept = [...group.keys()].sort((a, b) => a - b);
  const pm = pairwisePermanova(part(distanceMatrix(proc, extra.distance), kept), kept.map((j) => group.get(j)!), permutations);
  return {
    field: st.groupField, rank: proc.rank, fdr: st.alpha,
    groups: levels.map(([l, idx]) => ({ group: l, samples: idx.length })),
    groupsTooSmall: all.filter(([, idx]) => idx.length < 2).map(([l]) => l), samplesWithoutGroup,
    significant: r.qGlobal.filter((q) => q < st.alpha).length,
    results: proc.taxa.map((taxon, i) => ({
      taxon, lineage: proc.lineage[i], p: r6(r.pGlobal[i]), q: r6(r.qGlobal[i]), means: Object.fromEntries(r.levels.map((l, k) => [l, r6(r.means[i][k])])),
      pairs: r.pairs.map((x) => ({ a: x.a, b: x.b, log2FC: r6(x.fc[i]), p: r6(x.p[i]), q: r6(x.q[i]) })),
    })).sort((a, b) => (a.p ?? 1) - (b.p ?? 1)),
    permanova: {
      distance: extra.distance, permutations, pseudoF: r6(pm.global.F), R2: r6(pm.global.R2), p: r6(pm.global.p),
      pairs: pm.pairs.map((x) => ({ a: x.a, b: x.b, pseudoF: r6(x.F), R2: r6(x.R2), p: r6(x.p), q: r6(x.q) })),
    },
  };
}

/** How much of the variation between samples each metadata field explains on its own, as "Variance explained by metadata". */
export function associations(c: Context) {
  const { proc, ds, extra } = c, n = proc.samples.length, permutations = permutationsFor(extra, 'fields', n);
  if (!ds.metaFields.length) throw new ApiError(422, 'This needs sample metadata.');
  const D = distanceMatrix(proc, extra.distance), notTested: { field: string; reason: string }[] = [];
  const results = ds.metaFields.flatMap((field) => {
    const skip = (reason: string) => { notTested.push({ field, reason }); return []; };
    const values = proc.samples.map((s) => ds.metadata[s]?.[field] ?? ''), term = termOf(field, values), { type } = term, different = new Set(values.filter((v) => !isMissing(v))).size;
    if (type === 'categorical' && different < 2) return skip('The samples do not differ in it.');
    if (type === 'categorical' && different >= n * 0.8) return skip('Almost every sample has its own value.');
    try {
      const d = buildDesign(proc.samples, ds.metadata, { main: term, covariates: [], standardise: true });
      if (d.samples.length < 6) return skip('Fewer than 6 samples have a value.');
      const [row] = permanovaDesign(D, d, permutations).rows;
      return Number.isFinite(row.r2) ? [{ field, type, samples: d.samples.length, df: row.df, R2: r6(row.r2), pseudoF: r6(row.F), p: r6(row.p) }] : skip('All samples have the same profile.');
    } catch { return skip('It has too few different values.'); }
  }).sort((a, b) => b.R2! - a.R2!);
  return { distance: extra.distance, rank: proc.rank, samples: n, permutations, results, notTested };
}

/** The points of the page "Check data", with the same wording. */
export function checks(c: Context) {
  const { ds, proc, st, idxA, idxB } = c, all = dataChecks({ ...c, dsAll: c.full ?? ds }), model = resolveDesign(ds, proc, st);
  const comparable = model ? model.ok : !!st.groupField && idxA.length >= 2 && idxB.length >= 2;
  const input = inputChecks(all), design = studyDesign({ proc, ds, st, idxA, idxB, design: model?.ok ? model : null }, all, comparable);
  const open = openPoints({ input, design });
  return {
    level: worst([...input, ...design.checks]), openPoints: open.length,
    checks: [...input.map((x) => ({ about: 'input', ...x })), ...design.checks.map((x) => ({ about: 'design', ...x }))].map(({ about, id, kind, level, title, detail }) => ({ about, id, kind, level, title, detail })),
    samplesLeftOut: leftOut(ds, proc, st),
  };
}

function needTwoGroups(c: Context) {
  try { assertContrast(c.idxA,c.idxB,c.proc.samples.length); } catch {
    const sizes = groupTest(c).levels.map(([l, idx]) => `${l} (${idx.length})`);
    throw new ApiError(422, `This compares two groups with at least two samples each. ${c.st.groupField && sizes.length ? `Groups of ${c.st.groupField}: ${some(sizes)}. Choose groupA and groupB among them.` : 'Send metadata, and name the field in groupField.'}`);
  }
}

// The Monte-Carlo step keeps 128 numbers of 8 bytes per sample and taxon in typed arrays. The memory limit of a worker does
// not count those, so a table that needs more is refused before it starts.
const MONTE_CARLO_BYTES = (Number(process.env.MADAME_API_MEMORY_MB) || 512) * 1048576;

export function differential(c: Context) {
  const { proc, st, ds } = c;
  const model = resolveDesign(ds,proc,st);
  if (model && !model.ok) throw new ApiError(422,model.error);
  if (!model) needTwoGroups(c);
  if (proc.taxa.length<2) throw new ApiError(422,'Differential analysis requires at least two retained taxa.');
  const n = model ? model.d.samples.length : c.idxA.length + c.idxB.length;
  if (!proc.isRelative && 1024 * n * (proc.taxa.length + 32) > MONTE_CARLO_BYTES) throw new ApiError(413, 'The differential analysis needs more memory than the server allows. Filter rare taxa or use a smaller table, or load the file in the web app, which runs on your own computer.');
  const METHODS = model ? designMethods(proc.isRelative,model.d.terms.some(t=>t.type==='block')) : twoGroupMethods(proc.isRelative);
  const { warnings, disjointFields, unevenFields, depth, confounding } = diagnostics({ ...c, design: model });
  const rows = (() => {
    try { return model ? runDesignDA(proc,model.d,model.col,st.alpha) : runDA(proc,c.idxA,c.idxB,st.alpha); }
    catch (e) { throw new ApiError(422,(e as Error).message); }
  })().sort((a,b)=>a.rra-b.rra);
  const field = model?.main ?? st.groupField;
  const size = (label:string) => model ? model.d.samples.filter(j=>ds.metadata[proc.samples[j]][field]===label).length : c.groups.get(label)?.length ?? 0;
  return {
    design: model ? { formula:model.d.formula, coefficient:model.label, samples:model.d.samples.length, dropped:model.d.dropped } : undefined,
    comparison: model?.numeric ? {field, coefficient:model.label} :
      {field, reference:st.groupA, compared:st.groupB, nReference:size(st.groupA), nCompared:size(st.groupB)},
    rank: proc.rank, fdr: st.alpha,
    designChecks: { warnings, disjointFields, unevenFields: unevenFields.map(({ field, strength, p }) => ({ field, strength: r6(strength), p: r6(p) })), confounding,
      depth: depth && { groups: depth.groups.map((g) => ({ ...g, median: r6(g.median), mean: r6(g.mean) })), ratioOfMeans: r6(depth.ratio), p: depth.p === null ? null : r6(depth.p), test: 'Welch t-test on log10 reads', impact: depth.impact } },
    methods: METHODS.map((m) => ({ id: m.id, name: m.name, description: m.desc, significant: rows.filter((r) => r.methods[m.id].q < st.alpha).length })),
    consensus: { enabled: METHODS.length>1, rule: METHODS.length===1 ? 'One fitted method. Consensus is disabled; the call is the direction of this method at the FDR threshold.' : `at least ${requiredVotes(METHODS.length)} of ${METHODS.length} methods at FDR < ${st.alpha} in one direction, more than in the other, with the median effect in the same direction (exploratory)`, up: rows.filter((r) => hitDirection(r, METHODS, st.alpha) === 'up').map((r) => r.taxon), down: rows.filter((r) => hitDirection(r, METHODS, st.alpha) === 'down').map((r) => r.taxon) },
    results: rows.map((r) => ({
      taxon: r.taxon, lineage: r.lineage, meanReference: r6(r.meanA), meanCompared: r6(r.meanB), prevalence: r6(r.prevalence),
      methods: Object.fromEntries(METHODS.map((m) => [m.id, { log2FC: r6(r.methods[m.id].effect), p: r6(r.methods[m.id].p), q: r6(r.methods[m.id].q) }])),
      consensusLog2FC: r6(r.consensusEffect), nMethodsSignificant: r.nSig, votes: r.votes, rraRho: r6(r.rra), rraQ: r6(r.rraQ), call: hitDirection(r, METHODS, st.alpha),
    })),
  };
}

export function heatTree(c: Context) {
  needTwoGroups(c);
  return {
    comparison: { reference: c.st.groupA, compared: c.st.groupB }, test: 'Wilcoxon rank-sum per node, BH FDR; effect = log2 ratio of group medians',
    nodes: treeStats(c.proc, c.idxA, c.idxB).map((n) => ({ id: n.id.split('|').join(';'), name: n.name, rankDepth: n.depth, rank: RANKS[n.depth], parent: n.parent?.split('|').join(';') ?? null, meanRelAbundance: r6(n.meanAll), log2MedianRatio: r6(n.log2fc), q: r6(n.q) })),
  };
}

export function report(c: Context) {
  if (c.st.design?.enabled) return {summary:summary(c), differential:differential(c),
    note:'Unadjusted alpha and beta tests omitted for design models.'};
  const out: Record<string, unknown> = { summary: summary(c), alpha: alpha(c) };
  if (c.proc.samples.length < 2) return { ...out, note: 'Distances and tests need at least two samples.' };
  out.beta = beta(c);
  if (c.idxA.length >= 2 && c.idxB.length >= 2 && c.proc.taxa.length>1) {
    try { out.differential = differential(c); }
    catch (e) { if (e instanceof ApiError && e.status === 413) out.note = e.message; else throw e; } // the other parts fit
  }
  return out;
}

let example: ReturnType<typeof makeExample> | undefined;
export const exampleFiles = () => (example ??= makeExample());

/** Flat TSV for endpoints that have a natural table form. */
export function toTsvTable(endpoint: string, data: any): string | null {
  const row = (xs: unknown[]) => xs.map((x) => (x === null || x === undefined ? '' : Array.isArray(x) ? x.join(';') : String(x))).map(tsvText).join('\t');
  if (endpoint === 'differential') {
    const ids: string[] = data.methods.map((m: {id:string}) => m.id);
    return [row(['taxon', 'lineage', 'mean_reference', 'mean_compared', 'prevalence', ...ids.flatMap((i) => [i === 'prev' ? 'prev_log2OR' : `${i}_log2FC`, `${i}_p`, `${i}_q`]), 'consensus_log2FC', 'n_methods_significant', 'RRA_rho', 'RRA_q', 'call']),
      ...data.results.map((r: any) => row([r.taxon, r.lineage, r.meanReference, r.meanCompared, r.prevalence, ...ids.flatMap((i) => [r.methods[i].log2FC, r.methods[i].p, r.methods[i].q]), r.consensusLog2FC, r.nMethodsSignificant, r.rraRho, r.rraQ, r.call]))].join('\n');
  }
  if (endpoint === 'alpha') { const keys = Object.keys(data.samples[0] || {}); return [row(keys), ...data.samples.map((s: any) => row(keys.map((k) => s[k])))].join('\n'); }
  if (endpoint === 'beta') return [row(['sample', 'group', 'PCo1', 'PCo2', 'PCo3']), ...data.pcoa.coordinates.map((s: any) => row([s.sample, s.group, s.PCo1, s.PCo2, s.PCo3]))].join('\n');
  if (endpoint === 'composition') return [row(['taxon', ...data.samples]), ...data.taxa.map((t: any) => row([t.taxon, ...t.values]))].join('\n');
  if (endpoint === 'heat-tree') return [row(['node', 'rank', 'mean_rel_abundance', 'log2_median_ratio', 'q']), ...data.nodes.map((n: any) => row([n.id, n.rank, n.meanRelAbundance, n.log2MedianRatio, n.q]))].join('\n');
  if (endpoint === 'groups') {
    const levels = data.groups.map((g: { group: string }) => g.group), pairs: { a: string; b: string }[] = data.results[0]?.pairs ?? [], name = (p: { a: string; b: string }) => `${p.b}_vs_${p.a}`;
    return [row(['taxon', 'p_global', 'q_global', ...levels.map((l: string) => `mean_${l}`), ...pairs.flatMap((p) => [`log2FC_${name(p)}`, `p_${name(p)}`, `q_${name(p)}`])]),
      ...data.results.map((r: any) => row([r.taxon, r.p, r.q, ...levels.map((l: string) => r.means[l]), ...r.pairs.flatMap((p: any) => [p.log2FC, p.p, p.q])]))].join('\n');
  }
  if (endpoint === 'associations') return [row(['field', 'type', 'samples', 'df', 'R2', 'pseudo_F', 'p', 'permutations', 'distance']), ...data.results.map((r: any) => row([r.field, r.type, r.samples, r.df, r.R2, r.pseudoF, r.p, data.permutations, data.distance]))].join('\n');
  if (endpoint === 'checks') return [row(['about', 'id', 'level', 'title', 'detail']), ...data.checks.map((x: any) => row([x.about, x.id, x.level, x.title, x.detail]))].join('\n');
  return null;
}
