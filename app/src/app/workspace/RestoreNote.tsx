// What happened after a switch, in one quiet line under the header. It stands in the page, so it covers nothing; the Session
// menu offers the same when the line is gone.
import { useEffect, useRef, useState } from 'react';
import { restoreWords } from './names';
import type { Host } from './types';
import './workspace.css';

export type Note = Parameters<Host['notify']>[0];

/** Always drawn, empty without a note: screen readers announce only what changes inside a region that was there before. */
export function RestoreNote({ note, onRestore, onClose, seconds = 30 }: { note: Note | null; onRestore: () => void; onClose: () => void; seconds?: number }) {
  const [held, setHeld] = useState({ over: false, focus: false }), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => setHeld({ over: false, focus: false }), [note]);
  const stay = !note || note.kind === 'error' || note.stay || held.over || held.focus; // an error, or what is missing, waits for the reader
  useEffect(() => {
    if (stay) return;
    let t = 0;
    const start = () => { clearTimeout(t); if (!document.hidden) t = window.setTimeout(() => close.current(), seconds * 1000); }; // the time counts while the tab is seen
    start();
    document.addEventListener('visibilitychange', start);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', start); };
  }, [stay, note, seconds]);
  const restore = note?.restore && restoreWords(note.restore);
  return (
    <div className="restore-note" data-kind={note?.kind} onPointerEnter={() => setHeld((h) => ({ ...h, over: true }))} onPointerLeave={() => setHeld((h) => ({ ...h, over: false }))}
      onFocus={() => setHeld((h) => ({ ...h, focus: true }))} onBlur={() => setHeld((h) => ({ ...h, focus: false }))}>
      <p role="status">{note?.text}</p>
      {note && <div className="row">
        {restore && <button type="button" className="btn small" aria-label={restore.title} title={restore.title} onClick={onRestore}>{restore.label}</button>}
        <button type="button" className="btn small" onClick={() => { onClose(); document.getElementById('main')?.focus({ preventScroll: true }); }}>Close</button></div>}
    </div>
  );
}
