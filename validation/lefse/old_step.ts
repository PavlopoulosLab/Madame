// The LDA step MADAME used before this validation (ridge-stabilised inverse of the unscaled within-class scatter; commit e184997),
// kept here so that the comparison on identical draws can be repeated.
import { invert } from '../../app/src/lib/methods/dynamics';

export function ridgeEffect(X: ArrayLike<number>[], A: number[], B: number[]): number[] {
  const p = X.length, mean = (r: ArrayLike<number>, ix: number[]) => ix.reduce((s, j) => s + r[j], 0) / ix.length;
  const mA = X.map((r) => mean(r, A)), mB = X.map((r) => mean(r, B)), S = Array.from({ length: p }, () => new Array(p).fill(0));
  for (const [ix, m] of [[A, mA], [B, mB]] as const) for (const j of ix) for (let u = 0; u < p; u++) for (let v = 0; v < p; v++) S[u][v] += (X[u][j] - m[u]) * (X[v][j] - m[v]);
  const tr = S.reduce((s, r, u) => s + r[u], 0) / p;
  for (let u = 0; u < p; u++) S[u][u] += 1e-6 * tr + 1e-9;
  const d = mA.map((v, u) => v - mB[u]), w = invert(S)!.map((r) => r.reduce((s, x, k) => s + x * d[k], 0));
  const norm = Math.hypot(...w), eff = Math.abs(w.reduce((s, x, k) => s + x * d[k], 0)) / norm;
  return d.map((x, u) => (Math.abs(x) + Math.abs((w[u] / norm) * eff)) / 2);
}
