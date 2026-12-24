// The loaded dataset as a picture of itself: one thin column per sample, coloured by its most abundant taxa. The header
// shows it as a small strip, so you see which data are open; the home page draws the same samples as microbes.
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { Processed } from '../lib/core/types';
import { TAXON_COLORS, colorStore } from './palette';

const TAXA = 10;
export const useColors = () => useSyncExternalStore(colorStore.subscribe, colorStore.get).version;
export interface Shown { proc: Processed; groups: Map<string, number[]>; levels: string[] }
interface Column { sample: number; group: string }

/** How many samples of each group to draw: in proportion to its size, but a small group keeps at least three. */
function quotas(sizes: number[], most: number): number[] {
  const all = sizes.reduce((a, b) => a + b, 0);
  if (all <= most) return sizes;
  const q = sizes.map((n) => Math.max(Math.min(3, n), Math.floor((n * most) / all)));
  for (let over = q.reduce((a, b) => a + b, 0) - most; over > 0; over--) q[q.lastIndexOf(Math.max(...q))]--; // the compared groups come first and stay
  return q;
}

/** Samples sorted by group, then by their share of the most abundant taxon; at most `most`, evenly picked in each group. */
export function columns({ proc, groups, levels }: Shown, top: number[], most: number): Column[] {
  const group = new Array<string>(proc.samples.length).fill(''), rank = new Map(levels.map((l, i) => [l, i]));
  groups.forEach((idx, g) => idx.forEach((j) => { group[j] = g; }));
  const at = (j: number) => rank.get(group[j]) ?? levels.length;
  const all = proc.samples.map((_, j) => j).sort((a, b) => at(a) - at(b) || (proc.rel[top[0]]?.[b] ?? 0) - (proc.rel[top[0]]?.[a] ?? 0));
  const blocks = Array.from({ length: levels.length + 1 }, (_, i) => all.filter((j) => at(j) === i)), q = quotas(blocks.map((b) => b.length), most);
  return blocks.flatMap((b, i) => Array.from({ length: q[i] }, (_, k) => b[Math.floor((k * b.length) / q[i])])).map((sample) => ({ sample, group: group[sample] }));
}

export function useTop(proc: Processed) {
  return useMemo(() => proc.rel.map((r, i) => ({ i, m: r.reduce((a, b) => a + b, 0) })).sort((a, b) => b.m - a.m).slice(0, TAXA).map((d) => d.i), [proc]);
}

/** The strip in the header. Decorative: the button around it carries the name. */
export function CommunityStrip({ proc, groups, levels }: Shown) {
  const ref = useRef<HTMLCanvasElement>(null);
  const top = useTop(proc);
  const version = useColors();
  useEffect(() => {
    const c = ref.current, g = c?.getContext('2d');
    if (!c || !g) return;
    const cols = columns({ proc, groups, levels }, top, c.width);
    g.fillStyle = '#dce6e4'; // the other taxa: light, as in the picture on the home page
    g.fillRect(0, 0, c.width, c.height);
    cols.forEach(({ sample }, k) => {
      const x = Math.round((k * c.width) / cols.length), w = Math.round(((k + 1) * c.width) / cols.length) - x;
      let y = c.height;
      top.forEach((t, i) => { const h = proc.rel[t][sample] * c.height; g.fillStyle = TAXON_COLORS[i % TAXON_COLORS.length]; g.fillRect(x, y - h, w, h); y -= h; });
    });
  }, [proc, groups, levels, top, version]);
  return <canvas ref={ref} className="community-strip" width={240} height={44} aria-hidden />;
}
