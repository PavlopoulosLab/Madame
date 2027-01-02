// Step 1, "Load data": where the data come from (own files, a featured study, a repository, a guided example), and what is open now.
import { useSyncExternalStore } from 'react';
import type { Ctx } from '../../app/context';
import { navigateTabs } from '../../ui';
import LoadedData from './LoadedData';
import Repositories from './Repositories';
import { FeaturedStudies, GuidedExamples } from './ReadyStudies';
import UploadCard from './UploadCard';
import './data.css';
import { bringIntoView } from '../../ui/bringIntoView';

export { tutorialDataset } from './tutorials';

type Source = 'files' | 'real' | 'tutorial' | 'public';
const SOURCES: { id: Source; label: string; sub: string }[] = [
  { id: 'files', label: 'Your files', sub: 'Upload your own processed microbiome data.' },
  { id: 'real', label: 'Featured studies', sub: 'Selected published datasets, ready to open.' },
  { id: 'public', label: 'Search repositories', sub: 'Find studies in MGnify, curatedMetagenomicData, Qiita and others.' },
  { id: 'tutorial', label: 'Guided examples', sub: 'Learn with simulated data.' },
];
const onHash = (l: () => void) => { window.addEventListener('hashchange', l); return () => window.removeEventListener('hashchange', l); };

export default function DataTab({ ctx, publicView }: { ctx: Ctx; publicView?: boolean }) {
  // the address says which source is open: #data, #data/real, #data/tutorial, and #public, #public/curated, #public/qiita, #public/gmrepo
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
      <section className="load-sources">
        <h2 className="sr-only">Where your data come from</h2>
        <div className="src-seg" role="tablist" aria-label="Data source" onKeyDown={navigateTabs}>
          {SOURCES.map(({ id, label, sub }) => (
            <button key={id} id={`source-${id}`} role="tab" tabIndex={source === id ? 0 : -1} aria-selected={source === id} aria-controls="source-panel" className={'src-btn' + (source === id ? ' on' : '')} onClick={() => choose(id)}>
              <b>{label}</b><span>{sub}</span>
            </button>
          ))}
        </div>
        <p className="src-line">{SOURCES.find((s) => s.id === source)!.sub}</p>{/* on a phone, where the tabs have room for their names only */}
        <div className="seg-panel" id="source-panel" role="tabpanel" aria-labelledby={`source-${source}`}>
          {source === 'files' && <UploadCard ctx={ctx} onLoaded={showResult} />}
          {source === 'real' && <FeaturedStudies ctx={ctx} />}
          {source === 'tutorial' && <GuidedExamples ctx={ctx} />}
          {source === 'public' && <Repositories ctx={ctx} />}
        </div>
      </section>
      {source === 'files' && <LoadedData ctx={ctx} />}
    </>
  );
}
