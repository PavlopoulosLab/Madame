// Style controls for one figure: text, axis and legend sizes, font, bold, point size, line width, mark opacity,
// gridlines, legend position and figure width. Applied to the rendered figure (so they reach SVG/PNG/PDF exports and
// share links), remembered per figure, and optionally saved as the default for every figure.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { changePrefs, notStored, readPrefs, withEntry } from '../lib/io/tabPrefs';

export interface FigStyle {
  text?: number; axis?: number; legend?: number; points?: number; lines?: number; opacity?: number; width?: number;
  font?: 'default' | 'arial' | 'helvetica' | 'times' | 'mono'; bold?: boolean; grid?: boolean; legendPos?: 'bottom' | 'top' | 'hidden';
}
export const STYLE_DEFAULTS: Required<FigStyle> = { text: 1, axis: 1, legend: 1, points: 1, lines: 1, opacity: 1, width: 100, font: 'default', bold: false, grid: true, legendPos: 'bottom' };
const FONTS: Record<string, string> = { default: '', arial: 'Arial, sans-serif', helvetica: 'Helvetica, Arial, sans-serif', times: '"Times New Roman", Times, serif', mono: 'ui-monospace, Menlo, Consolas, monospace' };
const KEY = 'madame-figure-style';
const load = () => readPrefs<FigStyle>(KEY);
/** What differs from the values that apply anyway: the standard ones, or for a single figure those saved for all figures. */
const clean = (s: FigStyle, from: FigStyle = STYLE_DEFAULTS): FigStyle => Object.fromEntries(Object.entries(s).filter(([k, v]) => v !== undefined && v !== from[k as keyof FigStyle])) as FigStyle;
/** no entry for a style without any choice */
const filled = (s: FigStyle) => (Object.keys(s).length ? s : undefined);
const isDefaultStyle = (s: FigStyle) => Object.keys(clean(s)).length === 0;

/** Style of one figure: its own settings over the saved default for all figures. */
export function useFigureStyle(name: string): { style: Required<FigStyle>; own: FigStyle; set: (s: FigStyle) => void; saveAsDefault: () => void; hasDefault: boolean; clearDefault: () => void } {
  const [all, setAll] = useState(load);
  useEffect(() => {
    const on = () => setAll(load());
    window.addEventListener('madame-figure-style', on);
    return () => window.removeEventListener('madame-figure-style', on);
  }, []);
  const own = all[name] ?? {};
  const style = { ...STYLE_DEFAULTS, ...(all['*'] ?? {}), ...own };
  const write = (change: Parameters<typeof changePrefs<FigStyle>>[1]) => { changePrefs(KEY, change); window.dispatchEvent(new Event('madame-figure-style')); };
  return {
    style, own,
    set: (s) => write((l) => withEntry(l, name, filled(clean(s, { ...STYLE_DEFAULTS, ...l['*'] })))),
    saveAsDefault: () => write((l) => withEntry(withEntry(l, name), '*', filled(clean(style)))),
    hasDefault: !!all['*'],
    clearDefault: () => write((l) => withEntry(l, '*')),
  };
}

type Mem = { font?: [number, string]; r?: [string, string]; sw?: [string, string]; op?: [string, string] };

