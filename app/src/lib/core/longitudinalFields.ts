// Which fields say who was sampled and when. Apart from lib/methods/longitudinal.ts, because the menu asks this before any page opens.
import { fieldType } from '../stats/lm';
import { isMissing } from './missing';
import type { Dataset } from './types';

export interface LongSpec { subject: string; time: string; group: string; baseline: string }

/** Guess subject / time / group fields from the metadata (subject: repeated IDs; time: numeric or ordered few-level field). */
export function detectLongitudinal(ds: Dataset): Partial<LongSpec> {
  const vals = (f: string) => ds.samples.map((s) => { const v = ds.metadata[s]?.[f]; return isMissing(v) ? '' : v; });
  const n = ds.samples.length;
  const cand = ds.metaFields.map((f) => { const v = vals(f); const u = new Set(v.filter(Boolean)); return { f, v, u: u.size, type: fieldType(v) }; });
  // Repeated categories such as country or batch are not evidence of repeated subjects.
  const subject = cand.filter(c => c.u >= 2 && c.u < n &&
    /^(?:(?:study|sample)[_ .-]?)?(?:subj(?:ect)?|patient|participant|host|individual|donor|mouse|animal|person|pair)(?:[_ .-]?(?:id|code|number|no))?$|^id$/i.test(c.f) &&
    c.u < c.v.filter(Boolean).length
  ).sort((a, b) => b.u - a.u)[0];
  // a time changes within a subject: a diagnosis at the time of sampling, or a year of birth, does not
  const changes = (v: string[]) => { const first = new Map<string, string>(); return !subject || v.some((x, i) => { const id = subject.v[i]; if (!id || !x) return false; if (!first.has(id)) first.set(id, x); return first.get(id) !== x; }); };
  const time = cand.filter((c) => c !== subject && /day|time|week|month|visit|age_days|timepoint|hour|year/i.test(c.f) && c.u >= 2 && changes(c.v)).sort((a, b) => (a.type === 'numeric' ? -1 : 1) - (b.type === 'numeric' ? -1 : 1))[0];
  const group = cand.find(c => {
    if (!subject || c === subject || c === time || c.type !== 'categorical' || c.u < 2 || c.u > 6) return false;
    const assignments = new Map<string, string>();
    return c.v.every((value, i) => {
      const id = subject.v[i];
      if (!id) return true;
      if (assignments.has(id)) return assignments.get(id) === value;
      assignments.set(id, value);
      return true;
    });
  });
  return { subject: subject?.f, time: time?.f, group: group?.f ?? '' };
}
