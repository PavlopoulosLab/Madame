// Analyses that share a page, for Find: a test such as PERMANOVA exists in several forms, and each form has its own
// section. `section` is the start of the section's title as the page shows it; `subtab` the tab that holds it, or the tab
// and then the choice inside it: a button of a row, or an entry of a list marked `subtab-pick`.
import type { TabId } from './navigation';

export { search } from '../features/help/helpTree'; // Find lists the topics of Help too

export interface Place { tab: TabId; /** the part of the page that its address names, as in #data/real */ topic?: string; subtab?: string | string[]; section?: string }
export interface Topic extends Place { label: string; /** what this form answers */ detail: string; words?: string; /** works only with a design formula */ design?: true }

export const TOPICS: readonly Topic[] = [
  { label: 'Featured studies', detail: 'Selected published datasets, ready to open', tab: 'data', topic: 'real', words: 'example studies published real data' },
  { label: 'Guided examples', detail: 'Simulated data, each to learn one kind of analysis', tab: 'data', topic: 'tutorial', words: 'tutorials learn' },
  { label: 'MGnify', detail: 'Studies of all biomes, analysed by EMBL-EBI', tab: 'public', words: 'repository ENA public' },
  { label: 'curatedMetagenomicData', detail: 'Human shotgun studies that can be combined', tab: 'public', topic: 'curated', words: 'repository public cohorts MetaPhlAn' },
  { label: 'Qiita', detail: 'Amplicon studies: search here, download there, open the files', tab: 'public', topic: 'qiita', words: 'repository public' },
  { label: 'GMrepo', detail: 'Human gut metagenomes by disease: download there, rearrange, open the files', tab: 'public', topic: 'gmrepo', words: 'repository public' },
  { label: 'PERMANOVA, overall', detail: 'Do the groups differ as whole communities? Beside the ordination', tab: 'beta', section: 'Beta diversity', words: 'adonis' },
  { label: 'PERMANOVA, one variable at a time', detail: 'How much of the variation does each metadata variable explain on its own?', tab: 'drivers', section: 'Variance explained by metadata', words: 'adonis envfit R2 metadata' },
  { label: 'PERMANOVA, adjusted for metadata', detail: 'The groups with covariates in the model. Needs a design formula', tab: 'drivers', section: 'PERMANOVA for the design', design: true, words: 'adonis covariates confounders marginal' },
  { label: 'PERMANOVA, pairwise', detail: 'Three or more groups: which pairs differ?', tab: 'groups', subtab: 'Whole communities', section: 'Do whole communities differ', words: 'adonis post hoc' },
  { label: 'Power of PERMANOVA', detail: 'How many samples show a difference between whole communities?', tab: 'power', subtab: 'Whole community', section: 'Samples needed to see the community difference', words: 'sample size' },
  { label: 'Dispersion test (PERMDISP)', detail: 'Do the groups differ in spread rather than in position?', tab: 'beta', section: 'Dispersion test', words: 'betadisper homogeneity' },
  { label: 'ANOSIM and MiRKAT', detail: 'Is the whole community associated with a variable?', tab: 'drivers', section: 'Community association tests', words: 'kernel association tests' },
  { label: 'Distance-based RDA', detail: 'An ordination constrained by metadata', tab: 'drivers', section: 'Distance-based RDA', words: 'dbRDA capscale constrained ordination' },
  { label: 'Ordination: PCoA and NMDS', detail: 'A map of the samples by their distances', tab: 'beta', section: 'Beta diversity', words: 'principal coordinates multidimensional scaling' },
  { label: 'Robust Aitchison PCA', detail: 'An ordination for sparse data, with the taxa behind it', tab: 'beta', section: 'Robust Aitchison PCA', words: 'RPCA DEICODE biplot' },
  { label: 'Sample clustering', detail: 'A tree of the samples', tab: 'beta', section: 'Sample clustering', words: 'dendrogram hierarchical UPGMA' },
  { label: 'Richness estimates', detail: 'How many taxa are there, also those that were not seen?', tab: 'diversity', section: 'Richness estimation', words: 'breakaway betta' },
  { label: 'Rarefaction curves', detail: 'Was the sequencing deep enough?', tab: 'check', section: 'Rarefaction curves', words: 'depth saturation' },
  { label: 'Samples left out or excluded', detail: 'Tick the samples to analyse', tab: 'check', section: 'Samples and metadata', words: 'exclude outliers remove samples' },
  { label: 'Abundance heatmap', detail: 'Taxa by samples, with clustering', tab: 'composition', section: 'Heatmap' },
  { label: 'Neutral community model', detail: 'Advanced: which taxa are more or less common than chance explains?', tab: 'core', section: 'Advanced: neutral community model', words: 'Sloan' },
  { label: 'Volcano plot', detail: 'Effect against evidence for every taxon', tab: 'differential', subtab: 'Volcano', section: 'Volcano plot' },
  { label: 'Consensus of methods', detail: 'How the methods vote, and what they are', tab: 'differential', section: 'Detailed methods', words: 'voting robust rank aggregation ALDEx2 LinDA agreement' },
  { label: 'Agreement between methods', detail: 'Which methods find the same taxa? An UpSet plot, by direction', tab: 'differential', subtab: 'Overlap', section: 'Agreement between methods', words: 'UpSet overlap intersection conflicting directions venn' },
  { label: 'Prevalence in two groups', detail: 'The share of samples with a taxon, or its abundance, side by side', tab: 'differential', subtab: 'Prevalence', section: 'Compare prevalence and abundance', words: 'dumbbell dot plot presence detection' },
  { label: 'Samples that a model can use', detail: 'How many samples are left with each metadata field?', tab: 'check', section: 'How many samples can be analysed', words: 'missing values metadata coverage complete cases covariates' },
  { label: 'LEfSe', detail: 'LDA scores of the taxa that mark a group', tab: 'heattree', subtab: 'LEfSe scores', section: 'LEfSe', words: 'LDA effect size biomarkers' },
  { label: 'Cladogram', detail: 'The differences on a circular tree', tab: 'heattree', subtab: 'Cladogram', section: 'Cladogram' },
  { label: 'Indicator taxa (IndVal)', detail: 'Which taxa mark each group?', tab: 'groups', subtab: 'Indicator taxa', section: 'Which taxa mark each group', words: 'indicator species indicspecies' },
  { label: 'Group × time', detail: 'Do the groups change differently over time?', tab: 'groups', subtab: 'Over time', section: 'Do the groups change differently', words: 'interaction slopes mixed' },
  { label: 'Replication in the literature', detail: 'Which of your hits were published before?', tab: 'enrichment', subtab: 'Published studies', section: 'Replication in the literature', words: 'BugSigDB signatures' },
  { label: 'Random forest', detail: 'Predict the group from the taxa', tab: 'ml', subtab: ['Classification', 'Random forest'], section: 'Can the microbiome predict', words: 'classifier' },
  { label: 'Log-ratio signature', detail: 'Two sets of taxa whose balance separates the groups', tab: 'ml', subtab: ['Classification', 'Log-ratio signature'], section: 'Can the microbiome predict', words: 'coda4microbiome balance' },
  { label: 'Compare models', detail: 'Several classifiers on the same samples and splits', tab: 'ml', subtab: 'Compare models', words: 'lasso elastic net ridge forest svm support vector boosting auroc calibration brier' },
  { label: 'Parameters of the models', detail: 'Automatic, searched or fixed values for every classifier', tab: 'ml', subtab: 'Compare models', words: 'hyperparameter tuning lambda alpha cost gamma trees mtry depth learning rate threshold calibration' },
  { label: 'Does the microbiome add to the metadata?', detail: 'Prediction from metadata, from the microbiome and from both', tab: 'ml', subtab: ['Compare models', 'Microbiome versus metadata'], section: 'Does the microbiome add', words: 'age sex confounder incremental added value predictive information' },
  { label: 'Candidate biomarkers', detail: 'Which taxa do several models rely on, and how steadily?', tab: 'ml', subtab: 'Candidate biomarkers', words: 'models importance stability ranking signature UpSet' },
  { label: 'Cross-study validation', detail: 'Does a model that learned from some studies predict another one?', tab: 'ml', subtab: 'Cross-study validation', words: 'leave one study out cohort transfer external' },
  { label: 'Hub taxa', detail: 'The best connected taxa of the network', tab: 'network', section: 'Hubs' },
  { label: 'Tables to download', detail: 'Counts, taxonomy, metadata, CLR values', tab: 'code', section: 'Single tables', words: 'export tsv' },
  { label: 'R and Python script', detail: 'Repeat the analysis on your computer', tab: 'code', section: 'R script', words: 'code' },
  { label: 'Manuscript draft', detail: 'Methods and results as text', tab: 'workflow', section: 'Manuscript draft', words: 'paper' },
];
