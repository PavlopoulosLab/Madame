// Figure and table export, entirely client-side.
import { drawKey, keyParts } from './figureLegend';

const STYLE_PROPS = ['fill', 'stroke', 'stroke-width', 'stroke-opacity', 'fill-opacity', 'opacity', 'font-size', 'font-family', 'font-weight', 'stroke-dasharray', 'stroke-linecap', 'paint-order', 'display'];

export type ImageFormat = 'png' | 'jpeg' | 'webp' | 'svg' | 'pdf';
export type Background = 'white' | 'theme' | 'transparent';

export interface ExportOptions {
  format: ImageFormat;
  dpi: number; // raster resolution (96 = screen size)
  widthMm: number | null; // physical width; null = natural size
  background: Background;
  lightTheme: boolean; // render with the light palette even when the app is dark
  name: string;
}

export const DEFAULT_EXPORT: Omit<ExportOptions, 'name'> = { format: 'png', dpi: 300, widthMm: null, background: 'white', lightTheme: true };

function svgSize(svg: SVGSVGElement) {
  const vb = svg.viewBox.baseVal;
  return { x: vb?.x ?? 0, y: vb?.y ?? 0, w: vb && vb.width ? vb.width : svg.clientWidth, h: vb && vb.height ? vb.height : svg.clientHeight };
}

/** Run fn with the light theme applied (computed styles update synchronously). */
function withTheme<T>(light: boolean, fn: () => T): T {
  if (!light) return fn();
  const root = document.documentElement;
  const prev = root.getAttribute('data-theme');
  root.setAttribute('data-theme', 'light');
  try { return fn(); } finally { prev === null ? root.removeAttribute('data-theme') : root.setAttribute('data-theme', prev); }
}

/** The charts of one figure, in the order of the page. */
export type Charts = SVGSVGElement[];
const SVG_NS = 'http://www.w3.org/2000/svg';
const HEAD = 24; // room above a panel for its name

/** The charts in the body of a figure: not the icons of buttons, legends and logos. */
export function chartsOf(body: Element | null): Charts {
  const all = [...body?.querySelectorAll('svg') ?? []], first = all.slice(0, 1);
  const charts = all.filter((s) => (s.viewBox.baseVal?.width ?? 0) >= 60 && s.getClientRects().length && !s.closest('button, .legend, .tool-logo') && !s.parentElement?.closest('svg'));
  return charts.length ? charts : first;
}

/** The name of a panel: given by the page, or the heading before the chart in the same box. */
function panelName(svg: SVGSVGElement): string {
  const own = svg.closest<HTMLElement>('[data-panel]')?.dataset.panel;
  if (own) return own;
  for (let el: Element = svg; !el.matches('.figure-body') && el.parentElement; el = el.parentElement) {
    for (let before = el.previousElementSibling; before; before = before.previousElementSibling) {
      if (before.matches('h3, h4')) return before.textContent?.trim() ?? '';
      if (before.querySelector('svg')) return '';
    }
  }
  return '';
}

/** fn with every box around the chart scrolled to its start: a colour key stays in view while a wide chart moves below it */
function unscrolled<T>(svg: Element | undefined, fn: () => T): T {
  const moved: [Element, number][] = [];
  for (let el = svg?.parentElement; el && !el.matches('.figure'); el = el.parentElement) if (el.scrollLeft) { moved.push([el, el.scrollLeft]); el.scrollLeft = 0; }
  try { return fn(); } finally { for (const [el, x] of moved) el.scrollLeft = x; }
}

