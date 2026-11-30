// Navigation grouped by the question each analysis answers (not by when it was added), in the order an analysis runs:
// load and check the data → what is there → what differs → how it is organised → time and studies → report.
// Data-type modules (functions, MAGs, viruses, multi-omics) form their own section; a module whose data are not
// loaded stays visible but dimmed, so it can still be opened to add files or load an example.
// The URL hash names the view (#differential, #ml, …), so old links keep working.

export const SECTIONS = [
  {
    id: 'start', label: 'Home', question: '', blurb: '',
    tabs: [{ id: 'home', label: 'Home', blurb: 'Overview and quick start' }],
  },
  {
    id: 'data', label: 'Data', question: 'Load and check', blurb: 'Load your data or an example, then check its quality',
    tabs: [
      { id: 'data', label: 'Load', blurb: 'Your files, real published datasets or tutorial datasets; then inspect samples and depth' },
      { id: 'public', label: 'Public studies', parent: 'data', blurb: 'Search MGnify\'s analysed studies by keyword and biome and load their tables' },
      { id: 'marker', label: 'Marker genes', blurb: '16S / 18S / ITS: chloroplast and mitochondria removal, classification confidence, 16S copy-number correction, ASV matching across studies' },
      { id: 'mapping', label: 'Mapping QC', blurb: 'Breadth-of-coverage detection filter, length normalisation, mapping rates and QUAST statistics' },
      { id: 'qc', label: 'Contamination', blurb: 'decontam-style contaminant detection and mock-community checks' },
      { id: 'absolute', label: 'Absolute abundance', blurb: 'Microbial load from flow cytometry, qPCR or spike-ins: absolute abundances, load by group, and differences in amount vs proportion' },
      { id: 'batch', label: 'Batch correction', blurb: 'Remove technical batch effects while protecting biological variables (MMUPHin)' },
    ],
  },
  {
    id: 'what', label: 'Describe', question: 'What is there?', blurb: 'Who is in the communities, how much, how diverse',
    tabs: [
      { id: 'composition', label: 'Composition', blurb: 'Stacked bars, heatmaps and hierarchies' },
      { id: 'krona', label: 'Krona', parent: 'composition', blurb: 'Interactive taxonomic sunburst' },
      { id: 'core', label: 'Core microbiome', parent: 'composition', blurb: 'Taxa present in most samples: prevalence × detection, per group and shared' },
      { id: 'diversity', label: 'Diversity', blurb: 'Alpha diversity, richness estimates, ordinations and PERMANOVA' },
    ],
  },
  {
    id: 'differs', label: 'Compare', question: 'What differs?', blurb: 'Test groups or variables, interpret the hits, predict the outcome',
    tabs: [
      { id: 'differential', label: 'Differential abundance', blurb: 'Several methods, consensus, design formulas and R packages' },
      { id: 'groups', label: 'Several groups', blurb: 'Global and pairwise tests across three or more groups, pairwise PERMANOVA, and group × time trends' },
      { id: 'heattree', label: 'Heat tree', parent: 'differential', blurb: 'Taxonomic trees coloured by abundance or by change between groups' },
      { id: 'enrichment', label: 'Enrichment', blurb: 'Taxon-set enrichment against BugSigDB and traits' },
      { id: 'power', label: 'Power & sample size', blurb: 'How many samples per group to detect a fold change or the observed community difference, using these data as a pilot' },
      { id: 'ml', label: 'Prediction', blurb: 'Cross-validated classifiers, ROC curves and feature weights' },
    ],
  },
  {
    id: 'organised', label: 'Structure', question: 'Who lives together, and where do they come from?', blurb: 'Who co-occurs, which community types exist, where the microbes come from',
    tabs: [
      { id: 'network', label: 'Networks', blurb: 'Co-occurrence networks (SparCC, CLR correlation, proportionality) and differential networks' },
      { id: 'patterns', label: 'Pattern search', parent: 'network', blurb: 'Taxa that follow a chosen taxon, a numeric variable or a trend across groups' },
      { id: 'types', label: 'Community types', blurb: 'Dirichlet-multinomial mixtures: enterotypes and community state types' },
      { id: 'sources', label: 'Source tracking', blurb: 'FEAST: how much of each sample comes from each source (blanks, mother, environment)' },
    ],
  },
  {
    id: 'time', label: 'Time & studies', question: 'How does it change, and does it replicate?', blurb: 'Follow subjects over time and combine cohorts',
    tabs: [
      { id: 'longitudinal', label: 'Longitudinal', blurb: 'Trajectories, volatility and distances to baseline' },
      { id: 'meta', label: 'Meta-analysis', blurb: 'Random-effects meta-analysis across cohorts' },
    ],
  },
  {
    id: 'modules', label: 'Data types', question: 'Views for specific data', blurb: 'Views for functional, genome-resolved, viral and multi-omics data',
    tabs: [
      { id: 'functions', label: 'Functions', blurb: 'Pathway and gene-family profiles (HUMAnN, PICRUSt2) and the taxa that contribute to them' },
      { id: 'mags', label: 'MAGs', blurb: 'Genome quality (CheckM2, MIMAG), novelty (GTDB-Tk), metabolic potential (DRAM) and growth rates' },
      { id: 'strains', label: 'Strains', blurb: 'Strain sharing and transmission (mother–infant, household, donor–recipient) and persistence within people, from StrainPhlAn or inStrain' },
      { id: 'resistome', label: 'Resistome', blurb: 'Antimicrobial resistance genes by drug class and mechanism, group comparisons, genes on plasmids and the genomes that carry them' },
      { id: 'crispr', label: 'CRISPR & proviruses', blurb: 'CRISPR arrays and Cas systems of the hosts, spacer–virus matches (who is immune to whom), spacer sharing between samples, and integrated or induced proviruses' },
      { id: 'virome', label: 'Viruses', blurb: 'Viral OTUs: ICTV taxonomy, CheckV quality, predicted hosts, lifestyles and virus–host coupling' },
      { id: 'integration', label: 'Multi-omics', blurb: 'Link taxa to metabolites, host genes or any second table' },
    ],
  },
  {
    id: 'report', label: 'Reproduce', question: 'Rerun and reuse', blurb: 'Save taxon lists and reproduce the analysis elsewhere',
    tabs: [
      { id: 'lists', label: 'Taxon lists', blurb: 'Compare saved taxon lists with UpSet and Venn plots' },
      { id: 'storms', label: 'STORMS checklist', blurb: 'The microbiome reporting checklist, filled from your data and settings, with notes for the rest; export for the supplement' },
      { id: 'code', label: 'R / Python code', blurb: 'Scripts that reproduce this analysis' },
      { id: 'api', label: 'API', blurb: 'Interactive REST API explorer' },
    ],
  },
  {
    id: 'help', label: 'Help', question: 'How it works', blurb: 'Getting started, input formats, every analysis, FAQ',
    tabs: [{ id: 'help', label: 'Help', blurb: 'Getting started, input file formats with examples, every analysis explained, FAQ and glossary' }],
  },
] as const;

