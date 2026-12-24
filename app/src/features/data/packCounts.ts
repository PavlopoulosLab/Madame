// Moves the counts of a large table between a worker and the page as one buffer. Copying 20 million numbers as nested
// arrays would block the page about four times longer than rebuilding the rows here.
import type { Read, ReadResult } from './readUpload';

export interface Packed { result: ReadResult; counts?: Float64Array }

export function packCounts(result: ReadResult): { packed: Packed; transfer: ArrayBuffer[] } {
  const read = result.read;
  if (read?.slot !== 'table') return { packed: { result }, transfer: [] };
  const { table } = read, n = table.samples.length;
  const counts = new Float64Array(table.counts.length * n);
  table.counts.forEach((row, i) => counts.set(row, i * n));
  return { packed: { result: { ...result, read: { ...read, table: { ...table, counts: [] } } }, counts }, transfer: [counts.buffer as ArrayBuffer] };
}

/** An object without inherited names, so that an ID such as "constructor" is only found when the file holds it. */
export const bare = <T,>(...maps: (Record<string, T> | undefined)[]): Record<string, T> => Object.assign(Object.create(null), ...maps);

// the parsers return bare objects, but the copy that leaves the worker is an ordinary one
function bareMaps(read: Read): Read {
  switch (read.slot) {
    case 'table': return { ...read, table: { ...read.table, taxonomy: bare(read.table.taxonomy), metadata: bare(read.table.metadata) } };
    case 'meta': return { ...read, metadata: bare(read.metadata) };
    case 'taxonomy': return { ...read, taxonomy: bare(read.taxonomy), confidence: read.confidence && bare(read.confidence) };
    case 'viral': return { ...read, records: bare(read.records) };
    case 'tree': return read;
  }
}

export function unpackCounts({ result, counts }: Packed): ReadResult {
  const read = result.read && bareMaps(result.read);
  if (read?.slot !== 'table' || !counts) return { ...result, read };
  const n = read.table.samples.length;
  const rows = read.table.features.map((_, i) => {
    const row = new Array<number>(n), at = i * n;
    for (let j = 0; j < n; j++) row[j] = counts[at + j];
    return row;
  });
  return { ...result, read: { ...read, table: { ...read.table, counts: rows } } };
}
