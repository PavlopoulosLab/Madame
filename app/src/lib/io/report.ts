// One-click report: figures pinned from any view (vector SVG with colours inlined), an auto-written methods paragraph
// that describes exactly the analyses in the report, and the matching citations. Kept for the browser session.
import type { Dataset, Processed, Settings } from '../core/types';
import { isMissing } from '../core/missing';
import { rankLabel } from '../core/process';

export interface ReportItem { id: string; name: string; title: string; caption: string; svg: string; view: string; added: string; methods?: string; settings?: Settings }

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
  kruskal: 'Kruskal JB. Nonmetric multidimensional scaling: a numerical method. Psychometrika 29:115–129 (1964).',
  permdisp: 'Anderson MJ. Distance-based tests for homogeneity of multivariate dispersions. Biometrics 62:245–253 (2006).',
  anosim: 'Clarke KR. Non-parametric multivariate analyses of changes in community structure. Aust J Ecol 18:117–143 (1993).',
  mirkat: 'Zhao N, et al. Testing in microbiome-profiling studies with MiRKAT, the microbiome regression-based kernel association test. Am J Hum Genet 96:797–807 (2015).',
  unifrac: 'Lozupone C, Knight R. UniFrac: a new phylogenetic method for comparing microbial communities. Appl Environ Microbiol 71:8228–8235 (2005).',
  gunifrac: 'Chen J, et al. Associating microbiome composition with environmental covariates using generalized UniFrac distances. Bioinformatics 28:2106–2113 (2012).',
  faith: 'Faith DP. Conservation evaluation and phylogenetic diversity. Biol Conserv 61:1–10 (1992).',
  core: 'Shade A, Handelsman J. Beyond the Venn diagram: the hunt for a core microbiome. Environ Microbiol 14:4–12 (2012).',
  sloan: 'Sloan WT, et al. Quantifying the roles of immigration and chance in shaping prokaryote community structure. Environ Microbiol 8:732–740 (2006).',
  burns: 'Burns AR, et al. Contribution of neutral processes to the assembly of gut microbial communities in the zebrafish over host development. ISME J 10:655–664 (2016).',
  lefse: 'Segata N, et al. Metagenomic biomarker discovery and explanation. Genome Biol 12:R60 (2011).',
  indval: 'Dufrêne M, Legendre P. Species assemblages and indicator species: the need for a flexible asymmetrical approach. Ecol Monogr 67:345–366 (1997).',
  indicspecies: 'De Cáceres M, Legendre P. Associations between species and groups of sites: indices and statistical inference. Ecology 90:3566–3574 (2009).',
  rpca: 'Martino C, et al. A novel sparse compositional technique reveals microbial perturbations. mSystems 4:e00016-19 (2019).',
  dbrda: 'Legendre P, Anderson MJ. Distance-based redundancy analysis: testing multispecies responses in multifactorial ecological experiments. Ecol Monogr 69:1–24 (1999).',
  breakaway: 'Willis A, Bunge J. Estimating diversity via frequency ratios. Biometrics 71:1042–1049 (2015).',
  betta: 'Willis A, Bunge J, Whitman T. Improved detection of changes in species richness in high diversity microbial communities. J R Stat Soc C 66:963–977 (2017).',
  dmm: 'Holmes I, Harris K, Quince C. Dirichlet multinomial mixtures: generative models for microbial metagenomics. PLoS One 7:e30126 (2012).',
  feast: 'Shenhav L, et al. FEAST: fast expectation-maximization for microbial source tracking. Nat Methods 16:627–632 (2019).',
  mmuphin: 'Ma S, et al. Population structure discovery in meta-analyzed microbial communities and inflammatory bowel disease using MMUPHin. Genome Biol 23:208 (2022).',
  combat: 'Johnson WE, Li C, Rabinovic A. Adjusting batch effects in microarray expression data using empirical Bayes methods. Biostatistics 8:118–127 (2007).',
  mimag: 'Bowers RM, et al. Minimum information about a single amplified genome (MISAG) and a metagenome-assembled genome (MIMAG). Nat Biotechnol 35:725–731 (2017).',
  checkm2: 'Chklovski A, et al. CheckM2: a rapid, scalable and accurate tool for assessing microbial genome quality. Nat Methods 20:1203–1212 (2023).',
  dram: 'Shaffer M, et al. DRAM for distilling microbial metabolism to automate the curation of microbiome function. Nucleic Acids Res 48:8883–8900 (2020).',
  coptr: 'Joseph TA, et al. Accurate and robust inference of microbial growth dynamics from metagenomic sequencing reads. Genome Res 32:558–568 (2022).',
  complementarity: 'Levy R, Borenstein E. Metabolic modeling of species interaction in the human microbiome elucidates community-level assembly rules. Proc Natl Acad Sci USA 110:12804–12809 (2013).',
  strains: 'Valles-Colomer M, et al. The person-to-person transmission landscape of the gut and oral microbiomes. Nature 614:125–135 (2023).',
  qmp: 'Vandeputte D, et al. Quantitative microbiome profiling links gut community variation to microbial load. Nature 551:507–511 (2017).',
  miuvig: 'Roux S, et al. Minimum Information about an Uncultivated Virus Genome (MIUViG). Nat Biotechnol 37:29–37 (2019).',
  genomad: 'Camargo AP, et al. Identification of mobile genetic elements with geNomad. Nat Biotechnol 42:1303–1312 (2024).',
  checkv: 'Nayfach S, et al. CheckV assesses the quality and completeness of metagenome-assembled viral genomes. Nat Biotechnol 39:578–585 (2021).',
  iphop: 'Roux S, et al. iPHoP: an integrated machine learning framework to maximize host prediction for metagenome-derived viruses. PLoS Biol 21:e3002083 (2023).',
  nodf: 'Almeida-Neto M, et al. A consistent metric for nestedness analysis in ecological systems. Oikos 117:1227–1239 (2008).',
  lpawb: 'Beckett SJ. Improved community detection in weighted bipartite networks. R Soc Open Sci 3:140536 (2016).',
  mixomics: 'Rohart F, et al. mixOmics: an R package for ‘omics feature selection and multiple data integration. PLoS Comput Biol 13:e1005752 (2017).',
  siamcat: 'Wirbel J, et al. Microbiome meta-analysis and cross-disease comparison enabled by the SIAMCAT machine learning toolbox. Genome Biol 22:93 (2021).',
  glmnet: 'Friedman J, Hastie T, Tibshirani R. Regularization paths for generalized linear models via coordinate descent. J Stat Softw 33:1–22 (2010).',
  delong: 'DeLong ER, DeLong DM, Clarke-Pearson DL. Comparing the areas under two or more correlated ROC curves. Biometrics 44:837–845 (1988).',
  breiman: 'Breiman L. Random forests. Mach Learn 45:5–32 (2001).',
  coda: 'Calle ML, Pujolassos M, Susin A. coda4microbiome: compositional data analysis for microbiome cross-sectional and longitudinal studies. BMC Bioinformatics 24:82 (2023).',
  jung: 'Jung SH. Sample size for FDR-control in microarray data analysis. Bioinformatics 21:3097–3104 (2005).',
  metafor: 'Viechtbauer W. Conducting meta-analyses in R with the metafor package. J Stat Softw 36:1–48 (2010).',
  decontam: 'Davis NM, et al. Simple statistical identification and removal of contaminant sequences in marker-gene and metagenomics data. Microbiome 6:226 (2018).',
  bugsigdb: 'Geistlinger L, et al. BugSigDB captures patterns of differential abundance across a broad range of host-associated microbial signatures. Nat Biotechnol 42:790–802 (2024).',
  metacoder: 'Foster ZSL, Sharpton TJ, Grünwald NJ. Metacoder: an R package for visualization and manipulation of community taxonomic diversity data. PLoS Comput Biol 13:e1005404 (2017).',
  qiime2long: 'Bokulich NA, et al. q2-longitudinal: longitudinal and paired-sample analyses of microbiome data. mSystems 3:e00219-18 (2018).',
  resilience: 'Shade A, et al. Fundamentals of microbial community resistance and resilience. Front Microbiol 3:417 (2012).',
  glv: 'Stein RR, et al. Ecological modeling from time-series inference: insight into dynamics and stability of intestinal microbiota. PLoS Comput Biol 9:e1003388 (2013).',
  krona: 'Ondov BD, Bergman NH, Phillippy AM. Interactive metagenomic visualization in a Web browser. BMC Bioinformatics 12:385 (2011).',
  upset: 'Lex A, et al. UpSet: visualization of intersecting sets. IEEE Trans Vis Comput Graph 20:1983–1992 (2014).',
};

