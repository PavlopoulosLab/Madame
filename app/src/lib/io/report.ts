// One-click report: figures pinned from any view (vector SVG with colours inlined), an auto-written methods paragraph
// that describes exactly the analyses in the report, and the matching citations. Kept for the browser session.
import type { Dataset, Processed, Settings } from '../core/types';

export interface ReportItem { id: string; name: string; title: string; caption: string; svg: string; view: string; added: string }

// Keep potentially sensitive figure contents in memory for the current dataset.
let items: ReportItem[] = [];
const listeners = new Set<() => void>();
const save = () => listeners.forEach(l => l());

export const reportStore = {
  get: () => items,
  add(it: Omit<ReportItem, 'id' | 'added'>) { items = [...items, { ...it, id: Math.random().toString(36).slice(2, 10), added: new Date().toISOString() }]; save(); },
  remove(id: string) { items = items.filter((i) => i.id !== id); save(); },
  move(id: string, d: -1 | 1) { const i = items.findIndex((x) => x.id === id); const j = i + d; if (i < 0 || j < 0 || j >= items.length) return; const c = [...items]; [c[i], c[j]] = [c[j], c[i]]; items = c; save(); },
  clear() { items = []; save(); },
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
};

// ---------- citations ----------
export const REFS: Record<string, string> = {
  rrndb: 'Stoddard SF, et al. rrnDB: improved tools for interpreting rRNA gene abundance in bacteria and archaea and a new foundation for future development. Nucleic Acids Res 43:D593–D598 (2015).',
  madame: 'MADAME: Microbiome Analysis, Data integration, Annotation, Meta-analysis & Exploration. Pavlopoulos lab (2026). https://github.com/PavlopoulosLab/Madame',
  bh: 'Benjamini Y, Hochberg Y. Controlling the false discovery rate. J R Stat Soc B 57:289–300 (1995).',
  aitchison: 'Aitchison J. The statistical analysis of compositional data. J R Stat Soc B 44:139–177 (1982).',
  gloor: 'Gloor GB, et al. Microbiome datasets are compositional: and this is not optional. Front Microbiol 8:2224 (2017).',
  aldex2: 'Fernandes AD, et al. Unifying the analysis of high-throughput sequencing datasets. Microbiome 2:15 (2014).',
  linda: 'Zhou H, et al. LinDA: linear models for differential abundance analysis of microbiome compositional data. Genome Biol 23:95 (2022).',
  rra: 'Kolde R, et al. Robust rank aggregation for gene list integration and meta-analysis. Bioinformatics 28:573–580 (2012).',
  permanova: 'Anderson MJ. A new method for non-parametric multivariate analysis of variance. Austral Ecol 26:32–46 (2001).',
  vegan: 'Oksanen J, et al. vegan: Community Ecology Package. R package (2024).',
  unifrac: 'Lozupone C, Knight R. UniFrac: a new phylogenetic method for comparing microbial communities. Appl Environ Microbiol 71:8228–8235 (2005).',
  gunifrac: 'Chen J, et al. Associating microbiome composition with environmental covariates using generalized UniFrac distances. Bioinformatics 28:2106–2113 (2012).',
  faith: 'Faith DP. Conservation evaluation and phylogenetic diversity. Biol Conserv 61:1–10 (1992).',
  rpca: 'Martino C, et al. A novel sparse compositional technique reveals microbial perturbations. mSystems 4:e00016-19 (2019).',
  dbrda: 'Legendre P, Anderson MJ. Distance-based redundancy analysis: testing multispecies responses in multifactorial ecological experiments. Ecol Monogr 69:1–24 (1999).',
  breakaway: 'Willis A, Bunge J. Estimating diversity via frequency ratios. Biometrics 71:1042–1049 (2015).',
  betta: 'Willis A, Bunge J, Whitman T. Improved detection of changes in species richness in high diversity microbial communities. J R Stat Soc C 66:963–977 (2017).',
  sparcc: 'Friedman J, Alm EJ. Inferring correlation networks from genomic survey data. PLoS Comput Biol 8:e1002687 (2012).',
  dmm: 'Holmes I, Harris K, Quince C. Dirichlet multinomial mixtures: generative models for microbial metagenomics. PLoS One 7:e30126 (2012).',
  feast: 'Shenhav L, et al. FEAST: fast expectation-maximization for microbial source tracking. Nat Methods 16:627–632 (2019).',
  mmuphin: 'Ma S, et al. Population structure discovery in meta-analyzed microbial communities and inflammatory bowel disease using MMUPHin. Genome Biol 23:208 (2022).',
  combat: 'Johnson WE, Li C, Rabinovic A. Adjusting batch effects in microarray expression data using empirical Bayes methods. Biostatistics 8:118–127 (2007).',
  mimag: 'Bowers RM, et al. Minimum information about a single amplified genome (MISAG) and a metagenome-assembled genome (MIMAG). Nat Biotechnol 35:725–731 (2017).',
  checkm2: 'Chklovski A, et al. CheckM2: a rapid, scalable and accurate tool for assessing microbial genome quality. Nat Methods 20:1203–1212 (2023).',
  gtdbtk: 'Chaumeil PA, et al. GTDB-Tk v2: memory friendly classification with the genome taxonomy database. Bioinformatics 38:5315–5316 (2022).',
  dram: 'Shaffer M, et al. DRAM for distilling microbial metabolism to automate the curation of microbiome function. Nucleic Acids Res 48:8883–8900 (2020).',
  coptr: 'Joseph TA, et al. Accurate and robust inference of microbial growth dynamics from metagenomic sequencing reads. Genome Res 32:558–568 (2022).',
  miuvig: 'Roux S, et al. Minimum Information about an Uncultivated Virus Genome (MIUViG). Nat Biotechnol 37:29–37 (2019).',
  genomad: 'Camargo AP, et al. Identification of mobile genetic elements with geNomad. Nat Biotechnol 42:1303–1312 (2024).',
  checkv: 'Nayfach S, et al. CheckV assesses the quality and completeness of metagenome-assembled viral genomes. Nat Biotechnol 39:578–585 (2021).',
  iphop: 'Roux S, et al. iPHoP: an integrated machine learning framework to maximize host prediction for metagenome-derived viruses. PLoS Biol 21:e3002083 (2023).',
  nodf: 'Almeida-Neto M, et al. A consistent metric for nestedness analysis in ecological systems. Oikos 117:1227–1239 (2008).',
  lpawb: 'Beckett SJ. Improved community detection in weighted bipartite networks. R Soc Open Sci 3:140536 (2016).',
  mixomics: 'Rohart F, et al. mixOmics: an R package for ‘omics feature selection and multiple data integration. PLoS Comput Biol 13:e1005752 (2017).',
  humann: 'Beghini F, et al. Integrating taxonomic, functional, and strain-level profiling of diverse microbial communities with bioBakery 3. eLife 10:e65088 (2021).',
  picrust2: 'Douglas GM, et al. PICRUSt2 for prediction of metagenome functions. Nat Biotechnol 38:685–688 (2020).',
  siamcat: 'Wirbel J, et al. Microbiome meta-analysis and cross-disease comparison enabled by the SIAMCAT machine learning toolbox. Genome Biol 22:93 (2021).',
  glmnet: 'Friedman J, Hastie T, Tibshirani R. Regularization paths for generalized linear models via coordinate descent. J Stat Softw 33:1–22 (2010).',
  delong: 'DeLong ER, DeLong DM, Clarke-Pearson DL. Comparing the areas under two or more correlated ROC curves. Biometrics 44:837–845 (1988).',
  dl: 'DerSimonian R, Laird N. Meta-analysis in clinical trials. Control Clin Trials 7:177–188 (1986).',
  metafor: 'Viechtbauer W. Conducting meta-analyses in R with the metafor package. J Stat Softw 36:1–48 (2010).',
  decontam: 'Davis NM, et al. Simple statistical identification and removal of contaminant sequences in marker-gene and metagenomics data. Microbiome 6:226 (2018).',
  bugsigdb: 'Geistlinger L, et al. BugSigDB captures patterns of differential abundance across a broad range of host-associated microbial signatures. Nat Biotechnol 42:790–802 (2024).',
  metacoder: 'Foster ZSL, Sharpton TJ, Grünwald NJ. Metacoder: an R package for visualization and manipulation of community taxonomic diversity data. PLoS Comput Biol 13:e1005404 (2017).',
  qiime2long: 'Bokulich NA, et al. q2-longitudinal: longitudinal and paired-sample analyses of microbiome data. mSystems 3:e00219-18 (2018).',
  krona: 'Ondov BD, Bergman NH, Phillippy AM. Interactive metagenomic visualization in a Web browser. BMC Bioinformatics 12:385 (2011).',
  upset: 'Lex A, et al. UpSet: visualization of intersecting sets. IEEE Trans Vis Comput Graph 20:1983–1992 (2014).',
};

