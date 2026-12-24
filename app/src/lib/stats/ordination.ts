// Constrained and robust ordinations:
//  - db-RDA (Legendre & Anderson 1999; vegan::dbrda): Gower-centred distance matrix projected on the space of the
//    constraints; constrained / unconstrained eigenvalues, site scores, biplot arrows, permutation F test.
//  - Robust Aitchison PCA (Martino et al. 2019; DEICODE / gemelli rpca): robust CLR on non-zero values only, rank-k
//    matrix completion of the missing (zero) entries, then SVD: sample scores, feature loadings, explained variance.
import { reportProgress } from '../progress';
import { symEigen } from './eigen';
import { mulberry32, reaches } from './stats';

/** Symmetric eigen-decomposition (cyclic Jacobi), eigenvalues sorted decreasing. Only for matrices of a few rows; symEigen
 * is far faster on large ones. */
function eigenSym(A: number[][]): { values: number[]; vectors: number[][] } {
  const n = A.length;
  const a = A.map((r) => [...r]);
  const V: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
    if (off < 1e-24 * Math.max(1, a.reduce((s, r, i) => s + r[i] * r[i], 0))) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(a[p][q]) < 1e-300) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y; }
      for (let k = 0; k < n; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y; }
      for (let k = 0; k < n; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - s * y; V[k][q] = s * x + c * y; }
    }
  }
  const order = a.map((r, i) => [r[i], i] as [number, number]).sort((x, y) => y[0] - x[0]).map((x) => x[1]);
  return { values: order.map((i) => a[i][i]), vectors: V.map((r) => order.map((i) => r[i])) };
}

/** Orthonormal basis (Gram–Schmidt with re-orthogonalisation) of the column space of the centred constraints. */
function basis(X: number[][]): number[][] {
  const n = X.length, p = X[0]?.length ?? 0;
  const cols: number[][] = [];
  for (let c = 0; c < p; c++) {
    let v = X.map((r) => r[c]);
    const m = v.reduce((a, b) => a + b, 0) / n;
    v = v.map((x) => x - m);
    for (let pass = 0; pass < 2; pass++) for (const q of cols) { const d = v.reduce((s, x, i) => s + x * q[i], 0); v = v.map((x, i) => x - d * q[i]); }
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    const orig = Math.sqrt(X.reduce((s, r) => s + (r[c] - m) ** 2, 0));
    if (norm > 1e-7 * Math.max(orig, 1e-300)) cols.push(v.map((x) => x / norm));
  }
  return cols; // q vectors of length n
}

export interface DbRda {
  total: number; constrained: number; unconstrained: number;
  eigCon: number[];
  /** site scores on constrained axes (n × k), linear-combination scores */
  sites: number[][];
  /** biplot arrows: correlation of each constraint column with each constrained axis */
  arrows: number[][];
  rank: number; F: number; p: number; perms: number;
}

/** Gower centring: −½ J D² J. */
function gower(D: number[][]): number[][] {
  const n = D.length;
  const A = D.map((r) => r.map((d) => -0.5 * d * d));
  const rm = A.map((r) => r.reduce((a, b) => a + b, 0) / n);
  const gm = rm.reduce((a, b) => a + b, 0) / n;
  return A.map((r, i) => r.map((x, j) => x - rm[i] - rm[j] + gm));
}

/** Eigenvalues of the residual (unconstrained) axes, decreasing and without the near-zero ones: (I−H) G (I−H) with
 * H = Σ q qᵀ. O(n³) and shown nowhere in the app, so it is separate from dbrda; validation/ordination compares it with vegan. */
export function dbrdaResidualEigen(D: number[][], X: number[][]): number[] {
  const n = D.length, G = gower(D);
  const R = Float64Array.from(G.flat());
  for (const q of basis(X)) {
    // R ← (I − q qᵀ) R (I − q qᵀ)
    const u = new Float64Array(n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) u[i] += R[i * n + j] * q[j];
    const c = q.reduce((s, x, i) => s + x * u[i], 0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) R[i * n + j] += c * q[i] * q[j] - q[i] * u[j] - u[i] * q[j];
  }
  const total = G.reduce((s, r, i) => s + r[i], 0);
  return Array.from(symEigen(R, n).d).filter((v) => Math.abs(v) > 1e-10 * Math.abs(total)).sort((a, b) => b - a);
}