/** Where each panel and each part of the colour key stands in the picture: as on the page, in the units of the chart that is shrunk most. */
const layoutOf = (charts: Charts) => unscrolled(charts[0], () => {
  const at = charts.map((svg) => { const r = svg.getBoundingClientRect(), name = charts.length > 1 ? panelName(svg) : ''; return { svg, r, name, top: r.top - (name ? HEAD : 0) }; });
  const key = keyParts(charts[0]?.closest('.figure-body'));
  const k = Math.max(...at.map(({ svg, r }) => svgSize(svg).w / r.width));
  const x0 = Math.min(...at.map((p) => p.r.left), ...key.map((p) => p.left)), y0 = Math.min(...at.map((p) => p.top), ...key.map((p) => p.top));
  return {
    w: k * (Math.max(...at.map((p) => p.r.right), ...key.map((p) => p.right)) - x0), h: k * (Math.max(...at.map((p) => p.r.bottom), ...key.map((p) => p.bottom)) - y0), k,
    panels: at.map(({ svg, r, name }) => ({ svg, name, x: k * (r.left - x0), y: k * (r.top - y0), w: k * r.width, h: k * r.height })),
    key: key.map((part) => ({ part, x: k * (part.left - x0), y: k * (part.top - y0) })),
  };
});
/** One chart without a colour key is saved as it is; anything else is put together as on the page. */
const alone = (charts: Charts) => charts.length === 1 && !keyParts(charts[0].closest('.figure-body')).length;
const sizeOf = (charts: Charts) => (alone(charts) ? svgSize(charts[0]) : { x: 0, y: 0, ...layoutOf(charts) });

/** A copy of an on-screen SVG with computed colours inlined (CSS variables do not survive outside the page). */
function painted(svg: SVGSVGElement): SVGSVGElement {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const src = svg.querySelectorAll('*');
  const dst = clone.querySelectorAll('*');
  src.forEach((el, i) => {
    const cs = getComputedStyle(el);
    const d = dst[i] as SVGElement;
    d.setAttribute('style', STYLE_PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';'));
    d.removeAttribute('class');
    for (const a of [...d.attributes]) if (a.value.includes('var(')) d.removeAttribute(a.name);
  });
  const { x, y, w, h } = svgSize(svg);
  if (!clone.hasAttribute('viewBox')) clone.setAttribute('viewBox',[x,y,w,h].join(' '));
  clone.removeAttribute('class');
  clone.removeAttribute('style');
  return clone;
}

/** One picture with every panel of the figure at its place, each under its name, and the colour key. */
function assembled(charts: Charts): SVGSVGElement {
  const { w, h, k, panels, key } = layoutOf(charts), out = document.createElementNS(SVG_NS, 'svg');
  out.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const ink = getComputedStyle(document.body).color;
  for (const p of panels) {
    const chart = painted(p.svg);
    for (const [key, v] of Object.entries({ x: p.x, y: p.y, width: p.w, height: p.h })) chart.setAttribute(key, String(v));
    out.append(chart);
    if (!p.name) continue;
    const name = document.createElementNS(SVG_NS, 'text');
    name.setAttribute('x', String(p.x)); name.setAttribute('y', String(p.y - 8 * k));
    name.setAttribute('style', `fill:${ink};font-size:${14 * k}px;font-family:Arial, Helvetica, sans-serif;font-weight:700`);
    name.textContent = p.name;
    out.append(name);
  }
  const font = getComputedStyle(charts[0]).fontFamily;
  for (const { part, x, y } of key) out.append(drawKey(part, x, y, k, font));
  return out;
}

/** The charts of a figure as the text of one SVG file. */
export function serializeSvg(charts: Charts, opts: Partial<ExportOptions> = {}): string {
  const o = { ...DEFAULT_EXPORT, ...opts };
  return withTheme(o.lightTheme, () => {
    const clone = alone(charts) ? painted(charts[0]) : assembled(charts);
    const { x, y, w, h } = sizeOf(charts);
    clone.setAttribute('xmlns', SVG_NS);
    const mm = o.format === 'svg' && o.widthMm;
    clone.setAttribute('width', mm ? mm+'mm' : String(w));
    clone.setAttribute('height', mm ? mm*h/w+'mm' : String(h));
    if (o.background !== 'transparent') {
      const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      bg.setAttribute('x', String(x)); bg.setAttribute('y', String(y));
      bg.setAttribute('width', String(w)); bg.setAttribute('height', String(h));
      bg.setAttribute('fill', o.background === 'white' ? '#ffffff' : getComputedStyle(document.body).getPropertyValue('--panel').trim() || '#fff');
      clone.insertBefore(bg, clone.firstChild);
    }
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone).replace(NOT_IN_XML, '\ufffd');
  });
}
/** Control characters and halves of a character, from a name in an uploaded file: no program opens an SVG with them. */
export const NOT_IN_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/gu;

