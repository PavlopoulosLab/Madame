// Loads the data of a settings link again from where the sender had them. Only called after the user has agreed, or for data
// that come with MADAME. Each importer is fetched when it is needed.
import type { Dataset, DatasetRef } from '../../lib/core/types';
import type { Tell } from '../../ui';

/** Nothing for data that only the recipient can load: files. */
export async function fetchShared(d: DatasetRef & { /** of a link with settings: these fit this version of the data only */ name?: string }, tell: Tell, signal: AbortSignal): Promise<Dataset | null> {
  switch (d.kind) {
    case 'example': {
      const data = (await import('../data/tutorials')).tutorialDataset(d.example ?? 'ibd');
      if (d.name && d.name !== data.name) throw Error('This link refers to a different version of the example. Open the saved session instead.');
      return data;
    }
    case 'public': return (await import('../../lib/io/publicExamples')).loadPublicExample(d.id, tell, signal);
    case 'mgnify': return (await import('../../lib/io/remote')).importMgnify(d.accession, d.mgys, d.studyName, d.tableUrl, d.label, tell, signal);
    case 'curated': return (await import('../../lib/io/curated')).importCurated(d.studies, d.site, tell, signal);
    default: return null;
  }
}
