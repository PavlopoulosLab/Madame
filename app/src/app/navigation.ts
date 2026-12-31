// The one catalogue of views. A group is either a numbered step of the path every analysis follows (load → check →
// explore → compare → report) or a specialist topic under "More analyses". Everything else (menu, page header, step
// footer, search, home page) is derived from it; views.tsx adds the component of each view. No React here, so Node tests
// can import it. Ids are the URL hashes (#differential), used by saved links and sessions: never rename them.

interface View {
  id: string; label: string; blurb: string;
  /** shown inside this page's view switch instead of the menu */
  parent?: string;
  /** extra words for search */
  words?: string;
  /** shows differential-abundance results: the test starts when the view opens */
  tests?: true;
  /** still useful when the filters leave no sample */
  empty?: true;
  /** does not depend on the current analysis settings, so the settings line is left out */
  plain?: true;
}
interface Group { id: string; label: string; blurb: string; step?: number; views: readonly View[] }

const GROUPS = [
  { id: 'load', step: 1, label: 'Load data', blurb: 'Your files, a published study or a tutorial', views: [
    { id: 'data', label: 'Load data', blurb: 'Your files, published studies or tutorials', words: 'import upload files examples tutorial open', empty: true },
    { id: 'public', parent: 'data', label: 'Search MGnify', blurb: 'Find a study that MGnify has analysed and open its tables', words: 'biome keyword public studies', empty: true, plain: true },
  ] },
  { id: 'check', step: 2, label: 'Check data', blurb: 'Are the samples, reads and groups fine?', views: [
    { id: 'check', label: 'Data check', blurb: 'Which samples are left out, what needs a look, and how to deal with it', words: 'depth reads group sizes quality control QC problems verdict', empty: true },
    { id: 'metadata', label: 'Clean up metadata', blurb: 'Find missing values and tidy the names of your groups', words: 'harmonise fields metadata quality harmonize', empty: true },
    { id: 'marker', label: 'Marker genes', blurb: 'Remove host DNA, correct copy numbers and compare ASVs for 16S, 18S and ITS', words: 'chloroplast mitochondria classification confidence amplicon', empty: true },
    { id: 'mapping', label: 'Read mapping', blurb: 'Keep only what the reads really cover, and see how well they mapped', words: 'breadth of coverage length normalisation mapping rate QUAST CoverM', empty: true },
    { id: 'qc', label: 'Contamination', blurb: 'Find contaminants with your blanks and DNA concentrations', words: 'mock community QC contaminants decontam blanks' },
    { id: 'batch', label: 'Batch correction', blurb: 'Remove differences between runs or centres, and keep the biology', words: 'MMUPHin ComBat batch effect' },
    { id: 'absolute', label: 'Absolute abundance', blurb: 'Turn proportions into amounts with a measured load or a spike-in', words: 'flow cytometry qPCR microbial load' },
  ] },
  { id: 'explore', step: 3, label: 'Explore', blurb: 'Who is there, and how diverse?', views: [
    { id: 'composition', label: 'Composition', blurb: 'Which taxa make up each sample?', words: 'stacked bars hierarchy barplot heatmap', tests: true },
    { id: 'krona', parent: 'composition', label: 'Krona', blurb: 'Walk through the taxonomy, from phylum to species', words: 'sunburst' },
    { id: 'core', parent: 'composition', label: 'Core microbiome', blurb: 'Which taxa do most samples share?', words: 'prevalence detection neutral model' },
    { id: 'diversity', label: 'Diversity', blurb: 'How rich is each sample, and how different are the groups?', words: 'alpha richness ordination PERMANOVA Bray–Curtis Aitchison beta PCoA NMDS UniFrac Shannon Chao1 dbRDA PERMDISP ANOSIM MiRKAT' },
    { id: 'types', label: 'Community types', blurb: 'Do the samples fall into a few typical communities?', words: 'Dirichlet multinomial mixtures enterotypes community state types DMM' },
    { id: 'samples', label: 'Sample report', blurb: 'One sample against another, or against all the rest', words: 'compare samples similar' },
    { id: 'taxon', label: 'Taxon explorer', blurb: 'Everything about one taxon: where it occurs, how much, and with whom', words: 'profile prevalence neighbours', tests: true },
  ] },
  { id: 'compare', step: 4, label: 'Compare groups', blurb: 'What differs between groups?', views: [
    { id: 'differential', label: 'Differential abundance', blurb: 'Which taxa differ between two groups, and how sure is it?', words: 'DA ALDEx2 LinDA Wilcoxon volcano FDR what differs', tests: true },
    { id: 'heattree', parent: 'differential', label: 'Heat tree', blurb: 'The differences between the groups on the taxonomic tree', words: 'metacoder cladogram LEfSe', tests: true },
    { id: 'groups', label: 'Several groups', blurb: 'Which taxa differ across three or more groups, and between which pairs?', words: 'global test PERMANOVA time trend Kruskal multigroup pairwise indicator species' },
    { id: 'enrichment', label: 'Enrichment', blurb: 'Are known sets of microbes shifted between your groups?', words: 'BugSigDB traits taxon sets TaxSEA', tests: true },
    { id: 'robustness', label: 'Robustness', blurb: 'Do the findings hold when you filter differently?', words: 'refit robustness explorer sensitivity' },
    { id: 'lists', label: 'Taxon lists', blurb: 'What do several lists of taxa have in common?', words: 'UpSet Venn overlap', tests: true, empty: true },
  ] },
  { id: 'report', step: 5, label: 'Report & export', blurb: 'Methods text, figures, tables and code', views: [
    { id: 'code', label: 'Methods & exports', blurb: 'Text, figures, tables and code for your paper', words: 'R Python export download scripts publication figures methods manuscript archive zip R Python code', tests: true },
    { id: 'storms', label: 'Reporting checklist', blurb: 'What reviewers look for, filled in from your data', words: 'STORMS checklist supplement STORMS' },
    { id: 'workflow', label: 'Compare settings', blurb: 'Save a set of settings, change it, and see what the change does', words: 'recipe workflow review branches recipe history', empty: true },
    { id: 'api', label: 'API', blurb: 'Run every analysis from a script', words: 'REST endpoint curl', empty: true, plain: true },
  ] },
  { id: 'network', label: 'Networks & sources', blurb: 'Which taxa go together, and where do they come from?', views: [
    { id: 'network', label: 'Networks', blurb: 'Which taxa rise and fall together?', words: 'co-occurrence CLR correlation proportionality differential network SparCC correlations cooccurrence', tests: true },
    { id: 'patterns', parent: 'network', label: 'Pattern search', blurb: 'Which taxa follow a chosen taxon, a measurement or a trend?', words: 'correlation numeric variable' },
    { id: 'sources', label: 'Source tracking', blurb: 'How much of each sample comes from the blanks, the mother or the environment?', words: 'FEAST SourceTracker' },
  ] },
  { id: 'prediction', label: 'Prediction & planning', blurb: 'Predict a group, and plan the next study', views: [
    { id: 'ml', label: 'Prediction', blurb: 'Can the microbiome tell your groups apart?', words: 'cross-validated feature weights machine learning random forest classifier ROC balance' },
    { id: 'power', label: 'Sample size', blurb: 'How many samples does the next study need?', words: 'pilot fold change power' },
  ] },
  { id: 'time', label: 'Time & studies', blurb: 'Change over time and across studies', views: [
    { id: 'longitudinal', label: 'Over time', blurb: 'How does each person change over time?', words: 'trajectories volatility baseline longitudinal repeated measures' },
    { id: 'meta', label: 'Meta-analysis', blurb: 'Do several studies agree?', words: 'random effects cohorts', empty: true },
  ] },
  { id: 'functions', label: 'Functions & resistance', blurb: 'Pathways, genes and antibiotic resistance', views: [
    { id: 'functions', label: 'Pathways & genes', blurb: 'What can the community do, and who does it?', words: 'HUMAnN PICRUSt2 gene families KEGG EC MetaCyc', tests: true },
    { id: 'resistome', label: 'Antibiotic resistance', blurb: 'Which resistance genes are there, and which genomes carry them?', words: 'antimicrobial resistance genes drug class mechanism plasmid CARD RGI AMRFinderPlus AMR ARG resistome' },
  ] },
  { id: 'genomes', label: 'Genomes & strains', blurb: 'Assembled genomes and strain sharing', views: [
    { id: 'mags', label: 'Assembled genomes', blurb: 'How good are your genomes, what is new, and how fast do they grow?', words: 'CheckM2 MIMAG GTDB-Tk DRAM growth rate dRep CoPTR MAGs bins', empty: true },
    { id: 'strains', label: 'Strains', blurb: 'Who shares strains with whom?', words: 'StrainPhlAn inStrain transmission mother infant household donor recipient persistence' },
  ] },
  { id: 'virome', label: 'Viruses & CRISPR', blurb: 'Viruses, their hosts and immunity', views: [
    { id: 'virome', label: 'Viruses', blurb: 'Which viruses are there, and whom do they infect?', words: 'viral OTU ICTV CheckV geNomad iPHoP hosts lifestyle vOTUs phage', tests: true },
    { id: 'crispr', label: 'CRISPR & proviruses', blurb: 'Which hosts met which viruses before?', words: 'CRISPR arrays Cas spacer immunity provirus prophage' },
  ] },
  { id: 'integration', label: 'Multi-omics', blurb: 'Link taxa to metabolites or host genes', views: [
    { id: 'integration', label: 'Multi-omics', blurb: 'Which taxa go with metabolites, host genes or another table?', words: 'second table Procrustes Mantel multiomics sPLS metabolomics', tests: true, empty: true },
  ] },
  { id: 'help', label: 'Help', blurb: 'File formats, tutorials and methods', views: [
    { id: 'help', label: 'Help', blurb: 'File formats with examples, every analysis explained, and answers to common questions', words: 'glossary FAQ getting started', empty: true, plain: true },
    { id: 'about', label: 'About MADAME', blurb: 'What it is, who makes it, and its publication', words: 'publication paper cite citation last update version authors contact source code', empty: true, plain: true },
  ] },
] as const satisfies readonly Group[];

