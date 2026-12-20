// Figure and table export, entirely client-side.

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

/** Clone an on-screen SVG with computed colours inlined (CSS variables do not survive outside the page). */
export function serializeSvg(svg: SVGSVGElement, opts: Partial<ExportOptions> = {}): string {
  const o = { ...DEFAULT_EXPORT, ...opts };
  return withTheme(o.lightTheme, () => {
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
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const mm = o.format === 'svg' && o.widthMm;
    if (!clone.hasAttribute('viewBox')) clone.setAttribute('viewBox',[x,y,w,h].join(' '));
    clone.setAttribute('width', mm ? mm+'mm' : String(w));
    clone.setAttribute('height', mm ? mm*h/w+'mm' : String(h));
    clone.removeAttribute('class');
    clone.removeAttribute('style');
    if (o.background !== 'transparent') {
      const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      bg.setAttribute('x', String(x)); bg.setAttribute('y', String(y));
      bg.setAttribute('width', String(w)); bg.setAttribute('height', String(h));
      bg.setAttribute('fill', o.background === 'white' ? '#ffffff' : getComputedStyle(document.body).getPropertyValue('--panel').trim() || '#fff');
      clone.insertBefore(bg, clone.firstChild);
    }
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
  });
}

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
export function exportPixels(svg: SVGSVGElement, o: Pick<ExportOptions, 'dpi' | 'widthMm'>) {
  const { w, h } = svgSize(svg);
  const scale = o.widthMm ? ((o.widthMm / 25.4) * o.dpi) / w : o.dpi / 96;
  return { width: Math.round(w * scale), height: Math.round(h * scale), scale };
}

export async function renderBlob(svg: SVGSVGElement, o: ExportOptions): Promise<Blob> {
  const text = serializeSvg(svg, o);
  if (o.format === 'svg') return new Blob([text], { type: 'image/svg+xml' });
  const { w, h } = svgSize(svg);
  if (o.format === 'pdf') {
    const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);
    // page in points; 1 CSS px = 0.75 pt, or the requested physical width
    const pw = o.widthMm ? (o.widthMm / 25.4) * 72 : w * 0.75;
    const ph = (pw * h) / w;
    const doc = new jsPDF({ orientation: pw > ph ? 'landscape' : 'portrait', unit: 'pt', format: [pw, ph], compress: true });
    const el = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement as unknown as SVGSVGElement;
    const holder = document.createElement('div');
    holder.style.cssText = 'position:fixed;left:-99999px;top:0';
    holder.appendChild(el);
    document.body.appendChild(holder);
    try { await svg2pdf(el, doc, { x: 0, y: 0, width: pw, height: ph }); } finally { holder.remove(); }
    return doc.output('blob');
  }
  const { width, height } = exportPixels(svg, o);
  const img = new Image();
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('Could not render the figure')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text); });
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  const ctx = c.getContext('2d')!;
  if (o.format === 'jpeg' && o.background === 'transparent') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height); }
  ctx.drawImage(img, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, `image/${o.format}`, 0.95));
  if (!blob) throw new Error('This browser cannot encode ' + o.format.toUpperCase());
  return o.format === 'png' ? setPngDpi(blob, o.dpi) : blob;
}

export async function exportFigure(svg: SVGSVGElement, o: ExportOptions) {
  const blob = await renderBlob(svg, o);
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
let CRC: Uint32Array | null = null;
function crc32(b: Uint8Array) {
  if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Protect spreadsheet cells without converting numeric measurements to text.
function sheetText(s: string) {
  const clean = s.replace(/[\t\r\n]/g, ' ');
  return /^[\s\uFEFF]*[=+@-]/.test(clean) && !Number.isFinite(Number(clean)) ? "'" + clean : clean;
}
export function toTsv(header: string[], rows: (string | number)[][]): string {
  const fmt = (v: string | number) => typeof v === 'number' ? (Number.isFinite(v) ? String(v) : 'NA') : sheetText(v);
  return [header.map(sheetText).join('\t'), ...rows.map((r) => r.map(fmt).join('\t'))].join('\n');
}

export function toCsv(header: string[], rows: (string | number)[][]): string {
  const q = (v: string | number) => { const s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toPrecision(6)) : sheetText(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [header.map(q).join(','), ...rows.map((r) => r.map(q).join(','))].join('\n');
}
