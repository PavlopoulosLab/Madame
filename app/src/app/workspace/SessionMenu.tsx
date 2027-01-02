// The Session menu of the header: one button with the state of the open analysis, and everything that saves, opens or brings
// back an analysis. With more than one analysis open it lists them, and one click switches. An entry that cannot be used stays
// in its place and says why.
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { ICON } from '../icons';
import { Chevron } from '../StepPath';
import { usePopover } from '../usePopover';
import { fullName, restoreWords } from './names';
import { STATUS, SaveStatus } from './SaveStatus';
import type { OpenAnalysis, Retention, SaveState } from './types';
import './workspace.css';

export interface SessionMenuProps {
  state: SaveState;
  /** what is left when everything else is in a file, in place of the words for the state */
  left?: string;
  /** the open one first, then the others, the one that was open last first */
  analyses: readonly OpenAnalysis[];
  local: { on: boolean; days: Retention; count: number };
  onSave: () => void;
  onOpen: () => void;
  onSwitch: (id: number) => void;
  onClose: (id: number) => void;
  onRecent: () => void;
  onSettings: () => void;
  onNew: () => void;
}

const SHOW = 'madame-open-analyses';
/** Opens the Session menu at its list of open analyses, for a button elsewhere in the header. Without a list it opens at the top. */
export const showOpenAnalyses = () => { window.dispatchEvent(new Event(SHOW)); };

const KEPT: Record<Retention, string> = { '1': 'for 24 hours', '7': 'for 7 days', '30': 'for 30 days', always: 'until you delete them' };
const copies = (n: number) => `${n} ${n === 1 ? 'copy' : 'copies'} in this browser`;
const samples = (n: number) => `${n.toLocaleString('en')} ${n === 1 ? 'sample' : 'samples'}`;
/** in a row of the list */
const WORDS: Partial<Record<SaveState, string>> = { clean: 'Unchanged', file: 'Saved' };
const CHECK = <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;

export function SessionMenu({ state, left, analyses, local, onSave, onOpen, onSwitch, onClose, onRecent, onSettings, onNew }: SessionMenuProps) {
  const { open, setOpen, box, button } = usePopover(), id = useId(), atList = useRef(false);
  const focusOn = (what: string) => box.current?.querySelector<HTMLElement>(what)?.focus();
  useEffect(() => {
    const show = () => { atList.current = true; setOpen(true); };
    window.addEventListener(SHOW, show);
    return () => window.removeEventListener(SHOW, show);
  }, [setOpen]);
  useEffect(() => { if (open && atList.current) focusOn('[aria-checked=true]'); atList.current = false; }, [open]); // after usePopover, which goes to the first entry
  const leave = (act: () => void) => { setOpen(false); button.current?.focus(); act(); };
  const item = (icon: ReactNode, name: string, act: () => void, small?: ReactNode, off = false) =>
    <button type="button" role="menuitem" tabIndex={-1} aria-disabled={off || undefined}
      onClick={() => { if (!off) leave(act); }}>{icon}<span><b>{name}</b>{small && <small>{small}</small>}</span></button>;
  const row = (a: OpenAnalysis, i: number) => {
    const now = i === 0;
    return (
      <div key={a.id} role="none" className="ws-row">
        <button type="button" role="menuitemradio" aria-checked={now} tabIndex={-1} title={now ? a.name : `Switch to ${fullName(a)}`} onClick={() => leave(now ? () => {} : () => onSwitch(a.id))}>
          <span className="ws-check">{now && CHECK}</span><span><b>{a.name}</b><small>{samples(a.samples)}{a.mark.startsWith('opened') && `, ${a.mark}`}{now && ', open now'}, <i data-state={a.state}>{(WORDS[a.state] ?? STATUS[a.state].words).toLowerCase()}</i></small></span></button>
        {!now && <button type="button" role="menuitem" tabIndex={-1} className="ws-row-close" aria-label={`Close ${fullName(a)}`} title="Take it out of this tab"
          // with unsaved work a dialog asks; without, the menu stays for the next one, and the focus must not go with the row
          onClick={() => { if (a.state === 'unsaved') return leave(() => onClose(a.id)); focusOn(analyses.length > 2 ? '[aria-checked=true]' : '[role=menuitem]'); onClose(a.id); }}>Close</button>}
      </div>);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role^=menuitem]')], i = all.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: (i + 1) % all.length, ArrowUp: (Math.max(i, 0) + all.length - 1) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (next !== undefined) { e.preventDefault(); all[next].focus(); }
    if (e.key === 'Tab') { setOpen(false); button.current?.focus(); } // the browser goes on from the button
  };
  const before = analyses[1] as OpenAnalysis | undefined, restore = before && restoreWords(before);
  return (
    <div className="ws-menu" ref={box}>
      <button ref={button} type="button" className="bar-btn" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true); } }}>
        <span><span className="ws-menu-name">Session<Chevron /></span><span className="sr-only">, </span><SaveStatus state={state} /></span>
      </button>
      {open && <div className="session-panel ws-panel" id={id} data-panel role="menu" aria-label="Session" onKeyDown={onKeyDown}>
        {item(ICON.save, 'Save session', onSave, left ?? <span className="in-full">{STATUS[state].words}</span>)}
        {item(ICON.open, 'Open session', onOpen)}
        {restore && <button type="button" role="menuitem" tabIndex={-1} aria-label={restore.title} title={restore.title} onClick={() => leave(() => onSwitch(before.id))}>{ICON.restore}<span><b>{restore.label}</b></span></button>}
        {before && <><hr />
          <div role="group" aria-labelledby={`${id}-list`}><p id={`${id}-list`} role="presentation">Open analyses</p>{analyses.map(row)}</div></>}
        <hr />
        {item(ICON.recent, 'Recent analyses', onRecent, local.count ? copies(local.count) : local.on ? 'No copy saved yet' : 'Local copies are off', !local.count)}
        {item(ICON.recovery, 'Local recovery settings', onSettings, local.on ? `On, copies are kept ${KEPT[local.days]}` : 'Off')}
        <hr />
        {item(ICON.add, 'New analysis', onNew)}
      </div>}
    </div>
  );
}
