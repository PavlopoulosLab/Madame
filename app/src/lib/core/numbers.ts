// The numbers of uploaded text tables: the one place that decides what a comma in a number means. A cell that cannot
// be read stops the file with a message, so that a wrong number never enters an analysis unnoticed.
import { isMissing } from './missing';
import type { Grid } from './parse';

export const DECIMAL_COMMA = /^-?\d*,\d+(e[+-]?\d+)?\s*%?$/i;
/** 1,234 and 2,345,678; with one comma it can also be a decimal comma */
export const THOUSANDS = /^-?[1-9]\d{0,2}(,\d{3})+\s*%?$/;
/** 1.234 and 2.345.678; with one point it can also be a decimal point */
export const THOUSANDS_POINT = /^-?[1-9]\d{0,2}(\.\d{3})+\s*%?$/;
/** 1 234 or 1'234, as spreadsheets in some languages write it; the space is often one that does not break the line */
const THOUSANDS_SPACE = /^-?[1-9]\d{0,2}([\s\u00a0\u202f'’]\d{3})+([.,]\d+)?\s*%?$/;
/** also 1e-05, which R writes beside 0,5 */
const WHOLE = /^-?\d+(e[+-]?\d+)?\s*%?$/i;
const TWO_WAYS = 'contain commas that can be read in two ways (1,234 is either 1.234 or 1234). Save the file with a dot as the decimal separator and no thousands separator.';

export const twoWays = (what = 'The numbers') => Error(`${what} ${TWO_WAYS}`);
/** No value recorded; many tools write a dash. */
export const noValue = (v: string | undefined) => isMissing(v) || v!.trim() === '-';
const finite = (v: string) => v !== '' && Number.isFinite(Number(v));
const withoutPercent = (v: string) => v.replace(/\s*%$/, '');
const short = (v: string) => (v.length > 30 ? v.slice(0, 28) + '…' : v);
/** Name of a column as the user sees it: a row when the grid was turned after reading. */
const place = (g: Grid, c: number, of: 'column' | 'Column') => `${g.turned ? (of === 'Column' ? 'Row' : 'row') : of} ${g.header[c] || c + 1}`;

/** What to do about a number with a comma or with spaces; '' for other cells. */
export function commaHint(v: string): string {
  if (THOUSANDS_SPACE.test(v)) return 'Remove the signs that separate thousands, so that 1 234 becomes 1234.';
  if (THOUSANDS.test(v)) return 'Remove the thousands separators; if the comma is a decimal comma, write a dot instead.';
  return /^-?[\d.]*,\d+(e[+-]?\d+)?\s*%?$/i.test(v) ? 'Use a dot as the decimal separator, not a comma.' : '';
}

/** Columns of numbers without a point and numbers with one comma: surely decimal commas, or `unclear` when all look like 1,234. */
export function commaColumns(g: Grid): { decimal: number[]; unclear: number[] } {
  const decimal: number[] = [], unclear: number[] = [];
  g.header.forEach((_, c) => {
    let commas = false, sure = false;
    for (const r of g.rows) {
      const v = r[c];
      if (DECIMAL_COMMA.test(v)) { commas = true; if (!THOUSANDS.test(v)) sure = true; }
      else if (!WHOLE.test(v) && !noValue(v)) return;
    }
    if (commas) (sure ? decimal : unclear).push(c);
  });
  return { decimal, unclear };
}

/** Writes the decimal commas of these columns as points, in place. */
export function commasToPoints(g: Grid, columns: number[]) {
  for (const r of g.rows) for (const c of columns) if (DECIMAL_COMMA.test(r[c])) r[c] = r[c].replace(',', '.');
}

/** Semicolon files come from spreadsheets that write 10,5 for 10.5. Changes the numbers of `g` in place; other files are
 *  left as they are. */
function readDecimalCommas(g: Grid) {
  if (g.delimiter !== ';') return;
  const { decimal, unclear } = commaColumns(g);
  // one spreadsheet writes all its columns the same way, so one sure column settles the others
  if (unclear.length && !decimal.length) throw twoWays(`The numbers in ${place(g, unclear[0], 'column')}`);
  commasToPoints(g, [...decimal, ...unclear]);
  if (decimal.length) g.decimalCommas = true;
}

/**
 * Reader for the number cells of a table: `const num = numberReader(g); num(row, column)`. Gives undefined for a missing
 * column or value, takes the percent sign off, and throws an error that names the cell when it is not a number.
 * `whole` is for counts and lengths in bp, where 12,345 can only be 12345.
 */
export function numberReader(g: Grid) {
  readDecimalCommas(g);
  const holds = (row: string[], column: number) =>
    `${place(g, column, 'Column')} holds “${short(row[column])}” (${g.turned ? 'column' : 'row'} ${row[0] || g.rows.indexOf(row) + 1}), which`;
  return (row: string[], column: number, whole = false): number | undefined => {
    const cell = row[column];
    if (!cell) return undefined;
    // a spreadsheet that writes 10,5 writes 12.345 for 12345
    if (THOUSANDS_POINT.test(cell) && (g.decimalCommas || (whole && g.delimiter === ';')))
      throw Error(`${holds(row, column)} can be read in two ways, with a decimal point or a thousands separator. Save the file with a dot as the decimal separator and no thousands separator.`);
    if (finite(cell)) return Number(cell);
    if (noValue(cell)) return undefined;
    let v = withoutPercent(cell);
    if (THOUSANDS.test(v) && (whole || v.indexOf(',') !== v.lastIndexOf(','))) v = v.replace(/,/g, '');
    if (finite(v)) return Number(v);
    throw Error(`${holds(row, column)} cannot be read as a number. ${commaHint(cell) || 'Correct it, or leave the cell empty.'}`);
  };
}

/** A number, also one that is written in a way that `numberReader` refuses. */
export const looksLikeNumber = (v: string) => finite(withoutPercent(v)) || commaHint(v) !== '';

/** Whether a column that is known by its name, such as a score, holds numbers. Most of its values decide: a few cells
 *  that cannot be read must be reported by the reader and not make the column disappear. */
export function isNumberColumn(g: Grid, column: number): boolean {
  const cells = g.rows.map((r) => r[column]).filter((v) => !noValue(v));
  return cells.length > 0 && cells.filter(looksLikeNumber).length * 2 >= cells.length;
}

/** For tables where every column may be a measurement or a remark: a column with a word in it is a remark. Those are
 *  listed in `leftOut` with the word, to be shown to the user (`leftOutNote`). */
export function numberColumns(g: Grid, columns: number[]): { numbers: number[]; leftOut: string[] } {
  const numbers: number[] = [], leftOut: string[] = [];
  for (const c of columns) {
    const cells = g.rows.map((r) => r[c]).filter((v) => !noValue(v));
    const word = cells.find((v) => !looksLikeNumber(v));
    if (cells.length && word === undefined) numbers.push(c);
    else leftOut.push(`${g.header[c] || c + 1} (${word === undefined ? 'no values' : `“${short(word)}”`})`);
  }
  return { numbers, leftOut };
}

/** '' when nothing was left out. */
export const leftOutNote = (leftOut: string[], reason = 'not all their values are numbers') =>
  leftOut.length ? `Left out, because ${reason}: ${leftOut.slice(0, 5).join(', ')}${leftOut.length > 5 ? ` and ${leftOut.length - 5} more` : ''}.` : '';
