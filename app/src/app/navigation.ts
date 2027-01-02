// The one catalogue of views. A group is either a numbered step of the path every analysis follows (load → check →
// explore → compare → report) or a topic under "Advanced analyses". Every page has exactly one place; a step only names
// related pages of other groups. Everything else (menu, page header, step footer, search, home page) is derived from it;
// views.tsx adds the component of each view. No React here, so Node tests can import it. Ids are the URL hashes
// (#differential), used by saved links and sessions: never rename them.

import { offered } from './postponed';

interface View {
  id: string; label: string; blurb: string;
  /** the name where the group around it is not in sight (title of the page, of the window and in Help), when `label` alone says too little */
  title?: string;
  /** a small heading of its step under which the page is listed */
  under?: string;
  /** names it had before: Find knows them as well as the name of now */
  was?: string;
  /** shown inside this page's view switch instead of the menu */
  parent?: string;
  /** extra words for search */
  words?: string;
  /** shows differential-abundance results: the test starts when the view opens */
  tests?: true;
  /** works, but its results need particular care: said beside the page title */
  experimental?: string;
  /** still useful when the filters leave no sample */
  empty?: true;
  /** does not depend on the current analysis settings, so the settings line is left out */
  plain?: true;
}
interface Group {
  id: string; label: string; blurb: string; step?: number; views: readonly View[];
  /** name of a step where there is little room */
  short?: string;
  /** a step: pages of other groups that also answer its question; they keep their own place */
  related?: readonly string[];
}

