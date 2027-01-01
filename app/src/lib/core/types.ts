export const RANKS = ['Kingdom', 'Phylum', 'Class', 'Order', 'Family', 'Genus', 'Species'] as const;
export type Rank = (typeof RANKS)[number];

/** What the values of a table are. Sequencing reads; shares of a sample; signal of an array or an instrument; cells, copies or mass per amount of sample. */
export type Measure = 'counts' | 'proportions' | 'intensities' | 'absolute';
export const MEASURES: Record<Measure, { label: string; plural: string; what: string }> = {
  counts: { label: 'Read counts', plural: 'read counts', what: 'Whole numbers of sequencing reads (16S, ITS, Kraken/Bracken, mapped reads)' },
  proportions: { label: 'Proportions or percentages', plural: 'proportions', what: 'Shares of each sample (MetaPhlAn, relative abundance)' },
  intensities: { label: 'Signal intensities', plural: 'signal intensities', what: 'Microarrays such as HITChip or PhyloChip, mass spectrometry' },
  absolute: { label: 'Absolute abundances', plural: 'absolute abundances', what: 'Cells, gene copies or mass per gram or millilitre' },
};
type Values = Pick<Dataset, 'isRelative' | 'measure'>;
export const measureOf = (d: Values): Measure => (d.measure && (d.measure === 'counts') === !d.isRelative ? d.measure : d.isRelative ? 'proportions' : 'counts');
/** The values have a meaning of their own next to the shares, so they can be shown as measured. */
export const asMeasured = (d: Values) => measureOf(d) === 'intensities' || measureOf(d) === 'absolute';
/** The table with its values declared as one kind. Only read counts allow the methods that model counts. */
export function measured<T extends Values & { notes: string[] }>(d: T, measure: Measure): T {
  if (measure === measureOf(d)) return d;
  return { ...d, measure, isRelative: measure !== 'counts', notes: [...d.notes, `Values are ${MEASURES[measure].plural}, as stated by the user.`] };
}

