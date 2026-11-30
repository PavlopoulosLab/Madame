// Tree-aware diversity for the whole app: picks the tree (uploaded phylogeny or taxonomy-derived), matches it to the
// table, and serves cached distance matrices (basic or UniFrac) and Faith's PD for the analysed samples.
import { useMemo } from 'react';
import { parseNewick, taxonomyTree, type PhyloTree } from '../lib/core/newick';
import type { Dataset, Processed, Settings } from '../lib/core/types';
import { distanceMatrix, DISTANCES, type BasicDistance, type Distance } from '../lib/stats/diversity';
import { faithPD, matchTree, PHYLO_DISTANCES, unifrac, type PhyloDistance, type TreeMatch } from '../lib/stats/phylo';

export interface PhyloInfo {
  kind: 'phylogeny' | 'taxonomy';
  /** a phylogeny was uploaded (so the user can switch between the two) */
  hasPhylogeny: boolean;
  matched: number;
  unmatchedFeatures: number;
  error?: string;
}

export interface Diversity {
  phylo: PhyloInfo | null;
  /** all distances available for this dataset */
  distances: Distance[];
  dist: (kind: Distance) => number[][];
  /** Faith's PD per analysed sample, or null without a tree */
  faith: () => number[] | null;
}

export function useDiversity(ds: Dataset, proc: Processed, st: Settings): Diversity {
  const tree = useMemo((): { t: PhyloTree; kind: 'phylogeny' | 'taxonomy'; error?: string } | null => {
    let error: string | undefined;
    if (ds.newick && st.tree !== 'taxonomy') {
      try { return { t: parseNewick(ds.newick), kind: 'phylogeny' }; } catch (e) { error = (e as Error).message; }
    }
    if (ds.features.some((f) => ds.taxonomy[f]?.some((x) => x))) return { t: taxonomyTree(ds.features, ds.taxonomy), kind: 'taxonomy', error };
    return null;
  }, [ds.newick, ds.features, ds.taxonomy, st.tree]);
  const match = useMemo((): TreeMatch | null => (tree ? matchTree(tree.t, ds) : null), [tree, ds]);
  const sIdx = useMemo(() => { const pos = new Map(ds.samples.map((s, j) => [s, j])); return proc.samples.map((s) => pos.get(s)!); }, [ds, proc]);
  return useMemo(() => {
    const cache = new Map<Distance, number[][]>();
    let pd: number[] | null | undefined;
    const ok = !!tree && !!match && match.matched >= 2;
    return {
      phylo: tree && match ? { kind: tree.kind, hasPhylogeny: !!ds.newick, matched: match.matched, unmatchedFeatures: match.unmatchedFeatures, error: tree.error } : null,
      distances: ok ? [...DISTANCES, ...PHYLO_DISTANCES] : [...DISTANCES],
      dist: (kind) => {
        let D = cache.get(kind);
        if (!D) {
          D = (PHYLO_DISTANCES as readonly string[]).includes(kind)
            ? (ok ? unifrac(tree!.t, match!, ds, sIdx, kind as PhyloDistance) : distanceMatrix(proc, 'Bray–Curtis'))
            : distanceMatrix(proc, kind as BasicDistance);
          cache.set(kind, D);
        }
        return D;
      },
      faith: () => (pd === undefined ? (pd = ok ? faithPD(tree!.t, match!, ds, sIdx) : null) : pd),
    };
  }, [tree, match, ds, proc, sIdx]);
}
