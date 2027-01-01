// Colour palettes (mutated in place by setPalette so every importer sees the active palette) and colour scales.
// TAXON_COLORS / GROUP_COLORS are mutated in place by setPalette, so every importer sees the active palette.
export const PALETTES: Record<string, { label: string; colors: string[] }> = {
  madame: { label: 'MADAME (logo)', colors: ['#0F766E', '#E11D48', '#7C3AED', '#F59E0B', '#0EA5E9', '#10B981', '#FB7185', '#A78BFA', '#CA8A04', '#14B8A6', '#BE185D', '#6366F1', '#84CC16', '#F97316', '#06B6D4', '#9333EA', '#65A30D', '#DC2626', '#2563EB', '#D946EF'] },
  colorblind: { label: 'Colour-blind safe', colors: ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#F0E442', '#332288', '#88CCEE', '#44AA99', '#117733', '#999933', '#DDCC77', '#CC6677', '#882255', '#AA4499', '#000000', '#6699CC', '#997700', '#BBBBBB'] },
  vivid: { label: 'Vivid', colors: ['#e6194B', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#bfef45', '#469990', '#9A6324', '#800000', '#808000', '#000075', '#ffe119', '#fabed4', '#dcbeff', '#aaffc3', '#ffd8b1', '#a9a9a9', '#fffac8'] },
  pastel: { label: 'Pastel', colors: ['#8dd3c7', '#fb8072', '#bebada', '#80b1d3', '#fdb462', '#b3de69', '#fccde5', '#bc80bd', '#ccebc5', '#ffed6f', '#a6cee3', '#b2df8a', '#fb9a99', '#fdbf6f', '#cab2d6', '#ffffb3', '#d9d9d9', '#1f78b4', '#33a02c', '#e31a1c'] },
  tableau: { label: 'Tableau 10', colors: ['#4E79A7', '#F28E2B', '#E15759', '#76B7B2', '#59A14F', '#EDC948', '#B07AA1', '#FF9DA7', '#9C755F', '#BAB0AC', '#1F77B4', '#FF7F0E', '#2CA02C', '#D62728', '#9467BD', '#8C564B', '#E377C2', '#7F7F7F', '#BCBD22', '#17BECF'] },
  dark2: { label: 'ColorBrewer Dark2 + Set2', colors: ['#1B9E77', '#D95F02', '#7570B3', '#E7298A', '#66A61E', '#E6AB02', '#A6761D', '#666666', '#66C2A5', '#FC8D62', '#8DA0CB', '#E78AC3', '#A6D854', '#FFD92F', '#E5C494', '#B3B3B3', '#1F78B4', '#33A02C', '#E31A1C', '#FF7F00'] },
  npg: { label: 'Journal: Nature (NPG)', colors: ['#E64B35', '#4DBBD5', '#00A087', '#3C5488', '#F39B7F', '#8491B4', '#91D1C2', '#DC0000', '#7E6148', '#B09C85', '#7F291D', '#235460', '#006858', '#1B263D', '#F9CDBF', '#565E75', '#5E887E', '#EA6666', '#392C20', '#615649'] },
  lancet: { label: 'Journal: Lancet', colors: ['#00468B', '#ED0000', '#42B540', '#0099B4', '#925E9F', '#FDAF91', '#AD002A', '#ADB6B6', '#1B1919', '#001F3F', '#F46666', '#1E511D', '#005463', '#503457', '#8B6050', '#4E0013', '#5F6464', '#8D8C8C', '#4C7EAE', '#B20000'] },
  viridis: { label: 'Viridis (discrete)', colors: ['#440154', '#3B528B', '#21908C', '#5DC863', '#FDE725', '#A7DB34', '#2DAE7F', '#2D718E', '#44347E', '#D3E229', '#81D24C', '#41BC72', '#20A088', '#26818E', '#34628D', '#471E6F', '#404486', '#6ECE58', '#BCDF2A', '#E8E427'] },
  grayscale: { label: 'Greyscale', colors: ['#111111', '#777777', '#bbbbbb', '#333333', '#999999', '#dddddd', '#555555', '#aaaaaa', '#222222', '#888888', '#cccccc', '#444444', '#666666', '#eeeeee', '#2a2a2a', '#9a9a9a', '#4a4a4a', '#c4c4c4', '#5e5e5e', '#b0b0b0'] },
};
export const TAXON_COLORS: string[] = [...PALETTES.madame.colors];
export const GROUP_COLORS: string[] = [...PALETTES.madame.colors.slice(0, 12)];
export const OTHER_COLOR = '#94A3B8';
/** rounds through a palette before a colour comes back unchanged */
export const SHADES = 3;
/** Colour k of a palette. After its last colour the same ones follow in another lightness, so that two taxa of a figure never share one. */
export function shade(colors: readonly string[], k: number): string {
  const c = colors[k % colors.length], round = Math.floor(k / colors.length) % SHADES;
  if (!round) return c;
  const rgb = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), to = rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11 > 150 ? 0 : 255;
  return '#' + rgb.map((v) => Math.round(v + (to - v) * 0.36 * round).toString(16).padStart(2, '0')).join('');
}
export function setPalette(id: string) {
  const p = Object.prototype.hasOwnProperty.call(PALETTES, id) ? PALETTES[id] : PALETTES.madame;
  TAXON_COLORS.splice(0, TAXON_COLORS.length, ...p.colors);
  GROUP_COLORS.splice(0, GROUP_COLORS.length, ...p.colors.slice(0, 12));
}

// ---------- continuous scales (heatmaps, gradients) ----------
type RGB = [number, number, number];
export const SEQ_SCALES: Record<string, { label: string; stops: RGB[] }> = {
  madame: { label: 'MADAME (mint → teal → violet)', stops: [[240, 253, 250], [94, 234, 212], [15, 118, 110], [76, 29, 149]] },
  viridis: { label: 'Viridis', stops: [[253, 231, 37], [94, 201, 98], [33, 145, 140], [59, 82, 139], [68, 1, 84]] },
  magma: { label: 'Magma', stops: [[252, 253, 191], [252, 137, 97], [183, 55, 121], [81, 18, 124], [0, 0, 4]] },
  blues: { label: 'Blues', stops: [[247, 251, 255], [158, 202, 225], [66, 146, 198], [8, 48, 107]] },
  ylorrd: { label: 'Yellow → red', stops: [[255, 255, 204], [254, 178, 76], [240, 59, 32], [128, 0, 38]] },
  greys: { label: 'Greys', stops: [[250, 250, 250], [189, 189, 189], [99, 99, 99], [20, 20, 20]] },
};
export const DIV_SCALES: Record<string, { label: string; lo: RGB; mid: RGB; hi: RGB }> = {
  madame: { label: 'Teal ↔ coral (MADAME)', lo: [15, 118, 110], mid: [248, 250, 252], hi: [225, 29, 72] },
  rdbu: { label: 'Blue ↔ red', lo: [33, 102, 172], mid: [247, 247, 247], hi: [178, 24, 43] },
  prgn: { label: 'Green ↔ purple', lo: [27, 120, 55], mid: [247, 247, 247], hi: [118, 42, 131] },
  brbg: { label: 'Teal ↔ brown', lo: [1, 102, 94], mid: [245, 245, 245], hi: [140, 81, 10] },
  puor: { label: 'Purple ↔ orange', lo: [84, 39, 136], mid: [247, 247, 247], hi: [179, 88, 6] },
};
const scaleState = { seq: 'madame', div: 'madame' };
export function setScales(p: { seq?: string; div?: string }) {
  if (p.seq && SEQ_SCALES[p.seq]) scaleState.seq = p.seq;
  if (p.div && DIV_SCALES[p.div]) scaleState.div = p.div;
}
export const activeScales = () => ({ ...scaleState });

// ---------- colour store: palette + scales, persisted, with subscribers (the app re-renders on change) ----------
type ColorState = { palette: string; seq: string; div: string; version: number };
let colorState: ColorState = (() => {
  let palette = 'madame', seq = 'madame', div = 'madame';
  try {
    palette = localStorage.getItem('madame-palette') || 'madame';
    seq = localStorage.getItem('madame-seq-scale') || 'madame';
    div = localStorage.getItem('madame-div-scale') || 'madame';
  } catch { /* private mode */ }
  if (!Object.prototype.hasOwnProperty.call(PALETTES, palette)) palette = 'madame';
  setPalette(palette); setScales({ seq, div });
  return { palette, ...activeScales(), version: 0 };
})();
const listeners = new Set<() => void>();
export const colorStore = {
  get: () => colorState,
  subscribe: (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; },
  set(p: Partial<Omit<ColorState, 'version'>>) {
    if (p.palette !== undefined) setPalette(p.palette);
    setScales(p);
    const palette = p.palette !== undefined && Object.prototype.hasOwnProperty.call(PALETTES, p.palette) ? p.palette : colorState.palette;
    colorState = { palette, ...activeScales(), version: colorState.version + 1 };
    try { localStorage.setItem('madame-palette', colorState.palette); localStorage.setItem('madame-seq-scale', colorState.seq); localStorage.setItem('madame-div-scale', colorState.div); } catch { /* ignore */ }
    listeners.forEach((f) => f());
  },
};

/** Diverging teal (down in B) ↔ coral (up in B). t in [-1, 1]. */
export function diverging(t: number): string {
  const c = Math.max(-1, Math.min(1, t));
  const { lo, mid, hi } = DIV_SCALES[scaleState.div];
  const end = c < 0 ? lo : hi;
  const a = Math.abs(c) ** 0.8;
  const mix = mid.map((m, i) => Math.round(m + (end[i] - m) * a));
  return `rgb(${mix.join(',')})`;
}
/** Sequential (light → teal → violet). t in [0, 1]. */
export function sequential(t: number): string {
  const stops = SEQ_SCALES[scaleState.seq].stops;
  const c = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(c));
  const f = c - i;
  return `rgb(${stops[i].map((s, k) => Math.round(s + (stops[i + 1][k] - s) * f)).join(',')})`;
}
