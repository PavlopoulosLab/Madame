// Colours for one figure: another palette for just this figure, a custom colour for any series, and the app-wide
// palette and heatmap scales. Per-figure choices are applied to the rendered figure (SVG attributes and legend
// swatches), so they also reach PNG/SVG/PDF exports, and they are remembered per figure.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { changePrefs, readPrefs, withEntry } from '../lib/io/tabPrefs';
import { DIV_SCALES, OTHER_COLOR, PALETTES, SEQ_SCALES, SHADES, TAXON_COLORS, colorStore, diverging, sequential, shade } from './palette';

export interface FigColors { palette?: string; custom?: Record<string, string> }
const KEY = 'madame-figure-colors';
const load = () => readPrefs<FigColors>(KEY);

/** the palette chosen for one figure, if there is one of that name */
const paletteOf = (fc: FigColors) => (fc.palette && Object.prototype.hasOwnProperty.call(PALETTES, fc.palette) ? PALETTES[fc.palette] : null);

const ACCENT_VARS = ['--teal', '--coral', '--violet', '--amber'];

/** '#rrggbb' for any CSS colour we can read (hex, rgb(), var(--x)); '' otherwise. */
function toHex(v: string | null | undefined): string {
  if (!v) return '';
  let s = v.trim();
  const m = s.match(/^var\((--[\w-]+)\)$/);
  if (m) s = getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) return ('#' + s.slice(1).split('').map((c) => c + c).join('')).toLowerCase();
  const r = s.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (r) return '#' + [r[1], r[2], r[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('');
  return '';
}

/** the colours of the palette, and their lighter and darker forms in figures with many taxa */
const everyShade = () => Array.from({ length: TAXON_COLORS.length * SHADES }, (_, k) => toHex(shade(TAXON_COLORS, k)));

/** The data colours (palette, accents, "other") that a figure may remap. */
function dataColours(): Set<string> {
  const set = new Set<string>([...everyShade(), toHex(OTHER_COLOR)]);
  for (const v of ACCENT_VARS) set.add(toHex(`var(${v})`));
  set.delete('');
  return set;
}

type Slot = { orig: string; applied: string };
const ATTRS = ['fill', 'stroke', 'stop-color'] as const;
const STYLES = ['fill', 'stroke', 'backgroundColor', 'borderColor'] as const; // a ring in a legend is a border

/** Applies a colour map to everything rendered inside `root`, and keeps it applied when React re-renders. */
export function useRecolor(root: RefObject<HTMLElement | null>, fc: FigColors, version: number, onSeen: (cols: Map<string, string>) => void, enabled: boolean) {
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || !enabled) return;
    const memory = new WeakMap<Element, Record<string, Slot>>();
    const palette = paletteOf(fc)?.colors ?? null;
    const base = everyShade();
    const mapColour = (hex: string): string => {
      if (!hex) return '';
      if (fc.custom?.[hex]) return fc.custom[hex];
      if (palette) { const i = base.indexOf(hex); if (i >= 0) return shade(palette, i); }
      return '';
    };
    const remappable = dataColours();
    const seen = new Map<string, string>();
    const legendLabels = new Map<string, string>();
    el.querySelectorAll('.legend :is(span, button)').forEach((sp) => {
      const sw = sp.querySelector('i') as HTMLElement | null;
      const hex = toHex(sw?.style.backgroundColor) || toHex(sw?.style.borderColor);
      if (hex && sp.textContent && !legendLabels.has(hex)) legendLabels.set(hex, sp.textContent.trim());
    });
    // a key drawn in the chart itself: a coloured square, then the name
    el.querySelectorAll<SVGElement>('svg text > tspan:first-child').forEach((sq) => {
      const hex = toHex(sq.style.fill), name = sq.textContent === '■' && sq.parentElement!.textContent!.slice(1).trim();
      if (hex && name && !legendLabels.has(hex)) legendLabels.set(hex, name);
    });

    const touch = (node: Element) => {
      const rec = memory.get(node) ?? {};
      const handle = (key: string, read: () => string | null, write: (v: string) => void) => {
        const cur = read();
        if (!cur) return;
        const slot = rec[key];
        // a value we did not write is the figure's own (first render or a React update)
        const orig = slot && cur === slot.applied ? slot.orig : cur;
        const hex = toHex(orig);
        if (!hex || !remappable.has(hex)) { if (slot && cur === slot.applied) { write(slot.orig); } delete rec[key]; return; }
        if (!seen.has(hex)) seen.set(hex, legendLabels.get(hex) ?? '');
        const next = mapColour(hex);
        if (next) { if (cur !== next) write(next); rec[key] = { orig, applied: next }; }
        else { if (slot && cur === slot.applied) write(slot.orig); delete rec[key]; }
      };
      for (const a of ATTRS) handle('@' + a, () => node.getAttribute(a), (v) => node.setAttribute(a, v));
      const st = (node as HTMLElement).style;
      if (st) for (const p of STYLES) handle(p, () => st[p] || null, (v) => { st[p] = v; });
      memory.set(node, rec);
    };
    const all = () => { el.querySelectorAll('*').forEach(touch); onSeen(new Map(seen)); };
    all();
    let raf = 0;
    const mo = new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { mo.disconnect(); all(); mo.observe(el, OPTS); }); });
    const OPTS = { subtree: true, childList: true, attributes: true, attributeFilter: ['fill', 'stroke', 'style', 'stop-color'] };
    mo.observe(el, OPTS);
    return () => {
      mo.disconnect(); cancelAnimationFrame(raf);
      // restore the figure's own colours
      el.querySelectorAll('*').forEach((node) => {
        const rec = memory.get(node);
        if (!rec) return;
        for (const [k, slot] of Object.entries(rec)) {
          if (k.startsWith('@')) { if (node.getAttribute(k.slice(1)) === slot.applied) node.setAttribute(k.slice(1), slot.orig); }
          else { const st = (node as HTMLElement).style as unknown as Record<string, string>; if (st[k] === slot.applied) st[k] = slot.orig; }
        }
      });
    };
  }, [root, fc.palette, JSON.stringify(fc.custom ?? {}), version, enabled]);
}

