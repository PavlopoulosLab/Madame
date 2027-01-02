// Card-level figure wrapper: title, subtitle, tools, export menu and data download.
import { PublicationContext } from "./PublicationContext";
import { useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { FigureColorPanel, useFigureColors, useRecolor } from './FigureColors';
import { FigureStylePanel, useFigureStyle, useRestyle } from './FigureStyle';
import { colorStore } from './palette';
import { ExportPanel } from './ExportPanel';
import { onResize, setVar } from './onResize';
import { reportStore } from '../lib/io/report';
import { announce } from '../lib/announce';
import { chartsOf, serializeSvg } from '../lib/io/export';

export function Figure(props: { title: string; subtitle?: ReactNode; name: string; children: ReactNode; tools?: ReactNode; onCsv?: () => void }) {
  const publication = useContext(PublicationContext);
  const description = async () => {
    const caption = capRef.current?.textContent?.trim() || '';
    const methods = await publication?.methods(props.name).catch(() => '') ?? ''; // offline: the caption alone
    return [props.title,caption,'Methods',methods].filter(Boolean).join('\n\n');
  };
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [added, setAdded] = useState(false);
  const capRef = useRef<HTMLDivElement>(null);
  const [colOpen, setColOpen] = useState(false);
  const [fc, setFc] = useFigureColors(props.name);
  const [seen, setSeen] = useState<Map<string, string>>(new Map());
  const { version } = useSyncExternalStore(colorStore.subscribe, colorStore.get);
  const custom = !!fc.palette || Object.keys(fc.custom ?? {}).length > 0;
  useRecolor(ref, fc, version, setSeen, colOpen || custom);
  const [styleOpen, setStyleOpen] = useState(false);
  const fs = useFigureStyle(props.name);
  useRestyle(ref, fs.style);
  const { cut, chart } = useChart(ref); // after the style, which can set the width of the chart
  const closeAll = () => { setOpen(false); setColOpen(false); setStyleOpen(false); };
  // full-screen view (phones and tablets: turn sideways for a wide figure)
  const container = useRef<HTMLDivElement>(null);
  const [max, setMax] = useState(false);
  // All figure panels share the same focus behaviour, including in full screen.
  useEffect(() => {
    if (!open && !styleOpen && !colOpen) return;
    const trigger = container.current?.querySelector<HTMLButtonElement>('.plot-actions button[aria-expanded=true]');
    const panel = container.current?.querySelector<HTMLElement>('.export-panel');
    if (!panel) return;
    panel.tabIndex = -1;
    panel.focus();
    const restore = (e: KeyboardEvent) => {
      if (e.key === 'Escape') trigger?.focus();
    };
    panel.addEventListener('keydown', restore);
    // the panel covers the controls after it, so it closes when the keyboard leaves it
    const leave = (e: FocusEvent) => { if (!panel.parentElement?.contains(e.target as Node)) closeAll(); };
    document.addEventListener('focusin', leave);
    return () => {
      panel.removeEventListener('keydown', restore);
      document.removeEventListener('focusin', leave);
      // the panel is gone by now: focus that was inside it has fallen to <body>
      if (document.activeElement === document.body) trigger?.focus({ preventScroll: true });
    };
  }, [open, styleOpen, colOpen]);
  useEffect(() => {
    if (!max) return;
    const trigger = container.current?.querySelector<HTMLButtonElement>('.fig-max-btn');
    trigger?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !container.current?.querySelector('.export-panel')) setMax(false);
      if (e.key !== 'Tab' || !container.current) return;
      const focusable = [...container.current.querySelectorAll<HTMLElement>('button:enabled, input:enabled, select:enabled, textarea:enabled, a[href], [tabindex="0"]')].filter(el => el.getClientRects().length);
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    return () => { window.removeEventListener('keydown', onKey); document.body.classList.remove('no-scroll'); trigger?.focus(); };
  }, [max]);
  return (
    <div ref={container} aria-modal={max || undefined} className={'figure' + (max ? ' fig-max' : '')} role={max ? 'dialog' : undefined} aria-label={max ? props.title : undefined}>
      <div className="figure-head">
        <div>
          <h2>{props.title}</h2>
          {props.subtitle && <div ref={capRef} className="lede">{props.subtitle}</div>}
        </div>
        {props.tools && <div className="figure-tools plot-options" role="group" aria-label={props.title + ' options'}>{props.tools}</div>}
        <div className="figure-tools plot-actions" role="group" aria-label={props.title + ' actions'}>
          <button className="btn small fig-max-btn" title={max ? 'Close full screen (Esc)' : 'Show full screen'} aria-pressed={max} onClick={() => { closeAll(); setMax(!max); }}>{max ? '✕ Close' : <svg viewBox="0 0 16 16" aria-hidden><path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" /></svg>}{max ? '' : <span className="sr-only">Full screen</span>}</button>
          {chart && <>
          <span style={{ position: 'relative' }}>
            <button className={'btn small' + (Object.keys(fs.own).length ? ' tinted' : '')} title="Style: label sizes, font, point size, line width, opacity, gridlines, legend, width" aria-expanded={styleOpen} onClick={() => { const v = !styleOpen; closeAll(); setStyleOpen(v); }}>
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
            {open && <ExportPanel description={description} getCharts={() => chartsOf(ref.current)} name={props.name} onClose={() => setOpen(false)} />}
          </span>
          <button className="btn small" title="Save this SVG snapshot in memory for the analysis ZIP" onClick={() => {
            const charts = chartsOf(ref.current);
            if (!charts.length) return;
            const id = reportStore.add({name: props.name, title: props.title, caption: capRef.current?.textContent ?? '',
              methods: '', settings: publication ? structuredClone(publication.settings()) : undefined,
              svg: serializeSvg(charts,{format:'svg',widthMm:180}), view: location.hash.split('/')[0]});
            void description().then((methods) => reportStore.describe(id, methods));
            setAdded(true); announce('Added to the ZIP');
            window.setTimeout(() => setAdded(false), 1600);
          }}>{added ? 'Added ✓' : 'Add to ZIP'}</button>
          </>}
          {props.onCsv && <button className="btn small" title="Download the data behind this figure" onClick={props.onCsv}>TSV</button>}
        </div>
      </div>
      {cut && !max && <p className="fig-hint">The chart is wider than this space. Scroll it sideways, or open it full screen.</p>}
      <div className="figure-body" ref={ref}>{props.children}</div>
    </div>
  );
}

/** Whether there is a chart, and whether it is wider than its frame (phones). Also sets the least readable width of the chart from its own drawing size. */
function useChart(ref: RefObject<HTMLDivElement | null>) {
  const [cut, setCut] = useState(false);
  const [chart, setChart] = useState(true); // false for a figure that holds a table only
  const centred = useRef(false);
  const check = () => {
    const el = ref.current;
    if (!el) return;
    setChart(!el.childElementCount || !!el.querySelector('svg:not(.tool-logo)') || !el.querySelector('table'));
    const svgs = [...el.querySelectorAll('svg')], width = svgs.reduce((w, s) => Math.max(w, s.viewBox.baseVal?.width ?? 0), 0);
    // a chart shrinks to 80% of the size it is drawn at, then it scrolls: smaller text could not be read
    for (const s of svgs) if (s.viewBox.baseVal?.width) setVar(s, '--least', Math.round(0.8 * Math.min(1140, s.viewBox.baseVal.width, Number(s.getAttribute('width')) || Infinity, parseFloat(s.style.maxWidth) || Infinity)) + 'px');
    if (width) setVar(el, '--fig-min', `${Math.min(1140, width)}px`);
    // a wide table scrolls too, but the sentence above is about the chart
    const left = el.getBoundingClientRect().left - el.scrollLeft;
    setCut(el.scrollWidth > el.clientWidth + 8 && svgs.some((s) => s.getBoundingClientRect().right - left > el.clientWidth + 8));
    // a picture drawn around its centre, such as a round tree, begins with an empty corner: its middle is shown first; with most of it in sight it begins at the left, where its legend stands
    if (!centred.current && el.clientWidth && el.scrollWidth > el.clientWidth * 2 && svgs.some((s) => (s.viewBox.baseVal?.x ?? 0) < 0)) { centred.current = true; el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2; }
  };
  useLayoutEffect(check); // before the chart is shown, so that it does not change its size on screen
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const content = new MutationObserver(check); // charts arrive after the calculation
    content.observe(el, { childList: true, subtree: true, attributeFilter: ['viewBox'] });
    const stop = onResize(el, check);
    return () => { stop(); content.disconnect(); };
  }, [ref]); // eslint-disable-line react-hooks/exhaustive-deps
  return { cut, chart };
}
