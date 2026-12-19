// Tree-aware diversity for the whole app: picks the tree (uploaded phylogeny or taxonomy-derived), matches it to the
// table, and prepares inputs for distance workers and Faith's PD for the analysed samples.
import { useMemo } from 'react';
import { parseNewick, taxonomyTree, type PhyloTree } from '../lib/core/newick';
import type { Dataset, Processed, Settings } from '../lib/core/types';
import { DISTANCES, type Distance } from '../lib/stats/diversity';
import { faithPD, matchTree, PHYLO_DISTANCES, type TreeMatch } from '../lib/stats/phylo';

export interface PhyloInfo {
  kind: 'phylogeny' | 'taxonomy';
  /** a phylogeny was uploaded (so the user can switch between the two) */
  hasPhylogeny: boolean;
  matched: number;
  unmatchedFeatures: number;
  error?: string;
}

export interface Diversity {
  source: (kind: Distance) => import('../lib/stats/assoc').DistSource;
  phylo: PhyloInfo | null;
  /** all distances available for this dataset */
  distances: Distance[];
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
    let pd: number[] | null | undefined;
    const ok = !!tree && !!match && match.matched >= 2;
    return {
      phylo: tree && match ? { kind: tree.kind, hasPhylogeny: !!ds.newick, matched: match.matched, unmatchedFeatures: match.unmatchedFeatures, error: tree.error } : null,
      distances: ok ? [...DISTANCES, ...PHYLO_DISTANCES] : [...DISTANCES],
      source: kind => {
        const n = proc.samples.length;
        if (kind === 'Aitchison') return { n, clr: proc.clr };
        if (kind === 'Jaccard' || kind === 'Bray–Curtis') return { n, rel: proc.rel };
        if (!ok) throw Error(kind + ' requires at least two matching tree tips.');
        return { n, phylo: {
          newick: tree.kind === 'phylogeny' ? ds.newick! : null,
          features: ds.features, taxonomy: tree.kind === 'taxonomy' ? ds.taxonomy : {},
          counts: n === ds.samples.length ? ds.counts : ds.counts.map(row => row && sIdx.map(j => row[j])),
        } };
      },
      faith: () => (pd === undefined ? (pd = ok ? faithPD(tree!.t, match!, ds, sIdx) : null) : pd),
    };
  }, [tree, match, ds, proc, sIdx]);
}
