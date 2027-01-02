// The analysis context shared by every view: data, settings, derived results and actions.
import type { DataCheck, StudyDesign } from '../lib/core/checks';
import type { Dataset, Processed, Settings } from '../lib/core/types';
import type { DARow, MethodDef, MethodResult } from '../lib/methods/da';
import type { Study } from '../lib/methods/meta';
import type { SharedList } from '../lib/io/share';
import type { SavedBranch } from '../lib/io/session';
import type { Design } from '../lib/stats/lm';
import type { Place } from './findTopics';
import type { Need } from './needs';
import type { TabId } from './navigation';
import type { Diversity } from './usePhylo';
import type { Incoming, Outcome, Workspace } from './workspace/types';

export type { TabId } from './navigation';

/** the sections of the Settings panel that a page can open */
export type SettingsSection = 'data' | 'compare' | 'features' | 'results' | 'selected' | 'colours';

export interface RResults { key: string; defs: MethodDef[]; res: Record<string, MethodResult[]>; include: boolean; ran: string }

export interface Ctx {
  methods: MethodDef[];
  snapshots:SavedBranch[];
  saveSnapshot:(x:SavedBranch)=>void;
  restore:(s:Settings)=>void;
  /** the sample and the taxon looked at last: pages about one of them open there */
  focused: { samples: string; taxa: string; revision: number };
  /** `here`: chosen on the page that shows it, which must not start afresh */
  focus:(k:'samples'|'taxa',x:string,here?:boolean)=>void;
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
  /** The one way to open other data: asks about unsaved work, gets the data, then replaces everything in one step. */
  requestWorkspace: (r: Incoming) => Promise<Outcome>;
  setSt: (patch: Partial<Settings>) => void;
  goto: (tab: TabId, topic?: string) => void;
  /** opens a page at one of its sections, also inside a tab or a folded section */
  open: (place: Place) => void;
  /** what a page still needs before it can show results */
  need: (tab: TabId) => Need | null;
  /** checks of the input files, and what the chosen comparison can show */
  review: { input: DataCheck[]; design: StudyDesign };
  /** the manuscript draft with the user's edits */
  draft: Workspace['texts']['draft'];
  setDraft: (d: Workspace['texts']['draft']) => void;
  saveSession: () => void;
  /** opens the dialog that shares this analysis */
  share: () => void;
  /** opens Settings at one section, e.g. from the button beside a warning */
  openSettings: (section: SettingsSection) => void;
  lists: SharedList[];
  setLists: (l: SharedList[]) => void;
  palette: string;
  /** distances (incl. UniFrac when a tree is available) and Faith's PD, cached per analysis */
  div: Diversity;
  history: () => { at: string; settings: Settings }[];
  /** differential abundance runs in a worker; its progress is in workers/progressStore (daProgress), not here */
  daStatus: { cancel: () => void; run: () => void; busy: boolean; error: string | null };
  /** replace the dataset but keep the current settings (e.g. after adding a tree or a second omics table) */
  patchDataset: (ds: Dataset) => void;
}