/** Methods sentences and citations for each kind of figure (matched on the figure's export name). */
const RULES: { test: RegExp; text: (c: MethodsContext) => string; refs: string[] }[] = [
  { test: /^alpha/, text: c => 'Alpha diversity (observed richness, Shannon, Simpson, ' + (c.proc.isRelative ? '' : 'Chao1, ') + 'Pielou and, with a tree, Faith’s phylogenetic diversity) was compared between groups with Kruskal–Wallis and Wilcoxon rank-sum tests.', refs: ['faith'] },
  { test: /breakaway/, text: () => 'Total richness was estimated per sample from the frequency counts with breakaway (Kemp-type rational models with the package’s fallback estimators), and differences between groups were tested with betta, which accounts for each estimate’s standard error.', refs: ['breakaway', 'betta'] },
  { test: /^pcoa|^sample_tree|variance_explained|permanova/, text: (c) => `Between-sample differences were assessed with ${c.distances.join(', ') || 'Bray–Curtis'} distances, visualised by principal coordinates analysis and tested with PERMANOVA (999 permutations).`, refs: ['permanova', 'vegan'] },
  { test: /unifrac/i, text: () => 'Phylogenetic distances were unweighted, weighted (normalised) and generalised (α = 0.5) UniFrac, computed on the tree pruned to the observed features.', refs: ['unifrac', 'gunifrac'] },
  { test: /^rpca/, text: () => 'Robust Aitchison PCA was computed as in DEICODE/gemelli: a robust centred log-ratio transform of the non-zero values, rank-3 matrix completion (OptSpace) and PCA of the completed matrix.', refs: ['rpca'] },
  { test: /^dbrda/, text: () => 'Constrained ordination used distance-based redundancy analysis with a permutation F test (999 permutations).', refs: ['dbrda', 'vegan'] },
  { test: /volcano|differential|consensus|upset_methods|da_/, text: (c) => c.st.design?.enabled ? 'Differential analysis used the specified design. Check the coefficient and included models in the results.' : c.proc.isRelative ? `Relative proportions were compared between ${c.st.groupB} and ${c.st.groupA} by Welch’s test on CLR values and Wilcoxon rank sum on proportions. Both tests must agree in direction at per-method BH-adjusted P < ${c.st.alpha} for an exploratory call. Count models were excluded.` : `Differential abundance between ${c.st.groupB} and ${c.st.groupA} (reference) was tested with four methods: Welch’s t-test on CLR-transformed counts, a Wilcoxon rank-sum test on relative abundances, an ALDEx2-like procedure (128 Monte-Carlo Dirichlet instances) and a LinDA-like bias-corrected CLR test. P-values were adjusted per method with the Benjamini–Hochberg procedure; taxa called at FDR < ${c.st.alpha} in the same direction by at least half of the methods were reported as consensus hits, and rankings were combined with Robust Rank Aggregation. The vote is exploratory and has no guaranteed FDR.`, refs: ['aitchison', 'gloor', 'aldex2', 'linda', 'bh', 'rra'] },
  { test: /^network|differential_associations/, text: (c) => c.proc.isRelative ? 'Exploratory networks used CLR-transformed proportions with half the minimum positive proportion in each network as offset. Untested edges have no adjusted P value.' : 'Exploratory networks used retained abundances. Report the association metric, prevalence threshold and edge filters for each figure. Untested edges have no adjusted P value.', refs: ['aitchison'] },
  { test: /^dmm/, text: () => 'Community types were identified with Dirichlet-multinomial mixture models; the number of types was chosen by the Laplace approximation to the model evidence.', refs: ['dmm'] },
  { test: /^feast/, text: () => 'Source contributions were estimated with FEAST, including an unknown source.', refs: ['feast'] },
  { test: /^batch/, text: () => 'Batch effects were removed with an MMUPHin-style empirical-Bayes location/scale adjustment of log relative abundances, protecting the biological variables of interest.', refs: ['mmuphin', 'combat'] },
  { test: /^mag_|community_potential|mag_growth/, text: () => 'Metagenome-assembled genomes were classified by MIMAG draft quality from CheckM2 completeness and contamination; community metabolic potential was the abundance-weighted sum of genome module completeness, and growth rates were peak-to-trough ratios.', refs: ['mimag', 'checkm2', 'gtdbtk', 'dram', 'coptr'] },
  { test: /virome|phage|virus|temperate/, text: () => 'Viral OTUs were annotated with geNomad taxonomy, CheckV quality (filtered to MIUViG medium quality or better where stated) and iPHoP host predictions; phage–host network nestedness (NODF) and modularity (LPAwb+) were tested against curveball null models.', refs: ['genomad', 'checkv', 'miuvig', 'iphop', 'nodf', 'lpawb'] },
  { test: /procrustes|omics|spls/, text: () => 'Microbiome and the second omics table were related through Spearman correlations (Benjamini–Hochberg), Mantel and Procrustes (PROTEST) tests, and sparse PLS (canonical mode).', refs: ['mixomics', 'vegan', 'bh'] },
  { test: /enrichment|replication|signature/, text: () => 'Taxon-set enrichment of the differential abundance ranking was tested with a Kolmogorov–Smirnov test against BugSigDB signatures and microbial trait sets, with over-representation analysis of consensus hits.', refs: ['bugsigdb'] },
  { test: /roc|^ml|mag_ml|cross_study|weights/, text: () => 'Classifiers were LASSO / elastic-net logistic regressions on log-standardised abundances, evaluated by repeated stratified cross-validation (AUROC with DeLong 95% intervals).', refs: ['siamcat', 'glmnet', 'delong'] },
  { test: /forest|meta/, text: () => 'Effects were combined across studies with random-effects meta-analysis (REML), reporting I² heterogeneity.', refs: ['dl', 'metafor'] },
  { test: /over_time|trajector|beta_baseline|beta_first|volatility/, text: () => 'Repeated measures were summarised as trajectories, distances to baseline and first distances, following q2-longitudinal.', refs: ['qiime2long'] },
  { test: /decontam/, text: () => 'Contaminants were identified with decontam-style prevalence and frequency scores.', refs: ['decontam'] },
  { test: /heat_tree|cladogram/, text: () => 'Taxonomic trees were drawn as heat trees coloured by log2 median ratios (Wilcoxon, FDR).', refs: ['metacoder'] },
  { test: /krona/, text: () => 'Hierarchical composition was shown with Krona-style sunbursts.', refs: ['krona'] },
  { test: /upset|lists/, text: () => 'Taxon lists were compared with UpSet plots.', refs: ['upset'] },
  { test: /function/, text: () => 'Functional profiles (HUMAnN or PICRUSt2) were analysed as features, with per-taxon contributions.', refs: ['humann', 'picrust2'] },
];

