import { validateAlpha } from '../core/settings';
// Differential abundance under a design formula (covariates, continuous predictors, multi-level factors, blocking).
// Four methods, each following a published algorithm, combined with the same vote + RRA consensus as the two-group mode.
import type { Processed } from '../core/types';
import { consensusRows, meanShiftMode, testFound, type MethodDef, type MethodResult, type DARow } from './da';
import { bh, mean, median, mulberry32, quantile, randGamma, tTwoSided } from '../stats/stats';
import { logitFit, olsBasis, olsFit, tP, waldP, type Design } from '../stats/lm';
import { reportProgress } from '../progress';

export const DESIGN_METHODS: MethodDef[] = [
  { id: 'clr_lm', name: 'CLR linear model', short: 'CLR-LM', inEffect: true, desc: 'Ordinary least squares of CLR-transformed counts (pseudocount 0.5) on the design, t-test of the coefficient (MaAsLin-style linear model). Effect in log2 units.' },
  { id: 'aldex_glm', name: 'ALDEx2-glm-like', short: 'ALDEx-glm', inEffect: true, desc: 'ALDEx2 aldex.glm algorithm: 128 Dirichlet Monte-Carlo instances → log2 CLR → linear model per instance; mean estimate, expected p and expected BH (min over tails).' },
  { id: 'linda', name: 'LinDA (covariates)', short: 'LinDA', inEffect: true, desc: 'LinDA with a design formula: winsorised counts + 0.5 → log2 CLR → linear model; the coefficient of interest is bias-corrected by the mean-shift mode of all features\' coefficients.' },
  { id: 'prev', name: 'Prevalence (logistic)', short: 'Prev', inEffect: false, desc: 'Presence/absence logistic regression on the design plus log read depth (as MaAsLin 3\'s prevalence model); Wald test. Effect = log2 odds ratio (shown, not used for the consensus effect size).' },
];

const LOG2 = Math.log(2);

/** Run all design methods for one coefficient (column `col` of the design matrix). */
export function runDesignDA(p: Processed, d: Design, col: number, alpha = 0.05, seed = 11): DARow[] {
  validateAlpha(alpha);
  // the two sides of the coefficient: level vs reference (categorical) or high vs low half of the variable (numeric)
  const v = d.X.map((r) => r[col]), dummy = v.every((x) => x === 0 || x === 1), mid = median(v);
  const hi = v.map((x) => (dummy ? x === 1 : x > mid));
  const lo = dummy ? d.X.map((r) => d.mainCols.every((m) => r[m.col] === 0)) : hi.map((h) => !h); // reference = rows with all main-term dummies at 0
  // the whole read depth, also where the taxa of a third group are left out
  const depth = d.samples.map((j) => p.counts.reduce((s, r) => s + r[j], 0));
  const blocked = d.terms.some((t) => t.type === 'block');
  return testFound(p, d.samples.filter((_, k) => hi[k] || lo[k]), designMethods(p.isRelative, blocked), (found) => fitDesign(found, d, col, alpha, seed, { hi, lo, depth, blocked }), d.samples);
}

function fitDesign(p: Processed, d: Design, col: number, alpha: number, seed: number, { hi, lo, depth, blocked }: { hi: boolean[]; lo: boolean[]; depth: number[]; blocked: boolean }): DARow[] {
  const X = d.X, n = X.length, nT = p.taxa.length;
  const S = d.samples; // processed-sample indices in model order
  const basis = olsBasis(X);
  const res: Record<string, MethodResult[]> = { clr_lm: [], aldex_glm: [], linda: [], prev: [] };

  // 1. CLR linear model (CLR per sample is unaffected by dropping other samples)
  for (let i = 0; i < nT; i++) {
    const f = olsFit(basis, X, S.map((j) => p.clr[i][j]));
    res.clr_lm.push({ effect: f.beta[col] / LOG2, p: tP(f.beta[col], f.se[col], basis.df), q: 0 });
  }

  const defs = designMethods(p.isRelative,blocked);
  if (!p.isRelative) {
    // 2. ALDEx2-glm-like
    res.aldex_glm = aldexGlmLike(p.counts, S, X, col, 128, seed);

    // 3. LinDA with covariates
    res.linda = lindaDesign(p.counts, S, X, col);

  }

  // The logistic implementation cannot preserve a subject block. Omit it for paired designs.
  if (!p.isRelative && !blocked) {
    const ld = depth.map((x) => Math.log(Math.max(1, x)));
    const ldm = mean(ld);
    let Xp = X.map((r, k) => [...r, ld[k] - ldm]);
    // depth adds nothing when it is the same in every sample (a rarefied table) or repeats a covariate: glm drops it, too
    try { olsBasis(Xp); } catch { Xp = X; }
    for (let i = 0; i < nT; i++) {
      const y: number[] = S.map((j) => (p.counts[i][j] > 0 ? 1 : 0));
      const k = y.reduce((a, b) => a + b, 0);
      if (k === 0 || k === n) { res.prev.push({ effect: 0, p: 1, q: 0 }); continue; }
      const f = logitFit(Xp, y);
      const b = f.beta[col], se = f.se[col];
      res.prev.push({ effect: isFinite(b) ? b / LOG2 : 0, p: waldP(b, se), q: 0 });
    }

  }
  for (const {id:m} of defs) {
    if(m==='aldex_glm') continue;
    const q = bh(res[m].map((r) => r.p));
    res[m].forEach((r, i) => (r.q = q[i]));
  }

  // group means for display
  const meanOf = (i: number, mask: boolean[]) => mean(S.filter((_, k) => mask[k]).map((j) => p.rel[i][j]));
  const pSub = { ...p, samples: S.map((j) => p.samples[j]), rel: p.rel.map((r) => S.map((j) => r[j])) };
  return consensusRows(pSub as Processed, defs, res, alpha, p.taxa.map((_, i) => meanOf(i, lo)), p.taxa.map((_, i) => meanOf(i, hi)));
}