/** vegan::dbrda(D ~ X) with anova(…, permutations): X columns are the (dummy-coded) constraints, without intercept. */
export function dbrda(D: number[][], X: number[][], perms = 999, seed = 1): DbRda {
  const n = D.length;
  const G = gower(D);
  const total = G.reduce((s, r, i) => s + r[i], 0);
  const Q = basis(X);
  const q = Q.length;
  const proj = (M: number[][], B: number[][]) => {
    // H M H with H = Σ q q'
    const MB = M.map((r) => B.map((b) => r.reduce((s, v, k) => s + v * b[k], 0))); // n × q
    const BtMB = B.map((b) => B.map((_, j) => b.reduce((s, v, i) => s + v * MB[i][j], 0))); // q × q
    return { MB, BtMB };
  };
  const trH = (B: number[][]) => { const { BtMB } = proj(G, B); return BtMB.reduce((s, r, i) => s + r[i], 0); };
  const constrained = q ? trH(Q) : 0;
  // a residual that is only rounding error is zero, so perfect separation gives F = Infinity and not a large negative F
  const residual = (con: number) => (Math.abs(total - con) < 1e-12 * Math.abs(total) ? 0 : total - con);
  const unconstrained = residual(constrained);
  // constrained eigen-analysis in the q-dimensional basis: HGH = Q (Q'GQ) Q'
  const { BtMB } = proj(G, Q);
  const e = q ? eigenSym(BtMB) : { values: [], vectors: [] };
  const eigCon = e.values;
  const sites = Array.from({ length: n }, (_, i) => eigCon.map((lam, k) => (lam > 0 ? Q.reduce((s, b, t) => s + b[i] * e.vectors[t][k], 0) * Math.sqrt(lam) : 0)));
  // biplot arrows: correlation between constraint columns and constrained site scores
  const cor = (a: number[], b: number[]) => { const ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n; let sab = 0, saa = 0, sbb = 0; a.forEach((v, i) => { sab += (v - ma) * (b[i] - mb); saa += (v - ma) ** 2; sbb += (b[i] - mb) ** 2; }); return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0; };
  const arrows = (X[0] ?? []).map((_, c) => eigCon.map((__, k) => cor(X.map((r) => r[c]), sites.map((s) => s[k]))));
  const base = { total, constrained, unconstrained, eigCon, sites, arrows, rank: q, perms };
  // nothing to test: constant constraints, no residual degrees of freedom or identical profiles
  if (!q || n - q - 1 <= 0 || !D.some((r) => r.some((d) => d >= 1e-12))) return { ...base, F: NaN, p: NaN };
  // permutation F test (rows of the constraints permuted)
  const F = (constrained / q) / (unconstrained / (n - q - 1));
  const rng = mulberry32(seed);
  let ge = 0;
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let t = 0; t < perms; t++) {
    if ((t & 15) === 0) reportProgress(t / perms);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    const Qp = Q.map((b) => idx.map((i) => b[i]));
    const c = trH(Qp);
    const Fp = (c / q) / (residual(c) / (n - q - 1));
    if (reaches(Fp, F)) ge++;
  }
  return { ...base, F, p: (ge + 1) / (perms + 1) };
}

// ---------- robust Aitchison PCA (gemelli rpca, OptSpace) ----------
export interface Rpca { samples: number[][]; features: number[][]; eig: number[]; explained: number[]; distance: number[][]; iterations: number }

type Mat = number[][];
const T = (A: Mat): Mat => A[0].map((_, j) => A.map((r) => r[j]));
const mm = (A: Mat, B: Mat): Mat => { const Bt = T(B); return A.map((r) => Bt.map((c) => { let s = 0; for (let k = 0; k < r.length; k++) s += r[k] * c[k]; return s; })); };
const fro2 = (A: Mat) => A.reduce((s, r) => s + r.reduce((t, v) => t + v * v, 0), 0);

/** top-k singular triplets of an n × m matrix via the eigen-decomposition of the smaller Gram matrix */
function svdTop(A: Mat, k: number): { U: Mat; s: number[]; V: Mat } {
  const n = A.length, m = A[0].length;
  if (n > m) { const t = svdTop(T(A), k); return { U: t.V, s: t.s, V: t.U }; }
  const { d, V: E } = symEigen(Float64Array.from(mm(A, T(A)).flat()), n);
  const top = Array.from(d.keys()).sort((a, b) => d[b] - d[a]).slice(0, k);
  const s = top.map((c) => Math.sqrt(Math.max(0, d[c])));
  const U = A.map((_, i) => top.map((c) => E[c * n + i]));
  const V = mm(T(A), U).map((r) => r.map((v, c) => (s[c] > 0 ? v / s[c] : 0)));
  return { U, s, V };
}
function lstsq(A: Mat, b: number[]): number[] {
  // normal equations with a tiny ridge (A is k² × k², well conditioned in practice)
  const At = T(A);
  const AtA = mm(At, A).map((r, i) => r.map((v, j) => v + (i === j ? 1e-12 : 0)));
  const Atb = At.map((r) => r.reduce((s, v, i) => s + v * b[i], 0));
  const n = Atb.length, M = AtA.map((r, i) => [...r, Atb[i]]);
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]]; for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let t = c; t <= n; t++) M[r][t] -= f * M[c][t]; } }
  return M.map((r, i) => r[n] / r[i]);
}

