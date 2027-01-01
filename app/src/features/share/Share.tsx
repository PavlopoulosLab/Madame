import { useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import type { Dataset, Settings } from '../../lib/core/types';
import {
  buildState, contactOf, createSnapshot, datasetRef, deleteSnapshot, encodeState, listsOf, settingsLink, snapshotLink, snapshotRules,
  type SharedList, type SnapshotCreated, type SnapshotRules,
} from '../../lib/io/share';
import { levelWord } from '../../lib/core/process';
import { repositoryOf } from '../../lib/io/provenance';
import { tabFromHash, viewOf } from '../../app/navigation';
import { Seg } from '../../ui';
import './share.css';

const prettyBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });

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
  return <div className="share-qr"><img alt="QR code of the link" src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)} /></div>;
}

function CopyField({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState('');
  return (
    <div className="share-field">
      <span className="lbl">{label}</span>
      <div className="share-copy">
        <input className="input" aria-label={label} readOnly value={value} onFocus={(e) => e.target.select()} />
        <button className="btn small" onClick={() => navigator.clipboard?.writeText(value).then(() => { setDone('Copied'); setTimeout(() => setDone(''), 1200); }, () => setDone('Copy failed'))}>{done || 'Copy'}</button>
      </div>
    </div>
  );
}

export interface ShareInput { ds: Dataset; st: Settings; tab: string; selected: Set<string>; lists: SharedList[]; palette: string }

export default function ShareDialog({ input, saveSession, onClose }: { input: ShareInput; saveSession: () => void; onClose: () => void }) {
  const [mode, setMode] = useState<'settings' | 'snapshot'>('settings');
  const [link, setLink] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [snap, setSnap] = useState<SnapshotCreated | null>(null);
  const [deleted, setDeleted] = useState(false);
  const [rules, setRules] = useState<SnapshotRules | null>(null);
  const ref = datasetRef(input.ds), contact = contactOf(ref), repository = repositoryOf(input.ds);
  // lists stay in the browser from one project to the next, so those of other data leave it only when the user says so
  const { here, elsewhere } = useMemo(() => listsOf(input.ds, input.lists), [input.ds, input.lists]);
  const [allLists, setAllLists] = useState(false);
  const lists = allLists ? input.lists : here;
  const state = buildState({ ...input, lists });
  const approxBytes = useMemo(() => mode === 'snapshot'
    ? new Blob([JSON.stringify({ dataset: { ...input.ds, hostOf: undefined } })]).size : 0, [mode, input.ds]);

  useEffect(() => {
    if (input.ds.edited) return;
    let active = true;
    encodeState(state).then(t => { if (active) setLink(settingsLink(t)); })
      .catch(e => { if (active) setErr(e.message); });
    return () => { active = false; };
  }, [input.ds, input.st, input.selected, lists, input.palette, input.tab]);
  // the server decides how long snapshots are kept, so ask it before the user agrees to anything
  useEffect(() => {
    if (mode !== 'snapshot' || rules || repository) return;
    let active = true;
    snapshotRules().then((r) => { if (active) setRules(r); }, (e) => { if (active) setErr((e as Error).message); });
    return () => { active = false; };
  }, [mode, rules, repository]);
  const tooLarge = !!rules && approxBytes > rules.maxMB * 1048576;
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

  const chooseLists = elsewhere.length > 0 && !snap && (
    <label className="share-agree"><input type="checkbox" checked={allLists} onChange={(e) => setAllLists(e.target.checked)} />
      <span>Also include {count(elsewhere.length, 'taxon list', 'taxon lists')} without a taxon of these data: {elsewhere.slice(0, 5).map((l) => l.name).join(', ')}{elsewhere.length > 5 && ' and others'}</span></label>
  );
  const included = [`the ${levelWord(input.ds, input.st)} level`, input.st.groupA && input.st.groupB && `the comparison of ${input.st.groupB} with ${input.st.groupA}`, input.selected.size > 0 && count(input.selected.size, 'selected taxon', 'selected taxa'), lists.length > 0 && count(lists.length, 'taxon list', 'taxon lists'), `the open page (${viewOf(tabFromHash(input.tab)).label})`].filter(Boolean).join(', ');

  return (
    <dialog ref={dialog} className="share-backdrop" aria-labelledby="share-title" onCancel={onClose} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="share-dialog card">
        <div className="figure-head">
          <h2 id="share-title">Share this analysis</h2>
          <button className="btn small" onClick={onClose}>Close</button>
        </div>
        <Seg value={mode} options={[{ value: 'settings', label: input.ds.edited ? 'Local session' : 'Settings link' }, { value: 'snapshot', label: 'Full snapshot' }]} onChange={(m) => { setMode(m); setErr(''); }} />

        {mode === 'settings' && input.ds.edited ? (
          <div className="share-body">
            <p className="note" role="status">A settings link would omit your local edits. Save a session to keep the edited data, metadata, analysis settings and named branches together.</p>
            <button className="btn primary" onClick={saveSession}>Save local session</button>
            <p className="small muted">The file contains sample data. Share it only with authorised recipients.{!repository && ' Full snapshot is available if you have permission to upload the data.'}</p>
          </div>
        ) : mode === 'settings' ? (
          <div className="share-body">
            <p>
              The link holds your settings: {included} and the colour palette. <b>Nothing is uploaded.</b> Anyone with the link can read the settings and the name of the dataset (<b>{input.ds.name}</b>), including filters, list names and excluded sample IDs.
            </p>
            {chooseLists}
            {ref.kind === 'example' && <p>The recipient's browser loads the built-in example dataset and applies the shared settings.</p>}
            {ref.kind === 'public' && !contact && <p>The recipient's browser loads the same study, which comes with MADAME, and applies the shared settings.</p>}
            {contact && <p>The recipient needs no files. Their browser says what it will ask for, then loads {contact.what} again and compares it with your data. If the source has changed, they see a warning.</p>}
            {ref.kind === 'upload' && <div className="note">Your data are <b>not</b> in this link. The recipient must load the same files ({input.ds.samples.length} samples × {input.ds.features.length} features) to reproduce it.{repository ? ` They can download them from ${repository} as you did.` : ' To share the data too, use a full snapshot.'}</div>}
            {link ? (
              <div className="share-out">
                <div className="share-fields">
                  <CopyField value={link} label={`Link (${link.length.toLocaleString('en')} characters)`} />
                </div>
                <Qr text={link} />
              </div>
            ) : !err && <div className="small muted">Preparing link…</div>}
          </div>
        ) : repository ? (
          <div className="share-body">
            <p className="note" role="status">There is no snapshot of these data, because they come from {repository}. The server of MADAME does not store data of public repositories or published studies; their sample metadata can describe people.</p>
            <p>{input.ds.edited ? 'You have changed the data, so a settings link would not hold them.' : ref.kind === 'upload' ? 'A settings link holds your settings; the recipient loads the same files.' : 'A settings link is enough: the recipient loads the same data from the source.'} A session file holds everything, and stays with you until you pass it on. The terms of the repository and the study apply to the data in it.</p>
            <div className="row">{!input.ds.edited && <button className="btn primary" onClick={() => setMode('settings')}>Use a settings link</button>}
              <button className="btn" onClick={saveSession}>Save the session file</button></div>
          </div>
        ) : (
          <div className="share-body">
            {!snap && !rules && !err && <div className="small muted" role="status">Asking the server about its snapshot rules…</div>}
            {!snap && rules && !rules.enabled && <div className="note" role="status">Snapshots are switched off on this server. Use a settings link or save a local session instead.</div>}
            {!snap && rules?.enabled && (
              <>
                <div className="note">
                  <b>This uploads your data.</b> The parsed dataset ({input.ds.samples.length} samples × {input.ds.features.length} features, about {prettyBytes(approxBytes)}){input.ds.batchCorrection && <>, the counts before batch correction</>} and the analysis state are stored
                  on this MADAME server for {rules.days === 1 ? '1 day' : `${rules.days} days`} under a random, unguessable link. <b>Anyone with the link can see the data.</b> You get a delete link to remove it earlier.
                  {!input.ds.edited && ref.kind === 'example' && <> These are simulated data that come with MADAME, so a settings link is enough.</>}
                </div>
                {tooLarge && <div className="note" role="status">This dataset is larger than the {rules.maxMB} MB that this server accepts. Use a settings link or save a local session instead.</div>}
                {chooseLists}
                <label className="share-agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I am allowed to share these data and want to upload them.</label>
                <button className="btn primary" disabled={!agree || busy || tooLarge} onClick={create}>{busy ? 'Uploading…' : 'Create snapshot link'}</button>
              </>
            )}
            {snap && !deleted && (
              <div className="share-out">
                <div className="share-fields">
                  <CopyField value={snapshotLink(snap.id)} label={`Snapshot link (expires ${fmtDate(snap.expiresAt)})`} />
                  <CopyField value={`${snapshotLink(snap.id)}&delete=${snap.deleteToken}`} label="Delete link (keep private: shown only once)" />
                  <div className="row small muted">
                    <span>Stored {prettyBytes(snap.bytes)}.</span>
                    <button className="btn small" disabled={busy} onClick={remove}>Delete now</button>
                  </div>
                </div>
                <Qr text={snapshotLink(snap.id)} />
              </div>
            )}
            {deleted && <div className="note info">Snapshot deleted from the server. The link no longer works.</div>}
          </div>
        )}
        {err && <div className="note" role="alert">{err}</div>}
      </div>
    </dialog>
  );
}
