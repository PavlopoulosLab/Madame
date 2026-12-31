// Long tables start with their first rows; "Show all" adds the rest, up to a number the browser draws without freezing.
// While rows are hidden, sorting by clicking a header is off (data-nosort), because it would rank only the visible part.
import { useState } from 'react';

const MOST = 2000;

/** `keep`: rows shown even beyond the first ones (e.g. selected taxa). `rest`: where to find every row of a huge table. */
export function useRowCap<T>(rows: T[], { first = 300, keep, rest = 'Download the data for all of them.' }: { first?: number; keep?: (row: T) => boolean; rest?: string } = {}) {
  const [open, setOpen] = useState(false);
  const limit = open ? MOST : first;
  const capped = rows.length > limit;
  const shown = capped ? rows.filter((r, i) => i < limit || keep?.(r)) : rows;
  const note = rows.length <= first ? null : (
    <p className="small muted" style={{ margin: '6px 0 0' }}>
      Showing {shown.length.toLocaleString('en')} of {rows.length.toLocaleString('en')} rows.{rows.length > MOST && ` ${rest}`}{' '}
      <button type="button" className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show fewer' : rows.length <= MOST ? `Show all ${rows.length.toLocaleString('en')}` : `Show ${MOST.toLocaleString('en')}`}</button>
    </p>
  );
  return { shown, note, nosort: capped ? { 'data-nosort': true } : {} };
}
