// The analysis context shared by every view: data, settings, derived results and actions.
import type { TaxonList } from '../features/lists/Lists';
import type { Dataset, Processed, Settings } from '../lib/core/types';
import type { DARow, MethodDef, MethodResult } from '../lib/methods/da';
import type { Study } from '../lib/methods/meta';
import type { Design } from '../lib/stats/lm';
import type { TabId } from './navigation';
import type { Diversity } from './usePhylo';

export type { TabId } from './navigation';

export interface RResults { key: string; defs: MethodDef[]; res: Record<string, MethodResult[]>; include: boolean; ran: string }

import type {Snapshot} from '../features/review/Review';
export interface Ctx {
  methods: MethodDef[];
  snapshots:Snapshot[];
  saveSnapshot:(x:Snapshot)=>void;
  restore:(s:Settings)=>void;
  focused:{samples:string;taxa:string};
  focus:(k:'samples'|'taxa',x:string)=>void;
  /** the analysed samples (after subsetting) */
  ds: Dataset;
  /** the full imported dataset */
  dsAll: Dataset;
  st: Settings;
  proc: Processed;
  groups: Map<string, number[]>;
  levels: string[];
  idxA: number[];
  idxB: number[];
  da: DARow[] | null;
  /** labels of the displayed contrast (B vs A, or high vs low of a numeric variable) */
  contrast: { a: string; b: string; title: string; numeric: boolean };
  /** the fitted design when design-formula mode is on */
  design: { d: Design; col: number; label: string } | null;
  /** results from the optional R backend, merged into the consensus when their key matches the current analysis */
  rResults: RResults | null;
  setRResults: (r: RResults | null) => void;
  analysisKey: string;
  /** studies in the meta-analysis workspace (kept in memory for this session) */
  studies: Study[];
  setStudies: (s: Study[]) => void;
  selected: Set<string>;
  setSelected: (s: Set<string>) => void;
  toggle: (taxon: string) => void;
  groupColor: (level: string) => string;
  sampleGroup: (j: number) => string;
  loadDataset: (ds: Dataset) => void;
  setSt: (patch: Partial<Settings>) => void;
  goto: (tab: TabId, topic?: string) => void;
  lists: TaxonList[];
  setLists: (l: TaxonList[]) => void;
  palette: string;
  /** distances (incl. UniFrac when a tree is available) and Faith's PD, cached per analysis */
  div: Diversity;
  /** differential abundance runs in a worker: whether it is computing, and how far */
  history: () => { at: string; settings: Settings }[];
  daStatus: { cancel: () => void; run: () => void; busy: boolean; progress: number; error: string | null };
  /** replace the dataset but keep the current settings (e.g. after adding a tree or a second omics table) */
  patchDataset: (ds: Dataset) => void;
}
