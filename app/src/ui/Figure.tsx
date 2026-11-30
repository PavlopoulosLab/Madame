// Card-level figure wrapper: title, subtitle, tools, export menu and data download.
import { useRef, useState, type ReactNode } from 'react';
import { ExportPanel } from './ExportPanel';
import { serializeSvg } from '../lib/io/export';
import { reportStore } from '../lib/io/report';

export function Figure(props: { title: string; subtitle?: ReactNode; name: string; children: ReactNode; tools?: ReactNode; onCsv?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [added, setAdded] = useState(false);
  const capRef = useRef<HTMLParagraphElement>(null);
  const svg = () => ref.current?.querySelector('svg') as SVGSVGElement | null;
  return (
    <div className="figure">
      <div className="figure-head">
        <div>
          <h2>{props.title}</h2>
          {props.subtitle && <p ref={capRef} className="lede" style={{ margin: 0 }}>{props.subtitle}</p>}
        </div>
        <div className="figure-tools">
          {props.tools}
          <span style={{ position: 'relative' }}>
            <button className="btn small" title="Export as PNG, SVG, PDF, JPEG or WebP" aria-expanded={open} onClick={() => setOpen(!open)}>Export ▾</button>
            {open && <ExportPanel getSvg={svg} name={props.name} onClose={() => setOpen(false)} />}
          </span>
          {props.onCsv && <button className="btn small" title="Download the data behind this figure" onClick={props.onCsv}>TSV</button>}
          <button className="btn small" title="Add this figure (vector) to the report: Lists & reproduce → Report" onClick={() => {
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