export function download(name: string, content: string | Blob, type = 'text/plain') {
  const blob = typeof content === 'string' ? new Blob([content], { type }) : content;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Pixel dimensions a raster export will have. */
export function exportPixels(charts: Charts, o: Pick<ExportOptions, 'dpi' | 'widthMm'>) {
  const { w, h } = sizeOf(charts);
  const scale = o.widthMm ? ((o.widthMm / 25.4) * o.dpi) / w : o.dpi / 96;
  return { width: Math.round(w * scale), height: Math.round(h * scale), scale };
}

/** the characters of the fonts every PDF reader has (Windows-1252) */
const IN_PDF_FONT = /^[\n\r\t\u0020-\u007e\u00a0-\u00ff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/;

/** Texts as the PDF writer can draw them. A text with other characters (Greek, arrows, ≥) would come out garbled, so it
 * becomes a sharp picture. An outline would be painted over the letters, so it becomes a text of its own below them. */
async function textForPdf(svg: SVGSVGElement) {
  for (const t of svg.querySelectorAll<SVGTextElement>('text')) if (t.querySelector('textPath')) lettersOnCurve(t);
  // the PDF writer knows normal and bold, and takes another font for the weights between them
  for (const { style } of svg.querySelectorAll<SVGElement>('text, tspan')) if (style.fontWeight) style.fontWeight = Number(style.fontWeight) >= 600 ? '700' : '400';
  for (const t of svg.querySelectorAll<SVGTextElement>('text')) {
    if (t.style.display === 'none') continue;
    for (const n of [t, ...t.querySelectorAll('tspan')].flatMap((e) => [...e.childNodes])) if (n.nodeType === Node.TEXT_NODE) n.nodeValue = n.nodeValue!.replace(/\u2212/g, '–').replace(/[\u2000-\u200a\u202f]/g, ' ');
    if (!IN_PDF_FONT.test(t.textContent ?? '')) t.replaceWith(await pictureOf(t));
    else if (t.style.paintOrder.startsWith('stroke') && t.style.stroke !== 'none') {
      t.before(t.cloneNode(true));
      for (const part of [t, ...t.querySelectorAll<SVGElement>('tspan')]) part.style.stroke = 'none';
    }
  }
}

/** The PDF writer leaves out a text on a curve, so each letter becomes a text of its own at its place. */
function lettersOnCurve(t: SVGTextElement) {
  const style = `${t.getAttribute('style') ?? ''};${t.querySelector('textPath')!.getAttribute('style') ?? ''};text-anchor:start`, before = t.getAttribute('transform') ?? '';
  let at = 0;
  for (const letter of t.textContent ?? '') { // a letter outside the basic plane counts as two characters
    const i = at; at += letter.length;
    if (i >= t.getNumberOfChars() || !letter.trim()) continue;
    const p = t.getStartPositionOfChar(i), one = document.createElementNS(SVG_NS, 'text');
    one.setAttribute('style', style);
    one.setAttribute('transform', `${before} translate(${p.x},${p.y}) rotate(${t.getRotationOfChar(i)})`.trim());
    one.textContent = letter;
    t.before(one);
  }
  t.remove();
}

async function pictureOf(t: SVGTextElement): Promise<SVGImageElement> {
  const ns = 'http://www.w3.org/2000/svg', scale = 600 / 96;
  for (const part of [t, ...t.querySelectorAll<SVGElement>('tspan')]) part.style.fontFamily = 'Helvetica, Arial, sans-serif'; // as the other texts
  const box = t.getBBox(), pad = 3, x = box.x - pad, y = box.y - pad, w = box.width + 2 * pad, h = box.height + 2 * pad;
  const copy = t.cloneNode(true) as SVGTextElement, transform = t.getAttribute('transform');
  copy.removeAttribute('transform');
  const own = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ viewBox: `${x} ${y} ${w} ${h}`, width: w * scale, height: h * scale })) own.setAttribute(k, String(v));
  own.append(copy);
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(own));
  await img.decode();
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * scale); c.height = Math.ceil(h * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  const out = document.createElementNS(ns, 'image');
  for (const [k, v] of Object.entries({ x, y, width: w, height: h, href: c.toDataURL('image/png'), ...(transform ? { transform } : {}) })) out.setAttribute(k, String(v));
  return out;
}

