import type { Ctx } from '../../app/context';
import type { Note } from '../../lib/io/figureTable';
import { rankLabel } from '../../lib/core/process';

const share = (x: number) => `${+(100 * x).toFixed(4)}%`;
/** What a file says about the table that was analysed. */
export const tableNotes = ({ ds, st, proc }: Pick<Ctx, 'ds' | 'st' | 'proc'>): Note[] => [
  ['data', ds.name], ['level', rankLabel(ds, proc)], ['rows_analysed', proc.taxa.length], ['samples_analysed', proc.samples.length],
  ['filters', [`present (above ${share(st.minRelAbundance)}) in at least ${share(st.minPrevalence)} of samples`, ...(ds.isRelative ? [] : [`at least ${st.minDepth} reads per sample`])].join('; ')],
  ['left_out', 'what the filters removed is not in this file and was not analysed'],
];
