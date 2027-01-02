// "Search repositories": what can be done with each: searched and analysed here, searched here and downloaded there, or only
// opened. The address keeps the choice: #public (MGnify), #public/curated, #public/qiita, #public/gmrepo. Each source stands
// alone, so one that fails leaves the others and the user's own files as they are.
import { Fragment, lazy, Suspense, useSyncExternalStore } from 'react';
import type { Ctx } from '../../app/context';
import { ErrorBoundary, Explain, navigateTabs, ToolMark } from '../../ui';
import { sourceById } from '../../lib/io/sources';

const PublicData = lazy(() => import('./PublicData'));
const CuratedData = lazy(() => import('./CuratedData'));
const QiitaData = lazy(() => import('./QiitaData'));
const REPOSITORIES = [
  { id: 'mgnify', label: 'MGnify', sub: 'All biomes, amplicon and shotgun', how: 'Search and analyse directly', Page: PublicData },
  { id: 'curated', label: 'curatedMetagenomicData', sub: 'Human shotgun cohorts', how: 'Search and combine compatible studies', Page: CuratedData },
  { id: 'qiita', label: 'Qiita', sub: 'Amplicon studies with rich metadata', how: 'Search, download and import', Page: QiitaData },
  { id: 'gmrepo', label: 'GMrepo', sub: 'Human gut, sorted by disease', how: 'External access and guided import', Page: GMrepo },
];
const onHash = (l: () => void) => { window.addEventListener('hashchange', l); return () => window.removeEventListener('hashchange', l); };
const Out = ({ to, name, children }: { to: string; name?: string; children: React.ReactNode }) => <a href={to} target="_blank" rel="noreferrer" aria-label={name}>{children}</a>;

export default function Repositories({ ctx }: { ctx: Ctx }) {
  const hash = useSyncExternalStore(onHash, () => location.hash);
  const open = REPOSITORIES.find((r) => hash === `#public/${r.id}`) ?? REPOSITORIES[0], scout = sourceById('srascout')!;
  return (
    <>
      <div className="repo-seg" role="tablist" aria-label="Repository" onKeyDown={navigateTabs}>
        {REPOSITORIES.map(({ id, label, sub }) => (
          <button key={id} id={`repository-${id}`} role="tab" tabIndex={open.id === id ? 0 : -1} aria-selected={open.id === id} aria-controls="repository-panel" className={'repo-btn' + (open.id === id ? ' on' : '')} onClick={() => ctx.goto('public', id === 'mgnify' ? undefined : id)}>
            <b>{label.split(/(?=[A-Z][a-z]{2})/).map((w, i) => <Fragment key={w}>{i > 0 && <wbr />}{w}</Fragment>)}</b><span>{sub}</span>
          </button>
        ))}
      </div>
      <div id="repository-panel" role="tabpanel" aria-labelledby={`repository-${open.id}`}>
        <div className="repo-head"><ToolMark id={open.id} h={30} link /><p>{open.how}</p></div>
        <ErrorBoundary key={open.id} onSave={ctx.saveSession}>
          <Suspense fallback={<p className="muted">Loading…</p>}><open.Page ctx={ctx} /></Suspense>
        </ErrorBoundary>
      </div>
      <p className="repo-foot">Only raw reads? <Out to={scout.url} name="SRAscout, an external website">SRAscout</Out> finds them. Terms of every source: <button className="link-btn" onClick={() => ctx.goto('licences')}>Data sources &amp; licences</button>
        <Explain title="How MADAME uses repositories" label="More"><p>Each study comes from its source when you ask for it, and MADAME keeps no copy. If a repository does not answer, the others and your own files still work.</p>
          <p>SRAscout finds raw sequencing projects. Process the reads yourself, then load the table under “Your files”.</p></Explain></p>
    </>
  );
}

/** MADAME cannot search GMrepo or read its files as they are: what to do there, and how the tables have to look here. */
function GMrepo({ ctx }: { ctx: Ctx }) {
  const s = sourceById('gmrepo')!;
  return (
    <>
      <p className="lede">MADAME cannot search GMrepo or read its files as they are. Three steps bring a study here.</p>
      <ol className="qiita-steps">
        <li><b>Find and download.</b> Open <Out to={s.url}>GMrepo</Out>, choose a disease and a project, and save the abundances of its runs and what is known about them.</li>
        <li><b>Rearrange in a spreadsheet.</b> Abundance table: one row per taxon, one column per run. Sample metadata: one row per run, with the same run names. <a href="#help/format-table">Accepted formats</a></li>
        <li><b>Load both files.</b> They stay in this browser.</li>
      </ol>
      <div className="row"><button type="button" className="btn primary" onClick={() => ctx.goto('data')}>Go to Your files</button></div>
      <p className="small muted">{s.dataLicence.text} {s.attribution}</p>
    </>
  );
}
