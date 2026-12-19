import { useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import type { Dataset, Settings } from '../../lib/core/types';
import {
  buildState, createSnapshot, datasetRef, deleteSnapshot, encodeState, settingsLink, snapshotLink,
  type SharedList, type SnapshotCreated,
} from '../../lib/io/share';
import { Seg } from '../../ui';

const prettyBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

function Qr({ text }: { text: string }) {
  let svg = '';
  try {
    const qr = qrcode(0, 'L');
    qr.addData(text);
    qr.make();
    svg = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  } catch {
    return <div className="small muted share-qr-none">This link is too long for a QR code. Copy it instead, or use a snapshot link.</div>;
  }
  return <div className="share-qr"><img alt="QR code of the link" style={{width: '100%'}} src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)} /></div>;
}

function CopyField({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState('');
  return (
    <div className="share-field">
      <span className="lbl">{label}</span>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input className="input" aria-label={label} readOnly value={value} onFocus={(e) => e.target.select()} />
        <button className="btn small" onClick={() => navigator.clipboard?.writeText(value).then(() => { setDone('Copied'); setTimeout(() => setDone(''), 1200); }, () => setDone('Copy failed'))}>{done || 'Copy'}</button>
      </div>
    </div>
  );
}

export interface ShareInput { ds: Dataset; st: Settings; tab: string; selected: Set<string>; lists: SharedList[]; palette: string }

export function ShareDialog({ input, saveSession, onClose }: { input: ShareInput; saveSession: () => void; onClose: () => void }) {
  const [mode, setMode] = useState<'settings' | 'snapshot'>('settings');
  const [link, setLink] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [snap, setSnap] = useState<SnapshotCreated | null>(null);
  const [deleted, setDeleted] = useState(false);
  const ref = datasetRef(input.ds);
  const state = buildState(input);
  const approxBytes = useMemo(() => mode === 'snapshot'
    ? new Blob([JSON.stringify({ dataset: input.ds })]).size : 0, [mode, input.ds]);

  useEffect(() => {
    if (input.ds.edited) return;
    let active = true;
    encodeState(state).then(t => { if (active) setLink(settingsLink(t)); })
      .catch(e => { if (active) setErr(e.message); });
    return () => { active = false; };
  }, [input.ds, input.st, input.selected, input.lists, input.palette, input.tab]);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    const opener = document.activeElement;
    node.showModal();
    return () => {
      node.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  const create = async () => {
    setBusy(true); setErr('');
    try { setSnap(await createSnapshot(input.ds, state)); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const remove = async () => {
    if (!snap) return;
    setBusy(true); setErr('');
    try { await deleteSnapshot(snap.id, snap.deleteToken); setDeleted(true); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  const included = `${input.st.rank} level, ${input.st.groupB} vs ${input.st.groupA}${input.selected.size ? `, ${input.selected.size} selected taxa` : ''}${input.lists.length ? `, ${input.lists.length} list(s)` : ''}, the ${input.tab} view and the colour palette`;

  return (
    <dialog ref={dialog} className="share-backdrop" aria-labelledby="share-title" onCancel={onClose} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="share-dialog card">
        <div className="figure-head">
          <h2 id="share-title">Share this analysis</h2>
          <button className="btn small" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <Seg value={mode} options={[{ value: 'settings', label: input.ds.edited ? 'Local session' : 'Settings link' }, { value: 'snapshot', label: 'Full snapshot' }]} onChange={(m) => { setMode(m); setErr(''); }} />

        {mode === 'settings' && input.ds.edited ? (
          <div className="share-body">
            <p className="note" role="status">A settings link would omit your local edits. Save a session to keep the edited data, metadata, analysis settings and named branches together.</p>
            <button className="btn primary" onClick={saveSession}>Save local session</button>
            <p className="small muted">The file contains sample data. Share it only with authorised recipients. Full snapshot is available if you have permission to upload the data.</p>
          </div>
        ) : mode === 'settings' ? (
          <div className="share-body">
            <p className="small" style={{ marginTop: 10 }}>
              The link includes {included}. <b>Nothing is uploaded.</b> Anyone with the link can read the settings, including filters, list names and excluded sample IDs.
            </p>
            {ref.kind === 'example' && <div className="note info">The recipient's browser loads the built-in example dataset and applies the shared settings.</div>}
            {ref.kind === 'public' && <div className="note info">The recipient's browser loads the same public example dataset and applies the shared settings.</div>}
            {ref.kind === 'mgnify' && <div className="note info">The recipient's browser re-downloads <b>{ref.mgys}</b> ({ref.label}) from MGnify, so they need no files.</div>}
            {ref.kind === 'upload' && <div className="note">Your data are <b>not</b> in this link. The recipient must load the same files ({input.ds.samples.length} samples × {input.ds.features.length} features) to reproduce it. To share the data too, use a full snapshot.</div>}
            {link ? (
              <div className="share-out">
                <div className="share-fields">
                  <CopyField value={link} label={`Link · ${link.length.toLocaleString()} characters`} />
                </div>
                <Qr text={link} />
              </div>
            ) : !err && <div className="small muted">Preparing link…</div>}
          </div>
        ) : (
          <div className="share-body">
            {!snap && (
              <>
                <div className="note" style={{ marginTop: 10 }}>
                  <b>This uploads your data.</b> The parsed dataset ({input.ds.samples.length} samples × {input.ds.features.length} features, about {prettyBytes(approxBytes)}) and the analysis state are stored
                  on this MADAME server for 30 days under a random, unguessable link. <b>Anyone with the link can see the data.</b> You get a delete link to remove it earlier.
                  {!input.ds.edited && ref.kind !== 'upload' && <> This dataset is public ({ref.kind === 'example' ? 'built-in example' : ref.kind === 'public' ? 'public example dataset' : `MGnify ${ref.mgys}`}), so a settings link is usually enough.</>}
                </div>
                <label className="share-agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I am allowed to share these data and want to upload them.</label>
                <button className="btn primary" disabled={!agree || busy} onClick={create}>{busy ? 'Uploading…' : 'Create snapshot link'}</button>
              </>
            )}
            {snap && !deleted && (
              <div className="share-out">
                <div className="share-fields">
                  <CopyField value={snapshotLink(snap.id)} label={`Snapshot link · expires ${fmtDate(snap.expiresAt)}`} />
                  <CopyField value={`${snapshotLink(snap.id)}&delete=${snap.deleteToken}`} label="Delete link (keep private: shown only once)" />
                  <div className="row small muted">
                    <span>Stored {prettyBytes(snap.bytes)}.</span>
                    <button className="btn small" disabled={busy} onClick={remove}>Delete now</button>
                  </div>
                </div>
                <Qr text={snapshotLink(snap.id)} />
              </div>
            )}
            {deleted && <div className="note info" style={{ marginTop: 10 }}>Snapshot deleted from the server. The link no longer works.</div>}
          </div>
        )}
        {err && <div className="note" role="alert">{err}</div>}
      </div>
    </dialog>
  );
}

export interface ShareNotice {
  kind: 'loading' | 'opened' | 'settings-only' | 'error' | 'delete-offer' | 'deleted';
  text: string;
  snapshot?: { id: string; token: string };
}

export function ShareBanner({ notice, onClose, onApply, onDelete }: { notice: ShareNotice; onClose: () => void; onApply?: () => void; onDelete?: () => void }) {
  const cls = notice.kind === 'error' || notice.kind === 'settings-only' || notice.kind === 'delete-offer' ? 'note' : 'note info';
  return (
    <div className="share-banner">
      <div className={cls} role="status">
        <span>{notice.kind === 'loading' ? '⏳ ' : '🔗 '}{notice.text}</span>
        <span className="share-banner-actions">
          {notice.kind === 'settings-only' && onApply && <button className="btn small" onClick={onApply}>Apply shared settings to the current data</button>}
          {notice.kind === 'delete-offer' && onDelete && <button className="btn small" onClick={onDelete}>Delete this snapshot</button>}
          {notice.kind !== 'loading' && <button className="btn small" onClick={onClose} aria-label="Dismiss">✕</button>}
        </span>
      </div>
    </div>
  );
}
