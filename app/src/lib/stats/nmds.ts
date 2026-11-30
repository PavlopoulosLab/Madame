// Non-metric multidimensional scaling (Kruskal 1964) by SMACOF with monotone (isotonic) regression of configuration
// distances on the rank order of the input dissimilarities, several random starts plus a PCoA start; returns the
// lowest stress-1 solution, rotated to principal axes (as vegan::metaMDS does). Ties: primary approach (pairs with equal
// dissimilarity are not constrained among themselves: each iteration orders them by their current distance before PAVA).
import { mulberry32 } from './stats';
import { pcoa } from './diversity';
import { reportProgress } from '../progress';

function pava(y: number[]): number[] {
  // pool-adjacent-violators: non-decreasing fit to y (already in the order of the dissimilarities)
  const v: number[] = [], w: number[] = [], len: number[] = [];
  for (const x of y) {
    v.push(x); w.push(1); len.push(1);
    while (v.length > 1 && v[v.length - 2] > v[v.length - 1]) {
      const a = v.length - 2, b = v.length - 1, ww = w[a] + w[b];
      v[a] = (v[a] * w[a] + v[b] * w[b]) / ww; w[a] = ww; len[a] += len[b];
      v.pop(); w.pop(); len.pop();
    }
  }
  const out: number[] = [];
  v.forEach((x, k) => { for (let i = 0; i < len[k]; i++) out.push(x); });
  return out;
}

function run(X: number[][], pairs: [number, number][], ties: [number, number][], iters: number) {
  const n = X.length, k = X[0].length;
  let stress = Infinity;
  const ord = pairs.map((_, p) => p);
  for (let it = 0; it < iters; it++) {
    const d = pairs.map(([i, j]) => Math.sqrt(X[i].reduce((s, v, q) => s + (v - X[j][q]) ** 2, 0)));
    for (const [a, b] of ties) {
      const seg = ord.slice(a, b).sort((u, v) => d[u] - d[v]);
      for (let q = a; q < b; q++) ord[q] = seg[q - a];
    }
    const fit = pava(ord.map((p) => d[p])), dhat = new Array<number>(d.length);
    ord.forEach((p, q) => (dhat[p] = fit[q]));
    // normalise disparities so Σ dhat² = n(n−1)/2
    const ss = dhat.reduce((s, v) => s + v * v, 0) || 1, scale = Math.sqrt(pairs.length / ss);
    for (let p = 0; p < dhat.length; p++) dhat[p] *= scale;
    let num = 0, den = 0;
    d.forEach((v, p) => { num += (v - dhat[p]) ** 2; den += v * v; });
    const s = Math.sqrt(num / (den || 1));
    if (Math.abs(stress - s) < 1e-7) { stress = s; break; }
    stress = s;
    // Guttman transform
    const Bx = Array.from({ length: n }, () => new Array(k).fill(0));
    pairs.forEach(([i, j], p) => {
      const b = d[p] > 1e-12 ? dhat[p] / d[p] : 0;
      for (let q = 0; q < k; q++) { const diff = b * (X[i][q] - X[j][q]); Bx[i][q] += diff; Bx[j][q] -= diff; }
    });
    for (let i = 0; i < n; i++) for (let q = 0; q < k; q++) X[i][q] = Bx[i][q] / n;
  }
  return { X, stress };
}

export function nmds(D: number[][], k = 2, opts: { tries?: number; iters?: number; seed?: number } = {}) {
  const n = D.length, tries = opts.tries ?? 10, iters = opts.iters ?? 200;
  const pairs: [number, number][] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pairs.push([i, j]);
  pairs.sort((a, b) => D[a[0]][a[1]] - D[b[0]][b[1]]);
  // blocks [start, end) of tied dissimilarities
  const ties: [number, number][] = [];
  for (let a = 0, b = 1; a < pairs.length; a = b++) {
    const v = D[pairs[a][0]][pairs[a][1]];
    while (b < pairs.length && Math.abs(D[pairs[b][0]][pairs[b][1]] - v) <= 1e-12 * Math.max(1, Math.abs(v))) b++;
    if (b - a > 1) ties.push([a, b]);
  }
  const rng = mulberry32(opts.seed ?? 7);
  let best = run(pcoa(D, k).coords.map((r) => [...r]), pairs, ties, iters);
  reportProgress(1 / (tries + 1));
  for (let t = 0; t < tries; t++) {
    const r = run(Array.from({ length: n }, () => Array.from({ length: k }, () => rng() - 0.5)), pairs, ties, iters);
    if (r.stress < best.stress) best = r;
    reportProgress((t + 2) / (tries + 1));
  }
  // centre and rotate to principal axes
  const X = best.X, mu = Array.from({ length: k }, (_, q) => X.reduce((s, r) => s + r[q], 0) / n);
  const C = X.map((r) => r.map((v, q) => v - mu[q]));
  if (k === 2) {
    const sxx = C.reduce((s, r) => s + r[0] * r[0], 0), syy = C.reduce((s, r) => s + r[1] * r[1], 0), sxy = C.reduce((s, r) => s + r[0] * r[1], 0);
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), c = Math.cos(th), s = Math.sin(th);
    return { coords: C.map(([a, b]) => [a * c + b * s, -a * s + b * c]), stress: best.stress };
  }
  return { coords: C, stress: best.stress };
}
