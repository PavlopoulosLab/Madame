// What a page still needs before it can show results, said in the menus before the click. Every page can be opened all the
// same: it takes the missing input, says how to prepare it, and has an example to try.
import { categoricalFields } from '../lib/core/process';
import type { Dataset, Settings } from '../lib/core/types';
import { detectLongitudinal } from '../lib/methods/longitudinal';
import type { TabId } from './navigation';

export interface Need { /** another file, or only a choice among what is loaded */ kind: 'file' | 'choice'; text: string }
type Data = Pick<Dataset, 'kind' | 'contrib' | 'mags' | 'virome' | 'omics' | 'strains' | 'resistome' | 'crispr'>;

/** Whether the loaded data hold the table a page is made for. */
export function moduleHasData(tab: TabId, ds: Data): boolean {
  switch (tab) {
    case 'functions': return ds.kind === 'functions' || !!ds.contrib;
    case 'mags': return !!ds.mags;
    case 'virome': return ds.kind === 'virome' || !!ds.virome;
    case 'integration': return !!ds.omics?.length;
    case 'strains': return !!ds.strains;
    case 'resistome': return !!ds.resistome;
    case 'crispr': return !!ds.crispr || Object.values(ds.virome ?? {}).some((v) => v.provirus);
    default: return true;
  }
}
const FILES: Partial<Record<TabId, string>> = {
  functions: 'a pathway or gene table', mags: 'genome quality or taxonomy files', virome: 'a table of viruses', integration: 'a second table on the same samples',
  strains: 'StrainPhlAn or inStrain files', resistome: 'files with resistance genes', crispr: 'files with CRISPR arrays',
};

export interface NeedFacts { dsAll: Dataset; ds: Dataset; st: Settings; /** two groups of at least two samples are chosen */ twoGroups: boolean; studies: number }

export function needOf(tab: TabId, { dsAll, ds, st, twoGroups, studies }: NeedFacts): Need | null {
  const file = (text: string): Need => ({ kind: 'file', text: `Needs ${text}` }), choice = (text: string): Need => ({ kind: 'choice', text });
  if (!moduleHasData(tab, dsAll)) return file(FILES[tab]!);
  const fields = categoricalFields(ds), noFields = file('sample metadata');
  switch (tab) {
    case 'types': return ds.isRelative ? file('read counts') : null;
    case 'sources': return ds.isRelative ? file('read counts') : !dsAll.metaFields.length ? noFields : choice('You choose which samples are the sources');
    case 'ml': case 'power': return !dsAll.metaFields.length ? noFields : twoGroups ? null : choice('Choose two groups first');
    case 'robustness': return !dsAll.metaFields.length ? noFields : st.design?.enabled ? choice('Does not work with a design formula') : twoGroups ? null : choice('Choose two groups first');
    case 'differential': case 'enrichment': case 'heattree': case 'groups': return !dsAll.metaFields.length ? noFields : null;
    case 'longitudinal': {
      const { subject, time } = detectLongitudinal(ds);
      return dsAll.metaFields.length < 2 ? file('metadata with subject and time') : subject && time ? null : choice('You choose the columns for subject and time');
    }
    case 'batch': return !dsAll.metaFields.length ? noFields : fields.some((f) => f !== st.groupField) ? null : file('a metadata column that names the batch');
    case 'absolute': return st.absolute ? null : choice('You choose the measured load or the spike-in');
    case 'meta': return studies > 1 ? null : choice(studies === 1 ? 'Add one more study' : 'Add at least two studies');
    default: return null;
  }
}