/** aldex.glm(aldex.clr(counts, mm, mc.samples = 128, denom = "all"), fdr.method = "BH") for one coefficient. */
export function aldexGlmLike(counts: number[][], S: number[], X: number[][], col: number, MC = 128, seed = 11): MethodResult[] {
  const nT = counts.length, n = S.length;
  const rng = mulberry32(seed);
  const basis = olsBasis(X);
  const est = new Float64Array(nT), sG = new Float64Array(nT), sL = new Float64Array(nT), sBG = new Float64Array(nT), sBL = new Float64Array(nT);
  // draw instances sample by sample (as aldex.clr), then fit per instance
  const inst: Float64Array[][] = S.map((j) => {
    const out: Float64Array[] = [];
    for (let m = 0; m < MC; m++) {
      const g = new Float64Array(nT);
      let tot = 0;
      for (let i = 0; i < nT; i++) { g[i] = randGamma(counts[i][j] + 0.5, rng); tot += g[i]; }
      let s = 0;
      for (let i = 0; i < nT; i++) { g[i] = Math.log2(g[i] / tot); s += g[i]; }
      for (let i = 0; i < nT; i++) g[i] -= s / nT;
      out.push(g);
    }
    return out;
  });
  for (let m = 0; m < MC; m++) {
    reportProgress(0.3 + (0.7 * m) / MC);
    const pg = new Array(nT), pl = new Array(nT);
    for (let i = 0; i < nT; i++) {
      const y = inst.map((sm) => sm[m][i]);
      const f = olsFit(basis, X, y);
      const t = f.se[col] > 0 ? f.beta[col] / f.se[col] : 0;
      const two = tTwoSided(t, basis.df);
      const upper = t >= 0 ? two / 2 : 1 - two / 2; // pt(t, df, lower.tail = FALSE)
      est[i] += f.beta[col];
      pg[i] = 2 * upper; pl[i] = 2 * (1 - upper);
      sG[i] += Math.min(1, pg[i]); sL[i] += Math.min(1, pl[i]);
    }
    const bg = bh(pg), bl = bh(pl);
    for (let i = 0; i < nT; i++) { sBG[i] += bg[i]; sBL[i] += bl[i]; }
  }
  void n;
  return Array.from({ length: nT }, (_, i) => ({ effect: est[i] / MC, p: Math.min(sG[i], sL[i]) / MC, q: Math.min(sBG[i], sBL[i]) / MC }));
}

/** MicrobiomeStat::linda(feature.dat, meta.dat, formula) without random effects, for one coefficient. */
export function lindaDesign(counts: number[][], S: number[], X: number[][], col: number): MethodResult[] {
  const n = S.length, nT = counts.length;
  const N = S.map((j) => counts.reduce((s, r) => s + r[j], 0) || 1); // a sample of a third group can have none of these taxa
  const Y = counts.map((r) => {
    const P = S.map((j, k) => r[j] / N[k]);
    const cut = quantile(P, 0.97);
    return P.map((v, k) => Math.round(Math.min(v, cut) * N[k]));
  });
  const anyZero = Y.some((r) => r.some((v) => v === 0));
  const logY = Y.map((r) => r.map((v) => Math.log2(v + (anyZero ? 0.5 : 0))));
  const colMean = S.map((_, k) => logY.reduce((s, r) => s + r[k], 0) / nT);
  const basis = olsBasis(X);
  const fits = logY.map((r) => olsFit(basis, X, r.map((v, k) => v - colMean[k])));
  const beta = fits.map((f) => f.beta[col]);
  const bias = meanShiftMode(beta.map((b) => Math.sqrt(n) * b)) / Math.sqrt(n);
  return fits.map((f) => {
    const lfc = f.beta[col] - bias;
    const se = f.se[col];
    return { effect: lfc, p: se > 0 ? tTwoSided(lfc / se, basis.df) : 1, q: 0 };
  });
}

export function designMethods(relative: boolean, blocked=false) {
  return relative ? [{...DESIGN_METHODS[0], desc:'Linear model on CLR proportions with half the minimum positive proportion as pseudocount.'}] : DESIGN_METHODS.filter(m=>!blocked || m.id!=='prev');
}
