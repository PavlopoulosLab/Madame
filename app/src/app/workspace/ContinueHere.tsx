// The way back to the last analysis, on the first page. Only for users who switched local copies on and have one; it opens
// nothing by itself.
import { Saved } from './RecentAnalyses';
import type { LocalEntry } from './types';
import './local.css';

export function ContinueHere({ entry, now = Date.now(), onResume, onRecent }: { entry: LocalEntry | null; now?: number; onResume: (id: string) => void; onRecent: () => void }) {
  if (!entry) return null;
  return (
    <section className="continue-here" aria-labelledby="continue-title">
      <div><h2 id="continue-title">Continue your analysis</h2>
        <p><b>{entry.name}</b><span>{entry.samples.toLocaleString('en')} {entry.samples === 1 ? 'sample' : 'samples'}, last saved <Saved at={entry.saved} now={now} /></span></p></div>
      <div className="row"><button type="button" className="btn" onClick={() => onResume(entry.id)}>Resume analysis</button>
        <button type="button" className="btn" onClick={onRecent}>Recent analyses</button></div>
    </section>
  );
}
