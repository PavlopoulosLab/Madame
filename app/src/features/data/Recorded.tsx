// "How many samples have an age, a sex, …?" for the studies that are chosen in a public collection, one line per study.
import { Fragment } from 'react';
import { useTabState } from './tabState';
import { percent } from './recordedFields';
import './recorded.css';

export interface RecordedRow { name: string; samples: number; /** samples with a value, in the order of the fields */ filled: number[] }
const n = (v: number) => v.toLocaleString('en');

export function Recorded({ fields, rows }: { fields: string[]; rows: RecordedRow[] }) {
  const [open, setOpen] = useTabState('curated recorded', false);
  const all: RecordedRow = { name: 'All chosen', samples: rows.reduce((t, r) => t + r.samples, 0), filled: fields.map((_, k) => rows.reduce((t, r) => t + r.filled[k], 0)) };
  return (
    <details className="study-inside recorded" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Samples with a value: <span>{fields.map((f, k) => `${f} ${percent(all.filled[k], all.samples)}`).join(', ')}</span></summary>
      <div className="recorded-table" tabIndex={0} role="group" aria-label="Samples with a value per study"><table className="data" data-nosort>
        <thead><tr><th scope="col">Study</th>{fields.map((f) => <th key={f} scope="col">{f}</th>)}</tr></thead>
        <tbody>{[...rows, ...(rows.length > 1 ? [all] : [])].map((r) => <tr key={r.name} className={r === all ? 'recorded-all' : undefined}>
          <th scope="row">{r.name.split('_').map((part, k) => <Fragment key={k}>{k > 0 && <>_<wbr /></>}{part}</Fragment>)}<small>{n(r.samples)} {r.samples === 1 ? 'sample' : 'samples'}</small></th>
          {r.filled.map((v, k) => <td key={fields[k]}>{v ? n(v) : 'none'}{v > 0 && <small>{percent(v, r.samples)}</small>}<span className="bar-mini" aria-hidden><i style={{ width: `${(100 * v) / r.samples}%` }} /></span></td>)}
        </tr>)}</tbody>
      </table></div>
      <p className="small muted">A comparison that is adjusted for a field uses only the samples with a value for it. {rows.length > 1 && 'A sample that is in two studies is counted in both here. '}After opening, the Check data page shows how complete each group is.</p>
    </details>
  );
}
