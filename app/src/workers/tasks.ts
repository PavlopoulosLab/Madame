// Heavy computations that run in Web Workers (see pool.ts). Each task takes plain, structured-clonable arguments and
// reports progress through lib/progress (reportProgress / subProgress), which the worker forwards to the page.
import type { Processed, Settings } from '../lib/core/types';
import { runDA } from '../lib/methods/da';
import { runDesignDA } from '../lib/methods/designDA';
import { cooccurrence, differentialAssociations, sparccMatrix, strongestEdges, type Assoc, type Net } from '../lib/methods/network';
import { sparcc, sparccPermutation } from '../lib/methods/sparcc';
import { permanova, type Distance } from '../lib/stats/diversity';
import type { DistSource } from '../lib/stats/assoc';
import { permanovaDesign } from '../lib/stats/permanova';
import { termOf } from '../lib/core/design';
import { buildDesign, type Design } from '../lib/stats/lm';
import { crossCorrelation, euclideanSamples, mantel, pcaScores, protest, scaleColumns, spls } from '../lib/methods/integration';
import { pcoa } from '../lib/stats/diversity';
import { breakaway } from '../lib/stats/richnessRatios';
import { moduleStarts, modules, nodf, nullTest } from '../lib/stats/bipartiteNet';
import { crossValidate, type MLOptions } from '../lib/methods/ml';
import type { Study } from '../lib/methods/meta';
import type { Design as MLDesign, ModelId } from '../lib/ml/types';
import type { PlanOptions } from '../lib/ml/plan';
import type { EvaluateOptions } from '../lib/ml/evaluate';
import { testStudies } from '../lib/methods/crossStudy';
import { isMissing } from '../lib/core/missing';
import { reportProgress, subProgress } from '../lib/progress';
import { adjustBatch } from '../lib/methods/batch';
import { dbrda, rpca } from '../lib/stats/ordination';
import { dmmSelect } from '../lib/methods/dmm';
import { feast } from '../lib/methods/sourceTracking';
import { matchSpacers } from '../lib/core/crispr';
import { permanovaPower } from '../lib/methods/power';
import { powerTaxa } from '../lib/methods/powerTaxa';
import { nmds } from '../lib/stats/nmds';
import { randomForest } from '../lib/methods/rf';
import { multiGroup, pairwisePermanova } from '../lib/methods/multigroup';
import { correlateAll } from '../lib/methods/patterns';
import { lefse } from '../lib/methods/lefse';
import { computeLayout, layout3D, type Layout, type LEdge, type LNode } from '../features/network/layouts';

type NetOpts = { method: Assoc; minAbs: number; alpha: number; minPrev: number; perm?: number[][] | null };

/** PERMANOVA over the samples that have a value; the ones without are not a group of their own */
function groupPermanova(D: number[][], labels: string[], perms: number) {
  const keep = labels.map((_, j) => j).filter((j) => !isMissing(labels[j]));
  const known = keep.map((j) => labels[j]), groups = new Set(known).size, n = keep.length;
  if (groups < 2 || groups >= n) return { F: NaN, R2: NaN, p: NaN, n };
  return { ...permanova(n === labels.length ? D : keep.map((i) => keep.map((j) => D[i][j])), known, perms), n };
}

/** Bray–Curtis on relative abundances (features × samples), for before/after batch checks */
function brayCurtis(counts: number[][]): number[][] {
  const n = counts[0]?.length ?? 0;
  const tot = Array.from({ length: n }, (_, j) => counts.reduce((s, r) => s + r[j], 0) || 1);
  const D = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    let num = 0, den = 0;
    for (const r of counts) { const x = r[a] / tot[a], y = r[b] / tot[b]; num += Math.abs(x - y); den += x + y; }
    D[a][b] = D[b][a] = den ? num / den : 0;
  }
  return D;
}

import { robustness, stability } from '../lib/methods/explorers';
import { evidence } from '../lib/methods/evidence';

type MatrixInput = {src: DistSource; kind: Distance};
async function matrix({src, kind}: MatrixInput) {
  return (await import('../lib/stats/assoc')).sampleDistances(src, [kind])[0];
}

