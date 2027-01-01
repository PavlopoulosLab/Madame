// Step 1, "Load data": where the data come from (own files, a published study, a tutorial, MGnify), and what is open now.
import { useRef, useSyncExternalStore } from 'react';
import type { Ctx } from '../../app/context';
import { navigateTabs } from '../../ui';
import LoadedData from './LoadedData';
import PublicData from './PublicData';
import { PublishedStudies, Tutorials } from './ReadyStudies';
import UploadCard from './UploadCard';
import './data.css';

export { tutorialDataset } from './tutorials';

type Source = 'files' | 'real' | 'tutorial' | 'public';
const SOURCES: { id: Source; label: string; sub: string }[] = [
  { id: 'files', label: 'Your files', sub: 'Abundance tables and metadata' },
  { id: 'real', label: 'Published studies', sub: 'Nine curated datasets, ready to open' },
  { id: 'public', label: 'Public repositories', sub: 'Find and open studies in MGnify' },
  { id: 'tutorial', label: 'Tutorials', sub: 'Simulated data to learn with' },
];
const onHash = (l: () => void) => { window.addEventListener('hashchange', l); return () => window.removeEventListener('hashchange', l); };

export default function DataTab({ ctx, publicView }: { ctx: Ctx; publicView?: boolean }) {
  // the address says which source is open: #data, #data/real, #data/tutorial, and #public for MGnify
  const hash = useSyncExternalStore(onHash, () => location.hash);
  const source: Source = publicView ? 'public' : hash === '#data/tutorial' ? 'tutorial' : hash === '#data/real' ? 'real' : 'files';
  const choose = (s: Source) => ctx.goto(s === 'public' ? 'public' : 'data', s === 'tutorial' || s === 'real' ? s : undefined);
  const result = useRef<HTMLHeadingElement>(null);
  const showResult = () => requestAnimationFrame(() => {
    result.current?.closest('.card')?.scrollIntoView({ block: 'start' });
    result.current?.focus({ preventScroll: true });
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
          {source === 'public' && <PublicData ctx={ctx} />}
        </div>
      </section>
      {source === 'files' && <LoadedData ref={result} ctx={ctx} />}
    </>
  );
}
