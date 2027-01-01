// Whether the open analysis is saved, and where: a sign with words, never colour alone.
import type { ReactNode } from 'react';
import type { SaveState } from './types';
import './workspace.css';

/** The four places an analysis can be in. They last for different times and are seen by different people. */
export const PLACES = [
  { name: 'Memory', text: 'This tab holds the open analysis and the one before it. Both are gone when the tab is closed or reloaded.' },
  { name: 'Local copy', text: 'A recovery copy in this browser, only if you switch it on. It never leaves this device, and the browser may clear it.' },
  { name: 'Session file', text: 'A file on your computer (.madame.json). You keep it, and MADAME opens it in any browser.' },
  { name: 'Snapshot', text: 'A copy on the MADAME server, only if you make one with Share. Anyone with the link can open it until it expires.' },
] as const;

/** words: beside a name; short: on a phone; means: first line of the tooltip */
export const STATUS: Record<SaveState, { words: string; short: string; means: string }> = {
  clean: { words: 'No changes', short: 'Unchanged', means: 'Nothing has changed since these data were opened or saved.' },
  unsaved: { words: 'Unsaved changes', short: 'Unsaved', means: 'The newest changes are only in the memory of this tab.' },
  saving: { words: 'Saving…', short: 'Saving…', means: 'The analysis is being saved.' },
  local: { words: 'Local copy saved', short: 'Local copy', means: 'The newest state is in this browser as a recovery copy. It is not in a session file yet.' },
  file: { words: 'Saved to a file', short: 'In a file', means: 'The newest state was written to a session file on your computer.' },
  downloading: { words: 'Download started', short: 'Download', means: 'The download of the session file was started. The browser does not tell MADAME whether it ended, so look in your downloads folder.' },
  failed: { words: 'Not saved', short: 'Not saved', means: 'The last attempt to save did not work. The analysis is still open in this tab. Try again with Save session.' },
  unavailable: { words: 'No local copy', short: 'No copy', means: 'Local copies are on, but this browser cannot keep them. Save a session file instead.' },
};
export const statusTip = (s: SaveState) => `${STATUS[s].means}\n\n${PLACES.map((p) => `${p.name}: ${p.text}`).join('\n')}`;

// every state has a shape of its own
const ring = <circle cx="8" cy="8" r="5.5" />, SIGN: Record<SaveState, ReactNode> = {
  clean: ring,
  unsaved: <circle cx="8" cy="8" r="5" className="full" />,
  saving: <path d="M8 2.5A5.5 5.5 0 1 1 2.5 8" />,
  local: <><rect x="1.5" y="3" width="13" height="10" rx="1.5" /><path d="m5.3 8 2 2 3.6-3.8" /></>,
  file: <path d="m2.5 8.5 3.5 3.5 7.5-8" />,
  downloading: <path d="M8 2v8.5M4.5 7 8 10.5 11.5 7M3 14h10" />,
  failed: <path d="m3.5 3.5 9 9M12.5 3.5l-9 9" />,
  unavailable: <>{ring}<path d="m4.2 11.8 7.6-7.6" /></>,
};

export function SaveStatus({ state }: { state: SaveState }) {
  const { words, short } = STATUS[state];
  return (
    <span className="save-status" data-state={state} title={statusTip(state)}>
      <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{SIGN[state]}</svg>
      <span className="long">{words}</span><span className="short" aria-hidden>{short}</span>
    </span>
  );
}
