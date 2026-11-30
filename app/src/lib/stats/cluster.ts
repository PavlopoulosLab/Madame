// Hierarchical clustering (average linkage / UPGMA and friends) and tree helpers.

export interface TreeNode {
  id: string;
  name?: string; // leaves only
  index?: number; // leaf index into the original items
  height: number; // merge height (0 for leaves)
  children?: TreeNode[];
}

export type Linkage = 'average' | 'complete' | 'single' | 'ward';

/** Agglomerative clustering on a distance matrix. O(n^3) but fine for a few hundred items. */
export function hclust(D: number[][], labels: string[], linkage: Linkage = 'average'): TreeNode {
  const n = D.length;
  if (n === 0) return { id: 'root', height: 0, children: [] };
  let clusters: { node: TreeNode; members: number[] }[] = labels.map((l, i) => ({ node: { id: `L${i}`, name: l, index: i, height: 0 }, members: [i] }));
  // working distance matrix between clusters (Lance–Williams updates)
  const d = D.map((r) => [...r]);
  if (linkage === 'ward') for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) d[i][j] = d[i][j] ** 2;
  let active = clusters.map((_, i) => i);
  const size = new Array(n).fill(1);
  let k = 0;
  while (active.length > 1) {
    let bi = -1, bj = -1, best = Infinity;
    for (let a = 0; a < active.length; a++)
      for (let b = a + 1; b < active.length; b++) {
        const v = d[active[a]][active[b]];
        if (v < best) { best = v; bi = active[a]; bj = active[b]; }
      }
    const h = linkage === 'ward' ? Math.sqrt(Math.max(0, best)) : best;
    const merged = { node: { id: `N${k++}`, height: h, children: [clusters[bi].node, clusters[bj].node] }, members: [...clusters[bi].members, ...clusters[bj].members] };
    // update distances into slot bi
    for (const c of active) {
      if (c === bi || c === bj) continue;
      const dik = d[bi][c], djk = d[bj][c];
      let v: number;
      if (linkage === 'single') v = Math.min(dik, djk);
      else if (linkage === 'complete') v = Math.max(dik, djk);
      else if (linkage === 'ward') {
        const ni = size[bi], nj = size[bj], nk = size[c];
        v = ((ni + nk) * dik + (nj + nk) * djk - nk * best) / (ni + nj + nk);
      } else v = (size[bi] * dik + size[bj] * djk) / (size[bi] + size[bj]);
      d[bi][c] = d[c][bi] = v;
    }
    size[bi] += size[bj];
    clusters[bi] = merged;
    active = active.filter((c) => c !== bj);
  }
  return clusters[active[0]].node;
}

export function leaves(t: TreeNode): TreeNode[] {
  if (!t.children || !t.children.length) return [t];
  return t.children.flatMap(leaves);
}

/** Euclidean distances between rows. */
export function euclidean(rows: number[][]): number[][] {
  return rows.map((a) => rows.map((b) => Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0))));
}

/** 1 − Pearson correlation between rows. */
export function correlationDistance(rows: number[][]): number[][] {
  const z = rows.map((r) => {
    const m = r.reduce((a, b) => a + b, 0) / r.length;
    const c = r.map((x) => x - m);
    const s = Math.sqrt(c.reduce((a, b) => a + b * b, 0)) || 1;
    return c.map((x) => x / s);
  });
  return z.map((a) => z.map((b) => 1 - a.reduce((s, x, i) => s + x * b[i], 0)));
}

/** Taxonomy as a tree (shared path prefixes), leaves in the given order of items. */
export function taxonomyTree(lineage: string[][], labels: string[]): TreeNode {
  const root: TreeNode = { id: 'root', height: lineage[0]?.length ?? 0, children: [] };
  const depth = lineage[0]?.length ?? 0;
  lineage.forEach((path, i) => {
    let cur = root;
    for (let d = 0; d < path.length - 1; d++) {
      const id = path.slice(0, d + 1).join('|');
      let nx = cur.children!.find((c) => c.id === id);
      if (!nx) { nx = { id, name: path[d], height: depth - d - 1, children: [] }; cur.children!.push(nx); }
      cur = nx;
    }
    cur.children!.push({ id: `L${i}`, name: labels[i], index: i, height: 0 });
  });
  // collapse single-child chains so the drawn tree is compact
  const squash = (t: TreeNode): TreeNode => {
    if (!t.children) return t;
    t.children = t.children.map(squash);
    return t;
  };
  return squash(root);
}

/**
 * Coordinates for a rectangular dendrogram. Returns segment paths with leaves spaced `step` apart
 * along the leaf axis and heights scaled to `depth` pixels (0 = leaves).
 */
export function dendrogramPaths(t: TreeNode, step: number, depth: number, useHeights = true): { paths: string[]; order: number[]; maxH: number } {
  const lv = leaves(t);
  const order = lv.map((l) => l.index!);
  const pos = new Map<TreeNode, number>();
  lv.forEach((l, i) => pos.set(l, i * step + step / 2));
  const maxH = useHeights ? Math.max(1e-9, t.height) : treeDepth(t);
  const hOf = (n: TreeNode, level: number) => (useHeights ? n.height : maxH - level);
  const paths: string[] = [];
  const walk = (n: TreeNode, level: number): number => {
    if (!n.children || !n.children.length) return pos.get(n)!;
    const cs = n.children.map((c) => ({ c, p: walk(c, level + 1) }));
    const y = (hOf(n, level) / maxH) * depth;
    for (const { c, p } of cs) {
      const yc = c.children && c.children.length ? (hOf(c, level + 1) / maxH) * depth : 0;
      paths.push(`M${p},${yc}V${y}`);
    }
    const ps = cs.map((x) => x.p);
    paths.push(`M${Math.min(...ps)},${y}H${Math.max(...ps)}`);
    const mid = (Math.min(...ps) + Math.max(...ps)) / 2;
    return mid;
  };
  walk(t, 0);
  return { paths, order, maxH };
}

function treeDepth(t: TreeNode): number {
  return t.children && t.children.length ? 1 + Math.max(...t.children.map(treeDepth)) : 0;
}