/** Published methods behind each kind of figure, matched on the figure's export name. Only references: the parameters are in
 * the figure's own caption, and a name does not say which options were used. Figures without a match need no citation. */
const FIGURE_REFS: [RegExp, string[]][] = [
  [/^alpha_.*Faith/, ['faith']],
  [/^breakaway/, ['breakaway', 'betta']],
  [/^pcoa_/, ['permanova', 'vegan']],
  [/^nmds_/, ['kruskal', 'permanova', 'vegan']],
  [/^variance_explained|^permanova_power|^meta_batch/, ['permanova']],
  [/UniFrac/, ['unifrac']],
  [/Generalised UniFrac/, ['gunifrac']],
  [/_Aitchison$/, ['aitchison']],
  [/^rpca/, ['rpca']],
  [/^dbrda/, ['dbrda', 'vegan']],
  [/^permdisp/, ['permdisp', 'vegan']],
  [/^association_tests/, ['anosim', 'mirkat']],
  [/^core_microbiome/, ['core']],
  [/^neutral_model/, ['sloan', 'burns']],
  [/^(heat_tree|cladogram)/, ['metacoder']],
  [/^lefse/, ['lefse']],
  [/^krona/, ['krona']],
  [/^(upset$|lists_upset)/, ['upset']],
  [/^indicator_species/, ['indval', 'indicspecies']],
  [/^multigroup_heatmap|^omics_correlation/, ['bh']],
  [/^(network_|differential_associations)/, ['aitchison']],
  [/^dmm/, ['dmm']],
  [/^feast/, ['feast']],
  [/^batch_correction/, ['mmuphin', 'combat']],
  [/^decontam/, ['decontam']],
  [/^copy_number/, ['rrndb']],
  [/^(microbial_load|relative_vs_absolute)/, ['qmp']],
  [/^mag_quality/, ['mimag', 'checkm2']],
  [/^(community_potential|mag_modules)/, ['dram']],
  [/^mag_growth/, ['coptr']],
  [/^mag_complementarity/, ['complementarity']],
  [/^votus/, ['genomad', 'checkv', 'miuvig']],
  [/^virome_by_host|^virus_host_network/, ['iphop']],
  [/^phage_host_structure/, ['nodf', 'lpawb']],
  [/^strain_(sharing|transmission)/, ['strains']],
  [/^procrustes/, ['vegan']],
  [/^spls/, ['mixomics']],
  [/^(enrichment_|replication_)/, ['bugsigdb']],
  [/^ml_/, ['siamcat', 'glmnet']],
  [/^ml_roc/, ['delong']],
  [/^logratio_/, ['coda']],
  [/^random_forest/, ['breiman']],
  [/^power_curve/, ['jung']],
  [/^(forest_|meta_summary|meta_heatmap)/, ['metafor']],
  [/^((taxa|alpha|beta)_over_time|trajectories_)/, ['qiime2long']],
  [/^stability/, ['resilience']],
  [/^glv/, ['glv']],
];
const DIFFERENTIAL = /^(volcano|differential_(?!associations)|methods_heatmap)/;

