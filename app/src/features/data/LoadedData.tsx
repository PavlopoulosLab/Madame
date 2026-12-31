// The data that are open now, in a few numbers, with what needs a look. The way on to the data check is the
// Next button at the foot of the page.
import { offered } from '../../app/postponed';
import { forwardRef, useMemo } from 'react';
import type { Ctx, TabId } from '../../app/context';
import { viewOf } from '../../app/navigation';
import { moduleHasData } from '../../app/needs';
import { leftOut, openPoints, readTotals } from '../../lib/core/checks';
import { MEASURES, measureOf } from '../../lib/core/types';
import { datasetRef } from '../../lib/io/share';

const SPECIAL: TabId[] = ['functions', 'mags', 'virome', 'integration', 'strains', 'resistome', 'crispr'];

const LoadedData = forwardRef<HTMLHeadingElement, { ctx: Ctx }>(function LoadedData({ ctx }, heading) {
  const { dsAll, ds, proc, st } = ctx;
  const example = datasetRef(dsAll).kind === 'example';
  const reads = useMemo(() => dsAll.isRelative ? null : readTotals(dsAll).sort((a, b) => a - b), [dsAll]);
  // the diagnostic of the study design waits for the Data check page
  const open = openPoints(ctx.review).filter((c) => c.id !== 'confounding' && c.id !== 'design');
  const out = leftOut(ds, proc, st);
  // the check above the notes already names the samples without metadata
  const notes = open.some((c) => c.id === 'metadata') ? dsAll.notes.filter((t) => !t.includes('no metadata row (')) : dsAll.notes;
  const special = SPECIAL.filter((t) => offered(t) && moduleHasData(t, dsAll));
  const n = (v: number) => Math.round(v).toLocaleString('en');
  return (
    <section className="card loaded-data">
      <h2 ref={heading} tabIndex={-1}>{example ? 'Open now: example data, not yours' : 'Data loaded'}</h2>
      <p className="lede"><b>{dsAll.name}</b>{example && '. Load your files above to replace them.'}</p>
      <div className="data-stats">
        <div className="stat"><b>{dsAll.samples.length}</b><span>samples{proc.samples.length < dsAll.samples.length && `, ${proc.samples.length} analysed`}</span></div>
        <div className="stat"><b>{dsAll.features.length.toLocaleString('en')}</b><span>features</span></div>
        <div className="stat"><b>{reads?.length ? `${n(reads[0])} to ${n(reads[reads.length - 1])}` : MEASURES[measureOf(dsAll)].plural}</b><span>{reads?.length ? 'reads per sample, all samples' : 'read depth is unknown'}</span></div>
        <div className="stat"><b>{dsAll.metaFields.length}</b><span>metadata {dsAll.metaFields.length === 1 ? 'field' : 'fields'}</span></div>
      </div>
      {open.length > 0 && <ul className="check-list" aria-label="Worth a look">{open.map((c) => (
        <li key={c.key} className={c.level}><span className="check-icon" aria-hidden>{c.level === 'stop' ? '✕' : '!'}</span>
          <div><b>{c.title}</b><p>{c.id === 'samples' && out.length > 0 ? `${out.slice(0, 3).map((o) => `${o.sample} (${ds.isRelative ? '' : `${n(o.reads)} reads, `}${o.reason})`).join('; ')}${out.length > 3 ? ` and ${out.length - 3} more` : ''}` : c.detail}</p></div></li>))}</ul>}
      {notes.length > 0 && <ul className="data-notes small muted" aria-label="Notes on these data">{notes.map((note, i) => <li key={i}>{note}</li>)}</ul>}
      {special.length > 0 && <div className="row more-pages"><span>These data also open:</span>{special.map((t) => <button key={t} className="btn small" onClick={() => ctx.goto(t)}>{viewOf(t).label}</button>)}</div>}
    </section>
  );
});
export default LoadedData;
