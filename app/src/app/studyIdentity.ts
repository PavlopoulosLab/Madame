// The one choice of what identifies the studies, for every page that compares, predicts or pools across them. It belongs to the open
// data, as all choices of app/kept, so it goes into a session file and starts afresh with other data.
import { useMemo, useSyncExternalStore } from 'react';
import { identityOf, kindByName, olderChoice, SPLIT_KINDS, splitFields, type Identity, type SplitKind, type StudyChoice } from '../lib/core/studyIdentity';
import type { Dataset, Settings } from '../lib/core/types';
import { keptNow, onKept, useKept } from './kept';

const KEY = 'study identity', NONE: StudyChoice = { field: '', kind: 'study' };
const known = (v: unknown): v is StudyChoice => !!v && typeof v === 'object' && typeof (v as StudyChoice).field === 'string' && SPLIT_KINDS.includes((v as StudyChoice).kind);
/** as text, so that an unchanged choice is the same value for React */
const read = (metaFields: string[]) => { const kept = keptNow(), own = kept[KEY]; return JSON.stringify(known(own) ? own : olderChoice(kept, metaFields)); };

export interface StudyIdentity extends Identity { /** '' takes the choice back */ choose: (field: string, kind?: SplitKind) => void; /** for keys of results: field and kind */ key: string }
/** Two places on one page that ask get the same answer at once: it is read from the store, not from the component. */
export function useStudyIdentity(ds: Dataset, st: Settings, possible = true): StudyIdentity {
  const [, keep] = useKept<StudyChoice>(KEY, NONE, known), text = useSyncExternalStore(onKept, () => read(ds.metaFields));
  const fields = useMemo(() => (possible ? splitFields(ds, st) : []), [possible, ds, st.groupField, st.groupA, st.groupB, st.design]);
  return useMemo(() => {
    const it = identityOf(ds, fields, JSON.parse(text) as StudyChoice | null);
    return { ...it, key: it.now ? `${it.now.kind} ${it.now.field}` : '', choose: (field: string, kind?: SplitKind) => keep(field ? { field, kind: kind ?? kindByName(field) } : NONE) };
  }, [ds, fields, text]);
}