export interface MethodsContext { ds: Dataset; proc: Processed; st: Settings }

function differentialRefs({ proc, st }: MethodsContext): string[] {
  const counts = proc.isRelative ? [] : ['aldex2', 'linda'];
  // a design on proportions fits a single model, so there are no rankings to combine
  return ['aitchison', 'gloor', ...counts, 'bh', ...(proc.isRelative && st.design?.enabled ? [] : ['rra'])];
}
/** Keys into REFS for one figure (empty when its method needs no citation). */
export function figureRefs(name: string, c: MethodsContext): string[] {
  if (DIFFERENTIAL.test(name)) return differentialRefs(c);
  return [...new Set(FIGURE_REFS.filter(([test]) => test.test(name)).flatMap(([, refs]) => refs))];
}

const ADJUSTED = 'P values were adjusted separately within each method using the Benjamini–Hochberg procedure.';
const COMBINED = 'Rankings were combined by robust rank aggregation. The agreement rule is exploratory and has no guaranteed false discovery rate.';
function differentialText({ proc, st }: MethodsContext): string {
  const { design: d, groupA, groupB } = st;
  if (d?.enabled) return `Differential analysis used a regression model${d.covariates.length ? ` adjusted for ${d.covariates.join(', ')}` : ''}${d.block ? ` with ${d.block} as blocking factor` : ''}. ${ADJUSTED}${proc.isRelative ? '' : ` ${COMBINED}`}`; // one model on proportions: nothing to combine
  return proc.isRelative ? `Relative proportions were compared between ${groupB} and ${groupA} by Welch’s test on CLR values and Wilcoxon rank sum on proportions. Both tests used per method Benjamini–Hochberg adjustment.`
    : `Differential analysis compared ${groupB} with ${groupA} (reference). ${ADJUSTED} ${COMBINED}`;
}

