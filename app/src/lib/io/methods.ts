// The methods paragraph with numbered references, and the publications behind each kind of figure.
import type { Dataset, Processed, Settings } from '../core/types';
import { isMissing } from '../core/missing';
import { resolveDesign } from '../core/design';
import { groupsOf, rankLabel } from '../core/process';
import { fullRef, type RefKey } from '../references';
import { PERMANOVA_SEED, permanovaFormula, permutationsFor, type PermTest } from '../stats/permanova';

const MADAME = 'MADAME: a browser-native platform for integrated and reproducible microbiome analysis. Pavlopoulos lab (2026), submitted for publication. https://madame.pavlopouloslab.info/';
/** the text of one reference; "madame" is the application itself */
const cited1 = (key: RefKey | 'madame') => (key === 'madame' ? MADAME : fullRef(key));

/** Published methods behind each kind of figure, matched on the figure's export name. Only references: the parameters are in
 * the figure's own caption, and a name does not say which options were used. Figures without a match need no citation. */
const FIGURE_REFS: [RegExp, RefKey[]][] = [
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

function differentialRefs({ proc, st }: MethodsContext): RefKey[] {
  const counts: RefKey[] = proc.isRelative ? [] : ['aldex2', 'linda'];
  // a design on proportions fits a single model, so there are no rankings to combine
  return ['aitchison', 'gloor', ...counts, 'bh', ...(proc.isRelative && st.design?.enabled ? [] : ['rra' as const])];
}
/** Keys into REFERENCES for one figure (empty when its method needs no citation). */
export function figureRefs(name: string, c: MethodsContext): RefKey[] {
  if (DIFFERENTIAL.test(name)) return differentialRefs(c);
  return [...new Set(FIGURE_REFS.filter(([test]) => test.test(name)).flatMap(([, refs]) => refs))];
}

const ADJUSTED = 'P values were adjusted separately within each method using the Benjamini–Hochberg procedure.';
const COMBINED = 'Rankings were combined by robust rank aggregation. The agreement rule is exploratory and has no guaranteed false discovery rate.';
function differentialText({ proc, st }: MethodsContext): string {
  const { design: d, groupA, groupB } = st;
  if (d?.enabled) return `Differential analysis used a regression model${d.covariates.length ? ` adjusted for ${d.covariates.join(', ')}` : ''}${d.block ? ` with ${d.block} as blocking factor` : ''}. ${ADJUSTED}${proc.isRelative ? '' : ` ${COMBINED}`}`; // one model on proportions: nothing to combine
  return proc.isRelative ? `Relative proportions were compared between ${groupB} and ${groupA} by Welch’s test on CLR values and Wilcoxon rank sum on proportions. Both tests used per method Benjamini–Hochberg adjustment. ${COMBINED}`
    : `Differential analysis compared ${groupB} with ${groupA} (reference). ${ADJUSTED} ${COMBINED}`;
}

type Cite = (keys: RefKey[]) => string;
/** The diversity tests that ran (names in features/explore/diversityRuns), as their pages do them. */
function diversityText({ ds, proc, st }: MethodsContext, cite: Cite, ran: string[]): string {
  const field = st.groupField;
  const levels = field ? [...groupsOf(ds, proc.samples, field)].filter(([l]) => !isMissing(l)) : [];
  const n = levels.reduce((s, [, idx]) => s + idx.length, 0), tested = levels.length > 1 && levels.length < n;
  const has = (l: string) => levels.some(([x]) => x === l), pair = has(st.groupA) && has(st.groupB) && st.groupA !== st.groupB;
  const info = ran.includes('permanovaDesign') ? resolveDesign(ds, proc, st) : null, design = info?.ok ? info.d : null;
  const phylogeny = !!ds.newick && st.tree !== 'taxonomy', tree = phylogeny || ds.features.some((f) => ds.taxonomy[f]?.some(Boolean));
  const treeText = phylogeny ? 'the supplied phylogeny' : 'a tree built from the taxonomy';
  const kept = proc.unranked || ds.kind === 'functions' ? 'features' : 'taxa', rarefied = st.normalisation === 'rarefy' && !proc.isRelative;

  const measures = ['observed richness', 'Shannon entropy', 'the Simpson index (1 − Σp²)', ...(proc.isRelative ? [] : ['the Chao1 estimate']), 'Pielou’s evenness', ...(tree ? [`Faith’s phylogenetic diversity ${ran.includes('alpha') ? cite(['faith']) : ''}`] : [])];
  const tests = [levels.length > 2 && tested && `across the ${levels.length} groups of ${field} by the Kruskal–Wallis test`, pair && `between ${st.groupB} and ${st.groupA} by the Wilcoxon rank sum test`,
    levels.length === 2 && !pair && `between the two groups of ${field} by the Kruskal–Wallis test`].filter(Boolean).join(' and ');
  const alpha = ran.includes('alpha') && tests && `Alpha diversity was measured as ${measures.slice(0, -1).join(', ')} and ${measures[measures.length - 1]}${rarefied ? `, on counts rarefied to ${Math.min(...proc.depth)} reads per sample (seed 42)` : ''}. ${tree ? `Faith’s diversity used ${treeText} and all features${rarefied ? ' and reads' : ''} of the samples, before the filters on ${kept} and the collapse of ranks. ` : ''}The measures were compared ${tests}, without adjustment for their number.`;

  const permanova = ran.includes('permanova') && tested, permdisp = ran.includes('permdisp') && tested;
  if (!permanova && !permdisp && !design) return alpha || '';
  const first = permanova || design ? `Community composition was compared by PERMANOVA ${cite(['permanova', 'vegan'])}` : `Differences in dispersion between the groups of ${field} were tested by PERMDISP ${cite(['permdisp'])}`;
  const dist = st.distance ?? 'Bray–Curtis';
  const distance = `${dist === 'Bray–Curtis' ? 'Bray–Curtis dissimilarities of relative abundances' : dist === 'Jaccard' ? 'Jaccard distances of presence and absence'
    : dist === 'Aitchison' ? `Aitchison distances (Euclidean distances of CLR values) ${cite(['aitchison'])}` : `${dist.replace(/^(\w)(\w+)/, (_, a: string, b: string) => a.toLowerCase() + b)} distances on ${treeText} ${cite(dist.startsWith('Generalised') ? ['unifrac', 'gunifrac'] : ['unifrac'])}, from all features before the filters on ${kept} and the collapse of ranks`}${rarefied ? ', without rarefying' : ''}`;
  const count = (test: PermTest) => permutationsFor(st, test, proc.samples.length), groupPerms = count('groups');
  const block = design && st.design?.block, covariates = design?.terms.some((t, k) => k > 0 && t.type !== 'block');
  const models = [
    permanova && `${field} as grouping variable (${levels.length} groups, ${n} samples) and ${groupPerms} random permutations`,
    design && `the model ${permanovaFormula(design)} (${covariates ? 'sequential sums of squares, covariates first; ' : ''}${design.samples.length} samples) and ${count('design')} random permutations${block ? ` within the blocks of ${block}` : ''}`,
  ].filter(Boolean).join(', and with ');
  const centroids = `with distances to group centroids and ${groupPerms} random permutations`;
  return [
    alpha,
    models ? `${first} on ${distance}, with ${models}. P was (b + 1)/(m + 1) for b of the m permutations reaching the observed pseudo-F (seed ${PERMANOVA_SEED}).` : `${first} on ${distance}, ${centroids}.`,
    models && permdisp && `Differences in dispersion between the groups of ${field} were tested by PERMDISP ${cite(['permdisp'])} on the same distances, ${centroids}.`,
  ].filter(Boolean).join(' ');
}

/** Methods paragraph with numbered references. `analyses`: names of the analyses that ran (the differential one and
 * the diversity tests have sentences). `figures`: export names of saved figures, which add the references of their methods. */
export function methodsFor(analyses: string[], c: MethodsContext, figures: string[] = []): { text: string; refs: string[] } {
  const { ds, proc, st } = c;
  const cited: (RefKey | 'madame')[] = [];
  // references are numbered in order of first mention
  const cite = (keys: (RefKey | 'madame')[]) => `[${keys.map((k) => (cited.includes(k) ? cited.indexOf(k) + 1 : cited.push(k))).sort((a, b) => a - b).join(', ')}]`;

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
    diversityText(c, cite, analyses),
    differential && differentialText(c).replace(/\.$/, ` ${cite(differentialRefs(c))}.`),
    figureKeys.length > 0 && `The saved figures use published methods ${cite(figureKeys)}.`,
  ].filter(Boolean).join(' ');
  return { text, refs: cited.map(cited1) };
}