export const TASKS = {
  matrix,
  sampleMap: async (a: MatrixInput) => pcoa(await matrix(a), 3),
  ordination: (a: {D: number[][]; k: number}) => pcoa(a.D, a.k),
  clusterSamples: async (a: {D: number[][]; samples: string[]; link: import('../lib/stats/cluster').Linkage}) =>
    (await import('../lib/stats/cluster')).hclust(a.D, a.samples, a.link),
  heatmapCluster: async (a: { rows: string[]; samples: string[]; indices: number[]; matrix: number[][]; log: boolean }) => {
    const { hclust, correlationDistance, euclidean } = await import('../lib/stats/cluster');
    const values = a.log ? a.matrix.map(row => row.map(v => Math.log10(v + 1e-5))) : a.matrix;
    return {
      rows: a.rows.length ? hclust(correlationDistance(a.indices.map(i => values[i])), a.rows) : null,
      samples: a.samples.length ? hclust(euclidean(a.samples.map((_, j) => values.map(row => row[j]))), a.samples) : null,
    };
  },
  preview: async (a: {ds: import('../lib/core/types').Dataset; st: Settings}) => {
    const p = (await import('../lib/core/process')).processDataset(a.ds, a.st);
    return {samples: p.samples.length, taxa: p.taxa.length};
  },
  robustness, stability, evidence,
  /** log-ratio balance signature, coda4microbiome coda_glmnet (lib/methods/balances); x: samples × taxa */
  balances: async (a: { x: number[][]; y: number[]; opts: import('../lib/methods/balances').BalanceOptions }) => (await import('../lib/methods/balances')).codaGlmnet(a.x, a.y, a.opts),
  /** Sloan neutral community model, optionally on counts rarefied to the smallest sample (lib/methods/neutral) */
  neutral: async (a: { X: number[][]; taxa: string[]; rarefy: boolean; seed: number }) => (await import('../lib/methods/neutral')).neutralRun(a.X, a.taxa, { rarefy: a.rarefy, seed: a.seed }),
  /** indicator species analysis, indicspecies::multipatt IndVal.g (lib/methods/indval) */
  indval: async (a: { X: number[][]; cluster: string[]; levels: string[]; combinations: boolean; maxOrder?: number; perms: number; seed: number }) => (await import('../lib/methods/indval')).indval(a.X, a.cluster, { levels: a.levels, combinations: a.combinations, maxOrder: a.maxOrder, perms: a.perms, seed: a.seed }),
  /** distances built here (incl. UniFrac), then ANOSIM per distance + MiRKAT kernels and min-p omnibus (lib/stats/assoc) */
  assocTests: async (a: import('../lib/stats/assoc').AssocArgs) => (await import('../lib/stats/assoc')).assocTests(a),
  /** PERMDISP: betadisper (centroid) + ANOVA F + permutation of residuals (lib/stats/permdisp) */
  permdisp: async (a: { D: number[][]; labels: string[]; groups: string[]; perms: number }) => (await import('../lib/stats/permdisp')).permdisp(a.D, a.labels, a.perms, 1, { groups: a.groups }),
  /** robust Aitchison PCA (gemelli rpca) of features × samples counts */
  rpca: (a: { counts: number[][]; k: number }) => rpca(a.counts, a.k),
  /** db-RDA with a permutation F test */
  dbrda: (a: { D: number[][]; X: number[][]; perms: number }) => dbrda(a.D, a.X, a.perms),
  /** Dirichlet-multinomial mixtures for K = 1 … maxK (samples × taxa counts) */
  dmm: (a: { X: number[][]; maxK: number; seed: number }) => dmmSelect(a.X, a.maxK, a.seed),
  /** FEAST source tracking: proportions per sink over the sources + unknown */
  feast: (a: { counts: number[][]; sources: number[]; sinks: number[]; seed: number }) => feast(a.counts, a.sources, a.sinks, { seed: a.seed }),
  /** MMUPHin-style batch correction, with PCoA and PERMANOVA R² of the batch before and after */
  batchCorrect: (a: { counts: number[][]; batch: string[]; covCols: number[][]; covLabel?: string[] }) => {
    const res = subProgress(0, 0.4, () => adjustBatch(a.counts, a.batch, a.covCols));
    const summary = (C: number[][], lo: number, hi: number) => subProgress(lo, hi, () => {
      const D = brayCurtis(C);
      return { pc: pcoa(D, 3), batch: subProgress(0, 0.5, () => groupPermanova(D, a.batch, 199)), cov: a.covLabel ? subProgress(0.5, 1, () => groupPermanova(D, a.covLabel!, 199)) : null };
    });
    return { ...res, before: summary(a.counts, 0.4, 0.7), after: summary(res.adjusted, 0.7, 1) };
  },
  pairwisePermanova: async (a: MatrixInput & { keep: number[]; labels: string[]; perms: number }) => {
    const D = await matrix(a);
    const known = a.keep.map((_, k) => k).filter(k => !isMissing(a.labels[k])), rows = known.map(k => a.keep[k]);
    return pairwisePermanova(rows.map(i => rows.map(j => D[i][j])), known.map(k => a.labels[k]), a.perms);
  },
  randomForest: (a: { X: number[][]; labels: string[]; trees: number; mtry?: number; minLeaf?: number; blocks?: string[] }) => randomForest(a.X, a.labels, { trees: a.trees, mtry: a.mtry, minLeaf: a.minLeaf, blocks:a.blocks }),
  /** LEfSe: Kruskal–Wallis on every clade, then bootstrapped LDA effect sizes */
  lefse: (a: { paths: string[][]; rel: number[][]; idxA: number[]; idxB: number[]; alpha: number }) => lefse(a.paths, a.rel, a.idxA, a.idxB, { alpha: a.alpha }),
  nmds: (a: { D: number[][]; k: number }) => nmds(a.D, a.k, { tries: a.D.length > 300 ? 3 : a.D.length > 100 ? 10 : 30, iters: a.D.length > 300 ? 100 : 200 }),
  powerPermanova: async (a: MatrixInput & { idxA: number[]; idxB: number[]; ns: number[]; reps: number; perms: number; alpha: number }) => permanovaPower(await matrix(a), a.idxA, a.idxB, a.ns, a.reps, a.perms, a.alpha),
  powerTaxa,
  multiGroup: (a: { clr: number[][]; rel: number[][]; groups: Record<string, number[]> }) => multiGroup(a.clr, a.rel, a.groups),
  correlateAll,
  crisprMatch: (a: { arrays: { id: string; host: string; spacers: string[] }[]; viruses: Record<string, string>; maxMm: number }) => matchSpacers(a.arrays, a.viruses, a.maxMm),
  /** network layouts: d3 or headless cytoscape.js */
  layout: (a: { nodes: LNode[]; edges: LEdge[]; layout: Layout; W: number; H: number }) => computeLayout(a.nodes, a.edges, a.layout, a.W, a.H),
  layout3d: (a: { nodes: LNode[]; edges: LEdge[] }) => layout3D(a.nodes, a.edges),
  /** differential abundance: the design formula when given, else two groups */
  differential: (a: { proc: Processed; alpha: number; idxA?: number[]; idxB?: number[]; design?: { d: Design; col: number } }) =>
    a.design ? runDesignDA(a.proc, a.design.d, a.design.col, a.alpha) : runDA(a.proc, a.idxA!, a.idxB!, a.alpha),

  /** SparCC for each set of samples (taxa × samples counts). Kept by the page: moving a threshold only rebuilds the edges */
  sparccMatrices: (a: { counts: number[][][] }) =>
    a.counts.map((c, k) => subProgress(k / a.counts.length, (k + 1) / a.counts.length, () => sparccMatrix(c))),
  /** one network per set of samples; with two sets (compare mode) also how their associations differ */
  networks: (a: { proc: Processed; sets: number[][]; opts: NetOpts; sc?: (number[][] | null)[] | null; draw: number }) => {
    const nets = a.sets.map((s, k) => subProgress(k / a.sets.length, (k + 1) / a.sets.length, () => cooccurrence(a.proc, s, { ...a.opts, sc: a.sc?.[k] })));
    return {
      // the list of tested pairs (millions for large tables) stays here
      nets: nets.map((n): Net => ({ ...n, pairs: [] })),
      // edges to draw when there are more than `draw`; the clone keeps them the same objects as in nets
      drawn: strongestEdges(nets, a.draw),
      diff: nets.length === 2 ? differentialAssociations(nets[0], nets[1], a.opts.minAbs) : null,
    };
  },
  /** SparCC permutation p-values for the given counts (taxa × samples) */
  sparccPermutation: async (a: { counts: number[][]; perms: number }) => {
    const obs = subProgress(0, 0.1, () => sparcc(a.counts, { iter: 20 }));
    return subProgress(0.1, 1, () => sparccPermutation(a.counts, obs, { perms: a.perms }));
  },

  permanova: (a: { D: number[][]; labels: string[]; perms: number }) => groupPermanova(a.D, a.labels, a.perms),
  permanovaDesign: (a: { D: number[][]; design: Design; perms: number; blocks?: string[] }) => permanovaDesign(a.D, a.design, a.perms, a.blocks),
  /** single-variable PERMANOVA R² for every metadata field (Falony et al. 2016) */
  varianceExplained: (a: { D: number[][]; samples: string[]; metadata: Record<string, Record<string, string>>; fields: string[]; perms: number }) => {
    const out: { field: string; type: string; n: number; r2: number; p: number; df: number }[] = [];
    a.fields.forEach((f, k) => {
      reportProgress(k / a.fields.length);
      const vals = a.samples.map((s) => a.metadata[s]?.[f] ?? '');
      const term = termOf(f, vals), { type } = term;
      const lv = new Set(vals.filter((v) => !isMissing(v))).size;
      if (type === 'categorical' && (lv < 2 || lv >= a.samples.length * 0.8)) return;
      try {
        const d = buildDesign(a.samples, a.metadata, { main: term, covariates: [], standardise: true });
        if (d.samples.length < 6) return;
        const r = subProgress(k / a.fields.length, (k + 1) / a.fields.length, () => permanovaDesign(a.D, d, a.perms));
        out.push({ field: f, type, n: d.samples.length, r2: r.rows[0].r2, p: r.rows[0].p, df: r.rows[0].df });
      } catch { /* singular: skip */ }
    });
    return out.sort((x, y) => y.r2 - x.r2);
  },
  /** meta-analysis view: PCoA plus study and condition PERMANOVA */
  metaPermanova: (a: { D: number[][]; study: string[]; condition: string[]; perms: number }) => ({
    pc: pcoa(a.D, 3),
    study: subProgress(0, 0.5, () => permanova(a.D, a.study, a.perms)),
    cond: subProgress(0.5, 1, () => permanova(a.D, a.condition, a.perms)),
  }),

  /** multi-omics: Mantel + Procrustes between the microbiome distances and a second table (features × samples) */
  omicsAgreement: (a: { D1: number[][]; Yt: number[][] }) => {
    const Z = scaleColumns(a.Yt[0].map((_, c) => a.Yt.map((r) => r[c])));
    const D2 = euclideanSamples(Z[0].map((_, c) => Z.map((r) => r[c])));
    const m = subProgress(0, 0.5, () => mantel(a.D1, D2, 'spearman', 999));
    const pr = subProgress(0.5, 1, () => protest(pcoa(a.D1, 3).coords, pcaScores(Z, 3), 999));
    return { m, pr };
  },
  crossCorrelation: (a: { X: number[][]; Y: number[][]; method: 'spearman' | 'pearson' }) => crossCorrelation(a.X, a.Y, a.method),
  spls: (a: { X: number[][]; Y: number[][]; ncomp: number; keepX: number[]; keepY: number[] }) => spls(a.X, a.Y, a.ncomp, a.keepX, a.keepY),

  /** breakaway richness for each sample (counts per sample) */
  breakaway: (a: { samples: number[][] }) => a.samples.map((c, k) => { reportProgress(k / a.samples.length); return breakaway(c); }),

  /** phage–host matrix: modularity (and NODF) */
  bipartiteStructure: (a: { M: number[][] }) => ({ nodf: subProgress(0, 0.05, () => nodf(a.M)), mod: subProgress(0.05, 1, () => modules(a.M, moduleStarts(a.M))) }),
  bipartiteNulls: (a: { M: number[][] }) => ({
    nodf: subProgress(0, 0.3, () => nullTest(a.M, (A) => nodf(A).nodf, 'curveball', 499, 11)),
    // the same search as the observed Q above (same starts and seed), or the test would compare two different maxima
    q: subProgress(0.3, 1, () => nullTest(a.M, (A) => modules(A, moduleStarts(a.M)).Q, 'curveball', 99, 13)),
  }),

  /** the two-group comparison inside each study of the meta-analysis (lib/methods/crossStudy) */
  crossStudyTests: (a: { studies: Study[]; settings: Settings }) => testStudies(a.studies, a.settings),

  /** machine learning: repeated cross-validation */
  crossValidate: (a: { rel: Float64Array[]; y: number[]; opts: MLOptions }) => crossValidate(a.rel, a.y, a.opts),
  /** machine learning: several models on one plan of splits (lib/ml/evaluate) */
  mlCompare: async (a: { design: MLDesign; y: number[]; samples: string[]; models: ModelId[]; plan: PlanOptions; options?: Partial<EvaluateOptions> }) => {
    const [{ evaluate }, { makePlan }, { LEARNERS }] = await Promise.all([import('../lib/ml/evaluate'), import('../lib/ml/plan'), import('../lib/ml/learners')]);
    return evaluate(a.design, a.y, a.samples, makePlan(a.y, a.plan), a.models.map((m) => LEARNERS[m]), { blocks: a.plan.blocks, ...a.options });
  },
  /** machine learning: one model with the metadata, with the taxa, and with both (lib/ml/evaluate) */
  mlMetadata: async (a: { design: MLDesign; y: number[]; samples: string[]; model: ModelId; plan: PlanOptions; options?: Partial<EvaluateOptions> }) => {
    const [{ compareSources }, { makePlan }, { LEARNERS }] = await Promise.all([import('../lib/ml/evaluate'), import('../lib/ml/plan'), import('../lib/ml/learners')]);
    return compareSources(a.design, a.y, a.samples, makePlan(a.y, a.plan), LEARNERS[a.model], { blocks: a.plan.blocks, ...a.options });
  },
  /** seconds for one training set of mlMetadata, measured with one inner fold (lib/ml/evaluate) */
  mlMetadataTime: async (a: { design: MLDesign; y: number[]; model: ModelId; plan: PlanOptions; options?: Partial<EvaluateOptions> }) => {
    const [{ timeSources }, { makePlan }, { LEARNERS }] = await Promise.all([import('../lib/ml/evaluate'), import('../lib/ml/plan'), import('../lib/ml/learners')]);
    return timeSources(a.design, a.y, makePlan(a.y, a.plan), LEARNERS[a.model], { blocks: a.plan.blocks, ...a.options });
  },
  /** machine learning across studies: within a study, from one to another, and each study left out (lib/ml/crossStudy) */
  mlCrossStudy: async (a: { studies: Study[]; settings: Settings; models: import('../lib/ml/types').ModelId[]; options: Partial<import('../lib/ml/crossStudy').CrossOptions> }) => {
    const [{ crossData, crossStudyML }, { LEARNERS }] = await Promise.all([import('../lib/ml/crossStudy'), import('../lib/ml/learners')]);
    return crossStudyML(crossData(a.studies, a.settings), a.models.map((m) => LEARNERS[m]), a.options);
  },
};

export type TaskName = keyof typeof TASKS;
export type TaskArgs<K extends TaskName> = Parameters<(typeof TASKS)[K]>[0];
export type TaskResult<K extends TaskName> = Awaited<ReturnType<(typeof TASKS)[K]>>;
