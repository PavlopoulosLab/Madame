// The name of an analysis of the list "Open analyses" in sentences and on buttons.
import type { Back } from './types';

const LONG = 36;
const short = (name: string) => { const all = [...name]; return all.length > LONG ? `${all.slice(0, LONG - 1).join('').trimEnd()}…` : name; };
const marked = (name: string, { mark }: Back) => (mark ? `${name} (${mark})` : name);
/** with what tells it apart from another one of the same name */
export const fullName = (a: Back) => marked(a.name, a);
/** "Restore Colorectal cancer, 5 cohorts": for the button, and in full for its tooltip and for screen readers */
export const restoreWords = (a: Back) => ({ label: `Restore ${marked(short(a.name), a)}`, title: `Restore ${fullName(a)}` });

/** for the question, and after a session was saved */
export const NOT_IN_FILE = 'A session file does not hold the collected figures. The analysis ZIP does.';
