import { resolveDesign } from '../src/lib/core/design';
import { runDesignDA, designMethods } from '../src/lib/methods/designDA';
import { diagnostics } from '../src/lib/core/diagnostics';
import { checkSettings, checkFields, assertContrast } from '../src/lib/core/settings';
// REST analysis layer: turns a request (files + settings) into JSON results.
// It reuses exactly the same code as the web app (src/lib), so API and UI give identical numbers.
import { exampleDataset, makeExample } from '../src/data/example';
import { defaultSettings } from '../src/lib/core/defaults';
import { categoricalFields, groupsOf, processDataset } from '../src/lib/core/process';
import { parseAnyAbundance, parseMetadata, parseTaxonomyFile } from '../src/lib/core/parse';
import { ALPHA_METRICS, DISTANCES, alphaDiversity, dispersion, distanceMatrix, pcoa, permanova, type Distance, type BasicDistance } from '../src/lib/stats/diversity';
import { hitDirection, twoGroupMethods, requiredVotes, runDA, treeStats } from '../src/lib/methods/da';
import { kruskalWallis, mannWhitney, mean } from '../src/lib/stats/stats';
import { MEASURES, RANKS, measured, measureOf, type Dataset, type Measure, type Processed, type Settings } from '../src/lib/core/types';
import { subsetDataset } from '../src/lib/core/subset';
import { isMissing } from '../src/lib/core/missing';
import { TableTooLargeError } from '../src/lib/core/large';
import { sheetText } from '../src/lib/io/export';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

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
  imported?: string[];
  ds: Dataset;
  st: Settings;
  proc: Processed;
  groups: Map<string, number[]>;
  idxA: number[];
  idxB: number[];
  extra: { distance: Distance; permutations: number };
}

const NUM_KEYS = ['minCount','minCountPrev','varDrop','minBreadth','minPrevalence', 'minRelAbundance', 'minDepth', 'alpha', 'topN', 'permutations'] as const;

// lower than in the browser: the server shares its memory between visitors
const MAX_CELLS = Number(process.env.MADAME_API_MAX_CELLS) || 5_000_000;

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
    ds.notes.push(`Taxonomy file matched ${hit} of ${ds.features.length} features.`);
  }
  if (metadata) {
    const md = readable('metadata', () => parseMetadata(metadata));
    ds.notes.push(...md.notes);
    ds.metadata = Object.assign(Object.create(null), ds.metadata, md.metadata);
    ds.metaFields = [...new Set([...ds.metaFields, ...md.fields])];
    const miss = ds.samples.filter((s) => !md.metadata[s]);
    if (miss.length) ds.notes.push(`${miss.length} sample(s) have no metadata row.`);
  }
  return ds;
}