/** Applies the style to everything rendered inside `root`, and keeps it applied when React re-renders. */
export function useRestyle(root: RefObject<HTMLElement | null>, s: Required<FigStyle>) {
  const key = JSON.stringify(s);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || isDefaultStyle(s)) return;
    const mem = new WeakMap<Element, Mem>(), widths = new WeakMap<SVGElement, { own: [string, string, string]; applied: string }>(), boxes = new Map<HTMLElement, [string, string]>();
    const touch = (node: Element) => {
      const m = mem.get(node) ?? {};
      const tag = node.tagName.toLowerCase();
      const st = (node as SVGElement).style;
      if (tag === 'text' || tag === 'tspan') {
        // original size: our record if the current value is ours, else the attribute or computed size; a part of a text
        // (tspan) without a size of its own follows the text around it
        let orig: number;
        if (m.font && st.fontSize === m.font[1]) orig = m.font[0];
        else { st.fontSize = ''; orig = parseFloat(node.getAttribute('font-size') || '') || parseFloat(getComputedStyle(node).fontSize) || 12; }
        const inAxis = !!node.closest('.axis');
        const v = `${(orig * s.text * (inAxis ? s.axis : 1)).toFixed(2)}px`;
        if (tag === 'text' || node.getAttribute('font-size')) st.fontSize = v;
        m.font = [orig, st.fontSize];
        if (s.bold) st.fontWeight = '700'; else if (st.fontWeight === '700') st.fontWeight = '';
      }
      if (tag === 'circle' && s.points !== 1) {
        const cur = node.getAttribute('r');
        if (cur) { const orig = m.r && cur === m.r[1] ? m.r[0] : cur; const v = String(+(parseFloat(orig) * s.points).toFixed(2)); if (cur !== v) node.setAttribute('r', v); m.r = [orig, v]; }
      }
      if ((tag === 'line' || tag === 'path' || tag === 'polyline') && s.lines !== 1) {
        const cur = node.getAttribute('stroke-width') ?? '';
        const orig = m.sw && cur === m.sw[1] ? m.sw[0] : cur;
        const v = String(+((parseFloat(orig) || 1) * s.lines).toFixed(2));
        if (cur !== v) node.setAttribute('stroke-width', v);
        m.sw = [orig, v];
      }
      if ((tag === 'circle' || tag === 'rect' || tag === 'path') && s.opacity !== 1 && !node.closest('.axis')) {
        const cur = node.getAttribute('fill-opacity') ?? '';
        const orig = m.op && cur === m.op[1] ? m.op[0] : cur;
        const v = String(+((orig === '' ? 1 : parseFloat(orig)) * s.opacity).toFixed(3));
        if (cur !== v) node.setAttribute('fill-opacity', v);
        m.op = [orig, v];
      }
      if (node.classList.contains('gridline')) st.display = s.grid ? '' : 'none';
      mem.set(node, m);
    };
    const svgs = () => el.querySelectorAll('svg');
    const all = () => {
      el.querySelectorAll('svg *').forEach(touch);
      svgs().forEach((sv) => {
        sv.style.fontFamily = FONTS[s.font] || '';
        if (s.width === 100) return;
        // the chart may have a greatest width of its own: it shrinks from there, and gets it back when the style is reset
        const was = widths.get(sv), own = was && sv.style.maxWidth === was.applied ? was.own : [sv.style.maxWidth, was?.own[1] ?? sv.style.marginInline, was?.own[2] ?? sv.style.display] as [string, string, string];
        sv.style.maxWidth = /px$/.test(own[0]) ? `min(${(parseFloat(own[0]) * s.width) / 100}px, ${s.width}%)` : `${s.width}%`; sv.style.marginInline = 'auto'; sv.style.display = 'block';
        widths.set(sv, { own, applied: sv.style.maxWidth });
      });
      el.querySelectorAll<HTMLElement>('.legend').forEach((lg) => {
        lg.style.fontSize = s.legend !== 1 ? `${(12 * s.legend).toFixed(1)}px` : '';
        lg.style.display = s.legendPos === 'hidden' ? 'none' : '';
        lg.style.order = s.legendPos === 'top' ? '-1' : '';
        lg.style.fontWeight = s.bold ? '700' : '';
        lg.style.fontFamily = FONTS[s.font] || '';
        // above the chart: the box that holds both becomes a column, where the order counts
        const box = lg.parentElement;
        if (box && s.legendPos === 'top') { if (!boxes.has(box)) boxes.set(box, [box.style.display, box.style.flexDirection]); box.style.display = 'flex'; box.style.flexDirection = 'column'; }
        lg.querySelectorAll('i').forEach((i) => { (i as HTMLElement).style.width = (i as HTMLElement).style.height = s.legend !== 1 ? `${(10 * s.legend).toFixed(1)}px` : ''; });
      });
    };
    all();
    let raf = 0;
    const OPTS = { subtree: true, childList: true, attributes: true, attributeFilter: ['font-size', 'r', 'stroke-width', 'fill-opacity'], characterData: false };
    const mo = new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { mo.disconnect(); all(); mo.observe(el, OPTS); }); });
    mo.observe(el, OPTS);
    return () => {
      mo.disconnect(); cancelAnimationFrame(raf);
      el.querySelectorAll('svg *').forEach((node) => {
        const m = mem.get(node); const st = (node as SVGElement).style;
        if (!m) return;
        if (m.font && st.fontSize === m.font[1]) st.fontSize = '';
        if (st.fontWeight === '700') st.fontWeight = '';
        if (m.r && node.getAttribute('r') === m.r[1]) node.setAttribute('r', m.r[0]);
        if (m.sw && node.getAttribute('stroke-width') === m.sw[1]) { if (m.sw[0]) node.setAttribute('stroke-width', m.sw[0]); else node.removeAttribute('stroke-width'); }
        if (m.op && node.getAttribute('fill-opacity') === m.op[1]) { if (m.op[0]) node.setAttribute('fill-opacity', m.op[0]); else node.removeAttribute('fill-opacity'); }
        if (node.classList.contains('gridline')) st.display = '';
      });
      svgs().forEach((sv) => { sv.style.fontFamily = ''; const w = widths.get(sv); if (!w) return; if (sv.style.maxWidth === w.applied) sv.style.maxWidth = w.own[0]; [, sv.style.marginInline, sv.style.display] = w.own; });
      el.querySelectorAll<HTMLElement>('.legend').forEach((lg) => { lg.style.fontSize = lg.style.display = lg.style.order = lg.style.fontWeight = lg.style.fontFamily = ''; lg.querySelectorAll('i').forEach((i) => { (i as HTMLElement).style.width = (i as HTMLElement).style.height = ''; }); });
      boxes.forEach(([display, direction], box) => { box.style.display = display; box.style.flexDirection = direction; });
    };
  }, [root, key]);
}