export type TabId = 'home' | (typeof GROUPS)[number]['views'][number]['id'];
export type GroupId = (typeof GROUPS)[number]['id'];
export interface TabDef { id: TabId; label: string; blurb: string; parent?: TabId }
export interface NavGroup { id: GroupId; label: string; blurb: string; step?: number; tabs: TabDef[] }

/** every group with its views, in menu order */
export const WORKSPACE: NavGroup[] = GROUPS.map(({ views, ...g }) => ({ ...g, tabs: [...views] as TabDef[] }));
export const STEPS = WORKSPACE.filter((g): g is NavGroup & { step: number } => g.step !== undefined);
export const MORE = WORKSPACE.filter((g) => g.step === undefined && g.id !== 'help');

const HOME: TabDef = { id: 'home', label: 'Home', blurb: 'Overview and quick start' };
export const TABS: readonly TabDef[] = [HOME, ...WORKSPACE.flatMap((g) => g.tabs)];
const byId = new Map(TABS.map((t) => [t.id, t]));
const flags = new Map<string, View>(GROUPS.flatMap((g) => g.views as readonly View[]).map((v) => [v.id, v]));

export const viewOf = (tab: TabId): TabDef => byId.get(tab) ?? HOME;
export const workspaceOf = (tab: TabId) => WORKSPACE.find((g) => g.tabs.some((t) => t.id === tab));
export const workflowGroup = (tab: TabId): GroupId | 'start' => workspaceOf(tab)?.id ?? 'start';
/** the page a view belongs to (itself, unless it lives in another page's view switch) */
export const parentOf = (tab: TabId): TabId => viewOf(tab).parent ?? tab;
/** the views of a page (itself first), for its view switch */
export const viewsOf = (tab: TabId): TabDef[] => { const p = parentOf(tab); return TABS.filter((t) => t.id === p || t.parent === p); };
export const needsDifferential = (tab: TabId) => !!flags.get(tab)?.tests;
export const worksEmpty = (tab: TabId) => !!flags.get(tab)?.empty;
export const isPlain = (tab: TabId) => !!flags.get(tab)?.plain;

