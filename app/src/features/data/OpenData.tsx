// The two places of the data view: the data that are open now, and a window that shows data before they are loaded.
import { useEffect, useRef, useState } from 'react';
import type { Ctx } from '../../app/context';
import { describeEdits, saveEdits, type Edit } from '../../lib/core/edits';
import type { Dataset } from '../../lib/core/types';
import { announce } from '../../lib/announce';
import { samplesOf } from '../../ui';
import DataFiles from './DataFiles';

// changes that wait, kept while the page is left and dropped with their data
const waiting = new WeakMap<Dataset, Edit[]>();

export function OpenData({ ctx }: { ctx: Ctx }) {
  const ds = ctx.dsAll, [, redraw] = useState(0);
  const setEdits = (e: Edit[]) => { waiting.set(ds, e); redraw((n) => n + 1); };
  return <DataFiles ds={ds} edits={waiting.get(ds) ?? []} setEdits={setEdits}
    onApply={(e) => { waiting.delete(ds); ctx.patchDataset(saveEdits(ds, e)); announce(`Applied: ${describeEdits(e)}. The analyses use the changed data.`); }} />;
}

export function PreviewWindow({ ds, action, onLoad, onClose }: { ds: Dataset; action: string; onLoad: (ds: Dataset) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), [edits, setEdits] = useState<Edit[]>([]);
  const [asking, setAsking] = useState(false), close = () => { if (edits.length) setAsking(true); else onClose(); };
  useEffect(() => { const d = box.current!, back = document.activeElement as HTMLElement | null; d.showModal(); return () => { d.close(); back?.focus?.(); }; }, []);
  return (
    <dialog className="data-preview" ref={box} aria-label={`Preview of ${ds.name}`} onCancel={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); close(); } }}
      // a second Escape can close the window whatever the page says: with changes it comes back
      onClose={(e) => { if (e.target !== e.currentTarget || !box.current || box.current.open) return; if (edits.length) { setAsking(true); box.current.showModal(); } else onClose(); }}>
      <h2>Preview</h2>
      <p className="lede"><b>{ds.name}</b>: {samplesOf(ds.samples.length)}, {ds.features.length.toLocaleString('en')} {ds.features.length === 1 ? 'feature' : 'features'}, {ds.metaFields.length} metadata {ds.metaFields.length === 1 ? 'field' : 'fields'}. Not loaded yet.</p>
      <DataFiles ds={ds} edits={edits} setEdits={setEdits}>
        {asking && edits.length > 0 ? <div className="row preview-actions" role="group" aria-label="Close without your changes?">
          <p role="status"><b>Close without your changes?</b> They are not in your files.</p>
          <button type="button" className="btn primary" autoFocus onClick={() => setAsking(false)}>Go on editing</button>
          <button type="button" className="btn" onClick={onClose}>Close without them</button></div>
        : <div className="row preview-actions"><button type="button" className="btn primary" onClick={() => onLoad(edits.length ? saveEdits(ds, edits) : ds)}>{edits.length ? `${action} with my changes` : action}</button>
          <button type="button" className="btn" onClick={close}>Close</button></div>}
      </DataFiles>
    </dialog>
  );
}