export interface MethodsContext { ds: Dataset; proc: Processed; st: Settings; distances: string[] }

/** Methods paragraph and numbered references for the given report items (all analyses when names is empty). */
export function methodsFor(names: string[], c: Omit<MethodsContext, 'distances'>): { text: string; refs: string[] } {
  const distances = [...new Set(names.map((n) => (n.match(/(Bray–Curtis|Jaccard|Aitchison|UniFrac[^_]*)/) ?? [])[1]).filter(Boolean) as string[])];
  const ctx = { ...c, distances };
  const { ds, proc, st } = c;
  // what the low-count and low-variance filters actually removed (recorded by processDataset; undefined = not run)
  const varWhat = `the ${Math.round((st.varDrop ?? 0) * 100)}% least variable taxa by ${st.varFilter === 'iqr' ? 'interquartile range' : st.varFilter === 'sd' ? 'standard deviation' : 'coefficient of variation'} of relative abundance`;
  const varText = proc.filtered?.lowVariance ? `; ${varWhat} (${proc.filtered.lowVariance} taxa) were removed` : '';
  const filt = `Features were collapsed to ${st.rank.toLowerCase()} level; taxa detected (relative abundance > ${st.minRelAbundance}) in fewer than ${Math.round(st.minPrevalence * 100)}% of samples were removed${ds.isRelative ? '' : `, as were samples with fewer than ${st.minDepth} reads`}${st.minBreadth ? `, and a feature was counted as present only when at least ${Math.round(st.minBreadth * 100)}% of its length was covered by reads` : ''}${proc.filtered?.lowCount !== undefined ? `; taxa were kept only if they had at least ${st.minCount} reads in at least ${Math.round((st.minCountPrev ?? 0.2) * 100)}% of samples` : ''}${varText}, excluding samples empty after filtering and leaving ${proc.taxa.length} taxa in ${proc.samples.length} samples.`;
  const used = names.length ? RULES.filter((r) => names.some((n) => r.test.test(n))) : [];
  const mk = st.marker ?? {};
  const removed = [mk.organelles && 'chloroplast and mitochondrial', mk.unassigned && 'unassigned', mk.offTarget && 'off-target'].filter(Boolean);
  const marker = [
    removed.length ? `Before filtering, ${removed.join(', ')} features were removed.` : '',
    mk.minConfidence && ds.taxConfidence ? `Taxonomic assignments with a classification confidence below ${mk.minConfidence} were truncated to the next higher rank.` : '',
  ].filter(Boolean).join(' ');
  const cnText = mk.copyNumber && ds.copyNumbers ? 'Read counts were divided by the 16S rRNA gene copy number of the lowest matching rank in rrnDB 5.10 and rescaled to the original library sizes.' : '';
  const refKeys = ['madame', ...(cnText ? ['rrndb'] : []), ...new Set(used.flatMap((r) => r.refs).filter(k=>!proc.isRelative || !['linda','aldex2'].includes(k)))];
  const text = [`Microbiome data (${ds.name}) were analysed with MADAME [1].`, marker, cnText ? `${cnText} [2]` : '', filt, ...used.map((r) => r.text(ctx))].filter(Boolean).join(' ');
  // number citations in order of first mention
  let out = text;
  const numbered = refKeys.map((k, i) => ({ k, n: i + 1 }));
  for (const r of used) { const ns = r.refs.filter(k=>refKeys.includes(k)).map((k) => numbered.find((x) => x.k === k)!.n); const t = r.text(ctx); out = out.replace(t, `${t.replace(/\.$/, '')} [${[...new Set(ns)].join(', ')}].`); }
  return { text: out, refs: numbered.map((x) => REFS[x.k]) };
}
