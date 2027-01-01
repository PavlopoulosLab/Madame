// The taxonomy as a nested tree with abundances on the leaves, for the Krona and hierarchy views.
import type { Processed } from '../../lib/core/types';
import { mean } from '../../lib/stats/stats';

export interface TaxNode { name: string; id: string; children?: TaxNode[]; value?: number }

/** `taxa`: what the app calls the leaves, where it is not the last name of the path (two genera of one name). */
export function taxTree(lineage: string[][], values: number[], taxa?: string[]): TaxNode {
  const root: TaxNode = { name: 'All', id: '', children: [] };
  const nodes = new Map<string, TaxNode>();
  lineage.forEach((path, i) => {
    let cur = root, id = '';
    path.forEach((name, d) => {
      id = d ? `${id}|${name}` : name;
      let next = nodes.get(id);
      if (!next) { next = { name, id }; nodes.set(id, next); (cur.children ??= []).push(next); }
      cur = next;
    });
    cur.value = (cur.value || 0) + values[i];
    if (taxa) cur.name = taxa[i];
  });
  return root;
}

/** Mean relative abundance of every taxon over some samples. */
export const meanAbundance = (proc: Processed, samples: number[]) => proc.rel.map((r) => (samples.length ? mean(samples.map((j) => r[j])) : 0));
