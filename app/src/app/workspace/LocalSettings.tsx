// The settings for copies of analyses in this browser. They are off until the user switches them on here.
import { useState } from 'react';
import { PLACES } from './SaveStatus';
import { Modal } from './SwitchDialog';
import { Ask, bytesText } from './RecentAnalyses';
import type { Retention } from './types';
import './workspace.css';
import './local.css';

export const RETENTION: Record<Retention, string> = { '1': '24 hours', '7': '7 days', '30': '30 days', always: 'Until manually deleted' };

export interface LocalSettingsProps {
  on: boolean;
  days: Retention;
  /** the copies that are in this browser now */
  count: number;
  bytes: number;
  /** why this browser cannot keep copies, or what went wrong */
  problem?: string;
  /** deleteCopies: the answer when it is switched off while there are copies */
  onSwitch: (on: boolean, deleteCopies?: boolean) => void;
  onDays: (days: Retention) => void;
  onManage: () => void;
  onDeleteAll: () => void;
  onClose: () => void;
}

export function LocalSettings({ on, days, count, bytes, problem, onSwitch, onDays, onManage, onDeleteAll, onClose }: LocalSettingsProps) {
  const [ask, setAsk] = useState<'off' | 'delete' | null>(null);
  const these = count === 1 ? 'the copy' : `the ${count} copies`;
  return (
    <Modal title="Local recovery settings" className="wide" onDismiss={onClose}>
      <label className="check-row ws-switch"><input data-first type="checkbox" checked={on} aria-describedby="ws-local-what"
        onChange={(e) => { if (!e.target.checked && count) setAsk('off'); else { setAsk(null); onSwitch(e.target.checked); } }} />
        <b>Automatically save analyses in this browser</b></label>
      <p id="ws-local-what" className="ws-under">Keep a recovery copy of your analysis on this device. Nothing is uploaded to MADAME's servers. Anyone with access to this browser profile may be able to access saved analyses.</p>
      {ask === 'off' && <Ask text={`Also delete ${these} saved in this browser?`} yes="Switch off and delete" no="Cancel"
        onYes={() => { setAsk(null); onSwitch(false, true); }} onNo={() => setAsk(null)}
        other={{ text: 'Switch off, keep them', on: () => { setAsk(null); onSwitch(false, false); } }} />}
      {problem && <p className="note" role="alert">{problem}</p>}
      <div className="field ws-under"><label htmlFor="ws-days">Keep each copy for</label>
        <select id="ws-days" value={days} disabled={!on} onChange={(e) => onDays(e.target.value as Retention)}>
          {(['1', '7', '30', 'always'] as const).map((d) => <option key={d} value={d}>{RETENTION[d]}</option>)}</select></div>
      <p>Local copies may be cleared by the browser at any time. They are not a backup: save a session file of work that you want to keep.</p>
      <details className="about"><summary>Where an analysis can be kept</summary>
        <dl className="ws-places">{PLACES.map((p) => <div key={p.name}><dt>{p.name}</dt><dd>{p.text}</dd></div>)}</dl></details>
      {ask === 'delete' && <Ask text={`Delete ${these} from this browser? This cannot be undone. Files that you downloaded stay.`} yes="Delete" no="Keep" onYes={() => { setAsk(null); onDeleteAll(); }} onNo={() => setAsk(null)} />}
      <p className="ws-count" role="status">{count ? `In this browser now: ${count} ${count === 1 ? 'copy' : 'copies'}, ${bytesText(bytes)}.` : 'In this browser now: no copies.'}</p>
      <div className="ws-foot">
        {count > 0 && <><button type="button" className="btn" onClick={onManage}>Manage locally saved analyses</button>
          <button type="button" className="btn" disabled={ask === 'delete'} onClick={() => setAsk('delete')}>Delete all locally saved analyses</button></>}
        <button type="button" className="btn ws-close" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
