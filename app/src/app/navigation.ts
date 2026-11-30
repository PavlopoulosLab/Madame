// Thematic navigation: every view belongs to one section, shown as a two-level menu.
// The URL hash names the view (#differential, #ml, …), so old links keep working.

export const SECTIONS = [
  {
    id: 'start', label: 'Home', blurb: '',
    tabs: [{ id: 'home', label: 'Home', blurb: 'Overview and quick start' }],
  },
  {
    id: 'data', label: 'Data', blurb: 'Bring data in and check it before analysing',
    tabs: [
      { id: 'data', label: 'Import', blurb: 'Upload tables and metadata, browse the taxonomy' },
      { id: 'public', label: 'Public studies', blurb: 'Find studies with SRAscout and import MGnify analyses' },
      { id: 'mapping', label: 'Mapping & assembly QC', blurb: 'Breadth-of-coverage detection filter, length normalisation, mapping rates and QUAST statistics' },
      { id: 'batch', label: 'Batch correction', blurb: 'Remove technical batch effects while protecting biological variables (MMUPHin)' },
      { id: 'qc', label: 'Contamination QC', blurb: 'decontam-style contaminant detection and mock-community checks' },
    ],
  },
  {
    id: 'explore', label: 'Explore', blurb: 'Describe the communities: who is there, how much, how diverse',
    tabs: [
      { id: 'composition', label: 'Composition', blurb: 'Stacked bars, heatmaps and hierarchies' },
      { id: 'krona', label: 'Krona', blurb: 'Interactive taxonomic sunburst' },
      { id: 'diversity', label: 'Diversity', blurb: 'Alpha diversity, ordination and PERMANOVA' },
      { id: 'heattree', label: 'Heat tree', blurb: 'Taxonomic trees coloured by abundance or change' },
      { id: 'network', label: 'Network', blurb: 'Co-occurrence networks (SparCC, CLR correlation, proportionality) and differential networks' },
      { id: 'types', label: 'Community types', blurb: 'Dirichlet-multinomial mixtures: enterotypes and community state types' },
      { id: 'mags', label: 'MAGs', blurb: 'Genome quality (CheckM2, MIMAG), novelty (GTDB-Tk), metabolic potential (DRAM) and growth rates' },
      { id: 'virome', label: 'Virome', blurb: 'Viral OTUs: ICTV taxonomy, CheckV quality, predicted hosts, lifestyles and virus–host coupling' },
      { id: 'functions', label: 'Functions', blurb: 'Pathway and gene-family profiles (HUMAnN, PICRUSt2) and the taxa that contribute to them' },
    ],
  },
  {
    id: 'compare', label: 'Compare', blurb: 'Test groups or variables, interpret the hits, predict the outcome',
    tabs: [
      { id: 'differential', label: 'Differential abundance', blurb: 'Several methods, consensus, design formulas and R packages' },
      { id: 'enrichment', label: 'Enrichment', blurb: 'Taxon-set enrichment against BugSigDB and traits' },
      { id: 'ml', label: 'Machine learning', blurb: 'Cross-validated classifiers, ROC curves and feature weights' },
    ],
  },
  {
    id: 'studies', label: 'Integrate', blurb: 'Combine data types, time points and studies',
    tabs: [
      { id: 'integration', label: 'Multi-omics', blurb: 'Link taxa to metabolites, host genes or any second table' },
      { id: 'sources', label: 'Source tracking', blurb: 'FEAST: how much of each sample comes from each source (blanks, mother, environment)' },
      { id: 'longitudinal', label: 'Longitudinal', blurb: 'Trajectories, volatility and distances to baseline' },
      { id: 'meta', label: 'Meta-analysis', blurb: 'Random-effects meta-analysis across cohorts' },
    ],
  },
  {
    id: 'reproduce', label: 'Lists & reproduce', blurb: 'Collect taxon lists and rerun the analysis elsewhere',
    tabs: [
      { id: 'lists', label: 'Lists', blurb: 'Compare saved taxon lists with UpSet and Venn plots' },
      { id: 'report', label: 'Report', blurb: 'Figures you pinned, an auto-written methods paragraph and references: HTML or PDF' },
      { id: 'code', label: 'R / Python code', blurb: 'Scripts that reproduce this analysis' },
      { id: 'api', label: 'API', blurb: 'Interactive REST API explorer' },
    ],
  },
] as const;

type Section = (typeof SECTIONS)[number];
export type SectionId = Section['id'];
export type TabId = Section['tabs'][number]['id'];
export interface TabDef { id: TabId; label: string; blurb: string }

/** every view, in menu order */
export const TABS: readonly TabDef[] = SECTIONS.flatMap((s) => s.tabs as readonly TabDef[]);

export function sectionOf(tab: TabId) {
  return SECTIONS.find((s) => (s.tabs as readonly TabDef[]).some((t) => t.id === tab)) ?? SECTIONS[0];
}

export function tabFromHash(hash: string): TabId {
  const h = hash.replace('#', '');
  return TABS.find((t) => t.id === h)?.id ?? 'home';
}
