// The table behind a figure, with the settings it was made with as comment lines above the header. To read it, skip as many lines as start
// with # (R: skip, pandas: skiprows). comment.char = "#" would also cut a row at a # inside a name.
import { toTsv } from './export';

export type Note = [name: string, value: string | number];
const line = (s: string | number) => String(s).replace(/[\r\n\t]+/g, ' ');

export function figureTable(notes: Note[], head: string[], rows: (string | number)[][]): string {
  const program: Note = ['MADAME', `${__APP_VERSION__} (${__REVISION__})`];
  return [...[program, ...notes].map(([k, v]) => `# ${line(k)}: ${line(v)}`), toTsv(head, rows)].join('\n');
}