/** OptSpace (Keshavan, Montanari & Oh 2010) as implemented in gemelli: trimming-free rank-k SVD start, then Grassmann
 * gradient descent with line search on the observed (non-zero) entries. obs: n × m with NaN = missing. */
export function optspace(obs0: Mat, k: number, maxIterations = 5, tol = 1e-5, stepSize = 10000, resolution = 20): { U: Mat; S: Mat; V: Mat; iterations: number } {
  const n = obs0.length, m = obs0[0].length;
  const obsRaw = obs0.map((r) => r.map((v) => (Number.isFinite(v) ? v : 0)));
  const mask: number[][] = obsRaw.map((r) => r.map((v) => (Math.abs(v) > 0 ? 1 : 0)));
  const nnz = mask.reduce((s, r) => s + r.reduce((a, b) => a + b, 0), 0);
  const eps = nnz / Math.sqrt(m * n);
  const rescal = Math.sqrt((nnz * k) / fro2(obsRaw));
  const obs = obsRaw.map((r) => r.map((v) => v * rescal));
  const sv = svdTop(obs, k);
  const rho = eps * n;
  let U = sv.U.map((r) => r.map((v) => v * Math.sqrt(n)));
  let V = sv.V.map((r) => r.map((v) => v * Math.sqrt(m)));
  const singular = (U: Mat, V: Mat): Mat => {
    const C = mm(mm(T(U), obs), V).flat(); // row-major k×k, matches np.ravel
    const A: Mat = Array.from({ length: k * k }, () => new Array(k * k).fill(0));
    for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) {
      const ind = j * k + i;
      // tmp = (V[:,j] U[:,i]^T)^T ∘ mask = (U[:,i] V[:,j]^T) ∘ mask ; temp = U^T tmp V
      const tmp = Array.from({ length: n }, (_, a) => Array.from({ length: m }, (_, b) => U[a][i] * V[b][j] * mask[a][b]));
      const temp = mm(mm(T(U), tmp), V).flat();
      temp.forEach((v, r) => (A[r][ind] = v));
    }
    const Sv = lstsq(A, C);
    // S = reshape(k,k).T
    return Array.from({ length: k }, (_, r) => Array.from({ length: k }, (_, c) => Sv[c * k + r]));
  };
  const manifoldOne = (X: Mat) => X.reduce((s, r) => { const st = r.reduce((a, v) => a + v * v, 0) / (2 * stepSize * k); if (st < 1) return s; const v = Math.exp((st - 1) ** 2) - 1; return s + (Number.isFinite(v) ? v : 0); }, 0);
  const manifoldTwo = (X: Mat) => X.map((r) => { let st = r.reduce((a, v) => a + v * v, 0) / (2 * stepSize * k); st = 2 * Math.exp((st - 1) ** 2) * (st - 1); if (st < 0) st = 0; return r.map((v) => (v * st) / (stepSize * k)); });
  const cost = (U: Mat, V: Mat, S: Mat) => { const R = mm(mm(U, S), T(V)); let d = 0; for (let a = 0; a < n; a++) for (let b = 0; b < m; b++) if (mask[a][b]) d += (R[a][b] - obs[a][b]) ** 2; return d / 2 + rho * manifoldOne(V) + rho * manifoldOne(U); };
  let S = singular(U, V);
  let it = 1;
  for (; it < maxIterations + 1; it++) {
    reportProgress(it / (maxIterations + 1));
    const US = mm(U, S), VS = mm(V, T(S));
    const imputed = mm(US, T(V));
    const E = imputed.map((r, a) => r.map((v, b) => (v - obs[a][b]) * mask[a][b])); // (imputed − obs) ∘ mask
    const Qu = mm(mm(T(U), E.map((r) => r.map((v) => -v))), VS).map((r) => r.map((v) => v / n));
    const Qv = mm(mm(T(V), T(E).map((r) => r.map((v) => -v))), US).map((r) => r.map((v) => v / m));
    const g2U = manifoldTwo(U), g2V = manifoldTwo(V);
    const UQu = mm(U, Qu), VQv = mm(V, Qv);
    const Uup = mm(E, VS).map((r, a) => r.map((v, c) => v + UQu[a][c] + rho * g2U[a][c]));
    const Vup = mm(T(E), US).map((r, b) => r.map((v, c) => v + VQv[b][c] + rho * g2V[b][c]));
    // line search (Armijo), starting at −0.1
    const normUp = fro2(Uup) + fro2(Vup);
    const c0 = cost(U, V, S);
    let line = -0.1;
    for (let t = 0; t < resolution; t++) {
      const c1 = cost(U.map((r, a) => r.map((v, c) => v + line * Uup[a][c])), V.map((r, b) => r.map((v, c) => v + line * Vup[b][c])), S);
      if (c1 - c0 <= 0.5 * line * normUp) break;
      line /= 2;
    }
    // sign = −1: U ← U − sign·line·U_update = U + line·U_update
    U = U.map((r, a) => r.map((v, c) => v + line * Uup[a][c]));
    V = V.map((r, b) => r.map((v, c) => v + line * Vup[b][c]));
    S = singular(U, V);
    const R = mm(mm(U, S), T(V));
    let d = 0; for (let a = 0; a < n; a++) for (let b = 0; b < m; b++) if (mask[a][b]) d += (obs[a][b] - R[a][b]) ** 2;
    if (Math.sqrt(d) / Math.sqrt(nnz) < tol) { it++; break; }
  }
  S = S.map((r) => r.map((v) => v / rescal));
  // svd_sort by the diagonal of S
  const order = S.map((r, i) => [r[i], i] as [number, number]).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
  return { U: U.map((r) => order.map((i) => r[i])), S: order.map((i) => order.map((j) => S[i][j])), V: V.map((r) => order.map((i) => r[i])), iterations: it - 1 };
}

