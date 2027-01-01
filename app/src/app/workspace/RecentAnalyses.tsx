// The copies of analyses in this browser: open, download, rename, delete. Every deletion asks once, in its own place.
import { useEffect, useRef, useState } from 'react';
import { Modal, sizeText } from './SwitchDialog';
import type { LocalEntry } from './types';
import './workspace.css';
import './local.css';

const day = (t: number) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5; };
/** "12 minutes ago", "yesterday", "on 3 December 2026" */
export function ago(then: number, now: number) {
  const min = Math.floor((now - then) / 6e4), days = day(now) - day(then);
  if (min < 1) return 'just now'; // also when the clock was set back
  if (min < 60) return `${min} ${min === 1 ? 'minute' : 'minutes'} ago`;
  if (days === 0 || min < 360) { const h = Math.floor(min / 60); return `${h} ${h === 1 ? 'hour' : 'hours'} ago`; }
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return `on ${new Date(then).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`;
}
export const exactTime = (t: number) => new Date(t).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const bytesText = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} KB` : `${(b / 1e6).toFixed(b < 1e7 ? 1 : 0)} MB`);
export const Saved = ({ at, now }: { at: number; now: number }) => <time dateTime={new Date(at).toISOString()} title={exactTime(at)}>{ago(at, now)}</time>;

/** One question in place of the buttons it came from. The focus starts on the answer that changes nothing. */
export function Ask({ text, yes, no, other, onYes, onNo }: { text: string; yes: string; no: string; other?: { text: string; on: () => void }; onYes: () => void; onNo: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null, d = box.current!, home = d.closest('dialog');
    d.querySelector<HTMLElement>('[data-no]')?.focus();
    d.scrollIntoView({ block: 'nearest' });
    return () => { if (back?.isConnected && back !== document.body) back.focus(); else home?.querySelector<HTMLElement>('h2')?.focus(); };
  }, []);
  return (
    <div className="ws-ask" ref={box} role="group" aria-label={text} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onNo(); } }}>
      <p>{text}</p>
      <div className="row"><button type="button" className={other ? 'btn primary' : 'btn'} onClick={onYes}>{yes}</button>{other && <button type="button" className="btn" onClick={other.on}>{other.text}</button>}
        <button type="button" className="btn" data-no onClick={onNo}>{no}</button></div>
    </div>
  );
}

export interface RecentAnalysesProps {
  /** null while the list is read */
  entries: readonly LocalEntry[] | null;
  /** whether new copies are being made */
  on: boolean;
  problem?: string;
  /** default: the time at which it is drawn */
  now?: number;
  onOpen: (id: string) => void;
  onDownload: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onDeleteAll: () => void;
  onSettings: () => void;
  onClose: () => void;
}

export function RecentAnalyses({ entries, on, problem, now = Date.now(), onOpen, onDownload, onRename, onDelete, onDeleteAll, onSettings, onClose }: RecentAnalysesProps) {
  const [edit, setEdit] = useState<{ id: string; what: 'rename' | 'delete' } | 'all' | null>(null), [name, setName] = useState('');
  const list = useRef<HTMLUListElement>(null), n = entries?.length ?? 0;
  // the button that was pressed can go with its row
  useEffect(() => { if (document.activeElement === document.body) document.querySelector<HTMLElement>('.ws-dialog[open] h2')?.focus(); }, [n]);
  const back = (id: string, button: 'rename' | 'delete' = 'rename') => { setEdit(null); requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-${button}="${CSS.escape(id)}"]`)?.focus()); };
  const rename = (e: LocalEntry) => { const t = name.trim(); if (!t) return; if (t !== e.name) onRename(e.id, t); back(e.id); };
  return (
    <Modal title="Recent analyses" className="wide" onDismiss={onClose}>
      {problem && <p className="note" role="alert">{problem}</p>}
      {entries === null ? <p role="status">Reading the copies in this browser…</p>
        : !n ? <div className="empty"><p>{on ? 'No copies yet. The first one is saved shortly after you change something in an analysis.' : 'Local copies are switched off, so MADAME keeps no analysis in this browser.'}</p>
          <div className="row"><button type="button" className="btn" onClick={onSettings}>Local recovery settings</button></div></div>
        : <>
          {!on && <p>Local copies are switched off. These were saved before.</p>}
          <ul ref={list} className="ws-list">{entries.map((e) => {
            const mine = edit !== 'all' && edit?.id === e.id ? edit.what : null;
            return (
              <li key={e.id}>
                {mine === 'rename'
                  ? <form className="ws-rename" onSubmit={(ev) => { ev.preventDefault(); rename(e); }} onKeyDown={(ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); back(e.id); } }}>
                    <input className="input" autoFocus aria-label="New name" maxLength={120} value={name} onChange={(ev) => setName(ev.target.value)} onFocus={(ev) => ev.target.select()} />
                    <button className="btn" disabled={!name.trim()}>Save name</button><button type="button" className="btn" onClick={() => back(e.id)}>Cancel</button></form>
                  : <b>{e.name}</b>}
                <p>{sizeText(e.samples, e.features)}, {bytesText(e.bytes)}</p>
                <p>Last saved <Saved at={e.saved} now={now} />. {e.kind === 'auto' ? 'Recovery copy, saved automatically' : 'Kept by you'}{e.inUse ? '; open in a tab now' : ''}.</p>
                {mine === 'delete'
                  ? <Ask text="Delete this copy? This cannot be undone." yes="Delete" no="Keep" onYes={() => { setEdit(null); onDelete(e.id); }} onNo={() => back(e.id, 'delete')} />
                  : mine === null && <div className="row" role="group" aria-label={e.name}>
                    <button type="button" className="btn" onClick={() => onOpen(e.id)}>Open</button>
                    <button type="button" className="btn" title="Download as a session file (.madame.json)" onClick={() => onDownload(e.id)}>Download</button>
                    <button type="button" className="btn" data-rename={e.id} onClick={() => { setName(e.name); setEdit({ id: e.id, what: 'rename' }); }}>Rename</button>
                    <button type="button" className="btn" data-delete={e.id} onClick={() => setEdit({ id: e.id, what: 'delete' })}>Delete</button></div>}
              </li>);
          })}</ul></>}
      <p className="ws-small">This list shows only the copies in this browser. Files that you downloaded earlier cannot be listed here: open them with Open session.{n > 0 && ' A downloaded file holds all data and metadata, which can include clinical information.'}</p>
      {edit === 'all' && <Ask text={`Delete ${n === 1 ? 'the copy' : `all ${n} copies`} from this browser? This cannot be undone. Files that you downloaded stay.`} yes="Delete all" no="Keep" onYes={() => { setEdit(null); onDeleteAll(); }} onNo={() => setEdit(null)} />}
      <div className="ws-foot">
        {n > 0 && <button type="button" className="btn" disabled={edit === 'all'} onClick={() => setEdit('all')}>Delete all locally saved analyses</button>}
        <button type="button" className="btn ws-close" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
