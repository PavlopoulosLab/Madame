// Charts on a phone: the same chart, drawn for a narrow frame, with shorter names, so it is read without scrolling sideways.
import { useSyncExternalStore } from 'react';
import { fitName } from './format';

/** drawing width of a chart on a phone, close to the width of its frame, so an 11 px text stays about 11 px */
export const PHONE_W = 340;
/** a name cut to the label column of such a chart, about 110 units; the tooltip has the full name */
export const phoneName = (name: string) => fitName(name, 9);

/** the width at which styles.css changes to one column; screen only, so a printed page keeps the wide chart */
const query = typeof matchMedia === 'undefined' ? null : matchMedia('screen and (max-width: 760px)');
const subscribe = (change: () => void) => { query?.addEventListener('change', change); return () => query?.removeEventListener('change', change); };
export const useNarrow = () => useSyncExternalStore(subscribe, () => !!query?.matches, () => false);