/** A dataset as imported: a table of features × samples with its taxonomy and metadata */
export interface Dataset {
  name: string;
  source: string;
  samples: string[];
  features: string[];
  /** counts[f][s] */
  counts: number[][];
  /** feature id → 7 ranks ('' when unknown) */
  taxonomy: Record<string, string[]>;
  /** sample id → field → value */
  metadata: Record<string, Record<string, string>>;
  metaFields: string[];
  /** true when the values are not read counts, so tests and scales that need counts are off */
  isRelative: boolean;
  /** what the values are; when missing, proportions if isRelative, else read counts */
  measure?: Measure;
  notes: string[];
  /** 'functions' for pathway / gene-family / KO / EC profiles (HUMAnN, PICRUSt2); taxa otherwise */
  kind?: 'taxa' | 'functions' | 'virome';
  /** per-vOTU annotation (ICTV taxonomy, CheckV quality, predicted host, lifestyle, cluster) for virome tables */
  virome?: import('./virome').ViromeAnnotation;
  /** for a host-level table derived from a virome: the virome it came from (to go back) */
  hostOf?: Dataset;
  /** display names for the 7 hierarchy levels when they are not taxonomic ranks (e.g. EC class → function) */
  rankNames?: string[];
  /** per-taxon contributions to each function (HUMAnN stratified rows, PICRUSt2 stratified/contrib output) */
  contrib?: FunctionContrib;
  /** further omics tables on the same samples (metabolites, host genes…), for the Multi-omics view */
  omics?: OmicsLayer[];
  /** breadth of coverage and feature lengths from read mapping (CoverM, samtools coverage) */
  coverage?: import('./coverage').CoverageInfo;
  /** read-mapping statistics per sample (flagstat / MultiQC) */
  mapping?: import('./coverage').MappingStats;
  /** assembly statistics per sample (QUAST) */
  assembly?: import('./coverage').AssemblyStats;
  /** metagenome-assembled genomes: quality (CheckM2), size, cluster, novelty; metabolic potential and growth */
  mags?: import('./mags').MagAnnotation;
  magFunctions?: import('./mags').MagFunctions;
  /** classification confidence of each feature's deepest rank (QIIME 2 taxonomy.tsv "Confidence") */
  taxConfidence?: Record<string, number>;
  /** representative sequences (ASV / OTU id → DNA) */
  sequences?: Record<string, string>;
  /** CRISPR arrays, spacers and Cas systems of the hosts (MinCED, CRISPRCasTyper), and PropagAtE prophage activity */
  crispr?: import('./crispr').CrisprData;
  /** antimicrobial resistance genes (RGI/CARD, AMRFinderPlus, ARG tables) and plasmid contigs */
  resistome?: import('./resistome').Resistome;
  /** strain-level comparisons between samples (StrainPhlAn distances or inStrain popANI) */
  strains?: import('./strains').StrainData;
  /** microbial load per sample (set by the absolute-abundance settings) */
  sampleLoad?: Record<string, number>;
  /** share of each sample's load that the features hold, when others were left out (reduceLarge, subsetDataset); 1 when missing */
  loadShare?: Record<string, number>;
  prophageActivity?: Record<string, { active: boolean; ratio?: number }>;
  /** 16S rRNA copy numbers looked up in rrnDB (per feature) */
  copyNumbers?: Record<string, import('./marker').CopyNumber>;
  /** the table that `copyNumbers` come from; missing in files from before it was recorded */
  copyNumberTable?: import('./marker').CopyNumberSource;
  growth?: import('./mags').GrowthRates;
  /** paired RNA profile of the same samples (metatranscriptome or rRNA), for RNA/DNA activity ratios */
  activity?: import('./activity').ActivityData;
  /** biosynthetic gene clusters of the genomes (antiSMASH, GECCO) */
  bgcs?: import('./bgc').Bgc[];
  /** batch correction applied to the counts (MMUPHin-style), with the original counts kept for undo */
  batchCorrection?: { field: string; covariates: string[]; nAdjusted: number; original: number[][] };
  /** phylogenetic tree (Newick) whose tips are feature IDs, for UniFrac and Faith's PD */
  newick?: string;
  /** where the data came from, so a shared link can re-load it without uploading anything */
  ref?: DatasetRef;
  /** what was retrieved, from where and when; later edits do not change it (see `edited`) */
  provenance?: Provenance;
  /** Local changes cannot be reconstructed by fetching the original source. */
  edited?: boolean;
  /** every cell changed by hand, with the value before (lib/core/edits) */
  edits?: import('./edits').Edit[];
}

export interface OmicsLayer {
  name: string;
  features: string[];
  /** sample IDs (matched to the microbiome samples by name) */
  samples: string[];
  /** features × samples, NaN = missing */
  values: number[][];
}

export interface FunctionContrib {
  /** contributing taxa (display labels) */
  taxa: string[];
  /** samples, in the order of the value arrays */
  samples: string[];
  /** feature id → contributions: taxon index and its value in each sample */
  rows: Record<string, { t: number; v: number[] }[]>;
}

/** Where imported data came from and what arrived. Written once by the importer (lib/io/provenance.ts). */
export interface Provenance {
  v: 1;
  /** id of the source in lib/io/sources.ts, e.g. 'mgnify' */
  source: string;
  /** its name when the data were retrieved, so that an old file stays readable */
  repository: string;
  accessions: string[];
  /** page of the study first, then every address that was read */
  urls: string[];
  /** ISO 8601, UTC. For a file that the user downloaded: when it was opened */
  retrieved: string;
  /** version of the dataset, or the date that the source gives for it */
  release?: string;
  /** e.g. 'MGnify pipeline 5.0' */
  pipeline?: string;
  publications?: { text: string; doi?: string; pmid?: string }[];
  /** choices of the import: table, body site, samples left out, reduction of a large table */
  settings?: Record<string, string>;
  /** terms of the data, in the words of MADAME, with the address where they can be read */
  terms?: { text: string; url: string };
  /** SHA-256 of each file as it arrived, by name */
  files?: Record<string, string>;
  /** SHA-256 of the table and of the metadata as MADAME read them, before any change; absent where the browser cannot compute it */
  sha256?: { table: string; metadata: string };
}

export type DatasetRef =
  | { kind: 'example'; example?: 'ibd' | 'strains' | 'absolute' | 'resistome' | 'crispr' | 'timecourse' | 'lowbiomass' | 'functions' | 'multiomics' | 'virome' | 'mags' }
  | { kind: 'mgnify'; accession: string; mgys: string; studyName: string; tableUrl: string; label: string }
  | { kind: 'curated'; studies: string[]; site: string }
  | { kind: 'public'; id: string }
  | { kind: 'upload'; files?: string[] };

