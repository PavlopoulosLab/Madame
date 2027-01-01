// Step 1, "Load data": where the data come from (own files, a published study, a tutorial, a public repository), and what is open now.
import { useSyncExternalStore } from 'react';
import type { Ctx } from '../../app/context';
import { navigateTabs } from '../../ui';
import LoadedData from './LoadedData';
import Repositories from './Repositories';
import { PublishedStudies, Tutorials } from './ReadyStudies';
import UploadCard from './UploadCard';
import './data.css';
import { bringIntoView } from '../../ui/bringIntoView';

export { tutorialDataset } from './tutorials';

type Source = 'files' | 'real' | 'tutorial' | 'public';
const SOURCES: { id: Source; label: string; sub: string }[] = [
  { id: 'files', label: 'Your files', sub: 'Abundance tables and metadata' },
  { id: 'real', label: 'Published studies', sub: 'One built in, six loaded on demand' },
  { id: 'public', label: 'Public repositories', sub: 'MGnify, curatedMetagenomicData, Qiita' },
  { id: 'tutorial', label: 'Tutorials', sub: 'Simulated data to learn with' },
];
const onHash = (l: () => void) => { window.addEventListener('hashchange', l); return () => window.removeEventListener('hashchange', l); };

export default function DataTab({ ctx, publicView }: { ctx: Ctx; publicView?: boolean }) {
  // the address says which source is open: #data, #data/real, #data/tutorial, and #public, #public/curated, #public/qiita
  const hash = useSyncExternalStore(onHash, () => location.hash);
  const source: Source = publicView ? 'public' : hash === '#data/tutorial' ? 'tutorial' : hash === '#data/real' ? 'real' : 'files';
  const choose = (s: Source) => ctx.goto(s === 'public' ? 'public' : 'data', s === 'tutorial' || s === 'real' ? s : undefined);
  const showResult = () => requestAnimationFrame(() => {
    const result = document.getElementById('data-loaded'); // found again, because the page is built anew for other data
    bringIntoView(result?.closest('.card'));
    result?.focus({ preventScroll: true });
  });
  return (
    <>
      <section className="card">
        <h2>Where are your data?</h2>
        <div className="src-seg" role="tablist" aria-label="Data source" onKeyDown={navigateTabs}>
          {SOURCES.map(({ id, label, sub }) => (
            <button key={id} id={`source-${id}`} role="tab" tabIndex={source === id ? 0 : -1} aria-selected={source === id} aria-controls="source-panel" className={'src-btn' + (source === id ? ' on' : '')} onClick={() => choose(id)}>
              <b>{label}</b><span>{sub}</span>
            </button>
          ))}
        </div>
        <div className="seg-panel" id="source-panel" role="tabpanel" aria-labelledby={`source-${source}`}>
          {source === 'files' && <UploadCard ctx={ctx} onLoaded={showResult} />}
          {source === 'real' && <PublishedStudies ctx={ctx} />}
          {source === 'tutorial' && <Tutorials ctx={ctx} />}
          {source === 'public' && <Repositories ctx={ctx} />}
        </div>
      </section>
      {source === 'files' && <LoadedData ctx={ctx} />}
    </>
  );
}
