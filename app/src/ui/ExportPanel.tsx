// Figure export dialog: PNG/SVG/PDF/JPEG/WebP, DPI, physical width, background, light colours.
// Every export asks whether the background should be transparent: the answer is never remembered, and Download stays
// disabled until it is given. A solid background's colour (white or the theme's) is remembered.
import { useEffect, useRef, useState } from 'react';
import { DEFAULT_EXPORT, download, renderBlob, exportFigure, exportPixels, type Background, type Charts, type ExportOptions, type ImageFormat } from '../lib/io/export';
import { Field, Seg } from './controls';

const EXPORT_KEY = 'madame-export';
function loadExportPrefs(): Omit<ExportOptions, 'name'> {
  try { return { ...DEFAULT_EXPORT, ...JSON.parse(localStorage.getItem(EXPORT_KEY) || '{}') }; } catch { return { ...DEFAULT_EXPORT }; }
}

/** Export dialog: format, resolution, physical width, background, light colours. */
export function ExportPanel({ getCharts, name, onClose, description }: { description: () => Promise<string>; getCharts: () => Charts; name: string; onClose: () => void }) {
  const [o, setO] = useState(loadExportPrefs);
  // asked every time: null = not answered yet
  const [transparent, setTransparent] = useState<boolean | null>(null);
  const solid: Background = o.background === 'transparent' ? 'white' : o.background;
  const [file, setFile] = useState(name);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    const timer = setTimeout(() => document.addEventListener('mousedown', away));
    document.addEventListener('keydown', esc);
    return () => { clearTimeout(timer); document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [onClose]);
  const set = (p: Partial<typeof o>) => { const n = { ...o, ...p }; setO(n); try { localStorage.setItem(EXPORT_KEY, JSON.stringify(n)); } catch { /* ignore */ } };
  const charts = getCharts(), some = charts.length > 0;
  const raster = o.format === 'png' || o.format === 'jpeg' || o.format === 'webp';
  const px = some && raster ? exportPixels(charts, o) : null;
  const publication = async (widthMm: number) => {
    const now = getCharts();
    if (!now.length) return;
    setBusy(true); setErr('');
    try {
      const options = {...o, name, widthMm, lightTheme:true, background:'white' as const, dpi:600};
      const dims = exportPixels(now, options);
      if (dims.width*dims.height > 64e6 || dims.height > 32767)
        throw Error('This chart is too tall for the raster package. Download the SVG separately.');
      const notes = await description();
      const svg = await renderBlob(now,{...options,format:'svg'});
      const png = await renderBlob(now,{...options,format:'png'});
      const {zipSync,strToU8} = await import('fflate');
      const zip = zipSync({
        'figure.svg':new Uint8Array(await svg.arrayBuffer()),
        'figure.png':new Uint8Array(await png.arrayBuffer()),
        'caption-and-methods.txt':strToU8(notes)
      },{level:1});
      download((file || name)+'-publication.zip',new Blob([new Uint8Array(zip)],{type:'application/zip'}));
      onClose();
    } catch (e) {setErr((e as Error).message);}
    finally {setBusy(false);}
  };
  const go = async () => {
    const now = getCharts();
    if (!now.length) return;
    setBusy(true); setErr('');
    if (transparent === null) return;
    try { await exportFigure(now, { ...o, background: transparent ? 'transparent' : solid, name: file || name }); onClose(); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  return (
    <div className="export-panel" ref={ref} role="dialog" aria-label="Export figure">
      <div className="cp-head"><b>Export this figure</b><button className="btn small" onClick={onClose} aria-label="Close">✕</button></div>
      <div className="lbl">For a paper, as a ZIP</div>
      <p className="small muted">Editable SVG, 600 dpi PNG on white, caption and methods text. Check the names in the figure before you share it.</p>
      <div className="row">
        {[85,180].map((w,i)=><button key={w} className="btn small" disabled={busy || !some} onClick={()=>publication(w)}>{i+1} {i?'columns':'column'} ({w} mm)</button>)}
      </div>
      <hr />
      <div className="export-ask" role="group" aria-label="Transparent background?">
        <div className="lbl" style={{ marginTop: 0 }}>Transparent background?</div>
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className={'btn small' + (transparent === true ? ' primary' : '')} aria-pressed={transparent === true} onClick={() => setTransparent(true)}>Yes, transparent</button>
          <button type="button" className={'btn small' + (transparent === false ? ' primary' : '')} aria-pressed={transparent === false} onClick={() => setTransparent(false)}>No, solid</button>
        </div>
        {transparent === false && (
          <div style={{ marginTop: 6 }}><Seg value={solid} options={[{ value: 'white', label: 'White' }, { value: 'theme', label: 'Theme colour' }] as { value: Background; label: string }[]} onChange={(b) => set({ background: b })} /></div>
        )}
        {transparent && o.format === 'jpeg' && <div className="small" style={{ marginTop: 6, color: 'var(--amber)' }}>JPEG cannot be transparent and will get a white background. Choose PNG, WebP, SVG or PDF to keep it transparent.</div>}
        {transparent === null && <p className="small muted" style={{ margin: '6px 0 0' }}>Answer this to download the figure.</p>}
      </div>
      <div className="lbl">Format</div>
      <Seg value={o.format} options={[{ value: 'png', label: 'PNG' }, { value: 'svg', label: 'SVG' }, { value: 'pdf', label: 'PDF' }, { value: 'jpeg', label: 'JPEG' }, { value: 'webp', label: 'WebP' }] as { value: ImageFormat; label: string }[]} onChange={(f) => set({ format: f })} />
      <div className="small muted" style={{ margin: '4px 0 8px' }}>{o.format === 'svg' || o.format === 'pdf' ? 'Vector: sharp at any size, editable in Illustrator or Inkscape.' : 'Raster image.'}</div>
      <div className="row">
        <Field label="Resolution">
          <select value={o.dpi} disabled={!raster} onChange={(e) => set({ dpi: +e.target.value })}>
            {[96, 150, 300, 600, 1200].map((d) => <option key={d} value={d}>{d === 96 ? 'Screen (96 dpi)' : `${d} dpi`}</option>)}
          </select>
        </Field>
        <Field label="Width">
          <select value={o.widthMm ?? 0} onChange={(e) => set({ widthMm: +e.target.value || null })}>
            <option value={0}>Natural size</option>
            <option value={85}>85 mm (1 column)</option>
            <option value={120}>120 mm (1.5 columns)</option>
            <option value={180}>180 mm (2 columns)</option>
          </select>
        </Field>
      </div>
      <label className="small" style={{ display: 'block', marginBottom: 8 }}><input type="checkbox" checked={o.lightTheme} onChange={(e) => set({ lightTheme: e.target.checked })} /> Light colours (recommended for print, even in dark mode)</label>
      <Field label="File name"><input type="text" value={file} onChange={(e) => setFile(e.target.value)} /></Field>
      {px && <div className="small muted" style={{ marginBottom: 8 }}>{px.width.toLocaleString('en')} × {px.height.toLocaleString('en')} px</div>}
      {err && <div role="alert" className="note">{err}</div>}
      <div className="row export-go"><button className="btn primary" disabled={!some || busy || transparent === null} title={transparent === null ? 'Answer “Transparent background?” first' : undefined} onClick={go}>{busy ? 'Exporting…' : 'Download'}</button><button className="btn" onClick={onClose}>Cancel</button></div>
    </div>
  );
}
