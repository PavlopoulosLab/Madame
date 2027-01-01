// Small parts the charts of this folder share: a width for text before it is drawn, tints of a phylum colour, the marks of
// the groups and their legend.
import type { SVGProps } from 'react';
import * as d3 from 'd3';
import type { Ctx } from '../../app/context';
import type { Settings } from '../../lib/core/types';
import type { TreeNodeStat } from '../../lib/methods/da';
import { em, esc, fixed, fmtP } from '../../ui';
import { levelName } from './names';

/** the width of the page's content on a 1440 px screen: a chart this wide is drawn at its own size, text included */
export const PAGE_W = 1140;
/** a wider chart keeps its size and scrolls sideways; a slightly wider one still shrinks to fit */
export const tooWide = (w: number) => (w > PAGE_W + 100 ? 'fixed' : undefined);

export const textWidth = (s: string, size = 11) => em(s) * size;
/** how far a slanted name (60°) of one of the first columns reaches to the left of the first column */
export const overhang = (names: string[], step: number) => names.slice(0, 20).reduce((w, t, k) => Math.max(w, textWidth(t) * 0.5 + 4 - (k + 0.5) * step), 0);
export const widest = (texts: string[], size = 11) => texts.reduce((w, t) => Math.max(w, textWidth(t, size)), 0);

/** The colour of a phylum, lighter for every rank below it, and light enough for dark text at every rank. */
export const tint = (color: string, below: number) => d3.interpolateRgb(color, '#ffffff')(Math.min(0.52, 0.25 + 0.065 * Math.max(0, below)));
/** text on a tinted wedge or box, which is light in both themes */
export const ON_TINT = '#0F172A';

const SHAPES = [d3.symbolCircle, d3.symbolSquare, d3.symbolTriangle, d3.symbolDiamond];
/** the same shapes for a swatch of the legend, which is a square of HTML */
const CLIPS = ['circle()', 'none', 'polygon(50% 0, 100% 100%, 0 100%)', 'polygon(50% 0, 85% 50%, 50% 100%, 15% 50%)'];
const shapeOf = (ctx: Ctx, group: string) => Math.max(0, ctx.levels.indexOf(group)) % SHAPES.length;

/** the swatch of the k-th shape in a legend */
export const shapeClip = (k: number) => CLIPS[k % CLIPS.length];

/** A sample in a chart: its shape and its colour tell the group. Every shape has the area of a circle with radius `r`. The
 * outline is set as a style, so that the line width of the figure does not change it. */
export const Mark = ({ ctx, group, shape = shapeOf(ctx, group), x, y, r, ...rest }: { ctx: Ctx; group: string; /** when the groups are not those of ctx */ shape?: number; x: number; y: number; r: number } & Omit<SVGProps<SVGPathElement>, 'r' | 'x' | 'y'>) =>
  <path d={d3.symbol(SHAPES[shape % SHAPES.length], Math.PI * r * r)() ?? ''} transform={`translate(${x},${y})`} fill={ctx.groupColor(group)} style={{ stroke: 'var(--panel)', strokeWidth: 1 }} {...rest} />;

/** `marks`: the swatches have the shapes that Mark draws */
export const GroupLegend = ({ ctx, marks = false }: { ctx: Ctx; marks?: boolean }) =>
  <div className="legend">{ctx.levels.map((l) => <span key={l}><i style={{ background: ctx.groupColor(l), clipPath: marks ? CLIPS[shapeOf(ctx, l)] : undefined }} />{levelName(l)}</span>)}</div>;

/** What a tooltip of a tree says about a clade: equal medians alone would not tell in which group a significant one is higher. */
export const ratioText = (s: TreeNodeStat, { alpha, groupA, groupB }: Settings) => `log2 ratio ${fixed(s.log2fc, 2)}${s.log2fc === 0 && s.q < alpha ? ` (equal medians, higher ranks in ${esc(s.side > 0 ? groupB : groupA)})` : ''}, q = ${fmtP(s.q)}`;

/** Of the names around a circle, in order of importance, those that keep `gap` radians from every one before them. */
export function thinRim<T>(items: T[], angle: (t: T) => number, gap: number): T[] {
  const kept: T[] = [];
  for (const it of items) if (kept.every((k) => { const d = Math.abs(angle(k) - angle(it)); return Math.min(d, 2 * Math.PI - d) >= gap; })) kept.push(it);
  return kept;
}