export function buildContext(input: AnalysisInput): Context {
  if(input.settings!==undefined && (!input.settings || typeof input.settings!=='object' || Array.isArray(input.settings))) throw new ApiError(400,'Settings must be an object.');
  const raw = { ...(input.settings || {}) } as Record<string, unknown>;
  for (const k of ['filters','excluded','removedFeatures','design','marker','absolute','viralFilter','lengthNorm']) if (typeof raw[k] === 'string') { try { raw[k] = JSON.parse(raw[k] as string); } catch { throw new ApiError(400, `${k} must be JSON`); } }
  try {
    for (const k of NUM_KEYS) {
      if (raw[k]===undefined) continue;
      const v=raw[k];
      if (typeof v!=='number' && !(typeof v==='string' && v.trim())) throw Error('Invalid '+k+'.');
      raw[k]=Number(v);
    }
    const perms=raw.permutations as number|undefined;
    if(perms!==undefined && (!Number.isInteger(perms)||perms<9||perms>9999)) throw Error('Permutations must be an integer from 9 to 9999.');
    if(raw.distance!==undefined && typeof raw.distance!=='string') throw Error('Distance must be a name.');
    const { distance, permutations, ...settings } = raw;
    checkSettings(settings);
  } catch(e) { throw new ApiError(400,(e as Error).message); }
  const full = loadDataset(input);
  const { distance: _distance, permutations: _permutations, ...options } = raw;
  const st: Settings = { ...defaultSettings(full), ...options };
  try {
    checkFields(full, st);
    const features = new Set(full.features);
    if (st.removedFeatures?.some(f=>!features.has(f))) throw Error('Unknown feature in removedFeatures.');
    if (st.excluded?.some(s=>!full.samples.includes(s))) throw Error('Unknown sample in excluded.');
    if (st.tree === 'phylogeny') throw Error('A phylogenetic tree requires the browser workspace.');
    if (st.magQuality || st.viralFilter) throw Error('MAG quality and viral filtering require annotated data in the browser workspace.');
    if (st.minBreadth && !full.coverage?.breadth) throw Error('Minimum breadth requires measured coverage.');
    if (st.lengthNorm && !full.coverage?.lengths) throw Error('Length normalization requires feature lengths.');
    if (st.marker?.copyNumber && !full.copyNumbers) throw Error('Copy number adjustment requires an annotated dataset.');
    if (st.marker?.minConfidence && !full.taxConfidence) throw Error('Taxonomic confidence scores are unavailable.');
    if (st.minCount && full.isRelative) throw Error('Minimum read count requires original counts.');
  } catch (e) { throw new ApiError(400, (e as Error).message); }
  const ds = subsetDataset(full, st);
  if (!ds.samples.length) throw new ApiError(422, 'No samples left after applying filters / excluded.');
  if (raw.groupField && (raw.groupA === undefined || raw.groupB === undefined)) {
    const levels = [...new Set(ds.samples.map(s => ds.metadata[s]?.[st.groupField] ?? ''))].filter(x => !isMissing(x)).sort();
    if (raw.groupA === undefined) st.groupA = levels.find(x => x !== raw.groupB) ?? '';
    if (raw.groupB === undefined) st.groupB = levels.find(x => x !== st.groupA) ?? '';
  }
  try { checkSettings(st, ds); } catch(e) { throw new ApiError(400,(e as Error).message); }
  if (!RANKS.includes(st.rank)) throw new ApiError(400, `rank must be one of ${RANKS.join(', ')}`);
  if (st.groupField && !ds.metaFields.includes(st.groupField)) throw new ApiError(400, `groupField "${st.groupField}" is not in the metadata (fields: ${ds.metaFields.join(', ') || 'none'})`);
  const distance = (raw.distance as string) || 'Bray–Curtis';
  const dist = DISTANCES.find((d) => d.toLowerCase().replace(/[^a-z]/g, '') === distance.toLowerCase().replace(/[^a-z]/g, ''));
  if (!dist) throw new ApiError(400, `distance must be one of ${DISTANCES.join(', ')} (or braycurtis, jaccard, aitchison)`);
  const permutations = Math.max(9, Math.min(9999, Number(raw.permutations) || 999));

  const proc = processDataset(ds, st);
  if (!proc.samples.length) throw new ApiError(422, 'No samples left. Check depth, feature filters and any required microbial loads.');
  const groups = st.groupField ? groupsOf(ds, proc.samples, st.groupField) : new Map([['All', proc.samples.map((_, j) => j)]]);
  return { imported: full.samples, ds, st, proc, groups, idxA: st.groupA ? groups.get(st.groupA) ?? [] : [], idxB: st.groupB ? groups.get(st.groupB) ?? [] : [], extra: { distance: dist, permutations } };
}

const r6 = (x: number) => (Number.isFinite(x) ? Number(x.toPrecision(6)) : null);

