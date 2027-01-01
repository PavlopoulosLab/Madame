// The component of every view, loaded on demand. The Record type makes a view without a component a compile error.
import { lazy, type ReactNode } from 'react';
import type { Ctx } from './context';
import type { TabId } from './navigation';
import { idOf } from '../workers/useTask';

export const SettingsDrawer = lazy(() => import('./Settings'));
export const ShareDialog = lazy(() => import('../features/share/Share'));
const DataTab = lazy(() => import('../features/data/DataTab'));
const CheckData = lazy(() => import('../features/data/CheckData'));
const Metadata = lazy(() => import('../features/review/Review').then((m) => ({ default: m.Metadata })));
const Workflow = lazy(() => import('../features/review/Review').then((m) => ({ default: m.Workflow })));
const Robustness = lazy(() => import('../features/review/Explorers').then((m) => ({ default: m.Robustness })));
const SampleReport = lazy(() => import('../features/review/SampleReport'));
const Taxon = lazy(() => import('../features/review/Profiles').then((m) => ({ default: m.Taxon })));
const MarkerGenes = lazy(() => import('../features/qc/MarkerGenes'));
const MappingQC = lazy(() => import('../features/qc/MappingQC'));
const Contamination = lazy(() => import('../features/qc/Contamination'));
const BatchCorrection = lazy(() => import('../features/qc/BatchCorrection'));
const Absolute = lazy(() => import('../features/qc/Absolute'));
const Composition = lazy(() => import('../features/explore/Composition'));
const Krona = lazy(() => import('../features/explore/Krona'));
const Core = lazy(() => import('../features/explore/Core'));
const NeutralModel = lazy(() => import('../features/explore/NeutralModel'));
const WithinSamples = lazy(() => import('../features/explore/Diversity').then((m) => ({ default: m.WithinSamples })));
const BetweenSamples = lazy(() => import('../features/explore/Diversity').then((m) => ({ default: m.BetweenSamples })));
const MetadataLinks = lazy(() => import('../features/explore/Diversity').then((m) => ({ default: m.MetadataLinks })));
const HeatTree = lazy(() => import('../features/explore/HeatTree'));
const Functions = lazy(() => import('../features/explore/Functions'));
const CommunityTypes = lazy(() => import('../features/types/CommunityTypes'));
const SourceTracking = lazy(() => import('../features/types/SourceTracking'));
const Differential = lazy(() => import('../features/compare/Differential'));
const Groups = lazy(() => import('../features/compare/Groups'));
const Enrichment = lazy(() => import('../features/compare/Enrichment'));
const ML = lazy(() => import('../features/compare/ML'));
const Power = lazy(() => import('../features/compare/Power'));
const Lists = lazy(() => import('../features/lists/Lists'));
const Network = lazy(() => import('../features/network/Network'));
const Patterns = lazy(() => import('../features/network/Patterns'));
const Longitudinal = lazy(() => import('../features/studies/Longitudinal'));
const Meta = lazy(() => import('../features/studies/Meta'));
const Resistome = lazy(() => import('../features/resistome/Resistome'));
const MAGs = lazy(() => import('../features/mags/MAGs'));
const Strains = lazy(() => import('../features/strains/Strains'));
const Virome = lazy(() => import('../features/virome/Virome'));
const Crispr = lazy(() => import('../features/crispr/Crispr'));
const Integration = lazy(() => import('../features/integrate/Integration'));
const CodeTab = lazy(() => import('../features/reproduce/CodeTab'));
const Storms = lazy(() => import('../features/reproduce/Storms'));
const ApiTab = lazy(() => import('../features/reproduce/ApiTab'));
const About = lazy(() => import('../features/about/About'));
const DataSources = lazy(() => import('../features/sources/Sources'));
const Help = lazy(() => import('../features/help/Help'));

/** Fetches the pages of the guided path, one after the other while the browser has nothing else to do, so that they open at
 * once. Not on a connection where the user saves data. */
