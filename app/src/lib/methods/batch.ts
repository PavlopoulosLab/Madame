// Batch correction ported from MMUPHin::adjust_batch (Ma et al. 2022; v1.x): ComBat-style location/scale adjustment of
// log2 relative abundances with empirical-Bayes shrinkage, zero-inflation aware (only non-zero values inform and receive
// the adjustment; zeros stay zero), covariates of interest protected. Function names follow the R source.
import { reportProgress } from '../progress';
import { kindOfValues } from '../core/design';
import { isMissing, notRecorded } from '../core/missing';

export interface BatchResult {
  adjusted: number[][];
  /** per feature × batch location estimates before and after shrinkage (NaN = not estimable) */
  gammaHat: number[][]; gammaStar: number[][]; deltaHat: number[][]; deltaStar: number[][];
  nAdjusted: number;
}

function rank(A: number[][]): number {
  const M = A.map((r) => [...r]);
  const n = M.length, p = M[0]?.length ?? 0;
  let r = 0;
  let scale = 1e-300;
  for (const row of M) for (const v of row) scale = Math.max(scale, Math.abs(v)); // spread into Math.max, a large table overflows the call stack
  for (let c = 0; c < p && r < n; c++) {
    let piv = r;
    for (let i = r + 1; i < n; i++) if (Math.abs(M[i][c]) > Math.abs(M[piv][c])) piv = i;
    if (Math.abs(M[piv][c]) < 1e-7 * scale) continue;
    [M[r], M[piv]] = [M[piv], M[r]];
    for (let i = r + 1; i < n; i++) { const f = M[i][c] / M[r][c]; for (let k = c; k < p; k++) M[i][k] -= f * M[r][k]; }
    r++;
  }
  return r;
}
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
// R computes means in extended precision (with a correction pass), so identical values give a variance of exactly 0;
// guard that case explicitly (MMUPHin then replaces a zero SD by 1)
const variance = (v: number[]) => {
  let lo = Infinity, hi = -Infinity;
  for (const x of v) { if (x < lo) lo = x; if (x > hi) hi = x; }
  if (lo === hi) return 0;
  let m = mean(v);
  m += v.reduce((a, b) => a + (b - m), 0) / v.length;
  return v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1);
};

/**
 * adjust_batch(feature_abd, batch, covariates): counts or proportions (features × samples), a batch label per sample,
 * and covariate columns (already encoded as numbers; categorical covariates as treatment dummies).
 */