const GROUPS = [
  { id: 'load', step: 1, label: 'Load data', short: 'Load', blurb: 'Your files, a published study or an example', views: [
    { id: 'data', label: 'Load data', blurb: 'Choose where your data come from', words: 'import upload files published example featured studies tutorials guided examples repository open', empty: true },
    { id: 'public', parent: 'data', label: 'Search repositories', was: 'Public repositories', blurb: 'Published studies from public databases', words: 'find published search gmrepo mgnify qiita curatedmetagenomicdata biome keyword public studies cohorts', empty: true, plain: true },
  ] },
  { id: 'check', step: 2, label: 'Check data', short: 'Check', blurb: 'Are the samples, reads and groups fine?', views: [
    { id: 'check', label: 'Overview', title: 'Check data', was: 'Data check', blurb: 'Which samples are left out, and what needs a look?', words: 'depth reads group sizes quality control QC problems verdict', empty: true },
    { id: 'metadata', label: 'Clean up metadata', blurb: 'Find missing values and tidy the names of your groups', words: 'harmonise fields metadata quality harmonize', empty: true },
    { id: 'marker', under: 'Data preparation', label: 'Marker genes', blurb: 'Clean up 16S, 18S and ITS tables', words: 'host DNA copy numbers compare ASVs chloroplast mitochondria classification confidence amplicon', empty: true },
    { id: 'mapping', under: 'Data preparation', label: 'Read mapping', blurb: 'Keep only what the reads really cover', words: 'breadth of coverage length normalisation mapping rate QUAST CoverM', empty: true },
    { id: 'qc', under: 'Data preparation', label: 'Contamination', blurb: 'Find contaminants with your blanks and DNA concentrations', words: 'mock community QC contaminants decontam blanks' },
    { id: 'batch', under: 'Data preparation', label: 'Batch correction', blurb: 'Remove differences between runs or centres, and keep the biology', words: 'MMUPHin ComBat batch effect' },
    { id: 'absolute', under: 'Data preparation', label: 'Absolute abundance', blurb: 'Turn proportions into amounts with a measured load or a spike-in', words: 'flow cytometry qPCR microbial load' },
  ] },
  { id: 'explore', step: 3, label: 'Explore', blurb: 'Who is there, and how diverse?', related: ['network'], views: [
    { id: 'composition', label: 'Composition', blurb: 'Which taxa make up each sample?', words: 'stacked bars hierarchy barplot heatmap', tests: true },
    { id: 'krona', parent: 'composition', label: 'Krona', blurb: 'Walk through the taxonomy, from phylum to species', words: 'sunburst' },
    { id: 'core', parent: 'composition', label: 'Core microbiome', blurb: 'Which taxa do most samples share?', words: 'prevalence detection neutral model' },
    { id: 'diversity', label: 'Diversity', blurb: 'How rich is each sample, and do the groups differ in it?', words: 'alpha richness evenness Shannon Simpson Chao1 Faith breakaway' },
    { id: 'beta', parent: 'diversity', label: 'Beta diversity', blurb: 'Which samples are alike, and do the groups separate?', words: 'between samples distance ordination PCoA NMDS PERMANOVA PERMDISP dispersion Bray–Curtis Jaccard Aitchison UniFrac RPCA biplot clustering dendrogram' },
    { id: 'drivers', parent: 'diversity', label: 'Metadata associations', blurb: 'Which variables go with the differences between samples?', words: 'links to metadata variance explained PERMANOVA ANOSIM MiRKAT dbRDA RDA constrained ordination association covariates confounders' },
    { id: 'types', label: 'Community types', blurb: 'Do the samples fall into a few typical communities?', words: 'Dirichlet multinomial mixtures enterotypes community state types DMM' },
    { id: 'samples', label: 'Sample explorer', blurb: 'One sample against another, or against all the rest', words: 'sample report compare samples similar' },
    { id: 'taxon', label: 'Taxon explorer', blurb: 'Where one taxon occurs, how much, and with whom', words: 'profile prevalence neighbours', tests: true },
  ] },
  { id: 'compare', step: 4, label: 'Compare groups', short: 'Compare', blurb: 'What differs between groups?', related: ['meta'], views: [
    { id: 'differential', label: 'Differential abundance', blurb: 'Which taxa differ between two groups?', words: 'DA ALDEx2 LinDA Wilcoxon volcano FDR what differs', tests: true },
    { id: 'heattree', parent: 'differential', label: 'Heat tree', blurb: 'The differences between the groups on the taxonomic tree', words: 'metacoder cladogram LEfSe', tests: true },
    { id: 'groups', label: 'Multiple groups', blurb: 'Which taxa differ across three or more groups, and between which pairs?', words: 'several groups global test PERMANOVA time trend Kruskal multigroup pairwise indicator species' },
    { id: 'robustness', label: 'Robustness', was: 'Robustness analysis', blurb: 'Do the findings hold with other filters, metadata and studies?', words: 'refit robustness explorer sensitivity statistical modelling' },
    { id: 'workflow', parent: 'robustness', label: 'Compare settings', blurb: 'Save a set of settings, change it, and see what the change does', words: 'recipe workflow review branches history', empty: true },
    { id: 'ml', label: 'Prediction', was: 'Machine learning', blurb: 'Train models on some samples, and test them on the others', words: 'ML classification biomarkers cross-validated feature weights random forest classifier ROC balance compare models calibration SVM boosting statistical modelling' },
    { id: 'enrichment', label: 'Taxon-set enrichment', blurb: 'Are known sets of microbes shifted between your groups?', words: 'BugSigDB traits taxon sets TaxSEA', tests: true },
    { id: 'lists', label: 'Taxon lists', blurb: 'What do several lists of taxa have in common?', words: 'UpSet Venn overlap', tests: true, empty: true },
  ] },
  { id: 'report', step: 5, label: 'Report & export', short: 'Report', blurb: 'Methods text, figures, tables and code', views: [
    { id: 'code', label: 'Report', was: 'Methods & exports', blurb: 'Text, figures, tables and code for your paper', words: 'overview R Python export download scripts publication figures methods manuscript archive zip code', tests: true },
    { id: 'storms', label: 'Reporting checklist', blurb: 'What reviewers look for, filled in from your data', words: 'STORMS supplement', tests: true },
    { id: 'api', under: 'Developer resources', label: 'REST API', was: 'API', blurb: 'Run the main analyses from a script', words: 'endpoint curl', empty: true, plain: true },
  ] },
  { id: 'ecology', label: 'Community ecology', blurb: 'Which taxa go together, and where do they come from?', views: [
    { id: 'network', label: 'Networks', blurb: 'Which taxa rise and fall together?', words: 'co-occurrence CLR correlation proportionality differential network SparCC correlations cooccurrence', tests: true },
    { id: 'patterns', parent: 'network', label: 'Pattern search', blurb: 'Which taxa follow a taxon, a measurement or a trend?', words: 'correlation numeric variable' },
    { id: 'sources', label: 'Source tracking', blurb: 'Where does the community of each sample come from?', words: 'blanks mother environment FEAST SourceTracker' },
  ] },
  { id: 'design', label: 'Study design', blurb: 'Samples over time, and the size of the next study', views: [
    { id: 'longitudinal', label: 'Longitudinal analysis', blurb: 'How does each person change over time?', words: 'over time trajectories volatility baseline repeated measures statistical modelling' },
    { id: 'power', label: 'Power and sample size', blurb: 'How many samples does the next study need?', words: 'pilot fold change planning statistical modelling',
      experimental: 'The numbers rest on your pilot data and on assumptions that real studies meet only in part. Use them to compare designs, not as a guarantee, and add a margin.' },
  ] },
  { id: 'integrating', label: 'Data integration', blurb: 'Several studies, or several tables of the same samples', views: [
    { id: 'meta', label: 'Meta-analysis', blurb: 'Do several studies agree?', words: 'random effects cohorts time studies', empty: true },
    { id: 'integration', label: 'Multi-omics', blurb: 'Which taxa go with metabolites, host genes or another table?', words: 'second table Procrustes Mantel multiomics sPLS metabolomics', tests: true, empty: true },
  ] },
  { id: 'profiles', label: 'Specialised profiles', blurb: 'Functions, resistance genes, genomes, strains and viruses', views: [
    { id: 'functions', label: 'Functional profiles', blurb: 'What can the community do, and who does it?', words: 'pathways genes HUMAnN PICRUSt2 gene families KEGG EC MetaCyc', tests: true },
    { id: 'resistome', label: 'Resistome', blurb: 'Which resistance genes are there, and who carries them?', words: 'antibiotic resistance antimicrobial genes drug class mechanism plasmid CARD RGI AMRFinderPlus AMR ARG' },
    { id: 'mags', label: 'MAGs', blurb: 'How complete, new and fast-growing are your genomes?', words: 'assembled genomes metagenome-assembled CheckM2 MIMAG GTDB-Tk DRAM growth rate dRep CoPTR bins', empty: true },
    { id: 'strains', label: 'Strain sharing', blurb: 'Who shares strains with whom?', words: 'strains StrainPhlAn inStrain mother infant household donor recipient persistence' },
    { id: 'virome', label: 'Virome', blurb: 'Which viruses are there, and whom do they infect?', words: 'viruses viral OTU ICTV CheckV geNomad iPHoP hosts lifestyle vOTUs phage provirus prophage', tests: true },
    { id: 'crispr', label: 'CRISPR & proviruses', blurb: 'Which hosts met which viruses before?', words: 'CRISPR arrays Cas spacer immunity provirus prophage' },
  ] },
  { id: 'help', label: 'Help', blurb: 'How-to guides, file formats and methods', views: [
    { id: 'help', label: 'Help', blurb: 'How to use MADAME, which files it reads, and what each page does', words: 'examples questions glossary FAQ getting started', empty: true, plain: true },
    { id: 'about', label: 'About MADAME', blurb: 'What it is, when it was last updated and how to cite it', words: 'publication paper cite citation last update version authors contact source code', empty: true, plain: true },
    { id: 'licences', label: 'Data sources & licences', blurb: 'Where public data come from, and what leaves your browser', words: 'terms privacy GDPR licence license terms attribution copyright MGnify Qiita curatedMetagenomicData GMrepo third party notices', empty: true, plain: true },
  ] },
] as const satisfies readonly Group[];

