// Where every microbe of the home picture stands. A sample is drawn as `parts` marks shared out over its taxa, and each
// question moves the same marks: into columns (who is there), onto a map (which samples are alike) or into the two
// wings of a comparison (what changes). No drawing here, so that it can be tested.
import { mulberry32 } from '../../lib/stats/stats';
export type Scene = 'there' | 'alike' | 'changes';
/** One mark: sample and taxon are positions in the lists handed in; taxon === taxa means "all the others". */
export interface Mark { sample: number; taxon: number; order: number }
export interface Place { x: number; y: number; w: number; h: number; turn: number; alpha: number }
export interface Box { w: number; h: number }

/** `parts` marks shared out in proportion to `shares` (largest remainder), the rest going to a last class. */
export function shareOut(shares: number[], parts: number): number[] {
  const all = [...shares, Math.max(0, 1 - shares.reduce((a, b) => a + b, 0))], total = all.reduce((a, b) => a + b, 0) || 1;
  const exact = all.map((s) => (s / total) * parts), n = exact.map(Math.floor);
  const left = parts - n.reduce((a, b) => a + b, 0);
  exact.map((x, i) => ({ i, r: x - n[i] })).sort((a, b) => b.r - a.r || a.i - b.i).slice(0, left).forEach(({ i }) => { n[i]++; });
  return n;
}

export const partsPerSample = (samples: number) => Math.max(12, Math.min(40, Math.floor(2400 / Math.max(1, samples))));

export function marksOf(shares: number[][], parts: number): Mark[] {
  return shares.flatMap((s, sample) => { let order = 0; return shareOut(s, parts).flatMap((n, taxon) => Array.from({ length: n }, () => ({ sample, taxon, order: order++ }))); });
}

/** The opening crowd: a fixed pseudo-random scatter, so that every visit starts the same. */
export function crowd(marks: Mark[], { w, h }: Box): Place[] {
  const rng = mulberry32(11);
  return marks.map(() => ({ x: rng() * w, y: rng() * h, w: 15, h: 7, turn: rng() * Math.PI, alpha: 1 }));
}

export function columnsPlace(marks: Mark[], samples: number, parts: number, { w, h }: Box): Place[] {
  const cw = w / samples, ph = h / parts, gap = Math.min(3, cw * 0.16);
  return marks.map((m) => ({ x: (m.sample + 0.5) * cw, y: h - (m.order + 0.5) * ph, w: cw - gap, h: Math.max(1, ph - Math.min(2, ph * 0.22)), turn: 0, alpha: 1 }));
}

/** Size of a colony on the map: together they cover about a tenth of it, less when there are many. */
export const colonyRadius = (samples: number, { w, h }: Box) => Math.max(7, Math.min(30, Math.sqrt((w * h * 0.1 * Math.min(1, 60 / samples)) / (samples * Math.PI))));

/** Sample positions on the map, from the first two axes. One scale for both, so that distances keep their meaning. */
export function mapPlace(coords: number[][], radius: number, { w, h }: Box): { x: number; y: number }[] {
  const xs = coords.map((c) => c[0] ?? 0), ys = coords.map((c) => c[1] ?? 0), pad = radius + 6;
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const scale = Math.min((w - 2 * pad) / (x1 - x0 || 1), (h - 2 * pad) / (y1 - y0 || 1));
  const at = coords.map((_, j) => ({ x: w / 2 + (xs[j] - (x0 + x1) / 2) * scale, y: h / 2 - (ys[j] - (y0 + y1) / 2) * scale }));
  // colonies on top of each other are pushed a little apart, so that each sample can be seen and pointed at
  const near = (radius + 3) * 1.1, // + 3: the ring
     fit = (v: number, size: number) => Math.max(pad, Math.min(size - pad, v));
  for (let round = 0; round < 200; round++) {
    let calm = true;
    for (let a = 0; a < at.length; a++) for (let b = 0; b < a; b++) {
      const dx = at[a].x - at[b].x, dy = at[a].y - at[b].y, d = Math.hypot(dx, dy);
      if (d >= near - 0.01) continue;
      calm = false;
      const turn = d > 1e-6 ? Math.atan2(dy, dx) : a * 2.399963, push = (near - d) / 2 + 0.01;
      at[a] = { x: fit(at[a].x + push * Math.cos(turn), w), y: fit(at[a].y + push * Math.sin(turn), h) };
      at[b] = { x: fit(at[b].x - push * Math.cos(turn), w), y: fit(at[b].y - push * Math.sin(turn), h) };
    }
    if (calm) break;
  }
  return at;
}

