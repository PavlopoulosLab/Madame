// Community dynamics from repeated samples.
//   Trajectory clusters: each subject is described by its Bray–Curtis distance from its own baseline at every time
//   point (linear interpolation between observed times); subjects are grouped by k-means (k = 2–5, chosen by the
//   silhouette).
//   Stability after a disturbance (Shade et al. 2012; Lozupone et al. 2012): with a disturbance window [start, end],
//   displacement = largest distance from baseline inside the window, final distance = distance at the last time
//   after the window, recovery = 1 − final / displacement (1 = back to baseline, 0 = no recovery).
//   Interactions: a generalised Lotka–Volterra model fitted by ridge regression on consecutive samples,
//     (ln x_i(t+Δ) − ln x_i(t)) / Δ = r_i + Σ_j a_ij x_j(t)
//   (as in Stein et al. 2013 and MDSINE). With relative abundances the coefficients describe proportions, not cells;
//   they are hypotheses about who affects whom, not measurements.
import { mulberry32 } from '../stats/stats';

export function interpolate(times: number[], vals: number[], grid: number[]): number[] {
  return grid.map((g) => {
    if (!times.length) return NaN;
    if (g <= times[0]) return vals[0];
    if (g >= times[times.length - 1]) return vals[vals.length - 1];
    const k = times.findIndex((t) => t >= g);
    const t0 = times[k - 1], t1 = times[k];
    return vals[k - 1] + ((vals[k] - vals[k - 1]) * (g - t0)) / (t1 - t0 || 1);
  });
}

export function kmeans(X: number[][], k: number, seed = 1, iters = 100): { labels: number[]; centers: number[][] } {
  const rng = mulberry32(seed);
  const n = X.length, d = X[0]?.length ?? 0;
  const dist2 = (a: number[], b: number[]) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);
  // k-means++ start
  const centers: number[][] = [X[Math.floor(rng() * n)]];
  while (centers.length < k) {
    const w = X.map((x) => Math.min(...centers.map((c) => dist2(x, c))));
    const tot = w.reduce((a, b) => a + b, 0) || 1;
    let r = rng() * tot, i = 0;
    while (i < n - 1 && (r -= w[i]) > 0) i++;
    centers.push([...X[i]]);
  }
  let labels = new Array(n).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = X.map((x) => { let b = 0, bd = Infinity; centers.forEach((c, j) => { const dd = dist2(x, c); if (dd < bd) { bd = dd; b = j; } }); return b; });
    const same = next.every((l, i) => l === labels[i]);
    labels = next;
    for (let j = 0; j < k; j++) { const m = X.filter((_, i) => labels[i] === j); if (m.length) centers[j] = Array.from({ length: d }, (_, q) => m.reduce((s, x) => s + x[q], 0) / m.length); }
    if (same && it > 0) break;
  }
  return { labels, centers };
}

export function silhouette(X: number[][], labels: number[]): number {
  const n = X.length;
  const dist = (a: number[], b: number[]) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0));
  const ks = [...new Set(labels)];
  if (ks.length < 2) return -1;
  let tot = 0;
  for (let i = 0; i < n; i++) {
    const mean = (k: number) => { const o = X.filter((_, j) => j !== i && labels[j] === k); return o.length ? o.reduce((s, x) => s + dist(X[i], x), 0) / o.length : 0; };
    // Rousseeuw: a subject alone in its cluster scores 0, otherwise isolated outliers would each score 1.
    if (!labels.some((k, j) => j !== i && k === labels[i])) continue;
    const a = mean(labels[i]);
    const b = Math.min(...ks.filter((k) => k !== labels[i]).map(mean));
    tot += b === 0 && a === 0 ? 0 : (b - a) / Math.max(a, b);
  }
  return tot / n;
}