function Slider({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="st-slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
      <output>{fmt(value)}</output>
    </label>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

export function FigureStylePanel({ fs, onClose }: { fs: ReturnType<typeof useFigureStyle>; onClose: () => void }) {
  const { style: s, own, set } = fs;
  const up = (p: FigStyle) => set({ ...own, ...p });
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || window.innerWidth <= 640) return;
    if (el.getBoundingClientRect().left < 8) { el.style.right = 'auto'; el.style.left = '0'; }
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="export-panel color-panel style-panel" role="dialog" aria-label="Figure style" ref={box}>
      <div className="cp-head"><b>Style</b><button className="icon-btn" onClick={onClose} aria-label="Close">✕</button></div>
      <div className="cp-label">Text</div>
      <Slider label="All labels" value={s.text} min={0.6} max={2.2} step={0.05} fmt={pct} onChange={(v) => up({ text: v })} />
      <Slider label="Axis labels" value={s.axis} min={0.6} max={2} step={0.05} fmt={pct} onChange={(v) => up({ axis: v })} />
      <Slider label="Legend" value={s.legend} min={0.7} max={2} step={0.05} fmt={pct} onChange={(v) => up({ legend: v })} />
      <div className="cp-row small">Font
        <select aria-label="Font" value={s.font === 'arial' ? 'default' : s.font} onChange={(e) => up({ font: e.target.value as FigStyle['font'] })}>
          <option value="default">Arial</option><option value="helvetica">Helvetica</option><option value="times">Times New Roman</option><option value="mono">Monospace</option>
        </select>
      </div>
      <label className="cp-row small"><span>Bold text</span><input type="checkbox" checked={s.bold} onChange={(e) => up({ bold: e.target.checked })} /></label>

      <div className="cp-label">Marks</div>
      <Slider label="Point size" value={s.points} min={0.4} max={3} step={0.05} fmt={pct} onChange={(v) => up({ points: v })} />
      <Slider label="Line width" value={s.lines} min={0.3} max={4} step={0.05} fmt={pct} onChange={(v) => up({ lines: v })} />
      <Slider label="Fill opacity" value={s.opacity} min={0.1} max={1} step={0.05} fmt={pct} onChange={(v) => up({ opacity: v })} />

      <div className="cp-label">Layout</div>
      <Slider label="Figure width" value={s.width} min={40} max={100} step={5} fmt={(v) => `${v}%`} onChange={(v) => up({ width: v })} />
      <label className="cp-row small"><span>Gridlines</span><input type="checkbox" checked={s.grid} onChange={(e) => up({ grid: e.target.checked })} /></label>
      <div className="cp-row small">Legend
        <select aria-label="Legend position" value={s.legendPos} onChange={(e) => up({ legendPos: e.target.value as FigStyle['legendPos'] })}><option value="bottom">Below</option><option value="top">Above</option><option value="hidden">Hidden</option></select>
      </div>

      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn small" disabled={!Object.keys(own).length} onClick={() => set({})}>Reset this figure</button>
        <button className="btn small" title="Use these settings for every figure that has no style of its own" onClick={fs.saveAsDefault}>Use for all figures</button>
        {fs.hasDefault && <button className="btn small" onClick={fs.clearDefault}>Clear default</button>}
      </div>
      <p className="small muted" style={{ margin: '8px 0 0' }}>{notStored() ? 'This browser does not store the style, so it lasts until you close the page. It is included in exports.' : 'Saved for this figure in this browser; included in exports.'}</p>
    </div>
  );
}
