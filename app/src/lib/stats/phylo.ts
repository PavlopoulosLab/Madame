// Phylogenetic diversity on a tree whose tips are features of the table.
// The tree is first pruned to the matched tips and re-rooted at their most recent common ancestor, as phyloseq does
// (prune_taxa → ape::drop.tip), so branches above that ancestor never count.
//  - Faith's PD (picante::pd, include.root = TRUE): total length of the branches joining the root to the observed tips.
//  - Unweighted UniFrac (Lozupone & Knight 2005): unique / observed branch length.
//  - Weighted UniFrac, normalised (Lozupone 2007; phyloseq::UniFrac(weighted = TRUE, normalized = TRUE)).
//  - Generalised UniFrac (Chen et al. 2012; GUniFrac with alpha = 0.5).
import type { Dataset } from '../core/types';
import type { PhyloTree } from '../core/newick';

export const PHYLO_DISTANCES = ['Unweighted UniFrac', 'Weighted UniFrac', 'Generalised UniFrac (α=0.5)'] as const;
export type PhyloDistance = (typeof PHYLO_DISTANCES)[number];

export interface TreeMatch {
  /** feature row index (in the dataset) for each matched tip node */
  tipRow: Map<number, number>;
  matched: number;
  unmatchedFeatures: number;
  unmatchedTips: number;
  /** most recent common ancestor of the matched tips (the effective root) */
  root: number;
  /** nodes of the pruned tree in post-order (effective root last) */
  post: number[];
}