/** Cluster subjects by their distance-from-baseline curves. */
export function trajectoryClusters(curves: { times: number[]; d: number[] }[], grid: number[], maxK = 5) {
  const X = curves.map((c) => interpolate(c.times, c.d, grid));
  let best = { k: 1, labels: X.map(() => 0), centers: [grid.map((_, q) => X.reduce((s, x) => s + x[q], 0) / Math.max(1, X.length))], sil: NaN };
  for (let k = 2; k <= Math.min(maxK, X.length - 1); k++) {
    const r = kmeans(X, k, 7 + k);
    if (new Set(r.labels).size < k) continue; // fewer different curves than clusters
    const s = silhouette(X, r.labels);
    if (!(best.sil >= s)) best = { k, labels: r.labels, centers: r.centers, sil: s };
  }
  // order clusters by their final distance (lowest first) so cluster 1 is the most stable
  const order = best.centers.map((c, j) => ({ j, last: c[c.length - 1] })).sort((a, b) => a.last - b.last).map((x) => x.j);
  return { k: best.k, silhouette: best.sil, labels: best.labels.map((l) => order.indexOf(l)), centers: order.map((j) => best.centers[j]), X };
}

export function stability(times: number[], d: number[], start: number, end: number) {
  const inside = d.filter((_, k) => times[k] >= start && times[k] <= end);
  const after = times.map((t, k) => ({ t, v: d[k] })).filter((x) => x.t > end);
  const displacement = inside.length ? Math.max(...inside) : NaN;
  const final = after.length ? after[after.length - 1].v : NaN;
  return { displacement, final, recovery: displacement > 0 && Number.isFinite(final) ? 1 - final / displacement : NaN };
}

/** Generalised Lotka–Volterra by ridge regression on consecutive samples of each subject. */
export function fitGLV(series: { times: number[]; x: number[][] }[], lambda: number) {
  // x: taxa × time points (relative abundances, already floored to avoid log 0)
  const p = series[0]?.x.length ?? 0;
  const rows: number[][] = [], ys: number[][] = [];
  for (const s of series) for (let k = 0; k + 1 < s.times.length; k++) {
    const dt = s.times[k + 1] - s.times[k];
    if (!(dt > 0)) continue;
    rows.push([1, ...s.x.map((r) => r[k])]);
    ys.push(s.x.map((r) => (Math.log(r[k + 1]) - Math.log(r[k])) / dt));
  }
  const m = rows.length, q = p + 1;
  if (m < q) return null;
  // standardise predictors (not the intercept) so one ridge penalty fits all
  const mu = Array.from({ length: q }, (_, c) => (c === 0 ? 0 : rows.reduce((s, r) => s + r[c], 0) / m));
  const sd = Array.from({ length: q }, (_, c) => (c === 0 ? 1 : Math.sqrt(rows.reduce((s, r) => s + (r[c] - mu[c]) ** 2, 0) / m) || 1));
  const Z = rows.map((r) => r.map((v, c) => (c === 0 ? 1 : (v - mu[c]) / sd[c])));
  const XtX = Array.from({ length: q }, (_, a) => Array.from({ length: q }, (_, b) => Z.reduce((s, r) => s + r[a] * r[b], 0) + (a === b && a > 0 ? lambda * m : 0)));
  const inv = invert(XtX);
  if (!inv) return null;
  const A: number[][] = [], r0: number[] = [];
  let ssRes = 0, ssTot = 0;
  for (let i = 0; i < p; i++) {
    const y = ys.map((v) => v[i]);
    const Xty = Array.from({ length: q }, (_, a) => Z.reduce((s, row, k) => s + row[a] * y[k], 0));
    const b = inv.map((row) => row.reduce((s, v, k) => s + v * Xty[k], 0));
    // back to the original scale
    const coef = b.map((v, c) => (c === 0 ? v : v / sd[c]));
    coef[0] = b[0] - b.slice(1).reduce((s, v, c) => s + (v * mu[c + 1]) / sd[c + 1], 0);
    r0.push(coef[0]); A.push(coef.slice(1));
    const my = y.reduce((s, v) => s + v, 0) / m;
    Z.forEach((row, k) => { const fit = row.reduce((s, v, c) => s + v * b[c], 0); ssRes += (y[k] - fit) ** 2; ssTot += (y[k] - my) ** 2; });
  }
  return { growth: r0, A, r2: ssTot > 0 ? 1 - ssRes / ssTot : NaN, transitions: m };
}

export function invert(M: number[][]): number[][] | null {
  const n = M.length, A = M.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-12) return null;
    [A[c], A[piv]] = [A[piv], A[c]];
    const d = A[c][c]; for (let k = 0; k < 2 * n; k++) A[c][k] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c]; if (f) for (let k = 0; k < 2 * n; k++) A[r][k] -= f * A[c][k]; }
  }
  return A.map((r) => r.slice(n));
}
