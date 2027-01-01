// Community typing with Dirichlet-multinomial mixtures, ported from DirichletMultinomial::dmn (Holmes, Harris & Quince
// 2012; C source dirichlet_fit_main.c): GSL MT19937 seeding and soft k-means start (β = 50), EM with BFGS on λ = log α
// under Gamma(η = 0.1, ν = 0.1) priors, then the full Hessian for the Laplace approximation. NLE, LogDet, Laplace,
// BIC and AIC follow the package's definitions, so values are directly comparable with dmn().
import { reportProgress, subProgress } from '../progress';

const ITA = 0.1, NU = 0.1, SOFT_BETA = 50, BIG = 1e9;

// ---------- GSL mt19937 and gsl_rng_uniform_int ----------
function mt19937(seed: number) {
  const mt = new Uint32Array(624);
  let mti = 624;
  let s = seed >>> 0;
  if (s === 0) s = 4357;
  mt[0] = s;
  for (let i = 1; i < 624; i++) { const prev = mt[i - 1] ^ (mt[i - 1] >>> 30); mt[i] = (Math.imul(1812433253, prev) + i) >>> 0; }
  const get = () => {
    if (mti >= 624) {
      for (let kk = 0; kk < 624; kk++) {
        const y = (mt[kk] & 0x80000000) | (mt[(kk + 1) % 624] & 0x7fffffff);
        mt[kk] = mt[(kk + 397) % 624] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
      }
      mti = 0;
    }
    let y = mt[mti++];
    y ^= y >>> 11; y ^= (y << 7) & 0x9d2c5680; y ^= (y << 15) & 0xefc60000; y ^= y >>> 18;
    return y >>> 0;
  };
  const uniformInt = (n: number) => { const scale = Math.floor(0xffffffff / n); let k: number; do { k = Math.floor(get() / scale); } while (k >= n); return k; };
  return { get, uniformInt };
}

/** log Γ(x) for x > 0: recurrence up to 7, then the Stirling series (|error| < 1e-15). */
function lgammaFast(x: number): number {
  let shift = 0;
  while (x < 7) { shift += Math.log(x); x += 1; }
  const x2 = 1 / (x * x);
  return (x - 0.5) * Math.log(x) - x + 0.91893853320467274178 + (1 / x) * (1 / 12 - x2 * (1 / 360 - x2 * (1 / 1260 - x2 / 1680))) - shift;
}
function digamma(x: number): number { let r = 0; while (x < 6) { r -= 1 / x; x += 1; } const f = 1 / (x * x); return r + Math.log(x) - 0.5 / x - f * (1 / 12 - f * (1 / 120 - f * (1 / 252 - f * (1 / 240 - f / 132)))); }
function trigamma(x: number): number { let r = 0; while (x < 6) { r += 1 / (x * x); x += 1; } const f = 1 / (x * x); return r + 1 / x + f / 2 + (f / x) * (1 / 6 - f * (1 / 30 - f * (1 / 42 - f / 30))); }

export interface DmmFit { k: number; pi: number[]; alpha: number[][]; z: number[][]; nle: number; logDet: number; laplace: number; bic: number; aic: number; assignment: number[] }