/** Methods paragraph with numbered references. `analyses`: names of the analyses that ran (only the differential one has a
 * sentence). `figures`: export names of saved figures, which add the references of their methods. */
export function methodsFor(analyses: string[], c: MethodsContext, figures: string[] = []): { text: string; refs: string[] } {
  const { ds, proc, st } = c;
  const cited: string[] = [];
  // references are numbered in order of first mention
  const cite = (keys: string[]) => `[${keys.map((k) => (cited.includes(k) ? cited.indexOf(k) + 1 : cited.push(k))).sort((a, b) => a - b).join(', ')}]`;

  const level = rankLabel(ds, proc), what = proc.unranked || ds.kind === 'functions' ? 'features' : 'taxa';
  // "Genus" reads "genus" in a sentence, "vOTU" stays as it is
  const levelName = /^[A-Z][a-z]/.test(level) ? level.toLowerCase() : level;
  const collapsed = ds.rankNames ? `Features were analysed at ${levelName} level`
    : proc.unranked ? 'Features were analysed as supplied, without taxonomic aggregation' : `Features were collapsed to ${levelName} level`;
  // what the low-count and low-variance filters actually removed (recorded by processDataset; undefined = not run)
  const varWhat = `the ${Math.round((st.varDrop ?? 0) * 100)}% least variable ${what} by ${st.varFilter === 'iqr' ? 'interquartile range' : st.varFilter === 'sd' ? 'standard deviation' : 'coefficient of variation'} of relative abundance`;
  const varText = proc.filtered?.lowVariance ? `; ${varWhat} (${proc.filtered.lowVariance} ${what}) were removed` : '';
  const filt = `${collapsed}; ${what} detected (relative abundance > ${st.minRelAbundance}) in fewer than ${Math.round(st.minPrevalence * 100)}% of samples were removed${ds.isRelative ? '' : `, as were samples with fewer than ${st.minDepth} reads`}${st.minBreadth ? `, and a feature was counted as present only when at least ${Math.round(st.minBreadth * 100)}% of its length was covered by reads` : ''}${proc.filtered?.lowCount !== undefined ? `; ${what} were kept only if they had at least ${st.minCount} reads in at least ${Math.round((st.minCountPrev ?? 0.2) * 100)}% of samples` : ''}${varText}, excluding samples empty after filtering and leaving ${proc.taxa.length} ${what} in ${proc.samples.length} samples.`;
  const mk = st.marker ?? {};
  const removed = [mk.organelles && 'chloroplast and mitochondrial', mk.unassigned && 'unassigned', mk.offTarget && 'off-target'].filter(Boolean);
  const marker = [
    removed.length ? `Before filtering, ${removed.join(', ')} features were removed.` : '',
    mk.minConfidence && ds.taxConfidence ? `Taxonomic assignments with a classification confidence below ${mk.minConfidence} were truncated to the next higher rank.` : '',
  ].filter(Boolean).join(' ');
  const cnText = mk.copyNumber && ds.copyNumbers ? 'Read counts were divided by the 16S rRNA gene copy number of the lowest matching rank in rrnDB 5.10 and rescaled to the original library sizes.' : '';
  const batch = ds.batchCorrection;
  // the correction leaves samples alone that lack the batch or a protected value
  const untouched = batch ? proc.samples.filter((s) => [batch.field, ...batch.covariates].some((f) => isMissing(ds.metadata[s]?.[f]))).length : 0;
  const batchText = batch && `${ds.isRelative ? 'Abundances' : 'Counts'} were adjusted for ${batch.field} with a port of MMUPHin adjust_batch${batch.covariates.length ? `, protecting ${batch.covariates.join(', ')}` : ''} (${batch.nAdjusted} ${batch.nAdjusted === 1 ? 'feature' : 'features'} adjusted${untouched ? `; ${untouched} ${untouched === 1 ? 'sample' : 'samples'} without these values unchanged` : ''})`;
  const differential = analyses.some((n) => DIFFERENTIAL.test(n));
  const figureKeys = [...new Set(figures.flatMap((n) => figureRefs(n, c)))];
  const text = [
    `Microbiome data (${ds.name}) were analysed with MADAME ${cite(['madame'])}.`, batchText && `${batchText} ${cite(['mmuphin', 'combat'])}.`, marker, cnText && `${cnText} ${cite(['rrndb'])}`, filt,
    differential && differentialText(c).replace(/\.$/, ` ${cite(differentialRefs(c))}.`),
    figureKeys.length > 0 && `The saved figures use published methods ${cite(figureKeys)}.`,
  ].filter(Boolean).join(' ');
  return { text, refs: cited.map((k) => REFS[k]) };
}