export function tabFromHash(hash: string): TabId {
  const h = hash.replace('#', '').split('/')[0]; // #help/<topic> opens Help at a topic
  return byId.has(h as TabId) ? (h as TabId) : 'home';
}

// ---------- the guided path ----------
/** The pages a first analysis goes through; the footer of every page offers the next one. */
export const PATH: readonly TabId[] = ['data', 'check', 'composition', 'diversity', 'differential', 'code'];

/** Previous and next page of the path. A page off the path (a tool of a step) goes on with the step after its own;
 * specialist topics lead to the report. */
export function neighbours(tab: TabId): { back?: TabId; next?: TabId } {
  const page = parentOf(tab), i = PATH.indexOf(page);
  if (i >= 0) return { back: PATH[i - 1], next: PATH[i + 1] };
  const step = workspaceOf(page)?.step;
  if (step === undefined) return page === 'home' || workspaceOf(page)?.id === 'help' ? {} : { next: 'code' };
  const own = PATH.filter((t) => workspaceOf(t)?.step === step), last = PATH.indexOf(own[own.length - 1]);
  return { back: own[own.length - 1], next: PATH[last + 1] };
}

// ---------- which views have data ----------
/** Whether the loaded dataset carries the data a specialist view needs (the others are listed with "needs data"). */
export function moduleHasData(tab: TabId, ds: { kind?: string; contrib?: unknown; mags?: unknown; virome?: unknown; omics?: unknown[]; strains?: unknown; resistome?: unknown; crispr?: unknown }): boolean {
  switch (tab) {
    case 'functions': return ds.kind === 'functions' || !!ds.contrib;
    case 'mags': return !!ds.mags;
    case 'virome': return ds.kind === 'virome' || !!ds.virome;
    case 'integration': return !!ds.omics?.length;
    case 'strains': return !!ds.strains;
    case 'resistome': return !!ds.resistome;
    case 'crispr': return !!ds.crispr || Object.values((ds.virome as Record<string, { provirus?: boolean }> | undefined) ?? {}).some((v) => v.provirus);
    default: return true;
  }
}

// ---------- search ----------
const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const index = new Map(TABS.map((t) => [t.id, normalize([t.label, t.id, t.blurb, flags.get(t.id)?.words, workspaceOf(t.id)?.label].join(' '))]));
export function matchesTool(id: TabId, query: string) {
  return normalize(query).split(' ').every((word) => index.get(id)?.includes(word));
}