/** the longest side of a PDF page in points (5.08 m); a larger figure is made smaller, not cut */
const PDF_SIDE = 14400;
/** the longest side of a WebP picture in pixels; the browser would leave out the rest without a word */
const WEBP_SIDE = 16383;

export async function renderBlob(charts: Charts, o: ExportOptions): Promise<Blob> {
  const text = serializeSvg(charts, o);
  if (o.format === 'svg') return new Blob([text], { type: 'image/svg+xml' });
  const { w, h } = sizeOf(charts);
  if (o.format === 'pdf') {
    const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);
    // page in points; 1 CSS px = 0.75 pt, or the requested physical width
    const wide = o.widthMm ? (o.widthMm / 25.4) * 72 : w * 0.75;
    const fit = Math.min(1, PDF_SIDE / Math.max(wide, (wide * h) / w)), pw = wide * fit, ph = (pw * h) / w;
    const doc = new jsPDF({ orientation: pw > ph ? 'landscape' : 'portrait', unit: 'pt', format: [pw, ph], compress: true });
    const el = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement as unknown as SVGSVGElement;
    const holder = document.createElement('div');
    holder.style.cssText = 'position:fixed;left:-99999px;top:0';
    holder.appendChild(el);
    document.body.appendChild(holder);
    try {
      await textForPdf(el);
      await svg2pdf(el, doc, { x: 0, y: 0, width: pw, height: ph });
    } finally { holder.remove(); }
    return doc.output('blob');
  }
  const { width, height } = exportPixels(charts, o), kind = o.format === 'webp' ? 'WebP' : o.format.toUpperCase();
  const tooLarge = (limit: string) => Error(`The picture would have ${width.toLocaleString('en')} × ${height.toLocaleString('en')} pixels, more than ${limit}. Choose a lower resolution or a smaller width, or save it as SVG or PDF.`);
  if (o.format === 'webp' && Math.max(width, height) > WEBP_SIDE) throw tooLarge(`a WebP file can hold (${WEBP_SIDE.toLocaleString('en')} on a side)`);
  const img = new Image();
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('Could not render the figure')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text); });
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  const ctx = c.getContext('2d');
  if (!ctx) throw tooLarge('this browser can draw');
  if (o.format === 'jpeg' && o.background === 'transparent') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height); }
  // Firefox refuses to draw on a canvas that is too large, the other browsers give no file
  const blob = await new Promise<Blob | null>((r) => { try { ctx.drawImage(img, 0, 0, width, height); c.toBlob(r, `image/${o.format}`, 0.95); } catch { r(null); } });
  if (!blob) throw tooLarge('this browser can draw');
  // Safari gives a PNG for a format that it does not write
  if (blob.type !== `image/${o.format}`) throw Error(`This browser cannot write ${kind} files. Choose PNG or another format.`);
  return o.format === 'png' ? setPngDpi(blob, o.dpi) : o.format === 'jpeg' ? setJpegDpi(blob, o.dpi) : blob;
}

export async function exportFigure(charts: Charts, o: ExportOptions) {
  const blob = await renderBlob(charts, o);
  download(`${o.name}.${o.format === 'jpeg' ? 'jpg' : o.format}`, blob);
}