export function summary(c: Context) {
  const { ds, proc, st, groups } = c;
  const imported = c.imported ?? ds.samples;
  const kept = new Set(proc.samples);
  return {
    dataset: ds.name, source: ds.source, isRelative: ds.isRelative, measure: measureOf(ds), notes: ds.notes,
    samples: { imported: imported.length, kept: proc.samples.length, dropped: imported.filter(s=>!kept.has(s)) },
    features: ds.features.length,
    taxa: { rank: proc.rank, kept: proc.taxa.length, filteredOut: proc.dropped.taxa },
    depth: ds.isRelative ? null : { min: Math.min(...proc.depth), mean: r6(mean(proc.depth)), max: Math.max(...proc.depth) },
    taxonomyCoverage: Object.fromEntries(RANKS.map((r, i) => [r, r6(ds.features.filter((f) => ds.taxonomy[f]?.[i]).length / ds.features.length)])),
    metadataFields: ds.metaFields, groupingFields: categoricalFields(ds),
    groups: Object.fromEntries([...groups.entries()].map(([k, v]) => [k, v.length])),
    settings: { ...st, distance: c.extra.distance, permutations: c.extra.permutations },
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
    other: all ? undefined : proc.samples.map((_, j) => r6(1 - keep.reduce((s, i) => s + proc.rel[i][j], 0))),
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

export function beta(c: Context) {
  const { proc, groups, extra } = c;
  if (!(DISTANCES as string[]).includes(extra.distance)) throw new ApiError(400, `distance must be one of ${DISTANCES.join(', ')} (UniFrac needs a tree and is available in the web app).`);
  const D = distanceMatrix(proc, extra.distance as BasicDistance);
  const pc = pcoa(D, 3);
  const labels = proc.samples.map((_, j) => [...groups.entries()].find(([, v]) => v.includes(j))?.[0] ?? '');
  const { possible, kept, keptLabels, samplesWithoutGroup } = groupTest(c);
  const pm = possible ? permanova(kept.map((i) => kept.map((j) => D[i][j])), keptLabels, extra.permutations) : null;
  return {
    distance: extra.distance, rank: proc.rank, samplesWithoutGroup,
    pcoa: { explained: pc.explained.map(r6), coordinates: proc.samples.map((s, j) => ({ sample: s, group: labels[j], PCo1: r6(pc.coords[j][0]), PCo2: r6(pc.coords[j][1]), PCo3: r6(pc.coords[j][2]) })) },
    permanova: pm && { field: c.st.groupField, pseudoF: r6(pm.F), R2: r6(pm.R2), p: r6(pm.p), permutations: extra.permutations },
    dispersion: Object.fromEntries(Object.entries(dispersion(pc.coords, labels)).filter(([level]) => !isMissing(level)).map(([k, v]) => [k, r6(v)])),
  };
}

function needTwoGroups(c: Context) {
  try { assertContrast(c.idxA,c.idxB,c.proc.samples.length); } catch(e) { throw new ApiError(422,(e as Error).message); }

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
  const out: Record<string, unknown> = { summary: summary(c), alpha: alpha(c), beta: beta(c) };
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
  const row = (xs: unknown[]) => xs.map((x) => (x === null || x === undefined ? '' : Array.isArray(x) ? x.join(';') : String(x))).map((x) => sheetText(x)).join('\t');
  if (endpoint === 'differential') {
    const ids: string[] = data.methods.map((m: {id:string}) => m.id);
    return [row(['taxon', 'lineage', 'mean_reference', 'mean_compared', 'prevalence', ...ids.flatMap((i) => [i === 'prev' ? 'prev_log2OR' : `${i}_log2FC`, `${i}_p`, `${i}_q`]), 'consensus_log2FC', 'n_methods_significant', 'RRA_rho', 'RRA_q', 'call']),
      ...data.results.map((r: any) => row([r.taxon, r.lineage, r.meanReference, r.meanCompared, r.prevalence, ...ids.flatMap((i) => [r.methods[i].log2FC, r.methods[i].p, r.methods[i].q]), r.consensusLog2FC, r.nMethodsSignificant, r.rraRho, r.rraQ, r.call]))].join('\n');
  }
  if (endpoint === 'alpha') { const keys = Object.keys(data.samples[0] || {}); return [row(keys), ...data.samples.map((s: any) => row(keys.map((k) => s[k])))].join('\n'); }
  if (endpoint === 'beta') return [row(['sample', 'group', 'PCo1', 'PCo2', 'PCo3']), ...data.pcoa.coordinates.map((s: any) => row([s.sample, s.group, s.PCo1, s.PCo2, s.PCo3]))].join('\n');
  if (endpoint === 'composition') return [row(['taxon', ...data.samples]), ...data.taxa.map((t: any) => row([t.taxon, ...t.values]))].join('\n');
  if (endpoint === 'heat-tree') return [row(['node', 'rank', 'mean_rel_abundance', 'log2_median_ratio', 'q']), ...data.nodes.map((n: any) => row([n.id, n.rank, n.meanRelAbundance, n.log2MedianRatio, n.q]))].join('\n');
  return null;
}
