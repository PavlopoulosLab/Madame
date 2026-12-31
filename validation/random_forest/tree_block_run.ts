// Step 3: single trees without bootstrap (all features tried at every node), and forests with a block (subject) set.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { mulberry32, randNormal } from '../../app/src/lib/stats/stats';
import { growForest, randomForest } from '../../app/src/lib/methods/rf';
import { processDataset } from '../../app/src/lib/core/process';
import { defaultSettings } from '../../app/src/lib/core/defaults';
mkdirSync('work', { recursive: true });

// ---- single trees
const sets: { name: string; X: number[][]; y: string[] }[] = ['zeller_species', 'zeller_genus', 'yu_species', 'smokers_genus', 'smokers_species', 'sim_signal']
  .map((name) => { const d = JSON.parse(readFileSync(`work/${name}.json`, 'utf8')); return { name, X: d.X, y: d.y.map((v: number) => (v ? 'c1' : 'c0')) }; });
for (let s = 1; s <= 5; s++) {
  const rng = mulberry32(300 + s), X = Array.from({ length: 150 }, () => Array.from({ length: 20 }, () => randNormal(rng)));
  sets.push({ name: 'normal' + s, X, y: X.map((x) => { const v = x[0] + x[1] * x[2] + randNormal(rng); return v < -0.6 ? 'c0' : v < 0.7 ? 'c1' : 'c2'; }) });
}
writeFileSync('work/trees.json', JSON.stringify(sets.map((s) => {
  const f = growForest(s.X, s.y, { trees: 1, mtry: s.X[0].length, bootstrap: false });
  return { ...s, tree: f.trees[0].tree, oob: f.trees[0].oob.length };
})));

// ---- two neighbouring floating-point numbers: the midpoint rounds to one of them (stack overflow before 2026-12-31)
const next = (v: number) => { const f = new Float64Array([v]), u = new BigInt64Array(f.buffer); u[0]++; return f[0]; };
for (let i = 1; i < 200; i++) {
  const a = i / 200, b = next(a), r = randomForest([a, a, a, b, b, b].map((v) => [v]), ['x', 'x', 'x', 'y', 'y', 'y'], { trees: 20 });
  if (r.gini[0] !== 1) throw Error('no split between neighbouring values');
}
console.log('199 pairs of neighbouring values are split');

// ---- blocks: no subject may be in and out of the bag of one tree
const ds = JSON.parse(readFileSync('../../app/public/examples/dietswap.json', 'utf8'));
const p = processDataset(ds, { ...defaultSettings(ds), rank: 'Genus' });
const diet = { X: p.samples.map((_, j) => p.rel.map((r) => r[j])), y: p.samples.map((s) => ds.metadata[s].nationality), block: p.samples.map((s) => ds.metadata[s].subject) };
const split = (oob: number[], block: string[]) => {
  const out = new Set(oob), state = new Map<string, Set<boolean>>();
  block.forEach((b, i) => { if (!state.has(b)) state.set(b, new Set()); state.get(b)!.add(out.has(i)); });
  return [...state.values()].filter((v) => v.size > 1).length;
};
const check = (X: number[][], y: string[], block: string[], trees: number, seed: number) => {
  const count = (blocks?: string[]) => { const f = growForest(X, y, { trees, seed, blocks }); return { f, splitTrees: f.trees.filter((t) => split(t.oob, block) > 0).length, oobShare: f.trees.reduce((s, t) => s + t.oob.length, 0) / trees / X.length }; };
  const a = count(block), b = count();
  const share = (v: number[][]) => v.map((r) => r[1] / (r[0] + r[1]));
  return { withBlock: { treesWithASplitSubject: a.splitTrees, oobShare: a.oobShare, votes: share(a.f.votes) }, without: { treesWithASplitSubject: b.splitTrees, oobShare: b.oobShare, votes: share(b.f.votes) } };
};
// 40 subjects with 4 similar samples each and a random label per subject: nothing can be learned about a new subject
const sims = Array.from({ length: 50 }, (_, r) => {
  const rng = mulberry32(9000 + r), X: number[][] = [], y: string[] = [], block: string[] = [];
  for (let s = 0; s < 40; s++) { const c = Array.from({ length: 50 }, () => randNormal(rng)); for (let k = 0; k < 4; k++) { X.push(c.map((v) => v + 0.3 * randNormal(rng))); y.push(s % 2 ? 'c1' : 'c0'); block.push('s' + s); } }
  return { X, y, block, madame: check(X, y, block, 300, r + 1) };
});
const oob = (blocks?: string[]) => [1, 2, 3, 4, 5].map((seed) => randomForest(diet.X, diet.y, { trees: 500, seed, blocks }).oobError);
writeFileSync('work/blocks.json', JSON.stringify({ sims, diet: { ...diet, madame: check(diet.X, diet.y, diet.block, 500, 1), oobErrorBlock: oob(diet.block), oobErrorNoBlock: oob() } }));
