// Analyses that share a page, for Find: a test such as PERMANOVA exists in several forms, and each form has its own
// section. `section` is the start of the section's title as the page shows it; `subtab` the tab that holds it.
import type { TabId } from './navigation';

export interface Place { tab: TabId; subtab?: string; section?: string }
export interface Topic extends Place { label: string; /** what this form answers */ detail: string; words?: string; /** works only with a design formula */ design?: true }

export const TOPICS: readonly Topic[] = [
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
  { label: 'Volcano plot', detail: 'Effect against evidence for every taxon', tab: 'differential', section: 'Volcano plot' },
  { label: 'Consensus of methods', detail: 'How the methods vote, and what they are', tab: 'differential', section: 'How sure is this', words: 'voting robust rank aggregation ALDEx2 LinDA agreement' },
  { label: 'LEfSe', detail: 'LDA scores of the taxa that mark a group', tab: 'heattree', subtab: 'LEfSe scores', section: 'LEfSe', words: 'LDA effect size biomarkers' },
  { label: 'Cladogram', detail: 'The differences on a circular tree', tab: 'heattree', subtab: 'Cladogram', section: 'Cladogram' },
  { label: 'Indicator taxa (IndVal)', detail: 'Which taxa mark each group?', tab: 'groups', subtab: 'Indicator taxa', section: 'Which taxa mark each group', words: 'indicator species indicspecies' },
  { label: 'Group × time', detail: 'Do the groups change differently over time?', tab: 'groups', subtab: 'Over time', section: 'Do the groups change differently', words: 'interaction slopes mixed' },
  { label: 'Replication in the literature', detail: 'Which of your hits were published before?', tab: 'enrichment', subtab: 'Published studies', section: 'Replication in the literature', words: 'BugSigDB signatures' },
  { label: 'Random forest', detail: 'Predict the group from the taxa', tab: 'ml', subtab: 'Random forest', words: 'classifier' },
  { label: 'Log-ratio signature', detail: 'Two sets of taxa whose balance separates the groups', tab: 'ml', subtab: 'Log-ratio signature', section: 'Log-ratio signature', words: 'coda4microbiome balance' },
  { label: 'Hub taxa', detail: 'The best connected taxa of the network', tab: 'network', section: 'Hubs' },
  { label: 'Tables to download', detail: 'Counts, taxonomy, metadata, CLR values', tab: 'code', section: 'Single tables', words: 'export tsv' },
  { label: 'R and Python script', detail: 'Repeat the analysis on your computer', tab: 'code', section: 'R script', words: 'code' },
  { label: 'Manuscript draft', detail: 'Methods and results as text', tab: 'workflow', section: 'Manuscript draft', words: 'paper' },
];
