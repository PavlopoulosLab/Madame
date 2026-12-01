// PERMDISP: test of homogeneity of multivariate dispersions (Anderson 2006, Biometrics 62:245–253), as
// vegan::betadisper(d, group, type = "centroid") followed by anova() (parametric F) and permutest(…, permutations)
// (permutation of the residuals of the one-way ANOVA; pairwise t-tests permute the raw distances, as vegan does).
// The distance matrix is embedded by PCoA keeping BOTH positive and negative eigenvalue axes (|λ| > √ε·max(1, λ₁));
// each sample's distance to its group centroid is sqrt(Σ₊(x−c)² − Σ₋(x−c)²), set to 0 where that is negative.
import { reportProgress } from '../progress';
import { fUpper, mulberry32, tTwoSided } from './stats';

/**
 * Symmetric eigen-decomposition by Householder tridiagonalisation + implicit QL (JAMA tred2/tql2), O(n³) once.
 * Returns eigenvalues (decreasing) and the matching unit eigenvectors as rows: vectors[k] is the k-th eigenvector.
 */
export function eigenSymQL(A: number[][], onProgress?: (f: number) => void): { values: number[]; vectors: Float64Array[] } {
  const n = A.length;
  const V = A.map((r) => Float64Array.from(r));
  const d = new Float64Array(n), e = new Float64Array(n);
  if (n === 0) return { values: [], vectors: [] };
  // tred2
  for (let j = 0; j < n; j++) d[j] = V[n - 1][j];
  for (let i = n - 1; i > 0; i--) {
    let scale = 0, h = 0;
    for (let k = 0; k < i; k++) scale += Math.abs(d[k]);
    if (scale === 0) {
      e[i] = d[i - 1];
      for (let j = 0; j < i; j++) { d[j] = V[i - 1][j]; V[i][j] = 0; V[j][i] = 0; }
    } else {
      for (let k = 0; k < i; k++) { d[k] /= scale; h += d[k] * d[k]; }
      let f = d[i - 1], g = Math.sqrt(h);
      if (f > 0) g = -g;
      e[i] = scale * g; h -= f * g; d[i - 1] = f - g;
      for (let j = 0; j < i; j++) e[j] = 0;
      for (let j = 0; j < i; j++) {
        f = d[j]; V[j][i] = f; g = e[j] + V[j][j] * f;
        for (let k = j + 1; k <= i - 1; k++) { g += V[k][j] * d[k]; e[k] += V[k][j] * f; }
        e[j] = g;
      }
      f = 0;
      for (let j = 0; j < i; j++) { e[j] /= h; f += e[j] * d[j]; }
      const hh = f / (h + h);
      for (let j = 0; j < i; j++) e[j] -= hh * d[j];
      for (let j = 0; j < i; j++) {
        f = d[j]; g = e[j];
        for (let k = j; k <= i - 1; k++) V[k][j] -= f * e[k] + g * d[k];
        d[j] = V[i - 1][j]; V[i][j] = 0;
      }
    }
    d[i] = h;
  }
  for (let i = 0; i < n - 1; i++) {
    V[n - 1][i] = V[i][i]; V[i][i] = 1;
    const h = d[i + 1];
    if (h !== 0) {
      for (let k = 0; k <= i; k++) d[k] = V[k][i + 1] / h;
      for (let j = 0; j <= i; j++) {
        let g = 0;
        for (let k = 0; k <= i; k++) g += V[k][i + 1] * V[k][j];
        for (let k = 0; k <= i; k++) V[k][j] -= g * d[k];
      }
    }
    for (let k = 0; k <= i; k++) V[k][i + 1] = 0;
  }
  for (let j = 0; j < n; j++) { d[j] = V[n - 1][j]; V[n - 1][j] = 0; }
  V[n - 1][n - 1] = 1; e[0] = 0;
  onProgress?.(0.3);
  // tql2
  for (let i = 1; i < n; i++) e[i - 1] = e[i];
  e[n - 1] = 0;
  let f = 0, tst1 = 0;
  const eps = 2 ** -52;
  for (let l = 0; l < n; l++) {
    if ((l & 7) === 0) onProgress?.(0.3 + (0.7 * l) / n);
    tst1 = Math.max(tst1, Math.abs(d[l]) + Math.abs(e[l]));
    let m = l;
    while (m < n) { if (Math.abs(e[m]) <= eps * tst1) break; m++; }
    if (m > l) {
      let iter = 0;
      do {
        if (++iter > 300) throw new Error('eigen-decomposition did not converge');
        let g = d[l], p = (d[l + 1] - g) / (2 * e[l]), r = Math.hypot(p, 1);
        if (p < 0) r = -r;
        d[l] = e[l] / (p + r); d[l + 1] = e[l] * (p + r);
        const dl1 = d[l + 1];
        let h = g - d[l];
        for (let i = l + 2; i < n; i++) d[i] -= h;
        f += h;
        p = d[m];
        let c = 1, c2 = c, c3 = c, s = 0, s2 = 0;
        const el1 = e[l + 1];
        for (let i = m - 1; i >= l; i--) {
          c3 = c2; c2 = c; s2 = s;
          g = c * e[i]; h = c * p; r = Math.hypot(p, e[i]);
          e[i + 1] = s * r; s = e[i] / r; c = p / r;
          p = c * d[i] - s * g; d[i + 1] = h + s * (c * g + s * d[i]);
          for (let k = 0; k < n; k++) { const vk = V[k]; h = vk[i + 1]; vk[i + 1] = s * vk[i] + c * h; vk[i] = c * vk[i] - s * h; }
        }
        p = (-s * s2 * c3 * el1 * e[l]) / dl1; e[l] = s * p; d[l] = c * p;
      } while (Math.abs(e[l]) > eps * tst1);
    }
    d[l] += f; e[l] = 0;
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => d[b] - d[a]);
  return { values: order.map((i) => d[i]), vectors: order.map((c) => Float64Array.from(V, (row) => row[c])) };
}

