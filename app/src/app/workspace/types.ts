// The words used for saving and switching, and the contract between the parts that do it.
//
//   Workspace     one dataset with its settings, branches, selections and page choices. One is open in a tab.
//   Branch        other settings for the SAME dataset (Compare settings). A part of a workspace, never a workspace.
//   Session file  a workspace as a file on the user's computer (.madame.json).
//   Open analyses the open workspace and those that were open before, in the memory of this tab. Gone when the tab closes or reloads.
//   Local copy    a workspace in the IndexedDB of this browser; only after the user switched it on.
//   Snapshot      a copy on the MADAME server that the user made with Share. Not handled here.
import type { Dataset, DatasetRef, Settings } from '../../lib/core/types';
import type { SavedBranch } from '../../lib/io/session';
import type { SharedList } from '../../lib/io/share';
import type { Study } from '../../lib/methods/meta';
import type { Tell } from '../../ui';
import type { RResults } from '../context';
import type { TabId } from '../navigation';

/** Everything that belongs to one analysis. Parts are shared by reference and never changed in place, so holding one is cheap. */
export interface Workspace {
  dataset: Dataset;
  settings: Settings;
  tab: TabId;
  selected: readonly string[];
  branches: readonly SavedBranch[];
  lists: readonly SharedList[];
  palette: string;
  /** scales of the heatmaps, by name (ui/palette.ts) */
  scales?: { seq: string; div: string };
  /** choices made on pages, by "page choice" (app/kept.ts); only those that differ from what the page starts with */
  kept: Readonly<Record<string, unknown>>;
  /** styles and colours of figures, as in the browser's storage */
  figureStyles: unknown;
  figureColors: unknown;
  /** text the user wrote: the edited manuscript draft and the notes of the reporting checklist */
  texts: { draft?: { text: string; source: string }; checklist?: Readonly<Record<string, string>> };
  /** ids of the figures collected for the ZIP that are in no ZIP yet (lib/io/report.ts has the figures); no session file and no copy holds them */
  figures?: readonly string[];
  /** other studies of the meta-analysis, and results of the R packages; large, and not in every file */
  studies: readonly Study[];
  rResults: RResults | null;
}

/** What is not in a file yet, in words for the user: "settings", "2 branches", "edited report text" */
export interface Change { part: keyof Workspace | 'results'; text: string }

export type SaveState =
  | 'clean'        // nothing that could be lost
  | 'unsaved'
  | 'saving'
  | 'local'        // the newest state is in this browser
  | 'file'         // written to a file, confirmed by the browser
  | 'downloading'  // a download was started; the browser does not say whether it ended
  | 'failed'
  | 'unavailable'; // local copies are on, but this browser cannot keep them

/** A request to put something else in place of the open workspace. */
export interface Incoming {
  /** "American Gut", for the question and the messages */
  name: string;
  /** gets, reads and checks the new data; throws a readable error. It must change nothing. Called after the question. */
  get: (tell: Tell, signal: AbortSignal) => Partial<Workspace> & { dataset: Dataset } | Promise<Partial<Workspace> & { dataset: Dataset }>;
  /** the page to open; default: the page of the workspace that comes in, else the present one */
  tab?: TabId;
  /** set when another tab can open the same thing by itself: then the question offers it */
  elsewhere?: DatasetRef;
  /** what the page says while it waits */
  loading?: string;
  /** data that come from the open workspace (a derived table): the open one stays in the list, without a question */
  derived?: boolean;
  /** where a complete workspace comes from. 'file': a session file, so nothing is unsaved. 'copy': a local copy, which is no file of the user */
  stored?: 'file' | 'copy';
  /** asked after `get`: sentences for the message that says it is open, for example what was not in the file */
  note?: () => string | undefined;
  /** the page that asked shows a failure itself, for example with a button to try again; then there is no other message about it */
  onError?: (e: unknown) => void;
  /** the page that asked says itself that it is open. `more`: what it has to say as well, "" when there is nothing; `restore`: the one before, when it is still in the list */
  onOpened?: (more: string, restore: Back | null) => void;
}
/** An analysis that one click brings back. `mark`: "551 samples" or "opened 14:05", when another open one has the same name, else "" */
export interface Back { id: number; name: string; mark: string }
/** One row of the list "Open analyses". The first row is the open one. */
export interface OpenAnalysis extends Back { samples: number; features: number; state: SaveState }
export type Outcome = 'opened' | 'elsewhere' | 'cancelled' | 'failed';

export type Answer = 'save' | 'elsewhere' | 'discard' | 'cancel';
/** What the question shows */
export interface Question {
  open: { id: number; name: string; samples: number; features: number };
  incoming: string;
  changes: readonly Change[];
  elsewhere: boolean;
  /** false: these data are too large to be kept in memory, so the question says that only a file brings them back */
  recoverable: boolean;
  /** when it is about another analysis of the list: there is no place for it any more, no memory for it, or the user closes it */
  about?: 'limit' | 'memory' | 'close';
  /** after a failed save: what went wrong; the question stays open */
  problem?: string;
}

/** What App gives to the workspace store. */
export interface Host {
  capture: () => Workspace;
  /** puts a complete, checked workspace in place, in one step. True when that stopped a calculation of the one before */
  apply: (w: Workspace) => boolean | void;
  /** asks the user; resolves with the answer. The signal says that the question is no longer needed: a newer request took its place */
  ask: (q: Question, signal: AbortSignal) => Promise<Answer>;
  openElsewhere: (ref: DatasetRef, tab?: TabId) => boolean;
  /** `stay`: the text says more than that something is open, so it waits for the reader */
  notify: (n: { kind: 'opened' | 'error'; text: string; restore?: Back | null; stay?: boolean }) => void;
}

/** One local copy, without its data */
export interface LocalEntry {
  id: string;
  name: string;
  samples: number;
  features: number;
  saved: number;
  bytes: number;
  /** 'auto': kept by itself for one browser tab; 'kept': the user chose to keep it */
  kind: 'auto' | 'kept';
  /** open in another tab right now */
  inUse?: boolean;
}
export type Retention = 'always' | '1' | '7' | '30';
