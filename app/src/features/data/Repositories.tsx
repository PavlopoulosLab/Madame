// Public repositories, and what can be done with each: searched and analysed here, searched here and downloaded there, or
// only opened. The address keeps the choice: #public (MGnify), #public/curated, #public/qiita. Each source stands alone, so
// one that fails leaves the others and the user's own files as they are.
import { lazy, Suspense, useSyncExternalStore } from 'react';
import type { Ctx } from '../../app/context';
import { ErrorBoundary, navigateTabs } from '../../ui';
import { sourceById } from '../../lib/io/sources';

const PublicData = lazy(() => import('./PublicData'));
const CuratedData = lazy(() => import('./CuratedData'));
const QiitaData = lazy(() => import('./QiitaData'));
const REPOSITORIES = [
  { id: 'mgnify', label: 'MGnify', sub: 'All biomes, amplicon and shotgun', how: 'Search and analyse directly', Page: PublicData },
  { id: 'curated', label: 'curatedMetagenomicData', sub: 'Human shotgun cohorts that can be combined', how: 'Search and analyse directly', Page: CuratedData },
  { id: 'qiita', label: 'Qiita', sub: 'Amplicon studies with rich sample metadata', how: 'Search, download there, import the files', Page: QiitaData },
];
const ELSEWHERE = [
  { id: 'gmrepo', text: 'Human gut metagenomes, sorted by disease. MADAME cannot search it or read its files as they are: the tables have to be rearranged by hand first.' },
  { id: 'srascout', text: 'Finds raw sequencing projects. Process the reads yourself, then load the table under “Your files”.' },
];
const onHash = (l: () => void) => { window.addEventListener('hashchange', l); return () => window.removeEventListener('hashchange', l); };

export default function Repositories({ ctx }: { ctx: Ctx }) {
  const hash = useSyncExternalStore(onHash, () => location.hash);
  const open = REPOSITORIES.find((r) => hash === `#public/${r.id}`) ?? REPOSITORIES[0];
  return (
    <>
      <p className="lede">Each study comes from its source when you ask for it, and MADAME keeps no copy. If a repository does not answer, the others and your own files still work.</p>
      <div className="repo-seg" role="tablist" aria-label="Repository" onKeyDown={navigateTabs}>
        {REPOSITORIES.map(({ id, label, sub, how }) => (
          <button key={id} id={`repository-${id}`} role="tab" tabIndex={open.id === id ? 0 : -1} aria-selected={open.id === id} aria-controls="repository-panel" className={'repo-btn' + (open.id === id ? ' on' : '')} onClick={() => ctx.goto('public', id === 'mgnify' ? undefined : id)}>
            <b>{label}</b><span>{sub}</span><span className="repo-how">{how}</span>
          </button>
        ))}
      </div>
      <div id="repository-panel" role="tabpanel" aria-labelledby={`repository-${open.id}`}>
        <ErrorBoundary key={open.id} onSave={ctx.saveSession}>
          <Suspense fallback={<p className="muted">Loading…</p>}><open.Page ctx={ctx} /></Suspense>
        </ErrorBoundary>
      </div>
      <section className="more-repos" aria-labelledby="more-repos">
        <h3 id="more-repos">Other repositories</h3>
        <ul>{ELSEWHERE.map(({ id, text }) => { const s = sourceById(id)!; return (
          <li key={id}><b>{s.name}</b><p>{text}</p><a href={s.url} target="_blank" rel="noreferrer" aria-label={`Open external repository: ${s.name}`}>Open external repository</a></li>
        ); })}</ul>
        <p className="small muted">Terms, licences and what each service sees: <button className="link-btn" onClick={() => ctx.goto('licences')}>Data sources &amp; licences</button></p>
      </section>
    </>
  );
}
