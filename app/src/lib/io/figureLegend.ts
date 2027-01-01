// The colour key of a figure is HTML beside the charts (.legend), so a saved picture would not have it. This finds its swatches and
// words on the page and draws them as SVG.

const SVG_NS = 'http://www.w3.org/2000/svg';

/** One swatch, or one line of words, and its place on the page. */
export interface KeyPart { el: HTMLElement; words: string; left: number; top: number; right: number; bottom: number }

const place = (el: HTMLElement, words: string, r: DOMRect): KeyPart => ({ el, words, left: r.left, top: r.top, right: r.right, bottom: r.bottom });

/** Adds the words of a text to the parts, one part for each line on the page. A label can be several texts ("Type ", "1"). */
function addWords(node: Text, parts: KeyPart[]) {
  const range = document.createRange(), el = node.parentElement!;
  let at = 0;
  for (const letter of node.data) { // a letter outside the basic plane counts as two characters
    range.setStart(node, at); range.setEnd(node, at += letter.length);
    const r = range.getBoundingClientRect(), last = parts[parts.length - 1], same = last?.el === el && last.words && r.top < last.bottom - r.height / 2;
    if (!r.width || (!same && !letter.trim())) continue; // a space at the end or the start of a line
    if (same) { last.words += letter; last.left = Math.min(last.left, r.left); last.right = Math.max(last.right, r.right); }
    else parts.push(place(el, letter, r));
  }
}

/** Everything in the colour keys of a figure, where it stands on the page. */
export function keyParts(body: Element | null | undefined): KeyPart[] {
  const parts: KeyPart[] = [];
  for (const key of body?.querySelectorAll<HTMLElement>('.legend') ?? []) {
    if (!key.getClientRects().length) continue; // hidden in the Style panel
    const walk = document.createTreeWalker(key, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n instanceof Text) { if (!n.parentElement!.closest('.sr-only')) addWords(n, parts); }
      else if ((n as Element).matches('i') && (n as Element).getClientRects().length) parts.push(place(n as HTMLElement, '', (n as Element).getBoundingClientRect()));
    }
  }
  for (const p of parts) p.words = p.words.replace(/\s+/g, ' ').trim();
  return parts;
}

const svg = (tag: string, attributes: Record<string, string | number>) => {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, String(v));
  return e;
};
/** "50%" or "4px" of a length */
const part = (v: string, whole: number, k: number) => (v.endsWith('%') ? (parseFloat(v) / 100) * whole : (parseFloat(v) || 0) * k);

/** Draws a part with its left upper corner at x, y. `k`: units of the picture for one pixel of the page; `font`: of the charts. */
export function drawKey(p: KeyPart, x: number, y: number, k: number, font: string): SVGElement {
  const w = (p.right - p.left) * k, h = (p.bottom - p.top) * k, cs = getComputedStyle(p.el);
  let opacity = 1; // an entry can be dimmed as a whole
  for (let e: Element | null = p.el; e && !e.matches('.legend'); e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
  let out: SVGElement;
  if (p.words) {
    // the line box of a font is the part above the baseline and the part below it, for Arial 0.905 and 0.212
    out = svg('text', { x, y: y + 0.81 * h, style: `fill:${cs.color};font-size:${parseFloat(cs.fontSize) * k}px;font-family:${font};font-weight:${cs.fontWeight}` });
    out.textContent = p.words;
  } else {
    const mask = cs.maskImage || cs.getPropertyValue('-webkit-mask-image'), corners = /polygon\((.*)\)/.exec(cs.clipPath)?.[1];
    const edge = parseFloat(cs.borderTopWidth) * k, paint = { fill: cs.backgroundColor, ...(edge ? { stroke: cs.borderTopColor, 'stroke-width': edge } : {}) };
    if (mask.includes('gradient')) { // a line with the dashes of the chart
      const ends = [...new Set(mask.match(/[\d.]+(?=px)/g)?.map(Number))], dashes = ends.slice(1).map((v, i) => (v - ends[i]) * k);
      out = svg('path', { d: `M${x} ${y + h / 2}h${w}`, fill: 'none', stroke: cs.backgroundColor, 'stroke-width': 3 * k, ...(dashes.length ? { 'stroke-dasharray': dashes.join(' ') } : {}) });
    } else if (corners) {
      out = svg('path', { d: `M${corners.split(',').map((c) => { const [a, b] = c.trim().split(/\s+/); return `${x + part(a, w, k)} ${y + part(b, h, k)}`; }).join('L')}Z`, ...paint });
    } else {
      const round = cs.clipPath.startsWith('circle') ? w / 2 : Math.min(w / 2, part(cs.borderTopLeftRadius, w, k));
      out = svg('rect', { x: x + edge / 2, y: y + edge / 2, width: w - edge, height: h - edge, rx: Math.max(0, round - edge / 2), ...paint });
    }
  }
  if (opacity < 1) out.setAttribute('opacity', String(opacity));
  return out;
}
