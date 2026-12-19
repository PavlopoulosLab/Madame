// Navigation grouped by theme, in the order an analysis runs: load, check and correct the data → explore what is there
// and who lives together → compare groups → time, replication and study size → functions → genomes and viruses →
// report. Inside a section, an optional `group` caption separates runs of related tabs in the second menu row. A
// module whose data are not loaded stays visible but dimmed, so it can still be opened to add files or load an example.
// The URL hash names the view (#differential, #ml, …), so old links keep working when views move between sections.

export const SECTIONS = [
  {
    id: 'start', label: 'Home', question: '', blurb: '',
    tabs: [
      { id: 'home', label: 'Home', blurb: 'Overview and quick start' },
    ],
  },
  {
    id: 'data', label: 'Data', question: 'Load, check and correct', blurb: 'Load your data or an example, check its quality and correct it',
    tabs: [
      { id: 'data', label: 'Load data', group: 'Load', blurb: 'Your files, real published datasets or tutorial datasets; then inspect samples and depth' },
      { id: 'public', label: 'Public studies', group: 'Load', parent: 'data', blurb: 'Search MGnify\'s analysed studies by keyword and biome and load their tables' },
      { id: 'metadata', label: 'Metadata quality', blurb: 'Inspect missing values and create harmonized fields' },
      { id: 'marker', label: 'Marker genes', group: 'Check quality', blurb: '16S / 18S / ITS: chloroplast and mitochondria removal, classification confidence, 16S copy-number correction, ASV matching across studies' },
      { id: 'mapping', label: 'Read mapping', group: 'Check quality', blurb: 'Breadth-of-coverage detection filter, length normalisation, mapping rates and QUAST statistics' },
      { id: 'qc', label: 'Contamination', group: 'Check quality', blurb: 'decontam-style contaminant detection and mock-community checks' },
      { id: 'absolute', label: 'Absolute abundance', group: 'Correct', blurb: 'Microbial load from flow cytometry, qPCR or spike-ins: absolute abundances, load by group, and differences in amount vs proportion' },
      { id: 'batch', label: 'Batch correction', group: 'Correct', blurb: 'Remove technical batch effects while protecting biological variables (MMUPHin)' },
    ],
  },
  {
    id: 'what', label: 'Explore', question: 'What is there, and who lives together?', blurb: 'Who is in the communities, how diverse they are, which types and networks they form, and where the microbes come from',
    tabs: [
      { id: 'composition', label: 'Composition', group: 'Who is there', blurb: 'Stacked bars, heatmaps and hierarchies' },
      { id: 'krona', label: 'Krona', group: 'Who is there', parent: 'composition', blurb: 'Interactive taxonomic sunburst' },
      { id: 'core', label: 'Core microbiome', group: 'Who is there', parent: 'composition', blurb: 'Taxa present in most samples: prevalence × detection, per group and shared' },
      { id: 'samples', label: 'Sample report', blurb: 'Compare samples, rank taxa and explore community similarity' },
      { id: 'taxon', label: 'Taxon explorer', blurb: 'Profiles, group prevalence, abundance and neighbours' },
      { id: 'diversity', label: 'Diversity', group: 'Who is there', blurb: 'Alpha diversity, richness estimates, ordinations and PERMANOVA' },
      { id: 'types', label: 'Community types', group: 'Who is there', blurb: 'Dirichlet-multinomial mixtures: enterotypes and community state types' },
      { id: 'network', label: 'Networks', group: 'Links & sources', blurb: 'Co-occurrence networks (SparCC, CLR correlation, proportionality) and differential networks' },
      { id: 'patterns', label: 'Pattern search', group: 'Links & sources', parent: 'network', blurb: 'Taxa that follow a chosen taxon, a numeric variable or a trend across groups' },
      { id: 'sources', label: 'Source tracking', group: 'Links & sources', blurb: 'FEAST: how much of each sample comes from each source (blanks, mother, environment)' },
    ],
  },
  {
    id: 'differs', label: 'Compare', question: 'What differs, and what does it mean?', blurb: 'Test groups or variables, interpret the hits and predict the outcome',
    tabs: [
      { id: 'differential', label: 'Differential abundance', group: 'Test', blurb: 'Several methods, consensus, design formulas and R packages' },
      { id: 'heattree', label: 'Heat tree', group: 'Test', parent: 'differential', blurb: 'Taxonomic trees coloured by abundance or by change between groups' },
      { id: 'robustness', label: 'Robustness explorer', blurb: 'Refit independent comparisons across filtering choices' },
      { id: 'groups', label: 'Several groups', group: 'Test', blurb: 'Global and pairwise tests across three or more groups, pairwise PERMANOVA, and group × time trends' },
      { id: 'enrichment', label: 'Enrichment', group: 'Interpret & predict', blurb: 'Taxon-set enrichment against BugSigDB and traits' },
      { id: 'lists', label: 'Taxon lists', group: 'Interpret & predict', blurb: 'Compare saved taxon lists with UpSet and Venn plots' },
      { id: 'ml', label: 'Prediction', group: 'Interpret & predict', blurb: 'Cross-validated classifiers, ROC curves and feature weights' },
    ],
  },
  {
    id: 'time', label: 'Time & studies', question: 'How does it change, does it replicate, how many samples?', blurb: 'Follow subjects over time, combine cohorts and plan the next study',
    tabs: [
      { id: 'longitudinal', label: 'Over time', blurb: 'Trajectories, volatility and distances to baseline' },
      { id: 'meta', label: 'Meta-analysis', blurb: 'Random-effects meta-analysis across cohorts' },
      { id: 'power', label: 'Sample size', blurb: 'How many samples per group to detect a fold change or the observed community difference, using these data as a pilot' },
    ],
  },
  {
    id: 'modules', label: 'Functions', question: 'What can the community do?', blurb: 'Functional profiles, resistance genes and links to metabolites or host genes',
    tabs: [
      { id: 'functions', label: 'Pathways & genes', blurb: 'Pathway and gene-family profiles (HUMAnN, PICRUSt2) and the taxa that contribute to them' },
      { id: 'resistome', label: 'Antibiotic resistance', blurb: 'Antimicrobial resistance genes by drug class and mechanism, group comparisons, genes on plasmids and the genomes that carry them' },
      { id: 'integration', label: 'Multi-omics', blurb: 'Link taxa to metabolites, host genes or any second table' },
    ],
  },
  {
    id: 'genomes', label: 'Genomes & viruses', question: 'Which genomes, strains and viruses are there?', blurb: 'Assembled genomes, strain sharing, viruses and CRISPR immunity',
    tabs: [
      { id: 'mags', label: 'Assembled genomes', group: 'Genomes', blurb: 'Genome quality (CheckM2, MIMAG), novelty (GTDB-Tk), metabolic potential (DRAM) and growth rates' },
      { id: 'strains', label: 'Strains', group: 'Genomes', blurb: 'Strain sharing and transmission (mother–infant, household, donor–recipient) and persistence within people, from StrainPhlAn or inStrain' },
      { id: 'virome', label: 'Viruses', group: 'Viruses', blurb: 'Viral OTUs: ICTV taxonomy, CheckV quality, predicted hosts, lifestyles and virus–host coupling' },
      { id: 'crispr', label: 'CRISPR & proviruses', group: 'Viruses', blurb: 'CRISPR arrays and Cas systems of the hosts, spacer–virus matches (who is immune to whom), spacer sharing between samples, and integrated or induced proviruses' },
    ],
  },
  {
    id: 'report', label: 'Reproduce', question: 'Report, rerun and reuse', blurb: 'Fill the reporting checklist and reproduce the analysis elsewhere',
    tabs: [
      { id: 'storms', label: 'Reporting checklist', blurb: 'The microbiome reporting checklist, filled from your data and settings, with notes for the rest; export for the supplement' },
      { id: 'workflow', label: 'Workflow review', blurb: 'Compare settings, reuse recipes and draft results' },
      { id: 'code', label: 'R / Python code', blurb: 'Analysis ZIP, tables and example scripts' },
      { id: 'api', label: 'API', blurb: 'Interactive REST API explorer' },
    ],
  },
  {
    id: 'help', label: 'Help', question: 'How it works', blurb: 'Getting started, input formats, every analysis, FAQ',
    tabs: [
      { id: 'help', label: 'Help', blurb: 'Getting started, input file formats with examples, every analysis explained, FAQ and glossary' },
    ],
  },
] as const;

