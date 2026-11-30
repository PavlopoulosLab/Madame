// Compare MADAME's UniFrac / Faith PD with phyloseq, GUniFrac and picante on GlobalPatterns.
import { readFileSync } from 'node:fs';
import { parseNewick } from '../../app/src/lib/core/newick';
import { parseAbundanceTable } from '../../app/src/lib/core/parse';
import { faithPD, matchTree, unifrac } from '../../app/src/lib/stats/phylo';

const ref = JSON.parse(readFileSync('reference.json', 'utf8'));
const tree = parseNewick(readFileSync('gp_tree.nwk', 'utf8'));
const full = parseAbundanceTable(readFileSync('gp_otu.tsv', 'utf8'), 'GlobalPatterns');
console.log(`tree: ${tree.tips.length} tips, ${tree.parent.length} nodes, lengths: ${tree.hasLengths}`);
const maxDiff = (a: number[][], b: number[][]) => Math.max(...a.flatMap((r, i) => r.map((x, j) => Math.abs(x - b[i][j]))));
for (const [key, rows] of [['full', null], ['sub', new Set(readFileSync('gp_bacteroidetes_ids.txt', 'utf8').trim().split('\n'))]] as const) {
  const r = ref[key];
  const keep = rows ? full.features.map((f, i) => (rows.has(f) ? i : -1)).filter((i) => i >= 0) : full.features.map((_, i) => i);
  const ds = { ...full, features: keep.map((i) => full.features[i]), counts: keep.map((i) => full.counts[i]) };
  const sIdx = (r.samples as string[]).map((s) => ds.samples.indexOf(s));
  const t0 = Date.now();
  const m = matchTree(tree, ds);
  const uw = unifrac(tree, m, ds, sIdx, 'Unweighted UniFrac');
  const w = unifrac(tree, m, ds, sIdx, 'Weighted UniFrac');
  const g = unifrac(tree, m, ds, sIdx, 'Generalised UniFrac (α=0.5)');
  const pd = faithPD(tree, m, ds, sIdx);
  console.log(`\n${r.tag}: ${m.matched} tips matched, ${sIdx.length} samples, ${Date.now() - t0} ms`);
  console.log('  unweighted UniFrac  max |diff| vs phyloseq:', maxDiff(uw, r.unweighted).toExponential(2));
  console.log('  weighted UniFrac    max |diff| vs phyloseq:', maxDiff(w, r.weighted).toExponential(2));
  console.log('  generalised (a=0.5) max |diff| vs GUniFrac:', maxDiff(g, r.gunifrac).toExponential(2));
  console.log('  Faith PD            max |diff| vs picante: ', Math.max(...pd.map((x, i) => Math.abs(x - r.pd[i]))).toExponential(2), ' (PD range', Math.min(...r.pd).toFixed(2), '–', Math.max(...r.pd).toFixed(2) + ')');
}
