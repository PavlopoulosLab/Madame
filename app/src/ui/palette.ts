// Colour palettes (mutated in place by setPalette so every importer sees the active palette) and colour scales.
// TAXON_COLORS / GROUP_COLORS are mutated in place by setPalette, so every importer sees the active palette.
export const PALETTES: Record<string, { label: string; colors: string[] }> = {
  madame: { label: 'MADAME (logo)', colors: ['#0F766E', '#E11D48', '#7C3AED', '#F59E0B', '#0EA5E9', '#10B981', '#FB7185', '#A78BFA', '#CA8A04', '#14B8A6', '#BE185D', '#6366F1', '#84CC16', '#F97316', '#06B6D4', '#9333EA', '#65A30D', '#DC2626', '#2563EB', '#D946EF'] },
  colorblind: { label: 'Colour-blind safe', colors: ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#F0E442', '#332288', '#88CCEE', '#44AA99', '#117733', '#999933', '#DDCC77', '#CC6677', '#882255', '#AA4499', '#000000', '#6699CC', '#997700', '#BBBBBB'] },
  vivid: { label: 'Vivid', colors: ['#e6194B', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#bfef45', '#469990', '#9A6324', '#800000', '#808000', '#000075', '#ffe119', '#fabed4', '#dcbeff', '#aaffc3', '#ffd8b1', '#a9a9a9', '#fffac8'] },
  pastel: { label: 'Pastel', colors: ['#8dd3c7', '#fb8072', '#bebada', '#80b1d3', '#fdb462', '#b3de69', '#fccde5', '#bc80bd', '#ccebc5', '#ffed6f', '#a6cee3', '#b2df8a', '#fb9a99', '#fdbf6f', '#cab2d6', '#ffffb3', '#d9d9d9', '#1f78b4', '#33a02c', '#e31a1c'] },
  grayscale: { label: 'Grayscale', colors: ['#111111', '#777777', '#bbbbbb', '#333333', '#999999', '#dddddd', '#555555', '#aaaaaa', '#222222', '#888888', '#cccccc', '#444444', '#666666', '#eeeeee', '#2a2a2a', '#9a9a9a', '#4a4a4a', '#c4c4c4', '#5e5e5e', '#b0b0b0'] },
};
export const TAXON_COLORS: string[] = [...PALETTES.madame.colors];
export const GROUP_COLORS: string[] = [...PALETTES.madame.colors.slice(0, 12)];
export const OTHER_COLOR = '#94A3B8';
export function setPalette(id: string) {
  const p = Object.prototype.hasOwnProperty.call(PALETTES, id) ? PALETTES[id] : PALETTES.madame;
  TAXON_COLORS.splice(0, TAXON_COLORS.length, ...p.colors);
  GROUP_COLORS.splice(0, GROUP_COLORS.length, ...p.colors.slice(0, 12));
}

/** Diverging teal (down in B) ↔ coral (up in B). t in [-1, 1]. */
export function diverging(t: number): string {
  const c = Math.max(-1, Math.min(1, t));
  const mid = [248, 250, 252];
  const lo = [15, 118, 110];
  const hi = [225, 29, 72];
  const end = c < 0 ? lo : hi;
  const a = Math.abs(c) ** 0.8;
  const mix = mid.map((m, i) => Math.round(m + (end[i] - m) * a));
  return `rgb(${mix.join(',')})`;
}
/** Sequential (light → teal → violet). t in [0, 1]. */
export function sequential(t: number): string {
  const stops = [[240, 253, 250], [94, 234, 212], [15, 118, 110], [76, 29, 149]];
  const c = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(c));
  const f = c - i;
  return `rgb(${stops[i].map((s, k) => Math.round(s + (stops[i + 1][k] - s) * f)).join(',')})`;
}