export interface BetadisperFit {
  /** distance of each sample to its group centroid (input order) */
  distances: number[];
  /** group index of each sample (into `groups`) */
  g: number[];
  groups: string[];
  /** PCoA eigenvalues kept (positive and negative) */
  eig: number[];
  /** samples whose squared distance was negative and set to 0 (vegan warns about these) */
  zeroed: number;
}

/**
 * vegan::betadisper(d, group, type = "centroid"). method 'eigen' reproduces vegan's PCoA (positive + negative axes,
 * tolerance √ε); 'direct' uses the exact O(n²) identity ‖xᵢ − c_g‖² = mean_k∈g dᵢₖ² − ½ mean_k,l∈g dₖₗ², which equals
 * the eigen route up to the near-zero eigenvalues vegan drops (used automatically for n > 600, where the O(n³) decomposition gets slow).
 */
export function betadisper(D: number[][], labels: string[], o: { method?: 'eigen' | 'direct' | 'auto'; groups?: string[]; onProgress?: (f: number) => void } = {}): BetadisperFit {
  const n = D.length;
  const groups = o.groups ?? [...new Set(labels)].sort();
  const gi = new Map(groups.map((l, k) => [l, k]));
  const g = labels.map((l) => gi.get(l) ?? -1);
  if (g.some((x) => x < 0)) throw new Error('a sample has a group that is not in the list of groups');
  const ng = groups.map((_, k) => g.filter((x) => x === k).length);
  const method = o.method === 'eigen' || o.method === 'direct' ? o.method : n > 600 ? 'direct' : 'eigen';
  const d2pos = new Float64Array(n), d2neg = new Float64Array(n);
  let eig: number[] = [];
  if (method === 'eigen') {
    // Gower centring of −½d²: B = −½ (I − 11ᵀ/n) D² (I − 11ᵀ/n)
    const A = D.map((r) => r.map((v) => v * v));
    const cm = new Float64Array(n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) cm[j] += A[i][j] / n;
    for (const r of A) for (let j = 0; j < n; j++) r[j] -= cm[j];
    for (const r of A) { let m = 0; for (let j = 0; j < n; j++) m += r[j]; m /= n; for (let j = 0; j < n; j++) r[j] = -0.5 * (r[j] - m); }
    const E = eigenSymQL(A, o.onProgress);
    const TOL = Math.sqrt(2 ** -52);
    const keep = E.values.map((v, k) => [v, k] as const).filter(([v]) => Math.abs(v) > Math.max(TOL, TOL * E.values[0]));
    eig = keep.map(([v]) => v);
    const cent = new Float64Array(groups.length);
    for (const [v, k] of keep) {
      const sc = Math.sqrt(Math.abs(v)), u = E.vectors[k];
      cent.fill(0);
      for (let i = 0; i < n; i++) cent[g[i]] += u[i] * sc;
      for (let c = 0; c < groups.length; c++) cent[c] /= ng[c] || 1;
      const acc = v > 0 ? d2pos : d2neg;
      for (let i = 0; i < n; i++) { const x = u[i] * sc - cent[g[i]]; acc[i] += x * x; }
    }
  } else {
    const within = new Float64Array(groups.length);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (g[i] === g[j]) within[g[i]] += D[i][j] * D[i][j];
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = 0; j < n; j++) if (g[j] === g[i]) s += D[i][j] * D[i][j];
      const k = ng[g[i]];
      d2pos[i] = s / k - within[g[i]] / (2 * k * k);
    }
  }
  let zeroed = 0;
  const distances = Array.from({ length: n }, (_, i) => { const z = d2pos[i] - d2neg[i]; if (z < 0) { zeroed++; return 0; } return Math.sqrt(z); });
  return { distances, g, groups, eig, zeroed };
}

