// Whether the user wants local copies, and how long they stay. Apart from localAnalyses.ts, because the menu asks this at every
// start, and the rest only has to arrive for users who keep copies.
import type { Retention } from '../../app/workspace/types';

export const SETTING = 'madame-local-copies';
const DAYS: Retention[] = ['always', '1', '7', '30'];
/** Whether the user ever said yes here; copies from then may be left after local copies were switched off. */
export const askedBefore = (): boolean => { try { return localStorage.getItem(SETTING) !== null; } catch { return false; } };
export interface LocalSetting { on: boolean; days: Retention }
export function localSetting(): LocalSetting {
  try {
    const s = JSON.parse(localStorage.getItem(SETTING) || 'null');
    return { on: s?.on === true, days: DAYS.includes(s?.days) ? s.days : '7' };
  } catch { return { on: false, days: '7' }; }
}
