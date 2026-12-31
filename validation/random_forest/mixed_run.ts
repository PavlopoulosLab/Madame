// Step 7: few, rare taxa. When all taxa drawn at a node are constant there, MADAME (like R's randomForest) makes a leaf;
// scikit-learn draws further taxa. 20 random sets of 12 smokers' genera, 3 tried per split, 5 seeds each.
import { readFileSync, writeFileSync } from 'node:fs';
import { growForest } from '../../app/src/lib/methods/rf';
import { mulberry32 } from '../../app/src/lib/stats/stats';
const d = JSON.parse(readFileSync('work/smokers_genus.json', 'utf8')) as { X: number[][]; y: number[] };
const rng = mulberry32(404), lab = d.y.map((v) => (v ? 'c1' : 'c0'));
const out = Array.from({ length: 20 }, () => {
  const taxa = new Set<number>(); while (taxa.size < 12) taxa.add(Math.floor(rng() * d.X[0].length));
  const cols = [...taxa], X = d.X.map((r) => cols.map((c) => r[c]));
  const runs = [1, 2, 3, 4, 5].map((seed) => {
    const f = growForest(X, lab, { trees: 500, seed }); let leaves = 0, mixed = 0;
    for (const { tree, oob } of f.trees) {
      const held = new Set(oob), at = new Map<number, Set<number>>();
      X.forEach((x, i) => { if (held.has(i)) return; let k = 0; while (tree[k].f >= 0) k = x[tree[k].f] <= tree[k].t ? tree[k].l : tree[k].r; at.set(k, (at.get(k) ?? new Set()).add(d.y[i])); });
      leaves += at.size; for (const v of at.values()) if (v.size > 1) mixed++;
    }
    return { votes: f.votes.map((v) => v[1] / (v[0] + v[1])), mtry: f.mtry, mixed: mixed / leaves };
  });
  return { cols, runs };
});
writeFileSync('work/mixed.json', JSON.stringify(out));