/** Per-figure colour state, persisted under the figure's name. */
export function useFigureColors(name: string): [FigColors, (fc: FigColors) => void] {
  const [fc, setFc] = useState<FigColors>(() => load()[name] ?? {});
  useEffect(() => { setFc(load()[name] ?? {}); }, [name]);
  useEffect(() => { const on = () => setFc(load()[name] ?? {}); window.addEventListener('madame-figure-colors', on); return () => window.removeEventListener('madame-figure-colors', on); }, [name]);
  const update = (next: FigColors) => {
    setFc(next);
    changePrefs<FigColors>(KEY, (all) => withEntry(all, name, next.palette || Object.keys(next.custom ?? {}).length ? next : undefined));
    window.dispatchEvent(new Event('madame-figure-colors'));
  };
  return [fc, update];
}

const gradient = (f: (t: number) => string, from: number, to: number) => `linear-gradient(90deg, ${Array.from({ length: 9 }, (_, i) => f(from + ((to - from) * i) / 8)).join(', ')})`;

export function FigureColorPanel({ fc, setFc, seen, onClose }: { fc: FigColors; setFc: (f: FigColors) => void; seen: Map<string, string>; onClose: () => void }) {
  const g = useSyncExternalStore(colorStore.subscribe, colorStore.get);
  const shown = [...seen.entries()].slice(0, 24);
  const custom = fc.custom ?? {};
  const effective = (hex: string) => {
    if (custom[hex]) return custom[hex];
    const p = paletteOf(fc);
    const i = everyShade().indexOf(hex);
    return p && i >= 0 ? shade(p.colors, i) : hex;
  };
  // open towards the side with room (the button can sit at either end of the toolbar)
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || window.innerWidth <= 640) return;
    const r = el.getBoundingClientRect();
    if (r.left < 8) { el.style.right = 'auto'; el.style.left = '0'; }
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="export-panel color-panel" role="dialog" aria-label="Figure colours" ref={box}>
      <div className="cp-head"><b>Colours</b><button className="icon-btn" onClick={onClose} aria-label="Close">✕</button></div>

      <div className="cp-label">This figure: palette</div>
      <div className="cp-palettes">
        <button className={'cp-pal' + (!fc.palette ? ' on' : '')} onClick={() => setFc({ ...fc, palette: undefined })} title="Use the app-wide palette">
          <span className="cp-sw">{PALETTES[g.palette].colors.slice(0, 6).map((c) => <i key={c} style={{ background: c }} />)}</span><span>App palette</span>
        </button>
        {Object.entries(PALETTES).map(([id, p]) => (
          <button key={id} className={'cp-pal' + (fc.palette === id ? ' on' : '')} onClick={() => setFc({ ...fc, palette: id })}>
            <span className="cp-sw">{p.colors.slice(0, 6).map((c, i) => <i key={i} style={{ background: c }} />)}</span><span>{p.label}</span>
          </button>
        ))}
      </div>

      {shown.length > 0 && (
        <>
          <div className="cp-label">This figure: individual colours <span className="muted">(click a swatch)</span></div>
          <div className="cp-swatches">
            {shown.map(([hex, label]) => (
              <label key={hex} className="cp-one" title={label || hex}>
                <input type="color" value={effective(hex)} onChange={(e) => setFc({ ...fc, custom: { ...custom, [hex]: e.target.value } })} />
                <span>{label || effective(hex)}</span>
              </label>
            ))}
          </div>
        </>
      )}
      {(fc.palette || Object.keys(custom).length > 0) && <button className="btn small" onClick={() => setFc({})}>Reset this figure</button>}

      <div className="cp-sep" />
      <div className="cp-label">All figures</div>
      <label className="small cp-row">Palette
        <select value={g.palette} onChange={(e) => colorStore.set({ palette: e.target.value })}>{Object.entries(PALETTES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
      </label>
      <label className="small cp-row">Heatmap scale
        <select value={g.seq} onChange={(e) => colorStore.set({ seq: e.target.value })}>{Object.entries(SEQ_SCALES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
      </label>
      <div className="cp-grad" style={{ background: gradient(sequential, 0, 1) }} />
      <label className="small cp-row">Diverging scale
        <select value={g.div} onChange={(e) => colorStore.set({ div: e.target.value })}>{Object.entries(DIV_SCALES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
      </label>
      <div className="cp-grad" style={{ background: gradient(diverging, -1, 1) }} />
    </div>
  );
}