export type Normalisation = 'relative' | 'clr' | 'rarefy' | 'none' | 'absolute';

export interface Settings {
  rank: Rank;
  minPrevalence: number; // fraction of samples in which taxon is detected
  minRelAbundance: number; // detection threshold as fraction (e.g. 0.0001)
  minDepth: number; // drop samples with fewer reads
  /** low-count filter (MicrobiomeAnalyst-style): keep taxa with ≥ minCount reads in ≥ minCountPrev of samples */
  minCount?: number;
  minCountPrev?: number;
  /** low-variance filter: drop this share of the least variable taxa by IQR, SD or CV of relative abundance */
  varFilter?: 'iqr' | 'sd' | 'cv';
  varDrop?: number;
  normalisation: Normalisation;
  groupField: string;
  groupA: string; // reference
  groupB: string;
  alpha: number; // FDR threshold
  topN: number;
  design?: DesignSettings;
  /** distance of the ordination, PERMANOVA and dispersion test; Bray–Curtis when not chosen */
  distance?: import('../stats/diversity').Distance;
  /** permutations of PERMANOVA and the dispersion test; when not chosen, the app decides (permutationsFor) */
  permutations?: number;
  /** sample subsetting by metadata (all rules must hold) */
  filters?: SampleFilter[];
  /** samples excluded by hand */
  excluded?: string[];
  /** features (rows of the imported table) removed, e.g. contaminants flagged by decontam */
  removedFeatures?: string[];
  /** tree used for UniFrac / Faith's PD: the uploaded phylogeny, or one built from the taxonomy (7 ranks, unit branches) */
  tree?: 'phylogeny' | 'taxonomy';
  /** virome quality filter (CheckV quality, minimum length / completeness), applied before processing */
  viralFilter?: import('./virome').ViralFilter;
  /** detection threshold: a feature counts as present in a sample only if ≥ this fraction of its length is covered */
  minBreadth?: number;
  /** divide counts by feature length (reads per kb) when lengths are known */
  lengthNorm?: boolean;
  /** MAG quality filter (MIMAG): keep medium or high-quality genomes only */
  magQuality?: 'medium' | 'high';
  /** absolute abundance: microbial load from a measured column or a spike-in, optional QMP rarefaction */
  absolute?: import('./absolute').AbsoluteSettings;
  /** marker-gene filters: non-target reads, classification confidence, 16S copy-number correction */
  marker?: import('./marker').MarkerSettings;
}

/** Keep samples whose field is one of `values` (categorical), or within [min, max] (numeric). */
export type SampleFilter =
  | { kind: 'in'; field: string; values: string[] }
  | { kind: 'range'; field: string; min?: number | null; max?: number | null; keepMissing?: boolean };

/** Design-formula mode: variable of interest (categorical uses groupField/groupA/groupB), covariates, blocking. */
export interface DesignSettings { enabled: boolean; main: string; covariates: string[]; block: string; standardise: boolean; /** treat a numeric variable of interest (e.g. day) as discrete levels */ mainAsFactor?: boolean }

/** A taxon table after filtering and collapsing, ready for analysis. */
export interface Processed {
  /** the table has no taxonomy: rows are the features as supplied, whatever `rank` says */
  unranked?: boolean;
  rank: Rank;
  samples: string[];
  taxa: string[]; // display labels (unique)
  lineage: string[][]; // per taxon, ranks down to `rank` (unique-ified path)
  counts: number[][]; // taxa × samples (observed counts, or proportions when isRelative)
  rel: number[][]; // taxa × samples, columns sum to 1
  clr: number[][]; // taxa × samples
  norm: number[][]; // according to chosen normalisation
  depth: number[]; // per sample
  /** share of each sample that the taxa left by the filters hold; for amounts (./absolute) */
  kept?: number[];
  dropped: { samples: string[]; taxa: number };
  /** taxa removed by the low-count and low-variance filters (undefined = the filter did not run) */
  filtered?: { lowCount?: number; lowVariance?: number };
  isRelative: boolean;
  measure: Measure;
}