/** Match tree tips to dataset features (exact ID; then ignoring quotes/whitespace and underscores-as-spaces). */
export function matchTree(tree: PhyloTree, ds: Dataset): TreeMatch {
  const norm = (s: string) => s.trim().replace(/^['"]|['"]$/g, '').replace(/_/g, ' ');
  const exact = new Map(ds.features.map((f, i) => [f, i]));
  const loose = new Map(ds.features.map((f, i) => [norm(f), i]));
  const removed = new Set(ds.features.map((_, i) => i).filter((i) => !ds.counts[i]));
  const tipRow = new Map<number, number>();
  const used = new Set<number>();
  for (const t of tree.tips) {
    const lab = tree.label[t];
    const i = exact.get(lab) ?? loose.get(norm(lab));
    if (i !== undefined && !removed.has(i) && !used.has(i)) { tipRow.set(t, i); used.add(i); }
  }
  // keep only nodes with at least one matched tip below; the effective root is the deepest node holding all of them
  const n = tree.parent.length;
  const below = new Int32Array(n);
  for (const k of tree.post) {
    if (tipRow.has(k)) below[k] = 1;
    for (const c of tree.children[k]) below[k] += below[c];
  }
  const total = tipRow.size;
  let root = tree.root;
  for (;;) {
    const kids = tree.children[root].filter((c) => below[c] > 0);
    if (kids.length === 1 && below[kids[0]] === total) root = kids[0];
    else break;
  }
  const inSub = (k: number) => { let x = k; while (x >= 0 && x !== root) x = tree.parent[x]; return x === root; };
  const post = tree.post.filter((k) => below[k] > 0 && (k === root || inSub(k)));
  return { tipRow, matched: total, unmatchedFeatures: ds.features.length - total, unmatchedTips: tree.tips.length - total, root, post };
}

/** Per-node abundance (sum over descendant tips) for each sample: rows = nodes of the pruned tree, cols = samples. */
function nodeSums(tree: PhyloTree, m: TreeMatch, ds: Dataset, sampleIdx: number[]): Map<number, Float64Array> {
  const S = sampleIdx.length;
  const sums = new Map<number, Float64Array>();
  for (const k of m.post) {
    const v = new Float64Array(S);
    const row = m.tipRow.get(k);
    if (row !== undefined) { const r = ds.counts[row]; for (let j = 0; j < S; j++) v[j] = r[sampleIdx[j]] || 0; }
    for (const c of tree.children[k]) { const cv = sums.get(c); if (cv) for (let j = 0; j < S; j++) v[j] += cv[j]; }
    sums.set(k, v);
  }
  return sums;
}

/** Faith's phylogenetic diversity per sample. */
export function faithPD(tree: PhyloTree, m: TreeMatch, ds: Dataset, sampleIdx: number[]): number[] {
  const sums = nodeSums(tree, m, ds, sampleIdx);
  const pd = new Array(sampleIdx.length).fill(0);
  for (const k of m.post) {
    if (k === m.root) continue;
    const v = sums.get(k)!;
    for (let j = 0; j < pd.length; j++) if (v[j] > 0) pd[j] += tree.length[k];
  }
  return pd;
}

/** Pairwise UniFrac distances between the given samples (indices into ds.samples). */
export function unifrac(tree: PhyloTree, m: TreeMatch, ds: Dataset, sampleIdx: number[], kind: PhyloDistance): number[][] {
  const S = sampleIdx.length;
  const sums = nodeSums(tree, m, ds, sampleIdx);
  const branches = m.post.filter((k) => k !== m.root && tree.length[k] > 0);
  const L = branches.map((k) => tree.length[k]);
  const D = Array.from({ length: S }, () => new Array(S).fill(0));
  if (kind === 'Unweighted UniFrac') {
    const pres = branches.map((k) => { const v = sums.get(k)!; const p = new Uint8Array(S); for (let j = 0; j < S; j++) p[j] = v[j] > 0 ? 1 : 0; return p; });
    for (let a = 0; a < S; a++)
      for (let b = a + 1; b < S; b++) {
        let uniq = 0, obs = 0;
        for (let i = 0; i < branches.length; i++) {
          const pa = pres[i][a], pb = pres[i][b];
          if (pa | pb) { obs += L[i]; if (pa ^ pb) uniq += L[i]; }
        }
        D[a][b] = D[b][a] = obs > 0 ? uniq / obs : 0;
      }
    return D;
  }
  // proportions per sample
  const rootSum = sums.get(m.root)!;
  const prop = branches.map((k) => { const v = sums.get(k)!; const p = new Float64Array(S); for (let j = 0; j < S; j++) p[j] = rootSum[j] > 0 ? v[j] / rootSum[j] : 0; return p; });
  if (kind === 'Weighted UniFrac') {
    // denominator: sum over tips of root-to-tip distance × (pA + pB)
    const depth = new Map<number, number>();
    for (let x = m.post.length - 1; x >= 0; x--) { const k = m.post[x]; depth.set(k, k === m.root ? 0 : depth.get(tree.parent[k])! + tree.length[k]); }
    const tips = [...m.tipRow.keys()];
    const tipProp = tips.map((k) => { const v = sums.get(k)!; const p = new Float64Array(S); for (let j = 0; j < S; j++) p[j] = rootSum[j] > 0 ? v[j] / rootSum[j] : 0; return p; });
    const tipDepth = tips.map((k) => depth.get(k)!);
    const denomPart = new Float64Array(S);
    tips.forEach((_, t) => { for (let j = 0; j < S; j++) denomPart[j] += tipDepth[t] * tipProp[t][j]; });
    for (let a = 0; a < S; a++)
      for (let b = a + 1; b < S; b++) {
        let u = 0;
        for (let i = 0; i < branches.length; i++) u += L[i] * Math.abs(prop[i][a] - prop[i][b]);
        const den = denomPart[a] + denomPart[b];
        D[a][b] = D[b][a] = den > 0 ? u / den : 0;
      }
    return D;
  }
  // generalised UniFrac, alpha = 0.5
  const alpha = 0.5;
  for (let a = 0; a < S; a++)
    for (let b = a + 1; b < S; b++) {
      let num = 0, den = 0;
      for (let i = 0; i < branches.length; i++) {
        const s = prop[i][a] + prop[i][b];
        if (s <= 0) continue;
        const w = L[i] * Math.pow(s, alpha);
        num += w * Math.abs((prop[i][a] - prop[i][b]) / s);
        den += w;
      }
      D[a][b] = D[b][a] = den > 0 ? num / den : 0;
    }
  return D;
}
