// The data that are open now, in a few numbers, with what needs a look. The way on to the data check is the
// Next button at the foot of the page.
import { offered } from '../../app/postponed';
import { useMemo, useState, type ReactNode } from 'react';
import type { Ctx, TabId } from '../../app/context';
import { viewOf } from '../../app/navigation';
import { moduleHasData } from '../../app/needs';
import { leftOut, openPoints, readTotals } from '../../lib/core/checks';
import { MEASURES, measureOf, type Provenance } from '../../lib/core/types';
import { day, publicationLink, releaseName } from '../../lib/io/provenance';
import { datasetRef } from '../../lib/io/share';
import { sourceById } from '../../lib/io/sources';
import { OpenData } from './OpenData';

const SPECIAL: TabId[] = ['functions', 'mags', 'virome', 'integration', 'strains', 'resistome', 'crispr'];

const Out = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;
const SHOWN = 3;

/** Where retrieved data came from, in one line; what is needed to check it later folds out. */
function Source({ p, edited }: { p: Provenance; edited?: boolean }) {
  const source = sourceById(p.source), studies = p.publications ?? [], more = p.accessions.length - SHOWN;
  const bundled = source?.kind === 'example' && !source.hosts;
  const study = (x: NonNullable<Provenance['publications']>[number]) => { const href = publicationLink(x), name = x.text.replace(/[. ]*https:\/\/doi\.org\/.*$/, '') || x.doi || `PubMed ${x.pmid}`; return href ? <Out href={href}>{name}</Out> : name; };
  return (
    <div className="data-source">
      <p>Source: {p.urls[0] ? <Out href={p.urls[0]}>{p.repository}</Out> : p.repository}
        {p.accessions.length > 0 && `, ${p.accessions.slice(0, SHOWN).join(', ')}${more > 0 ? ` and ${more} more` : ''}`}
        {bundled ? ', a copy that comes with MADAME' : `, ${source?.kind === 'link' ? 'opened' : 'retrieved'} ${day(p.retrieved)}`}{p.release && `, ${releaseName(p.release)}`}.
        {studies.length > 0 && <> Please cite {studies.length === 1 ? study(studies[0]) : `the ${studies.length} original publications`}.</>}
        {edited && ' You have changed the data since.'}</p>
      <details><summary>Details of the source</summary>
        <dl>
          {more > 0 && <><dt>Accessions</dt><dd>{p.accessions.join(', ')}</dd></>}
          {p.pipeline && <><dt>Processed with</dt><dd>{p.pipeline}</dd></>}
          {studies.length > 1 && <><dt>Publications</dt><dd><ul>{studies.map((x, i) => <li key={i}>{study(x)}</li>)}</ul></dd></>}
          {Object.entries(p.settings ?? {}).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          <dt>Terms</dt><dd>{p.terms ? <Out href={p.terms.url}>{p.terms.text}</Out> : 'not stated'}</dd>
          {source && <><dt>How to cite</dt><dd>{source.attribution}</dd></>}
          {p.urls.length > 1 && <><dt>Addresses read</dt><dd><ul>{p.urls.slice(1).map((u) => <li key={u}><Out href={u}>{u}</Out></li>)}</ul></dd></>}
          <dt>Checksum (SHA-256)</dt><dd>{p.sha256 ? <>table <code>{p.sha256.table}</code><br />metadata <code>{p.sha256.metadata}</code><br /><span className="muted">MADAME uses it to tell whether the source has changed when a shared link is opened.</span></> : 'not computed, because this page was not opened over a secure connection'}</dd>
        </dl>
      </details>
    </div>
  );
}

export default function LoadedData({ ctx }: { ctx: Ctx }) {
  const { dsAll, ds, proc, st } = ctx;
  const [inside, setInside] = useState(false);
  const kind = datasetRef(dsAll).kind, example = kind === 'example';
  const reads = useMemo(() => dsAll.isRelative ? null : readTotals(dsAll).sort((a, b) => a - b), [dsAll]);
  // the diagnostic of the study design waits for the Data check page
  const open = openPoints(ctx.review).filter((c) => c.id !== 'confounding' && c.id !== 'design');
  const out = leftOut(ds, proc, st);
  // the check above the notes already names the samples without metadata
  const notes = open.some((c) => c.id === 'metadata') ? dsAll.notes.filter((t) => !t.includes('no metadata row (')) : dsAll.notes;
  // what the source always says folds out; what was read from your own files, and what a shared link found, stays in sight
  const shown = notes.filter((t) => kind === 'upload' || t.startsWith('Opened from a shared')), folded = notes.filter((t) => !shown.includes(t));
  const list = (of: string[]) => <ul className="data-notes small muted" aria-label="Notes on these data">{of.map((note, i) => <li key={i}>{note}</li>)}</ul>;
  const special = SPECIAL.filter((t) => offered(t) && moduleHasData(t, dsAll));
  const n = (v: number) => Math.round(v).toLocaleString('en');
  return (
    <section className="card loaded-data">
      <h2 id="data-loaded" tabIndex={-1}>{example ? 'Open now: example data, not yours' : 'Data loaded'}</h2>
      <p className="lede"><b>{dsAll.name}</b>{example && '. Load your files above to replace them.'}</p>
      {dsAll.provenance && <Source p={dsAll.provenance} edited={dsAll.edited} />}
      <div className="data-stats">
        <div className="stat"><b>{dsAll.samples.length}</b><span>{dsAll.samples.length === 1 ? 'sample' : 'samples'}{proc.samples.length < dsAll.samples.length && `, ${proc.samples.length} analysed`}</span></div>
        <div className="stat"><b>{dsAll.features.length.toLocaleString('en')}</b><span>{dsAll.features.length === 1 ? 'feature' : 'features'}</span></div>
        <div className="stat"><b>{reads?.length ? (reads.length === 1 ? n(reads[0]) : `${n(reads[0])} to ${n(reads[reads.length - 1])}`) : MEASURES[measureOf(dsAll)].plural}</b><span>{reads?.length ? (reads.length === 1 ? 'reads in the sample' : 'reads per sample, all samples') : 'read depth is unknown'}</span></div>
        <div className="stat"><b>{dsAll.metaFields.length}</b><span>metadata {dsAll.metaFields.length === 1 ? 'field' : 'fields'}</span></div>
      </div>
      {open.length > 0 && <ul className="check-list" aria-label="Worth a look">{open.map((c) => (
        <li key={c.key} className={c.level}><span className="check-icon" aria-hidden>{c.level === 'stop' ? '✕' : '!'}</span>
          <div><b>{c.title}</b><p>{c.id === 'samples' && out.length > 0 ? `${out.slice(0, 3).map((o) => `${o.sample} (${ds.isRelative ? '' : `${n(o.reads)} reads, `}${o.reason})`).join('; ')}${out.length > 3 ? ` and ${out.length - 3} more` : ''}` : c.detail}</p></div></li>))}</ul>}
      {shown.length > 0 && list(shown)}
      {folded.length > 0 && <details className="about"><summary>Notes on these data</summary>{list(folded)}</details>}
      <details className="fold data-inside" onToggle={(e) => { if (e.target === e.currentTarget) setInside(e.currentTarget.open); }}><summary><b>See and edit what is in the files</b></summary>{inside && <OpenData ctx={ctx} />}</details>
      {special.length > 0 && <div className="row more-pages"><span>These data also open:</span>{special.map((t) => <button key={t} className="btn small" onClick={() => ctx.goto(t)}>{viewOf(t).label}</button>)}</div>}
    </section>
  );
}
