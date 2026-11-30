// Figure export dialog: PNG/SVG/PDF/JPEG/WebP, DPI, physical width, background, light colours.
import { useEffect, useRef, useState } from 'react';
import { DEFAULT_EXPORT, exportFigure, exportPixels, type Background, type ExportOptions, type ImageFormat } from '../lib/io/export';
import { Field, Seg } from './controls';

const EXPORT_KEY = 'madame-export';
function loadExportPrefs(): Omit<ExportOptions, 'name'> {
  try { return { ...DEFAULT_EXPORT, ...JSON.parse(localStorage.getItem(EXPORT_KEY) || '{}') }; } catch { return { ...DEFAULT_EXPORT }; }
}

/** Export dialog: format, resolution, physical width, background, light colours. */
export function ExportPanel({ getSvg, name, onClose }: { getSvg: () => SVGSVGElement | null; name: string; onClose: () => void }) {
  const [o, setO] = useState(loadExportPrefs);
  const [file, setFile] = useState(name);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    setTimeout(() => document.addEventListener('mousedown', away));
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [onClose]);
  const set = (p: Partial<typeof o>) => { const n = { ...o, ...p }; setO(n); try { localStorage.setItem(EXPORT_KEY, JSON.stringify(n)); } catch { /* ignore */ } };
  const svg = getSvg();
  const raster = o.format === 'png' || o.format === 'jpeg' || o.format === 'webp';
  const px = svg && raster ? exportPixels(svg, o) : null;
  const go = async () => {
    const s = getSvg();
    if (!s) return;
    setBusy(true); setErr('');
    try { await exportFigure(s, { ...o, name: file || name }); onClose(); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  return (
    <div className="export-panel" ref={ref} role="dialog" aria-label="Export figure">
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
      <Field label="Background">
        <Seg value={o.background} options={[{ value: 'white', label: 'White' }, { value: 'theme', label: 'Theme' }, { value: 'transparent', label: 'None' }] as { value: Background; label: string }[]} onChange={(b) => set({ background: b })} />
      </Field>
      <label className="small" style={{ display: 'block', marginBottom: 8 }}><input type="checkbox" checked={o.lightTheme} onChange={(e) => set({ lightTheme: e.target.checked })} /> Light colours (recommended for print, even in dark mode)</label>
      <Field label="File name"><input type="text" value={file} onChange={(e) => setFile(e.target.value)} /></Field>
      {px && <div className="small muted" style={{ marginBottom: 8 }}>{px.width.toLocaleString()} × {px.height.toLocaleString()} px</div>}
      {err && <div className="note">{err}</div>}
      <div className="row"><button className="btn primary" disabled={busy} onClick={go}>{busy ? 'Exporting…' : 'Download'}</button><button className="btn" onClick={onClose}>Cancel</button></div>
    </div>
  );
}
