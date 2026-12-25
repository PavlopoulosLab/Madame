// Greedy label placement for scatter plots: each label is tried beside its point (preferred side first, then the
// other side, then shifted up or down in steps) and kept at the first spot that overlaps neither an earlier label
// nor the plot edge. Labels that had to move get a leader line back to their point.
import { em } from './format';

export interface LabelIn { x: number; y: number; text: string; side?: 'left' | 'right'; fontSize?: number; key: string }
export interface LabelOut { key: string; text: string; x: number; y: number; anchor: 'start' | 'end'; px: number; py: number; moved: boolean }

export function placeLabels(items: LabelIn[], bounds: { x0: number; x1: number; y0: number; y1: number }, avoid: { x: number; y: number; r: number }[] = []): LabelOut[] {
  const boxes: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const out: LabelOut[] = [];
  const hit = (b: { x0: number; x1: number; y0: number; y1: number }) =>
    b.x0 < bounds.x0 || b.x1 > bounds.x1 || b.y0 < bounds.y0 || b.y1 > bounds.y1 ||
    boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0) ||
    avoid.some((c) => c.x + c.r > b.x0 && c.x - c.r < b.x1 && c.y + c.r > b.y0 && c.y - c.r < b.y1);
  for (const it of items) {
    const fs = it.fontSize ?? 10;
    const w = em(it.text) * fs + 2, h = fs + 2;
    const sides: ('left' | 'right')[] = it.side === 'left' ? ['left', 'right'] : ['right', 'left'];
    let placed: LabelOut | null = null;
    for (const dy of [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5].map((k) => k * (h + 1))) {
      for (const s of sides) {
        const gap = 7 + (dy ? 4 : 0);
        const lx = s === 'right' ? it.x + gap : it.x - gap;
        const by = it.y + dy;
        const b = { x0: s === 'right' ? lx : lx - w, x1: s === 'right' ? lx + w : lx, y0: by - h / 2, y1: by + h / 2 };
        if (!hit(b)) { boxes.push(b); placed = { key: it.key, text: it.text, x: lx, y: by + fs * 0.35, anchor: s === 'right' ? 'start' : 'end', px: it.x, py: it.y, moved: dy !== 0 }; break; }
      }
      if (placed) break;
    }
    if (placed) out.push(placed);
  }
  return out;
}
