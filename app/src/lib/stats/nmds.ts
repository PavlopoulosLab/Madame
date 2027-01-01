// Non-metric multidimensional scaling (Kruskal 1964) by SMACOF with monotone (isotonic) regression of configuration
// distances on the rank order of the input dissimilarities, several random starts plus a PCoA start; returns the
// lowest stress-1 solution, rotated to principal axes (as vegan::metaMDS does). Ties: primary approach (pairs with equal
// dissimilarity are not constrained among themselves: each iteration orders them by their current distance before PAVA).
import { mulberry32 } from './stats';
import { pcoa } from './diversity';
import { reportProgress } from '../progress';

/** pairs i < j (I, J) in increasing order of dissimilarity; ties: blocks [start, end) of equal dissimilarity */
interface Pairs { I: Int32Array; J: Int32Array; ties: [number, number][] }

function run(X0: number[][], { I, J, ties }: Pairs, iters: number) {
  const n = X0.length, k = X0[0].length, N = I.length;
  // every iteration reuses these arrays: configuration, distances, disparities and the pooled blocks of the regression
  const X = Float64Array.from(X0.flat()), Bx = new Float64Array(n * k), d = new Float64Array(N), dhat = new Float64Array(N);
  const v = new Float64Array(N), w = new Int32Array(N);
  const ord = Int32Array.from({ length: N }, (_, p) => p);
  let stress = Infinity;
  for (let it = 0; it < iters; it++) {
    for (let p = 0; p < N; p++) {
      const a = I[p] * k, b = J[p] * k;
      let s = 0;
      for (let q = 0; q < k; q++) { const z = X[a + q] - X[b + q]; s += z * z; }
      d[p] = Math.sqrt(s);
    }
    for (const [a, b] of ties) ord.subarray(a, b).sort((x, y) => d[x] - d[y]);
    // pool-adjacent-violators: non-decreasing fit to d in the order of the dissimilarities (block means v, sizes w)
    let m = 0;
    for (let q = 0; q < N; q++) {
      v[m] = d[ord[q]]; w[m++] = 1;
      while (m > 1 && v[m - 2] > v[m - 1]) {
        const ww = w[m - 2] + w[m - 1];
        v[m - 2] = (v[m - 2] * w[m - 2] + v[m - 1] * w[m - 1]) / ww; w[m - 2] = ww;
        m--;
      }
    }
    for (let c = 0, q = 0; c < m; c++) for (let t = 0; t < w[c]; t++) dhat[ord[q++]] = v[c];
    // stress-1 is measured against the monotone fit itself; only then are the disparities normalised so that Σ dhat² = n(n−1)/2
    let num = 0, den = 0, ss = 0;
    for (let p = 0; p < N; p++) { const z = d[p] - dhat[p]; num += z * z; den += d[p] * d[p]; ss += dhat[p] * dhat[p]; }
    const scale = Math.sqrt(N / (ss || 1));
    for (let p = 0; p < N; p++) dhat[p] *= scale;
    const s = Math.sqrt(num / (den || 1));
    if (Math.abs(stress - s) < 1e-7) { stress = s; break; }
    stress = s;
    // Guttman transform
    Bx.fill(0);
    for (let p = 0; p < N; p++) {
      const b = d[p] > 1e-12 ? dhat[p] / d[p] : 0, i = I[p] * k, j = J[p] * k;
      for (let q = 0; q < k; q++) { const diff = b * (X[i + q] - X[j + q]); Bx[i + q] += diff; Bx[j + q] -= diff; }
    }
    for (let q = 0; q < X.length; q++) X[q] = Bx[q] / n;
  }
  return { X: X0.map((_, i) => Array.from(X.subarray(i * k, i * k + k))), stress };
}

export function nmds(D: number[][], k = 2, opts: { tries?: number; iters?: number; seed?: number } = {}) {
  const n = D.length, tries = opts.tries ?? 10, iters = opts.iters ?? 200;
  const pairs: [number, number][] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pairs.push([i, j]);
  pairs.sort((a, b) => D[a[0]][a[1]] - D[b[0]][b[1]]);
  const ties: [number, number][] = [];
  for (let a = 0, b = 1; a < pairs.length; a = b++) {
    const v = D[pairs[a][0]][pairs[a][1]];
    while (b < pairs.length && Math.abs(D[pairs[b][0]][pairs[b][1]] - v) <= 1e-12 * Math.max(1, Math.abs(v))) b++;
    if (b - a > 1) ties.push([a, b]);
  }
  const sorted: Pairs = { I: Int32Array.from(pairs, (x) => x[0]), J: Int32Array.from(pairs, (x) => x[1]), ties };
  const rng = mulberry32(opts.seed ?? 7);
  let best = run(pcoa(D, k).coords, sorted, iters);
  reportProgress(1 / (tries + 1));
  for (let t = 0; t < tries; t++) {
    const r = run(Array.from({ length: n }, () => Array.from({ length: k }, () => rng() - 0.5)), sorted, iters);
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