export function coloniesPlace(marks: Mark[], at: { x: number; y: number }[], radius: number, parts: number): Place[] {
  const step = radius / Math.sqrt(parts), d = step * 1.85;
  return marks.map((m) => { const r = step * Math.sqrt(m.order + 0.5) * 0.94, a = m.order * 2.399963; return { x: at[m.sample].x + r * Math.cos(a), y: at[m.sample].y + r * Math.sin(a), w: d, h: d, turn: 0, alpha: 1 }; });
}

export interface Wing { taxon: number; a: number; b: number }
/** Mean share of each taxon in the two groups, the largest rise first and the largest fall last. */
export function wingsOf(shares: number[][], side: (0 | 1 | null)[], taxa: number): Wing[] {
  const mean = (t: number, s: 0 | 1) => { const js = side.flatMap((x, j) => (x === s ? [j] : [])); return js.reduce((a, j) => a + shares[j][t], 0) / (js.length || 1); };
  return Array.from({ length: taxa }, (_, taxon) => ({ taxon, a: mean(taxon, 0), b: mean(taxon, 1) })).sort((x, y) => (y.b - y.a) - (x.b - x.a));
}

/** The bars of the comparison: two wings per taxon, one per group, exactly as long as the mean share. `middle` is left
 *  free for the name; `drawn` is the number of drawn samples in the smaller group. */
export interface Bar { taxon: number; side: 0 | 1; x: number; y: number; w: number; h: number }
function wingScale(wings: Wing[], middle: number, parts: number, drawn: number, { w, h }: Box) {
  const rh = h / Math.max(1, wings.length), wing = Math.max(1, (w - middle) / 2 - 14), size = Math.max(3, Math.min(9, rh / 3.6));
  const most = Math.max(1e-9, ...wings.flatMap((x) => [x.a, x.b]));
  // as many lines as fit the row, while a mark stays narrower than 16 px also in the smaller group
  const lines = Math.max(1, Math.min(Math.floor((rh * 0.8) / size), Math.floor((16 * most * parts * Math.max(1, drawn)) / wing)));
  return { rh, size, lines, length: (i: number, s: 0 | 1) => ((s ? wings[i].b : wings[i].a) / most) * wing };
}
const smaller = (side: (0 | 1 | null)[]) => Math.min(...[0, 1].map((s) => side.filter((x) => x === s).length));

export function barsPlace(side: (0 | 1 | null)[], wings: Wing[], middle: number, parts: number, box: Box): Bar[] {
  const z = wingScale(wings, middle, parts, smaller(side), box), h = z.lines * z.size;
  return wings.flatMap(({ taxon }, i) => ([0, 1] as const).map((s) => {
    const w = z.length(i, s);
    return { taxon, side: s, x: box.w / 2 + (s ? middle / 2 : -middle / 2 - w), y: (i + 0.5) * z.rh - h / 2, w, h };
  }));
}

/** The marks share out the length of their wing. Marks of other taxa and other groups fade out below. */
export function wingsPlace(marks: Mark[], side: (0 | 1 | null)[], wings: Wing[], middle: number, parts: number, box: Box): Place[] {
  const row = new Map(wings.map((x, i) => [x.taxon, i])), { rh, size, lines, length } = wingScale(wings, middle, parts, smaller(side), box);
  const key = (m: Mark) => `${m.taxon}|${side[m.sample]}`, total = new Map<string, number>(), seen = new Map<string, number>();
  marks.forEach((m) => total.set(key(m), (total.get(key(m)) ?? 0) + 1));
  return marks.map((m) => {
    const s = side[m.sample], i = row.get(m.taxon);
    if (s === null || i === undefined) return { x: box.w / 2, y: box.h + 30, w: 2, h: 2, turn: 0, alpha: 0 };
    const k = seen.get(key(m)) ?? 0, step = length(i, s) / Math.ceil(total.get(key(m))! / lines);
    seen.set(key(m), k + 1);
    const out = middle / 2 + (Math.floor(k / lines) + 0.5) * step;
    return { x: box.w / 2 + (s ? out : -out), y: (i + 0.5) * rh + ((k % lines) - (lines - 1) / 2) * size, w: step < 3 ? step + 0.4 : step * 0.86, h: size * 0.82, turn: 0, alpha: 1 }; // no gaps between very narrow marks
  });
}
