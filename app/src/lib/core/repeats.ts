// Repeated samples of the same subject (person, animal, donor), found from the metadata: the tests that compare groups of
// samples take every sample as independent, which such samples are not.
import type { Dataset } from './types';
import { isMissing, notRecorded } from './missing';

// Field names that hold subject IDs. Words that also name a species or a role (host, mouse) count only with "id" or similar.
export const SUBJECT_ID = /subject|patient|participant|individual|donor|^(?:(?:study|sample)[_ .-]?)?(?:subj$|(?:subj|host|mouse|animal|person|pair)[_ .-]?(?:id|code|number|no)$)|^id$/i;
// patient_age, donorDiet and "days since donor" describe a subject without naming one: after the word only an ID may follow
const NAMES = /(?:subject|patient|participant|individual|donor)s?(?:[^a-z0-9]*(?:id|uid|identifier|code|key|num|number|no|nr|name|label|ref|accession)(?![a-z]).*|[^a-z]*)$/i;
const ABOUT = /(^|[^a-z])(of|per|since|n)[^a-z]/i;
const namesSubject = (field: string) => SUBJECT_ID.test(field) && !ABOUT.test(field) && (NAMES.test(field) || !/subject|patient|participant|individual|donor/i.test(field));
// a yes/no or role column (patient: yes) repeats without naming anybody
const ROLE = /^(yes|no|y|n|true|false|0|1|case|control|patient|healthy|donor|recipient)$/i;

export interface Repeats { field: string; subjects: number; samples: number; crossed: boolean }

/** The subjects behind these samples when some of them gave more than one, or null. `crossed`: a subject has samples in
 * more than one group of `groupField`. The finest field counts when several name subjects. */
export function repeatedSubjects(ds: Dataset, samples: string[], groupField?: string): Repeats | null {
  let found: Repeats | null = null;
  for (const field of ds.metaFields) {
    if (field === groupField || !namesSubject(field)) continue;
    const groups = new Map<string, Set<string>>(), levels = new Set<string>();
    let n = 0;
    for (const s of samples) {
      const id = ds.metadata[s]?.[field], level = groupField ? ds.metadata[s]?.[groupField] : undefined;
      if (notRecorded(id)) continue;
      const own = groups.get(id!.trim()) ?? new Set<string>();
      groups.set(id!.trim(), own);
      n++;
      if (!isMissing(level)) { own.add(level!.trim()); levels.add(level!.trim()); }
    }
    const ids = [...groups.keys()], crossed = [...groups.values()].some((g) => g.size > 1);
    if (ids.length === n || ids.every((id) => ROLE.test(id))) continue;
    if (levels.size > 1 && !crossed && ids.length === levels.size) continue; // another name for the groups
    if (!found || ids.length > found.subjects) found = { field, subjects: ids.length, samples: n, crossed };
  }
  return found;
}

/** The sentence shown beside results that take the samples as independent. With paired groups the error goes either way. */
export function repeatsNote(r: Repeats): string {
  return `${r.samples} samples come from ${r.subjects} ${r.subjects === 1 ? 'subject' : 'subjects'} (${r.field}). Tests that treat samples as independent ${r.crossed ? 'can give wrong p-values' : 'give p-values that are too small'}.`;
}