/** Write a pHYs chunk so the PNG carries its DPI (journals check this). */
async function setPngDpi(blob: Blob, dpi: number): Promise<Blob> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // 'pHYs'
  dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));
  const ihdrEnd = 8 + 25; // signature + IHDR chunk
  // Some browsers encode a 96 dpi pHYs chunk by default. Replace it in place.
  const view = new DataView(buf.buffer);
  for (let at=ihdrEnd; at+12<=buf.length; at+=12+view.getUint32(at)) {
    if (view.getUint32(at+4)===0x49444154) break;
    if (view.getUint32(at+4)===0x70485973 && view.getUint32(at)===9) {
      buf.set(chunk,at);
      return new Blob([buf], {type:'image/png'});
    }
  }
  const out = new Uint8Array(buf.length + 21);
  out.set(buf.subarray(0, ihdrEnd), 0);
  out.set(chunk, ihdrEnd);
  out.set(buf.subarray(ihdrEnd), ihdrEnd + 21);
  return new Blob([out], { type: 'image/png' });
}
/** The density in the JFIF header of a JPEG, where every encoder writes one; without it the width in mm would be lost. */
async function setJpegDpi(blob: Blob, dpi: number): Promise<Blob> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  if (String.fromCharCode(...buf.subarray(6, 10)) !== 'JFIF') return blob;
  buf.set([1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255], 13); // unit: dots per inch, then x and y
  return new Blob([buf], { type: 'image/jpeg' });
}
let CRC: Uint32Array | null = null;
function crc32(b: Uint8Array) {
  if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// What a cell starts with when a spreadsheet would run it as a formula, also behind quotes and apostrophes.
const FORMULA = `['\\s"]*[=+@-]`;
/** The apostrophe that sheetText puts in front. The exported scripts take it off with the same pattern (scripts.ts). */
export const SHEET_MARK = new RegExp(`^'(?=${FORMULA})`);
const STARTS_FORMULA = new RegExp(`^${FORMULA}`);
// where the separator is a semicolon, a spreadsheet starts a new cell behind one, also inside quotes
const CELL_BREAK = new RegExp(`;(?=${FORMULA})`, 'g');

/** Text for one cell of a table that may be opened in a spreadsheet: a name that starts like a formula gets an
 *  apostrophe, also behind a quote (spreadsheets remove it). Numbers such as -1.5 stay numbers. */
export function sheetText(s: string): string {
  const clean = s.replace(/[\t\r\n]/g, ' ');
  return STARTS_FORMULA.test(clean) && !Number.isFinite(Number(clean)) ? "'" + clean : clean;
}
/** The name as it was before sheetText, for reading MADAME's own tables again. */
export const fromSheetText = (s: string): string => s.replace(SHEET_MARK, '');
/** A cell that toTsv has put in quotes. The exported scripts read it with the same pattern (scripts.ts). */
export const QUOTED_CELL = /^"(?:[^"]|"")*""(?:[^"]|"")*"$/;
/** An unpaired double quote makes R and pandas read the following rows into the same cell, so such a name is written in quotes, as in
 *  a CSV file. Names with pairs stay as they are. */
export const tsvText = (s: string) => { const t = sheetText(s); return t.split('"').length % 2 === 0 || QUOTED_CELL.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
export function toTsv(header: string[], rows: (string | number)[][]): string {
  const fmt = (v: string | number) => typeof v === 'number' ? (Number.isFinite(v) ? String(v) : 'NA') : tsvText(v);
  return [header.map(tsvText).join('\t'), ...rows.map((r) => r.map(fmt).join('\t'))].join('\n');
}

export function toCsv(header: string[], rows: (string | number)[][]): string {
  const q = (v: string | number) => { const s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toPrecision(6)) : sheetText(v).replace(CELL_BREAK, ";'"); return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [header.map(q).join(','), ...rows.map((r) => r.map(q).join(','))].join('\n');
}