export interface PermdispResult extends BetadisperFit {
  n: number[];
  /** mean (and median) distance to centroid per group */
  groupMean: number[];
  groupMedian: number[];
  F: number; df1: number; df2: number;
  /** parametric p (anova of lm(distances ~ group)) and permutation p (permutest.betadisper) */
  pParam: number; pPerm: number; perms: number;
  /** pairwise pooled-variance t-tests (permutest(…, pairwise = TRUE)) */
  pairwise: { a: string; b: string; t: number; df: number; pParam: number; pPerm: number }[];
  /** share of the PCoA inertia (Σ|λ|) on negative axes (0 when Euclidean or when computed directly) */
  negInertia: number;
}

function oneWayF(z: ArrayLike<number>, g: number[], k: number): number {
  const n = z.length, s = new Float64Array(k), c = new Float64Array(k);
  let tot = 0;
  for (let i = 0; i < n; i++) { s[g[i]] += z[i]; c[g[i]]++; tot += z[i]; }
  const m = tot / n;
  let mss = 0, rss = 0;
  for (let j = 0; j < k; j++) if (c[j]) mss += c[j] * (s[j] / c[j] - m) ** 2;
  for (let i = 0; i < n; i++) rss += (z[i] - s[g[i]] / c[g[i]]) ** 2;
  return mss / (k - 1) / (rss / (n - k));
}

function pooledT(z: ArrayLike<number>, g: number[], a: number, b: number): { t: number; df: number } {
  let sa = 0, sb = 0, na = 0, nb = 0;
  for (let i = 0; i < z.length; i++) if (g[i] === a) { sa += z[i]; na++; } else if (g[i] === b) { sb += z[i]; nb++; }
  const ma = sa / na, mb = sb / nb;
  let va = 0, vb = 0;
  for (let i = 0; i < z.length; i++) if (g[i] === a) va += (z[i] - ma) ** 2; else if (g[i] === b) vb += (z[i] - mb) ** 2;
  const pooled = Math.sqrt((va + vb) / (na + nb - 2));
  return { t: (ma - mb) / (pooled * Math.sqrt(1 / na + 1 / nb)), df: na + nb - 2 };
}

/** PERMDISP: betadisper (centroid) + anova F + permutest with `perms` permutations of the ANOVA residuals. */
export function permdisp(D: number[][], labels: string[], perms = 999, seed = 1, o: { method?: 'eigen' | 'direct' | 'auto'; groups?: string[] } = {}): PermdispResult {
  const fit = betadisper(D, labels, { ...o, onProgress: (f) => reportProgress(0.85 * f) });
  const { distances: z, g, groups } = fit;
  const k = groups.length, N = z.length;
  const n = groups.map((_, j) => g.filter((x) => x === j).length);
  const byG = groups.map((_, j) => z.filter((_, i) => g[i] === j).sort((x, y) => x - y));
  const groupMean = byG.map((v) => v.reduce((s, x) => s + x, 0) / (v.length || 1));
  const groupMedian = byG.map((v) => (v.length ? (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2 : NaN));
  const df1 = k - 1, df2 = N - k;
  const F = k > 1 && df2 > 0 ? oneWayF(z, g, k) : NaN;
  const pParam = isFinite(F) ? fUpper(F, df1, df2) : isNaN(F) ? NaN : 0;
  // permutation of residuals from the group means (vegan: qr.resid of lm(distances ~ group))
  const resid = z.map((v, i) => v - groupMean[g[i]]);
  const pairs: [number, number][] = [];
  for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++) if (n[a] > 0 && n[b] > 0 && n[a] + n[b] > 2) pairs.push([a, b]);
  const T0 = pairs.map(([a, b]) => pooledT(z, g, a, b));
  const geT = new Array(pairs.length).fill(0);
  let ge = 0;
  const EPS = Math.sqrt(2 ** -52);
  const rng = mulberry32(seed);
  const idx = Array.from({ length: N }, (_, i) => i);
  const pr = new Float64Array(N), pz = new Float64Array(N);
  if (isFinite(F)) for (let p = 0; p < perms; p++) {
    if ((p & 31) === 0) reportProgress(0.85 + (0.15 * p) / perms);
    for (let i = N - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = idx[i]; idx[i] = idx[j]; idx[j] = t; }
    for (let i = 0; i < N; i++) { pr[i] = resid[idx[i]]; pz[i] = z[idx[i]]; }
    if (oneWayF(pr, g, k) >= F - EPS) ge++;
    pairs.forEach(([a, b], q) => { if (Math.abs(pooledT(pz, g, a, b).t) >= Math.abs(T0[q].t)) geT[q]++; });
  }
  const absEig = fit.eig.reduce((s, v) => s + Math.abs(v), 0);
  return {
    ...fit, n, groupMean, groupMedian, F, df1, df2, pParam, pPerm: isFinite(F) ? (ge + 1) / (perms + 1) : NaN, perms,
    pairwise: pairs.map(([a, b], q) => ({ a: groups[a], b: groups[b], t: T0[q].t, df: T0[q].df, pParam: tTwoSided(T0[q].t, T0[q].df), pPerm: (geT[q] + 1) / (perms + 1) })),
    negInertia: absEig ? fit.eig.filter((v) => v < 0).reduce((s, v) => s - v, 0) / absEig : 0,
  };
}