type Section = (typeof SECTIONS)[number];
export type SectionId = Section['id'];
export type TabId = Section['tabs'][number]['id'];
export interface TabDef { id: TabId; label: string; blurb: string; parent?: TabId; /** thematic caption that separates runs of tabs in the second menu row */ group?: string }

/** Cross-links shown at the end of a section's second row, for views that live in another section but are often
 * looked for here (sample size is planned from a comparison, but belongs with study design under Time & studies). */
export const RELATED: Partial<Record<SectionId, { id: TabId; label: string; caption: string }[]>> = {
  differs: [{ id: 'power', label: 'Sample size ↗', caption: 'Planning a study?' }],
};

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

const specialist = new Set<string>(['marker','mapping','absolute','batch','types','network','patterns','sources','enrichment','ml','api']);
const bucket = (t:TabDef) => {
  const id = sectionOf(t.id).id;
  if (['time','modules','genomes'].includes(id) || specialist.has(t.parent ?? t.id)) return 'advanced';
  if (id==='data' && (t.parent ?? t.id)!=='data') return 'check';
  return id;
};
export const workflowGroup = (tab:TabId) => bucket(TABS.find(t=>t.id===tab)!);
export const WORKSPACE = (['start','data','check','what','differs','report','advanced','help'] as const).map(id=>{
  const base=SECTIONS.find(s=>s.id===(id==='check'?'data':id==='advanced'?'modules':id))!;
  const label=({data:'Load',check:'Check',report:'Report',advanced:'Advanced'} as Record<string,string>)[id]??base.label;
  const question=id==='advanced'?'Specialist analyses and study designs':id==='check'?'Check metadata and contamination':id==='data'?'Load files or examples':base.question;
  return {id,label,question,icon:base.id,tabs:TABS.filter(t=>bucket(t)===id)};
});
