// The way back to the last analysis, on the first page. Only for users who switched local copies on and have one; it opens
// nothing by itself.
import { Saved } from './RecentAnalyses';
import type { LocalEntry } from './types';
import './local.css';

export function ContinueHere({ entry, others, now = Date.now(), onResume, onOthers }: { entry: LocalEntry | null; others: number; now?: number; onResume: (id: string) => void; onOthers: () => void }) {
  if (!entry) return null;
  return (
    <section className="continue-here" aria-labelledby="continue-title">
      <div><h2 id="continue-title">Continue where you left off</h2>
        <p><b>{entry.name}</b><span>{entry.samples.toLocaleString('en')} {entry.samples === 1 ? 'sample' : 'samples'}, last saved <Saved at={entry.saved} now={now} /></span></p></div>
      <div className="row"><button type="button" className="btn" onClick={() => onResume(entry.id)}>Resume analysis</button>
        {others > 0 && <button type="button" className="btn" onClick={onOthers}>Other saved analyses</button>}</div>
    </section>
  );
}
