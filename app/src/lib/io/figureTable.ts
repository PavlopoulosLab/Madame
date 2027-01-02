// The table behind a figure, with the settings it was made with as comment lines above the header. To read it, skip as many lines as start
// with # (R: skip, pandas: skiprows). comment.char = "#" would also cut a row at a # inside a name.
import { CAVEAT, type SplitKind } from '../core/studyIdentity';
import { toTsv } from './export';

export type Note = [name: string, value: string | number];
const line = (s: string | number) => String(s).replace(/[\r\n\t]+/g, ' ');

export function figureTable(notes: Note[], head: string[], rows: (string | number)[][]): string {
  const program: Note = ['MADAME', `${__APP_VERSION__} (${__REVISION__})`];
  return [...[program, ...notes].map(([k, v]) => `# ${line(k)}: ${line(v)}`), toTsv(head, rows)].join('\n');
}
/** Columns and keys are called "study" whatever splits the samples, so that a program finds them. When the parts are no studies, these lines say what they are. */
export const splitNotes = (kind: SplitKind): Note[] => (kind === 'study' ? [] : [['split kind', kind], ['note', CAVEAT[kind]]]);
/** A plain table for studies, and the same table below these lines for other parts. */
export const splitTable = (kind: SplitKind, head: string[], rows: (string | number)[][]) => (kind === 'study' ? toTsv(head, rows) : figureTable(splitNotes(kind), head, rows));