/** dmn(count, k, seed): X is samples × taxa (integer counts). */
export function dmmFit(X: number[][], K: number, seed = 1): DmmFit {
  const N = X.length, S = X[0].length;
  const rng = mt19937(seed);
  // ---- soft k-means on proportions ----
  const Y = X.map((r) => { const t = r.reduce((a, b) => a + b, 0); return r.map((v) => v / t); });
  let Z: number[][] = Array.from({ length: K }, () => new Array(N).fill(0));
  for (let i = 0; i < N; i++) { const k = rng.uniformInt(K); Z[k][i] = 1; }
  const Mu: number[][] = Array.from({ length: K }, () => new Array(S).fill(0));
  let maxChange = BIG;
  for (let iter = 0; maxChange > 1e-6 && iter < 1000; iter++) {
    maxChange = 0;
    for (let k = 0; k < K; k++) {
      const w = Z[k].reduce((a, b) => a + b, 0);
      let change = 0;
      for (let j = 0; j < S; j++) {
        let m = 0; for (let i = 0; i < N; i++) m += Z[k][i] * Y[i][j];
        m /= w;
        change += (m - Mu[k][j]) ** 2;
        Mu[k][j] = m;
      }
      maxChange = Math.max(maxChange, Math.sqrt(change));
    }
    for (let i = 0; i < N; i++) {
      const dist = Mu.map((mu) => Math.sqrt(mu.reduce((s, v, j) => s + (v - Y[i][j]) ** 2, 0)));
      const e = dist.map((d) => Math.exp(-SOFT_BETA * d));
      const norm = e.reduce((a, b) => a + b, 0);
      for (let k = 0; k < K; k++) Z[k][i] = e[k] / norm;
    }
  }
  let W = Z.map((z) => z.reduce((a, b) => a + b, 0));
  const lambda = Mu.map((mu) => mu.map((x) => (x > 0 ? Math.log(x) : -10)));
  // ---- per-type objective (negative log evidence weighted by z) and gradient ----
  // Speed-up: within one optimisation the weights are fixed, so the sums over samples are grouped by each taxon's
  // distinct count values (Σ_i π_i f(α_j + n_ij) = Σ_v w_jv f(α_j + v)), and Σ_j (α_j + n_ij) = A + N_i.
  const Ntot = X.map((r) => r.reduce((a, b) => a + b, 0));
  const groups = Array.from({ length: S }, (_, j) => { const m = new Map<number, number[]>(); for (let i = 0; i < N; i++) { const v = X[i][j]; (m.get(v) ?? m.set(v, []).get(v)!).push(i); } return [...m.entries()]; });
  let cacheFor: number[] | null = null;
  let wv: { v: number; w: number }[][] = [];
  let w0: number[] = [];
  let weightTot = 0;
  const prepare = (pi: number[]) => {
    if (cacheFor === pi) return;
    cacheFor = pi;
    weightTot = pi.reduce((a, b) => a + b, 0);
    wv = groups.map((g) => g.filter(([v]) => v > 0).map(([v, idx]) => ({ v, w: idx.reduce((t, i) => t + pi[i], 0) })).filter((x) => x.w > 0));
    w0 = groups.map((g) => { const z = g.find(([v]) => v === 0); return z ? z[1].reduce((t, i) => t + pi[i], 0) : 0; });
  };
  const negLogEvidence = (lam: number[], pi: number[]) => {
    prepare(pi);
    let dLogE = 0, dLogEAlpha = 0, sumAlpha = 0, sumLambda = 0;
    for (let j = 0; j < S; j++) {
      const a = Math.exp(lam[j]);
      const lg0 = lgammaFast(a);
      dLogEAlpha += lg0; sumLambda += lam[j]; sumAlpha += a;
      dLogE -= w0[j] * lg0;
      for (const { v, w } of wv[j]) dLogE -= w * lgammaFast(a + v);
    }
    dLogEAlpha -= lgammaFast(sumAlpha);
    for (let i = 0; i < N; i++) if (pi[i]) dLogE += pi[i] * lgammaFast(sumAlpha + Ntot[i]);
    return dLogE + weightTot * dLogEAlpha + NU * sumAlpha - ITA * sumLambda;
  };
  const gradient = (lam: number[], pi: number[]) => {
    prepare(pi);
    const alpha = lam.map(Math.exp);
    const sum = alpha.reduce((a, b) => a + b, 0);
    let sumStore = 0; for (let i = 0; i < N; i++) if (pi[i]) sumStore += pi[i] * digamma(sum + Ntot[i]);
    const dStore = weightTot * digamma(sum);
    return alpha.map((a, j) => {
      const psi0 = digamma(a);
      let d = weightTot * psi0 - w0[j] * psi0;
      for (const { v, w } of wv[j]) d -= w * digamma(a + v);
      return a * (NU + d - dStore + sumStore) - ITA;
    });
  };
  // BFGS with backtracking (gsl vector_bfgs2 stops when |g| < 1e-3)
  // the inverse-Hessian approximation of each type is kept between EM iterations (warm start): the optimum is
  // unchanged, but BFGS no longer re-learns the curvature every time
  const Hk: (number[][] | null)[] = new Array(K).fill(null);
  const optimise = (lam0: number[], pi: number[], k: number) => {
    let x = [...lam0], f = negLogEvidence(x, pi), g = gradient(x, pi);
    let H: number[][] | null = Hk[k];
    for (let it = 0; it < 1000; it++) {
      const gn = Math.sqrt(g.reduce((s, v) => s + v * v, 0));
      if (gn < 1e-3) break;
      const d = H ? H.map((r) => -r.reduce((s, v, j) => s + v * g[j], 0)) : g.map((v) => -v / Math.max(1, gn));
      const slope = d.reduce((s, v, j) => s + v * g[j], 0);
      let step = 1, xn = x, fn = f, ok = false;
      for (let ls = 0; ls < 40; ls++) {
        xn = x.map((v, j) => v + step * d[j]);
        fn = negLogEvidence(xn, pi);
        if (Number.isFinite(fn) && fn <= f + 1e-4 * step * slope) { ok = true; break; }
        step /= 2;
      }
      if (!ok) { if (H) { H = null; continue; } break; }
      const gnew = gradient(xn, pi);
      const s = xn.map((v, j) => v - x[j]), y = gnew.map((v, j) => v - g[j]);
      const sy = s.reduce((a, v, j) => a + v * y[j], 0);
      if (sy > 1e-12) {
        if (!H) { const yy = y.reduce((a, v) => a + v * v, 0); H = Array.from({ length: S }, (_, i) => Array.from({ length: S }, (_, j) => (i === j ? sy / yy : 0))); }
        const Hy = H.map((r) => r.reduce((a, v, j) => a + v * y[j], 0));
        const yHy = y.reduce((a, v, j) => a + v * Hy[j], 0);
        const rho = 1 / sy;
        for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) H[i][j] += rho * ((1 + rho * yHy) * s[i] * s[j] - Hy[i] * s[j] - s[i] * Hy[j]);
      }
      x = xn; f = fn; g = gnew;
    }
    Hk[k] = H;
    return x;
  };
  const negLogLik = () => {
    const pi = W.map((w) => w / N);
    const lg0 = lambda.map((lam) => lam.map((l) => lgammaFast(Math.exp(l))));
    const logB = lambda.map((lam, k) => lg0[k].reduce((a, b) => a + b, 0) - lgammaFast(lam.reduce((a, l) => a + Math.exp(l), 0)));
    let ret = 0;
    for (let i = 0; i < N; i++) {
      let sum = 0, factor = 0;
      for (let j = 0; j < S; j++) { sum += X[i][j]; factor += lgammaFast(X[i][j] + 1); }
      factor -= lgammaFast(sum + 1);
      const store = lambda.map((lam, k) => {
        let sAN = 0, lb = 0;
        for (let j = 0; j < S; j++) { const n = X[i][j]; const aN = Math.exp(lam[j]) + n; sAN += aN; lb += n ? lgammaFast(aN) : lg0[k][j]; }
        return lb - lgammaFast(sAN) - logB[k] - factor;
      });
      const off = Math.max(...store);
      ret += Math.log(store.reduce((s, v, k) => s + pi[k] * Math.exp(v - off), 0)) + off;
    }
    let l7 = 0, l8 = 0;
    for (const lam of lambda) for (const l of lam) { l7 += Math.exp(l); l8 += l; }
    const l5 = -S * K * lgammaFast(ITA), l6 = ITA * K * S * Math.log(NU);
    return -ret - l5 - l6 + NU * l7 - ITA * l8;
  };
  const calcZ = () => {
    const lg0 = lambda.map((lam) => lam.map((l) => lgammaFast(Math.exp(l))));
    for (let i = 0; i < N; i++) {
      const store = lambda.map((lam, k) => {
        let dLogE = 0, dLogEAlpha = 0, sumA = 0, sumAN = 0;
        for (let j = 0; j < S; j++) { const n = X[i][j]; const a = Math.exp(lam[j]); dLogEAlpha += lg0[k][j]; sumA += a; sumAN += a + n; dLogE -= n ? lgammaFast(a + n) : lg0[k][j]; }
        dLogEAlpha -= lgammaFast(sumA); dLogE += lgammaFast(sumAN);
        return dLogE + dLogEAlpha;
      });
      const off = Math.min(...store);
      const z = store.map((v, k) => W[k] * Math.exp(-(v - off)));
      const s = z.reduce((a, b) => a + b, 0);
      for (let k = 0; k < K; k++) Z[k][i] = z[k] / s;
    }
  };
  for (let k = 0; k < K; k++) lambda[k] = optimise(lambda[k], Z[k], k);
  let nll = 0, change = BIG;
  for (let iter = 0; change > 1e-6 && iter < 100; iter++) {
    reportProgress(Math.min(0.95, iter / 30));
    calcZ();
    for (let k = 0; k < K; k++) lambda[k] = optimise(lambda[k], Z[k], k);
    W = Z.map((z) => z.reduce((a, b) => a + b, 0));
    const nw = negLogLik();
    change = Math.abs(nll - nw);
    nll = nw;
  }
  // ---- Hessian and log-determinant (LU) ----
  let logDet = 0;
  for (let k = 0; k < K; k++) {
    const pi = Z[k];
    if (k > 0) logDet += 2 * Math.log(N) - Math.log(W[k]);
    const alpha = lambda[k].map(Math.exp);
    const aSum = alpha.reduce((a, b) => a + b, 0);
    const CJK0 = new Array(S).fill(0), AJK0 = new Array(S).fill(0), CJK = new Array(S).fill(0), AJK = new Array(S).fill(0);
    alpha.forEach((a, j) => {
      const psi = digamma(a), psi1 = trigamma(a);
      for (let i = 0; i < N; i++) {
        const n = X[i][j];
        CJK0[j] += pi[i] && n ? digamma(a + n) : psi;
        AJK0[j] += pi[i] * psi;
        CJK[j] += pi[i] && n ? trigamma(a + n) : psi1;
        AJK[j] += pi[i] * psi1;
      }
    });
    let w = 0, CK = 0, CK0 = 0;
    for (let i = 0; i < N; i++) { w += pi[i]; let cs = 0; for (let j = 0; j < S; j++) cs += alpha[j] + X[i][j]; CK += pi[i] * trigamma(cs); CK0 += pi[i] * digamma(cs); }
    const AK = w * trigamma(aSum), AK0 = w * digamma(aSum);
    const H = Array.from({ length: S }, (_, i) => Array.from({ length: S }, (_, j) => (i === j
      ? -alpha[i] * (AK0 - CK0 + CJK0[i] - AJK0[i]) - alpha[i] * alpha[i] * (AK - CK + CJK[i] - AJK[i]) + alpha[i] * NU
      : -alpha[i] * alpha[j] * (AK - CK))));
    // LU with partial pivoting: Σ log|U_jj|
    for (let c = 0; c < S; c++) {
      let p = c; for (let r = c + 1; r < S; r++) if (Math.abs(H[r][c]) > Math.abs(H[p][c])) p = r;
      [H[c], H[p]] = [H[p], H[c]];
      logDet += Math.log(Math.abs(H[c][c]));
      for (let r = c + 1; r < S; r++) { const f = H[r][c] / H[c][c]; if (f) for (let t = c; t < S; t++) H[r][t] -= f * H[c][t]; }
    }
  }
  const P = K * S + K - 1;
  const z = X.map((_, i) => Z.map((zk) => zk[i]));
  return {
    k: K, pi: W.map((v) => v / N), alpha: lambda.map((l) => l.map(Math.exp)), z, nle: nll, logDet,
    laplace: nll + 0.5 * logDet - 0.5 * P * Math.log(2 * Math.PI), bic: nll + 0.5 * Math.log(N) * P, aic: nll + P,
    assignment: z.map((r) => r.indexOf(Math.max(...r))),
  };
}

/** Fit K = 1 … maxK; the best K minimises the Laplace approximation (Holmes et al.), BIC and AIC given too. With few samples a large K
 * has no fit (NaN, as in DirichletMultinomial); it is never the best one. */
export function dmmSelect(X: number[][], maxK = 5, seed = 1): { fits: DmmFit[]; bestLaplace: number; bestBic: number; bestAic: number } {
  const fits = Array.from({ length: maxK }, (_, k) => subProgress(k / maxK, (k + 1) / maxK, () => dmmFit(X, k + 1, seed)));
  const argmin = (v: number[]) => { const best = v.indexOf(Math.min(...v.filter(Number.isFinite))) + 1; if (!best) throw new Error('No number of types could be fitted. Check that every sample has reads, or use more samples.'); return best; };
  return { fits, bestLaplace: argmin(fits.map((f) => f.laplace)), bestBic: argmin(fits.map((f) => f.bic)), bestAic: argmin(fits.map((f) => f.aic)) };
}