type Section = (typeof SECTIONS)[number];
export type SectionId = Section['id'];
export type TabId = Section['tabs'][number]['id'];
export interface TabDef { id: TabId; label: string; blurb: string; parent?: TabId }

/** every view, in menu order */
export const TABS: readonly TabDef[] = SECTIONS.flatMap((s) => s.tabs as readonly TabDef[]);

export function sectionOf(tab: TabId) {
  return SECTIONS.find((s) => (s.tabs as readonly TabDef[]).some((t) => t.id === tab)) ?? SECTIONS[0];
}

/** Some views live inside another page (Krona in Composition, the heat tree in Differential abundance, public
 * studies in Load): they keep their own URL but are reached through that page's view switch, not the menu. */
export const parentOf = (tab: TabId): TabId => TABS.find((t) => t.id === tab)?.parent ?? tab;
/** the views of a page (itself first), for its view switch */
export const viewsOf = (tab: TabId): TabDef[] => { const p = parentOf(tab); return TABS.filter((t) => t.id === p || t.parent === p); };

export function tabFromHash(hash: string): TabId {
  const h = hash.replace('#', '').split('/')[0]; // #help/<topic> opens Help at a topic
  return TABS.find((t) => t.id === h)?.id ?? 'home';
}

/** Whether the loaded dataset carries the data a module needs (modules without data are shown dimmed). */
export function moduleHasData(tab: TabId, ds: { kind?: string; contrib?: unknown; mags?: unknown; virome?: unknown; omics?: unknown[] }): boolean {
  if (tab === 'functions') return ds.kind === 'functions' || !!ds.contrib;
  if (tab === 'mags') return !!ds.mags;
  if (tab === 'virome') return ds.kind === 'virome' || !!ds.virome;
  if (tab === 'integration') return !!ds.omics?.length;
  if (tab === 'strains') return !!(ds as { strains?: unknown }).strains;
  if (tab === 'resistome') return !!(ds as { resistome?: unknown }).resistome;
  if (tab === 'crispr') return !!(ds as { crispr?: unknown }).crispr || Object.values((ds as { virome?: Record<string, { provirus?: boolean }> }).virome ?? {}).some((v) => v.provirus);
  return true;
}