/**
 * gemelli rpca (Martino et al. 2019): robust CLR (log of non-zero values centred by their mean; zeros missing),
 * OptSpace rank-k completion, re-centring of the completed matrix and its SVD. counts: features × samples.
 * Distances are Euclidean between OptSpace sample loadings, as in gemelli.
 */
export function rpca(counts: number[][], k = 3, o: { iterations?: number } = {}): Rpca {
  const nS = counts[0]?.length ?? 0, nF = counts.length;
  const Y: Mat = Array.from({ length: nS }, () => new Array(nF).fill(NaN));
  for (let j = 0; j < nS; j++) {
    const tot = counts.reduce((s, r) => s + r[j], 0);
    const logs: number[] = [];
    for (let i = 0; i < nF; i++) if (counts[i][j] > 0) logs.push(Math.log(counts[i][j] / tot));
    const mu = logs.reduce((a, b) => a + b, 0) / Math.max(1, logs.length);
    for (let i = 0; i < nF; i++) if (counts[i][j] > 0) Y[j][i] = Math.log(counts[i][j] / tot) - mu;
  }
  const opt = optspace(Y, k, o.iterations ?? 5);
  // SVD of the completed matrix U S Vᵀ centred over samples and features. It has rank ≤ k, so it is solved in the bases
  // P and Q of the centred columns of U and V: X = P (Pᵀ U S Vᵀ Q) Qᵀ, a k × k problem.
  const P = basis(opt.U), Q = basis(opt.V);
  const small = P.length && Q.length ? svdTop(mm(mm(mm(P, opt.U), opt.S), T(mm(Q, opt.V))), k) : null;
  const axes = Array.from({ length: Math.min(k, nS, nF) }, (_, c) => c);
  const s = axes.map((c) => small?.s[c] ?? 0);
  const totalVar = s.reduce((a, b) => a + b * b, 0);
  const expand = (B: Mat, W: Mat | undefined, n: number): Mat => Array.from({ length: n }, (_, i) => axes.map((c) => B.reduce((t, b, r) => t + b[i] * (W?.[r][c] ?? 0), 0)));
  const distance = opt.U.map((a) => opt.U.map((b) => Math.sqrt(a.reduce((t, v, c) => t + (v - b[c]) ** 2, 0))));
  return { samples: expand(P, small?.U, nS), features: expand(Q, small?.V, nF), eig: s, explained: s.map((v) => (totalVar ? (v * v) / totalVar : 0)), distance, iterations: opt.iterations };
}
