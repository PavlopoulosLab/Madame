// Large tables: time of one run, and the scores of the block-wise fit against one joint fit on the same draws.
import { lefse, ldaEffect } from '../../app/src/lib/methods/lefse';
import { mulberry32, randNormal } from '../../app/src/lib/stats/stats';
function table(n: number, G: number, seed: number) {
  const rng = mulberry32(seed), factor = Array.from({ length: 8 }, () => Array.from({ length: n }, () => randNormal(rng)));
  const raw = Array.from({ length: G }, (_, g) => { const mu = 2 * randNormal(rng), sh = 0.8 * randNormal(rng); return Array.from({ length: n }, (_, j) => (rng() < 0.2 ? 0 : Math.exp(mu + 0.7 * randNormal(rng) + 0.7 * factor[g % 8][j] + (j >= n / 2 ? sh : 0)))); });
  const tot = Array.from({ length: n }, (_, j) => raw.reduce((s, r) => s + r[j], 0));
  return raw.map((r) => r.map((v, j) => v / tot[j]));
}
for (const [n, G] of [[200, 600], [200, 3000], [298, 2600], [400, 600], [400, 1500]]) {
  const rel = table(n, G, 5), A = Array.from({ length: n / 2 }, (_, j) => j), B = A.map((j) => j + n / 2), t0 = performance.now();
  const r = lefse(rel.map((_, g) => ['Bacteria', `F${Math.floor(g / 5)}`, `G${g}`]), rel, A, B);
  console.log(`${n} samples, ${G} genera: ${r.length} significant clades (${r.filter((x) => !x.joint).length} scored alone), ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}
{ // blocks of 200 against one fit: 400 samples, first 400 genera, 5 draws of 268
  const n = 400, X = table(n, 400, 6).map((r) => r.map((v) => v * 1e6)), rng = mulberry32(1), one = new Float64Array(400), blk = new Float64Array(400);
  for (let b = 0; b < 5; b++) {
    const s = Array.from({ length: 268 }, () => Math.floor(rng() * n)), A = s.filter((j) => j < 200), B = s.filter((j) => j >= 200);
    ldaEffect(X, A, B).forEach((v, u) => (one[u] += v / 5));
    for (let o = 0; o < 400; o += 200) ldaEffect(X.slice(o, o + 200), A, B).forEach((v, u) => (blk[o + u] += v / 5));
  }
  const d = Array.from(one, (v, u) => Math.abs(Math.log10(1 + v) - Math.log10(1 + blk[u]))).sort((x, y) => x - y);
  console.log(`blocks against one fit: median |score difference| ${d[200].toFixed(3)}, 95% ${d[380].toFixed(3)}, max ${d[399].toFixed(3)}`);
}
