// The Session menu of the header: one button with the state of the open analysis, and everything that saves, opens or brings
// back an analysis. An entry that cannot be used stays in its place and says why.
import { useId, type KeyboardEvent, type ReactNode } from 'react';
import { ICON } from '../icons';
import { Chevron } from '../StepPath';
import { usePopover } from '../usePopover';
import { STATUS, SaveStatus } from './SaveStatus';
import type { Retention, SaveState } from './types';
import './workspace.css';

export interface SessionMenuProps {
  state: SaveState;
  /** name of the analysis that was replaced last; null when there is none */
  previous: string | null;
  /** why there is none, when it is not that nothing was replaced (for example: too large for the memory) */
  previousWhy?: string;
  local: { on: boolean; days: Retention; count: number };
  onSave: () => void;
  onOpen: () => void;
  onRestore: () => void;
  onRecent: () => void;
  onSettings: () => void;
  onNew: () => void;
}

const KEPT: Record<Retention, string> = { '1': 'for 24 hours', '7': 'for 7 days', '30': 'for 30 days', always: 'until you delete them' };
const copies = (n: number) => `${n} ${n === 1 ? 'copy' : 'copies'} in this browser`;

export function SessionMenu({ state, previous, previousWhy, local, onSave, onOpen, onRestore, onRecent, onSettings, onNew }: SessionMenuProps) {
  const { open, setOpen, box, button } = usePopover(), id = useId();
  const item = (icon: ReactNode, name: string, act: () => void, small?: ReactNode, off = false) =>
    <button type="button" role="menuitem" tabIndex={-1} aria-disabled={off || undefined}
      onClick={() => { if (off) return; setOpen(false); button.current?.focus(); act(); }}>{icon}<span><b>{name}</b>{small && <small>{small}</small>}</span></button>;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]')], i = all.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: (i + 1) % all.length, ArrowUp: (Math.max(i, 0) + all.length - 1) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (next !== undefined) { e.preventDefault(); all[next].focus(); }
    if (e.key === 'Tab') { setOpen(false); button.current?.focus(); } // the browser goes on from the button
  };
  return (
    <div className="ws-menu" ref={box}>
      <button ref={button} type="button" className="bar-btn" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true); } }}>
        <span><span className="ws-menu-name">Session<Chevron /></span><span className="sr-only">, </span><SaveStatus state={state} /></span>
      </button>
      {open && <div className="session-panel ws-panel" id={id} data-panel role="menu" aria-label="Session" onKeyDown={onKeyDown}>
        {item(ICON.save, 'Save session', onSave, <span className="in-full">{STATUS[state].words}</span>)}
        {item(ICON.open, 'Open session', onOpen)}
        {item(ICON.restore, 'Restore previous analysis', onRestore, previous ?? previousWhy ?? 'Nothing was replaced in this tab', previous === null)}
        <hr />
        {item(ICON.recent, 'Recent analyses', onRecent, local.count ? copies(local.count) : local.on ? 'No copy saved yet' : 'Local copies are off', !local.count)}
        {item(ICON.recovery, 'Local recovery settings', onSettings, local.on ? `On, copies are kept ${KEPT[local.days]}` : 'Off')}
        <hr />
        {item(ICON.add, 'New analysis', onNew)}
      </div>}
    </div>
  );
}