export function fetchAhead() {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const next = [
    () => import('./Settings'), () => import('../features/data/DataTab'), () => import('../features/data/CheckData'), () => import('../features/explore/Composition'),
    () => import('../features/explore/Diversity'), () => import('../features/compare/Differential'), () => import('../features/reproduce/CodeTab'),
    () => import('../features/share/Share'),
  ];
  const idle = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 300)); // Safari has no requestIdleCallback
  const step = () => { void next.shift()?.().then(() => { if (next.length) idle(step); }, () => { /* offline: the page itself says so when it is opened */ }); };
  const start = window.setTimeout(() => idle(step), 1200);
  return () => clearTimeout(start);
}

// A key starts a view afresh when what it holds in its own state no longer applies.
export const VIEW: Record<Exclude<TabId, 'home'>, (ctx: Ctx) => ReactNode> = {
  data: (ctx) => <DataTab ctx={ctx} publicView={false} />,
  public: (ctx) => <DataTab ctx={ctx} publicView />,
  check: (ctx) => <CheckData ctx={ctx} />,
  metadata: (ctx) => <Metadata key={idOf(ctx.dsAll)} ctx={ctx} />,
  marker: (ctx) => <MarkerGenes ctx={ctx} />,
  mapping: (ctx) => <MappingQC ctx={ctx} />,
  qc: (ctx) => <Contamination ctx={ctx} />,
  batch: (ctx) => <BatchCorrection ctx={ctx} />,
  absolute: (ctx) => <Absolute ctx={ctx} />,
  composition: (ctx) => <Composition ctx={ctx} />,
  krona: (ctx) => <Krona ctx={ctx} />,
  core: (ctx) => <><Core ctx={ctx} /><NeutralModel ctx={ctx} /></>,
  diversity: (ctx) => <WithinSamples ctx={ctx} />,
  beta: (ctx) => <BetweenSamples ctx={ctx} />,
  drivers: (ctx) => <MetadataLinks ctx={ctx} />,
  types: (ctx) => <CommunityTypes ctx={ctx} />,
  samples: (ctx) => <SampleReport key={ctx.focused.revision} ctx={ctx} />,
  taxon: (ctx) => <Taxon key={ctx.focused.revision} ctx={ctx} />,
  differential: (ctx) => <Differential ctx={ctx} />,
  heattree: (ctx) => <HeatTree ctx={ctx} />,
  groups: (ctx) => <Groups ctx={ctx} />,
  enrichment: (ctx) => <Enrichment ctx={ctx} />,
  robustness: (ctx) => <Robustness ctx={ctx} />,
  lists: (ctx) => <Lists ctx={ctx} />,
  code: (ctx) => <CodeTab ctx={ctx} />,
  storms: (ctx) => <Storms ctx={ctx} />,
  workflow: (ctx) => <Workflow ctx={ctx} />,
  api: (ctx) => <ApiTab ctx={ctx} />,
  network: (ctx) => <Network ctx={ctx} />,
  patterns: (ctx) => <Patterns ctx={ctx} />,
  sources: (ctx) => <SourceTracking ctx={ctx} />,
  ml: (ctx) => <ML key={ctx.analysisKey} ctx={ctx} />,
  power: (ctx) => <Power ctx={ctx} />,
  longitudinal: (ctx) => <Longitudinal ctx={ctx} />,
  meta: (ctx) => <Meta ctx={ctx} />,
  functions: (ctx) => <Functions ctx={ctx} />,
  resistome: (ctx) => <Resistome ctx={ctx} />,
  mags: (ctx) => <MAGs ctx={ctx} />,
  strains: (ctx) => <Strains ctx={ctx} />,
  virome: (ctx) => <Virome ctx={ctx} />,
  crispr: (ctx) => <Crispr ctx={ctx} />,
  integration: (ctx) => <Integration ctx={ctx} />,
  help: (ctx) => <Help ctx={ctx} />,
  about: () => <About />,
  licences: () => <DataSources />,
};
