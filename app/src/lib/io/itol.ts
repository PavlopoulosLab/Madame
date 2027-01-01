// iTOL (Interactive Tree Of Life, itol.embl.de) export: a Newick tree plus annotation datasets in iTOL's text formats
// (SEPARATOR TAB), bundled in a zip. Upload the tree at itol.embl.de/upload.cgi, then drag the dataset files onto it.
import type { TreeNode } from '../stats/cluster';
import type { PhyloTree } from '../core/newick';

/** Labels are made safe for Newick and iTOL (no brackets, separators or quotes); datasets must use the same ids. */
export const itolId = (s: string) => s.replace(/[(),:;'"[\]\t\r\n]/g, '_').replace(/\s+/g, '_');

/** A name that is only shown, in a field of a line: it keeps its spaces and brackets. */
const shown = (s: string) => s.replace(/[\t\r\n]+/g, ' ');

/** Newick from a TreeNode: branch length = parent height − child height (`heights`) or 1 per level (`unit`). */
export function treeNodeNewick(t: TreeNode, mode: 'heights' | 'unit', internalNames = true): string {
  const rec = (n: TreeNode, parentH: number | null): string => {
    const len = parentH === null ? '' : `:${mode === 'unit' ? 1 : +Math.max(0, parentH - n.height).toPrecision(8)}`;
    if (!n.children?.length) return itolId(n.name ?? n.id) + len;
    const lab = internalNames && n.name ? itolId(n.name) : '';
    return `(${n.children.map((c) => rec(c, n.height)).join(',')})${lab}${len}`;
  };
  return rec(t, null) + ';';
}

/**
 * Newick of a phylogeny pruned to `keep` tips (node indices), with single-child nodes collapsed (lengths summed),
 * as ape::drop.tip does. Tip labels can be renamed with `rename`.
 */
export function prunedNewick(t: PhyloTree, keep: Set<number>, rename?: (tip: number) => string): string {
  const has = new Map<number, boolean>();
  for (const k of t.post) has.set(k, keep.has(k) || t.children[k].some((c) => has.get(c)));
  const rec = (k: number, acc: number, isRoot: boolean): string => {
    const kids = t.children[k].filter((c) => has.get(c));
    const len = isRoot ? 0 : acc + t.length[k];
    if (kids.length === 1 && !keep.has(k)) return rec(kids[0], isRoot ? 0 : len, isRoot);
    const L = isRoot ? '' : `:${+len.toPrecision(8)}`;
    if (!kids.length) return itolId(rename ? rename(k) : t.label[k]) + L;
    return `(${kids.map((c) => rec(c, 0, false)).join(',')})${L}`;
  };
  return rec(t.root, 0, true) + ';';
}

export interface ItolFile { name: string; content: string }

const head = (kind: string, label: string, color: string, extra: string[] = []) => [kind, 'SEPARATOR TAB', `DATASET_LABEL\t${shown(label)}`, `COLOR\t${color}`, ...extra];

/** Coloured strip next to the leaves (one category per leaf), with a legend. */
export function colorStrip(label: string, rows: { id: string; color: string; cat: string }[]): string {
  const cats = [...new Map(rows.map((r) => [r.cat, r.color])).entries()];
  return [...head('DATASET_COLORSTRIP', label, cats[0]?.[1] ?? '#888888', [
    `LEGEND_TITLE\t${shown(label)}`, `LEGEND_SHAPES\t${cats.map(() => 1).join('\t')}`, `LEGEND_COLORS\t${cats.map((c) => c[1]).join('\t')}`, `LEGEND_LABELS\t${cats.map((c) => shown(c[0])).join('\t')}`,
    'STRIP_WIDTH\t25', 'MARGIN\t5',
  ]), 'DATA', ...rows.map((r) => `${itolId(r.id)}\t${r.color}\t${shown(r.cat)}`)].join('\n') + '\n';
}

/** Bar chart outside the tree (one value per leaf). */
export function simpleBar(label: string, color: string, rows: { id: string; value: number }[]): string {
  return [...head('DATASET_SIMPLEBAR', label, color, ['WIDTH\t200', 'MARGIN\t10', 'SHOW_INTERNAL\t0']), 'DATA',
    ...rows.filter((r) => Number.isFinite(r.value)).map((r) => `${itolId(r.id)}\t${+r.value.toPrecision(6)}`)].join('\n') + '\n';
}

/** Heatmap with one column per field (e.g. group means). */
export function heatmap(label: string, fields: string[], rows: { id: string; values: number[] }[], colors: { min: string; mid?: string; max: string }): string {
  return [...head('DATASET_HEATMAP', label, colors.max, [
    `FIELD_LABELS\t${fields.map(shown).join('\t')}`, `COLOR_MIN\t${colors.min}`, `COLOR_MAX\t${colors.max}`,
    ...(colors.mid ? ['USE_MID_COLOR\t1', `COLOR_MID\t${colors.mid}`, 'USER_MID_VALUE\t0'] : []), 'STRIP_WIDTH\t25', 'MARGIN\t10',
  ]), 'DATA', ...rows.map((r) => `${itolId(r.id)}\t${r.values.map((v) => (Number.isFinite(v) ? +v.toPrecision(6) : 'X')).join('\t')}`)].join('\n') + '\n';
}

/** Label colours (and optional clade ranges) via TREE_COLORS. */
export function treeColors(rows: { id: string; color: string; kind?: 'label' | 'range' | 'branch'; label?: string }[]): string {
  return ['TREE_COLORS', 'SEPARATOR TAB', 'DATA', ...rows.map((r) => (r.kind ?? 'label') === 'label'
    ? `${itolId(r.id)}\tlabel\t${r.color}\tbold`
    : r.kind === 'branch' ? `${itolId(r.id)}\tbranch\t${r.color}\tnormal\t2` : `${itolId(r.id)}\trange\t${r.color}\t${shown(r.label ?? '')}`)].join('\n') + '\n';
}

/** Display labels replacing leaf ids (e.g. ASV hash → genus). */
export function labels(rows: { id: string; label: string }[]): string {
  return ['LABELS', 'SEPARATOR TAB', 'DATA', ...rows.map((r) => `${itolId(r.id)}\t${shown(r.label)}`)].join('\n') + '\n';
}

// ---------- minimal zip (stored, no compression) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b: Uint8Array) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function zip(files: ItolFile[]): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  const taken = new Set<string>(); // two fields can give the same file name, and programs that unpack would keep only one
  let offset = 0;
  for (const f of files) {
    let as = f.name;
    for (let k = 2; taken.has(as.toLowerCase()); k++) as = f.name.replace(/(\.\w+)?$/, `_${k}$1`);
    taken.add(as.toLowerCase());
    const name = enc.encode(as), data = enc.encode(f.content), crc = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const v = new DataView(local.buffer);
    v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(8, 0, true);
    v.setUint32(14, crc, true); v.setUint32(18, data.length, true); v.setUint32(22, data.length, true); v.setUint16(26, name.length, true);
    local.set(name, 30);
    const cen = new Uint8Array(46 + name.length);
    const w = new DataView(cen.buffer);
    w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); w.setUint16(6, 20, true); w.setUint16(8, 0x0800, true);
    w.setUint32(16, crc, true); w.setUint32(20, data.length, true); w.setUint32(24, data.length, true); w.setUint16(28, name.length, true); w.setUint32(42, offset, true);
    cen.set(name, 46);
    parts.push(local, data); central.push(cen);
    offset += local.length + data.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end] as BlobPart[], { type: 'application/zip' });
}
