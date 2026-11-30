// Card-level figure wrapper: title, subtitle, tools, export menu and data download.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { FigureColorPanel, useFigureColors, useRecolor } from './FigureColors';
import { FigureStylePanel, isDefaultStyle, useFigureStyle, useRestyle } from './FigureStyle';
import { colorStore } from './palette';
import { ExportPanel } from './ExportPanel';
import { serializeSvg } from '../lib/io/export';
import { reportStore } from '../lib/io/report';

export function Figure(props: { title: string; subtitle?: ReactNode; name: string; children: ReactNode; tools?: ReactNode; onCsv?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [added, setAdded] = useState(false);
  const capRef = useRef<HTMLParagraphElement>(null);
  const svg = () => ref.current?.querySelector('svg') as SVGSVGElement | null;
  const [colOpen, setColOpen] = useState(false);
  const [fc, setFc] = useFigureColors(props.name);
  const [seen, setSeen] = useState<Map<string, string>>(new Map());
  const { version } = useSyncExternalStore(colorStore.subscribe, colorStore.get);
  const custom = !!fc.palette || Object.keys(fc.custom ?? {}).length > 0;
  useRecolor(ref, fc, version, setSeen, colOpen || custom);
  const [styleOpen, setStyleOpen] = useState(false);
  const fs = useFigureStyle(props.name);
  useRestyle(ref, fs.style);
  const closeAll = () => { setOpen(false); setColOpen(false); setStyleOpen(false); };
  // full-screen view (phones and tablets: turn sideways for a wide figure)
  const [max, setMax] = useState(false);
  useEffect(() => {
    if (!max) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMax(false); };
    window.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    return () => { window.removeEventListener('keydown', onKey); document.body.classList.remove('no-scroll'); };
  }, [max]);
  return (
    <div className={'figure' + (max ? ' fig-max' : '')} role={max ? 'dialog' : undefined} aria-label={max ? props.title : undefined}>
      <div className="figure-head">
        <div>
          <h2>{props.title}</h2>
          {props.subtitle && <p ref={capRef} className="lede" style={{ margin: 0 }}>{props.subtitle}</p>}
        </div>
        <div className="figure-tools">
          {props.tools}
          <button className="btn small fig-max-btn" title={max ? 'Close full screen (Esc)' : 'Show full screen'} aria-pressed={max} onClick={() => { closeAll(); setMax(!max); }}>{max ? '✕ Close' : <svg viewBox="0 0 16 16" aria-hidden><path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" /></svg>}{max ? '' : <span className="sr-only">Full screen</span>}</button>
          <span style={{ position: 'relative' }}>
            <button className={'btn small' + (!isDefaultStyle(fs.own) ? ' tinted' : '')} title="Style: label sizes, font, point size, line width, opacity, gridlines, legend, width" aria-expanded={styleOpen} onClick={() => { const v = !styleOpen; closeAll(); setStyleOpen(v); }}>
              <span className="aa-ico" aria-hidden>Aa</span> Style ▾
            </button>
            {styleOpen && <FigureStylePanel fs={fs} onClose={() => setStyleOpen(false)} />}
          </span>
          <span style={{ position: 'relative' }}>
            <button className={'btn small' + (custom ? ' tinted' : '')} title="Colours: palette for this figure, individual colours, app-wide palette and heatmap scales" aria-expanded={colOpen} onClick={() => { const v = !colOpen; closeAll(); setColOpen(v); }}>
              <span className="pal-ico" aria-hidden />Colours ▾
            </button>
            {colOpen && <FigureColorPanel fc={fc} setFc={setFc} seen={seen} onClose={() => setColOpen(false)} />}
          </span>
          <span style={{ position: 'relative' }}>
            <button className="btn small" title="Export as PNG, SVG, PDF, JPEG or WebP" aria-expanded={open} onClick={() => { const v = !open; closeAll(); setOpen(v); }}>Export ▾</button>
            {open && <ExportPanel getSvg={svg} name={props.name} onClose={() => setOpen(false)} />}
          </span>
          {props.onCsv && <button className="btn small" title="Download the data behind this figure" onClick={props.onCsv}>TSV</button>}
          <button className="btn small" title="Add this figure (vector) to the report: Report → Report" onClick={() => {
            const el = svg();
            if (!el) return;
            reportStore.add({ name: props.name, title: props.title, caption: capRef.current?.textContent ?? '', svg: serializeSvg(el, { background: 'white', lightTheme: true }), view: location.hash.replace('#', '') });
            setAdded(true); setTimeout(() => setAdded(false), 1500);
          }}>{added ? '✓ Added' : '＋ Report'}</button>
        </div>
      </div>
      <div className="figure-body" ref={ref}>{props.children}</div>
    </div>
  );
}