export type TabId = 'home' | (typeof GROUPS)[number]['views'][number]['id'];
export type GroupId = (typeof GROUPS)[number]['id'];
export interface TabDef { id: TabId; label: string; blurb: string; title?: string; under?: string; parent?: TabId; experimental?: string }
export interface NavGroup { id: GroupId; label: string; blurb: string; step?: number; tabs: TabDef[]; short?: string; related: TabId[] }

/** every group with its views, in menu order */
export const WORKSPACE: NavGroup[] = (GROUPS as readonly Group[]).map(({ views, related = [], ...g }) => ({ ...g, id: g.id as GroupId, related: related.filter(offered) as TabId[], tabs: (views as readonly TabDef[]).filter((v) => offered(v.id)) }));
export const STEPS = WORKSPACE.filter((g): g is NavGroup & { step: number } => g.step !== undefined);
export const MORE = WORKSPACE.filter((g) => g.step === undefined && g.id !== 'help');

const HOME: TabDef = { id: 'home', label: 'Home', blurb: 'Overview and quick start' };
export const TABS: readonly TabDef[] = [HOME, ...WORKSPACE.flatMap((g) => g.tabs)];
const byId = new Map(TABS.map((t) => [t.id, t]));
const flags = new Map<string, View>(GROUPS.flatMap((g) => g.views as readonly View[]).map((v) => [v.id, v]));

export const viewOf = (tab: TabId): TabDef => byId.get(tab) ?? HOME;
/** The name of a page where its step or topic is not in sight. */
export const titleOf = (tab: TabId) => viewOf(tab).title ?? viewOf(tab).label;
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
  return byId.has(h as TabId) ? (h as TabId) : h === 'crispr' ? 'virome' : 'home'; // a link to the page that is postponed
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

// ---------- search ----------
const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const index = new Map(TABS.map((t) => [t.id, normalize([t.label, t.title, t.id, t.blurb, flags.get(t.id)?.was, flags.get(t.id)?.words, workspaceOf(t.id)?.label].join(' '))]));
const words = (q: string) => normalize(q).split(' ');
export const matchesTool = (id: TabId, query: string) => words(query).every((w) => index.get(id)?.includes(w));
/** the name itself holds every word of the query */
export const matchesName = (label: string, query: string) => words(query).every((w) => normalize(label).includes(w));
/** the page has or had a name with every word of the query */
export const matchesPage = (id: TabId, query: string) => [viewOf(id).label, viewOf(id).title, flags.get(id)?.was].some((n) => n && matchesName(n, query));
