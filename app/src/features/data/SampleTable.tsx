// Every sample with its reads and metadata, and a tick to leave it out of the analysis.
import { memo, useCallback, useMemo, useRef } from 'react';
import type { Ctx } from '../../app/context';
import { readTotals } from '../../lib/core/checks';
import { AllNone } from '../../ui';

type Status = 'used' | 'unticked' | 'rule' | 'dropped';
const WHY: Partial<Record<Status, string>> = { rule: 'Left out by a sample filter', dropped: 'Below the minimum number of reads, or empty after filtering' };

const Row = memo(function Row({ sample, status, reads, fields, meta, onTick }: { sample: string; status: Status; reads: string; fields: string[]; meta?: Record<string, string>; onTick: (sample: string, use: boolean) => void }) {
  return (
    <tr className={status === 'used' ? undefined : 'left-out'} title={WHY[status]}>
      <td><input type="checkbox" checked={status !== 'unticked'} disabled={status === 'rule'} aria-label={`Use ${sample}`} onChange={(e) => onTick(sample, e.target.checked)} /></td>
      <td><b>{sample}</b></td><td>{reads}</td>
      {fields.map((f) => <td key={f}>{meta?.[f]}</td>)}
    </tr>
  );
});

export default function SampleTable({ ctx }: { ctx: Ctx }) {
  const { dsAll, ds, proc, st, setSt } = ctx;
  const excluded = useMemo(() => new Set(st.excluded), [st.excluded]);
  const included = useMemo(() => new Set(ds.samples), [ds.samples]);
  const retained = useMemo(() => new Set(proc.samples), [proc.samples]);
  const reads = useMemo(() => dsAll.isRelative ? null : readTotals(dsAll), [dsAll]);
  // a stable handler, so a tick redraws one row and not the whole table
  const latest = useRef({ setSt, excluded: st.excluded ?? [] });
  latest.current = { setSt, excluded: st.excluded ?? [] };
  const onTick = useCallback((sample: string, use: boolean) => {
    const others = latest.current.excluded.filter((x) => x !== sample);
    latest.current.setSt({ excluded: use ? others : [...others, sample] });
  }, []);
  const status = (s: string): Status => excluded.has(s) ? 'unticked' : !included.has(s) ? 'rule' : retained.has(s) ? 'used' : 'dropped';
  const invert = () => { const next = dsAll.samples.filter((s) => !excluded.has(s)); if (next.length < dsAll.samples.length) setSt({ excluded: next }); };
  return (
    <section className="card">
      <h2>Samples and metadata</h2>
      <p className="lede">{dsAll.samples.length === 1 ? (proc.samples.length ? 'The sample is analysed' : 'The sample is not analysed') : `${proc.samples.length} of ${dsAll.samples.length} samples are analysed`}. Untick a sample to leave it out of every analysis, for example a failed library or a duplicate. <button className="link-btn" onClick={() => ctx.openSettings('data')}>Keep only some groups</button></p>
      <div className="scroll">
        <table className="data sample-table">
          <thead><tr><th title="Include in the analysis" data-nosort>Use <AllNone onAll={() => setSt({ excluded: [] })} extra={[{ label: 'invert', title: 'Swap used and unticked samples (at least one stays in)', on: invert }]} /></th><th>Sample</th><th>Reads</th>{dsAll.metaFields.map((f) => <th key={f}>{f}</th>)}</tr></thead>
          <tbody>{dsAll.samples.map((s, k) => <Row key={s} sample={s} status={status(s)} reads={reads ? Math.round(reads[k]).toLocaleString('en') : '—'} fields={dsAll.metaFields} meta={dsAll.metadata[s]} onTick={onTick} />)}</tbody>
        </table>
      </div>
    </section>
  );
}
