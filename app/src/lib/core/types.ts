export const RANKS = ['Kingdom', 'Phylum', 'Class', 'Order', 'Family', 'Genus', 'Species'] as const;
export type Rank = (typeof RANKS)[number];

/** A raw dataset as imported: features × samples counts (or relative abundances). */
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
  /** true when values are proportions/percentages (MetaPhlAn), not integer counts */
  isRelative: boolean;
  notes: string[];
  /** where the data came from, so a shared link can re-load it without uploading anything */
  ref?: DatasetRef;
}

export type DatasetRef =
  | { kind: 'example'; example?: 'timecourse' | 'lowbiomass' }
  | { kind: 'mgnify'; accession: string; mgys: string; studyName: string; tableUrl: string; label: string }
  | { kind: 'upload'; files?: string[] };

export type Normalisation = 'relative' | 'clr' | 'rarefy' | 'none';

export interface Settings {
  rank: Rank;
  minPrevalence: number; // fraction of samples in which taxon is detected
  minRelAbundance: number; // detection threshold as fraction (e.g. 0.0001)
  minDepth: number; // drop samples with fewer reads
  normalisation: Normalisation;
  groupField: string;
  groupA: string; // reference
  groupB: string;
  alpha: number; // FDR threshold
  topN: number;
  design?: DesignSettings;
  /** sample subsetting by metadata (all rules must hold) */
  filters?: SampleFilter[];
  /** samples excluded by hand */
  excluded?: string[];
  /** features (rows of the imported table) removed, e.g. contaminants flagged by decontam */
  removedFeatures?: string[];
}

/** Keep samples whose field is one of `values` (categorical), or within [min, max] (numeric). */
export type SampleFilter =
  | { kind: 'in'; field: string; values: string[] }
  | { kind: 'range'; field: string; min?: number | null; max?: number | null; keepMissing?: boolean };

/** Design-formula mode: variable of interest (categorical uses groupField/groupA/groupB), covariates, blocking. */
export interface DesignSettings { enabled: boolean; main: string; covariates: string[]; block: string; standardise: boolean; /** treat a numeric variable of interest (e.g. day) as discrete levels */ mainAsFactor?: boolean }

/** A taxon table after filtering and collapsing, ready for analysis. */
export interface Processed {
  rank: Rank;
  samples: string[];
  taxa: string[]; // display labels (unique)
  lineage: string[][]; // per taxon, ranks down to `rank` (unique-ified path)
  counts: number[][]; // taxa × samples (raw or pseudo-counts)
  rel: number[][]; // taxa × samples, columns sum to 1
  clr: number[][]; // taxa × samples
  norm: number[][]; // according to chosen normalisation
  depth: number[]; // per sample
  dropped: { samples: string[]; taxa: number };
  isRelative: boolean;
}
