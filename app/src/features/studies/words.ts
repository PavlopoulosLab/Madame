// The cards of the Meta-analysis page are written for studies. Where the data were split by a centre, a country or sex, they say so:
// the page says what it pools, and every card takes that, and the words for it, from here.
import { createContext, useContext, useMemo } from 'react';
import { sayer, type Say, type SplitKind } from '../../lib/core/studyIdentity';

export const Parts = createContext<SplitKind>('study');
export const useParts = () => useContext(Parts);
export const useWords = (): Say => { const kind = useParts(); return useMemo(() => sayer(kind), [kind]); };