export function adjustBatch(feature: number[][], batch: string[], covCols: number[][], o: { zeroInflation?: boolean; conv?: number; maxit?: number } = {}): BatchResult {
  const zi = o.zeroInflation ?? true, conv = o.conv ?? 1e-4, maxit = o.maxit ?? 1000;
  const nF = feature.length, nS = batch.length;
  const isCounts = feature.every((r) => r.every((v) => v % 1 === 0)); // percentages are above 1 too, and rounding them empties the rare taxa
  const levels = [...new Set(batch)].sort();
  const nB = levels.length;
  if (nB < 2) throw new Error('Must have at least 2 batches!');
  const batchmod = batch.map((b) => levels.map((l) => (l === b ? 1 : 0)));
  const design = batchmod.map((r, j) => [...r, ...covCols.map((c) => c[j])]);
  if (covCols.length && rank(covCols[0].map((_, j) => covCols.map((c) => c[j]))) < covCols.length) throw new Error('Covariates are confounded!');
  if (rank(design) < design[0].length) throw new Error('Covariates and batch are confounded!');
  // TSS + pseudo count, log2
  const nz = feature.flat().filter((v) => v !== 0);
  if (!nz.length) throw new Error('All feature abundances are zero!');
  let minNz = Infinity;
  for (const v of nz) if (v < minNz) minNz = v;
  const pseudo = minNz / 2;
  const colTot = Array.from({ length: nS }, (_, j) => feature.reduce((s, r) => s + r[j] + pseudo, 0));
  const logData = feature.map((r) => r.map((v, j) => Math.log2((v + pseudo) / colTot[j])));
  // construct_ind
  const indData = feature.map((r) => r.map((v) => (zi ? v !== 0 : true)));
  const indGamma = feature.map((_, i) => {
    if (!zi) return levels.map(() => true);
    const rows = design.filter((_, j) => indData[i][j]);
    const check = levels.map((_, b) => rows.some((r) => r[b] === 1));
    const sub = rows.map((r) => [...r.slice(0, nB).filter((_, b) => check[b]), ...r.slice(nB)]);
    const ok = check.filter(Boolean).length > 1 && sub.length > 0 && rank(sub) === sub[0].length && sub.length > sub[0].length;
    return ok ? check : levels.map(() => false);
  });
  for (let b = 0; b < nB; b++) if (indGamma.filter((g) => g[b]).length < 2) indGamma.forEach((g) => (g[b] = false));
  const indFeature = indGamma.map((g) => g.some(Boolean));
  if (!indFeature.some(Boolean)) throw new Error('All features are single-batch-specific; MMUPHin cannot perform correction!');
  // fit_stand_feature
  const s = logData.map((r) => [...r]);
  const stand: ({ standMean: number[]; varPooled: number } | null)[] = new Array(nF).fill(null);
  for (let i = 0; i < nF; i++) {
    if (!indFeature[i]) continue;
    if (i % 50 === 0) reportProgress(0.6 * (i / nF));
    const js = s[i].map((_, j) => j).filter((j) => indData[i][j]);
    const cols = [...levels.map((_, b) => b).filter((b) => indGamma[i][b]), ...covCols.map((_, k) => nB + k)];
    const X = js.map((j) => cols.map((c) => design[j][c]));
    const y = js.map((j) => s[i][j]);
    const XtX = cols.map((_, a) => cols.map((__, b) => X.reduce((t, r) => t + r[a] * r[b], 0)));
    const Xty = cols.map((_, a) => X.reduce((t, r, k) => t + r[a] * y[k], 0));
    const beta = solve(XtX, Xty);
    const nb = indGamma[i].filter(Boolean).length;
    const grand = mean(X.map((r) => r.slice(0, nb).reduce((t, v, k) => t + v * beta[k], 0)));
    const fit = X.map((r) => r.reduce((t, v, k) => t + v * beta[k], 0));
    let vp = variance(y.map((v, k) => v - fit[k]));
    if (Math.abs(vp) < 1.5e-8) vp = 1;
    const standMean = X.map((r) => grand + r.slice(nb).reduce((t, v, k) => t + v * beta[nb + k], 0));
    js.forEach((j, k) => (s[i][j] = (y[k] - standMean[k]) / Math.sqrt(vp)));
    stand[i] = { standMean, varPooled: vp };
  }
  // fit_EB
  const gammaHat = Array.from({ length: nF }, () => new Array(nB).fill(NaN));
  const deltaHat = Array.from({ length: nF }, () => new Array(nB).fill(NaN));
  for (let i = 0; i < nF; i++) {
    if (!indFeature[i]) continue;
    for (let b = 0; b < nB; b++) {
      if (!indGamma[i][b]) continue;
      const v = s[i].filter((_, j) => indData[i][j] && batchmod[j][b] === 1);
      gammaHat[i][b] = mean(v);
      let d = v.length > 1 ? Math.sqrt(variance(v)) : NaN;
      // MMUPHin replaces a zero SD by 1; values that are identical up to floating-point noise count as zero
      if (!Number.isFinite(d) || d < 1e-8) d = 1;
      deltaHat[i][b] = d;
    }
  }
  const colStats = (M: number[][], b: number) => M.map((r) => r[b]).filter(Number.isFinite);
  const gBar = levels.map((_, b) => mean(colStats(gammaHat, b)));
  const t2 = levels.map((_, b) => variance(colStats(gammaHat, b)));
  const prior = (b: number) => { const d = colStats(deltaHat, b); const m = mean(d); let s2 = variance(d); if (s2 === 0) s2 = 1; return { a: (2 * s2 + m * m) / s2, bb: (m * s2 + m ** 3) / s2 }; };
  // fit_shrink / it_sol
  const gammaStar = Array.from({ length: nF }, () => new Array(nB).fill(NaN));
  const deltaStar = Array.from({ length: nF }, () => new Array(nB).fill(NaN));
  for (let b = 0; b < nB; b++) {
    reportProgress(0.6 + (0.35 * b) / nB);
    const { a, bb } = prior(b);
    const data = s.map((r, i) => r.map((v, j) => (indData[i][j] && batchmod[j][b] === 1 && indGamma[i][b] ? v : NaN)));
    const n = data.map((r) => r.filter(Number.isFinite).length);
    let gOld = gammaHat.map((r) => r[b]), dOld = deltaHat.map((r) => r[b]);
    let gNew = gOld, dNew = dOld;
    let change = 1, count = 0;
    while (change > conv) {
      gNew = gOld.map((_, i) => (t2[b] * n[i] * gammaHat[i][b] + dOld[i] * gBar[b]) / (t2[b] * n[i] + dOld[i]));
      const sum2 = data.map((r, i) => { let t = 0; let any = false; for (const v of r) if (Number.isFinite(v)) { t += (v - gNew[i]) ** 2; any = true; } return any && t !== 0 ? t : NaN; });
      dNew = sum2.map((v, i) => (0.5 * v + bb) / (n[i] / 2 + a - 1));
      change = 0;
      for (let i = 0; i < nF; i++) {
        const c1 = Math.abs(gNew[i] - gOld[i]) / gOld[i], c2 = Math.abs(dNew[i] - dOld[i]) / dOld[i];
        if (Number.isFinite(c1)) change = Math.max(change, c1);
        if (Number.isFinite(c2)) change = Math.max(change, c2);
      }
      gOld = gNew; dOld = dNew;
      if (++count > maxit) throw new Error('Maximum iteration reached!');
    }
    gNew.forEach((v, i) => (gammaStar[i][b] = v));
    dNew.forEach((v, i) => (deltaStar[i][b] = v));
  }
  // adjust_EB: relocate/scale, add back covariates
  const adj = s.map((r) => [...r]);
  for (let b = 0; b < nB; b++) for (let i = 0; i < nF; i++) {
    if (!(Number.isFinite(gammaStar[i][b]) && Number.isFinite(deltaStar[i][b]))) continue;
    for (let j = 0; j < nS; j++) if (indData[i][j] && batchmod[j][b] === 1) adj[i][j] = (adj[i][j] - gammaStar[i][b]) / Math.sqrt(deltaStar[i][b]);
  }
  for (let i = 0; i < nF; i++) {
    const st = stand[i];
    if (!st) continue;
    let k = 0;
    for (let j = 0; j < nS; j++) if (indData[i][j]) { adj[i][j] = adj[i][j] * Math.sqrt(st.varPooled) + st.standMean[k]; k++; }
  }
  // back_transform_abd
  const raw = adj.map((r, i) => r.map((v, j) => (feature[i][j] === 0 ? 0 : 2 ** v)));
  const tot = Array.from({ length: nS }, (_, j) => raw.reduce((t, r) => t + r[j], 0));
  const orig = Array.from({ length: nS }, (_, j) => feature.reduce((t, r) => t + r[j], 0));
  const adjusted = raw.map((r) => r.map((v, j) => { const x = tot[j] ? (v / tot[j]) * orig[j] : 0; return isCounts ? Math.round(x) : x; }));
  reportProgress(1);
  return { adjusted, gammaHat, gammaStar, deltaHat, deltaStar, nAdjusted: indFeature.filter(Boolean).length };
}

/** Metadata covariates as model columns, with a name for each: numbers as they are, groups (also those named by numbers) as treatment dummies, levels sorted. */
export function covariateColumns(samples: string[], metadata: Record<string, Record<string, string>>, fields: string[]): { label: string; values: number[] }[] {
  return fields.flatMap((f) => {
    const v = samples.map((s) => metadata[s]?.[f] ?? ''), kind = kindOfValues(f, v);
    if (v.some(kind === 'groups' ? isMissing : notRecorded)) throw new Error(`Covariate "${f}" has missing values; subset the samples first.`);
    if (kind !== 'code' && v.every((x) => !isNaN(Number(x)))) return [{ label: f, values: v.map(Number) }];
    return [...new Set(v)].sort().slice(1).map((l) => ({ label: `${f}: ${l}`, values: v.map((x) => (x === l ? 1 : 0)) }));
  });
}
export const encodeCovariates = (samples: string[], metadata: Record<string, Record<string, string>>, fields: string[]): number[][] => covariateColumns(samples, metadata, fields).map((c) => c.values);
