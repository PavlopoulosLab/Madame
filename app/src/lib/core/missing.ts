// The one rule for "no value recorded" in sample metadata: blanks, NA in its usual spellings, "unknown", and the
// INSDC / MIxS missing-value terms used by public archives. "none" is a real answer in many studies (treatment: none).
/** The words themselves; the exported R and Python scripts use the same list (lib/io/scripts). */
export const MISSING_WORDS = 'na|n/a|nan|null|unknown|missing(:.*)?|not (applicable|collected|provided|available|recorded)|restricted access';
const MISSING = new RegExp(`^\\s*(${MISSING_WORDS})?\\s*$`, 'i');
export const isMissing = (v: string | null | undefined): boolean => v == null || MISSING.test(v);
/** The same for numbers and for IDs of people, families or blocks, where "none" is no value either. */
export const notRecorded = (v: string | null | undefined): boolean => isMissing(v) || /^\s*none\s*$/i.test(v ?? '');
