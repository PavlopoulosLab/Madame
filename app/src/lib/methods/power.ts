// Power and sample size, estimated from the loaded data (used as a pilot study).
//   Differential abundance: two-sample test on CLR values. For each taxon, the within-group standard deviation comes
//   from the data; power to detect a fold change f with n samples per group is
//     Φ(|ln f| / (σ √(2/n)) − z(1 − α*/2)),
//   with α* the per-taxon level that keeps the FDR at α when a fraction π of taxa truly differ (α* ≈ α·π, the
//   usual approximation for Benjamini–Hochberg; Jung 2005).
//   Beta diversity: resampling (as in micropower, Kelly et al. 2015): draw n samples per group with replacement from
//   the two groups, run PERMANOVA, and count how often p < α. This is the power to detect the difference observed in
//   the pilot data.
import { normCdf, mulberry32 } from '../stats/stats';
import { permanova } from '../stats/diversity';
import { reportProgress } from '../progress';

/** inverse of the standard normal CDF (Acklam's rational approximation, |error| < 1.2e-9) */
export function qnorm(p: number): number {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** pooled within-group SD of each taxon's CLR values */
export function pooledSD(clr: number[][], idxA: number[], idxB: number[]): number[] {
  return clr.map((row) => {
    const ss = (idx: number[]) => { const m = idx.reduce((s, j) => s + row[j], 0) / Math.max(1, idx.length); return idx.reduce((s, j) => s + (row[j] - m) ** 2, 0); };
    const df = idxA.length + idxB.length - 2;
    return df > 0 ? Math.sqrt((ss(idxA) + ss(idxB)) / df) : NaN;
  });
}

export function daPower(sd: number, foldChange: number, n: number, alphaStar: number): number {
  if (!(sd > 0) || n < 2) return NaN;
  const delta = Math.abs(Math.log(foldChange));
  return normCdf(delta / (sd * Math.sqrt(2 / n)) - qnorm(1 - alphaStar / 2));
}

/** smallest n per group with power ≥ target (up to nMax; Infinity if never) */
export function daSampleSize(sd: number, foldChange: number, alphaStar: number, target = 0.8, nMax = 2000): number {
  if (!(sd > 0)) return NaN;
  const z = qnorm(1 - alphaStar / 2) + qnorm(target);
  const n = Math.ceil(2 * ((z * sd) / Math.abs(Math.log(foldChange))) ** 2);
  return n > nMax ? Infinity : Math.max(2, n);
}

/** PERMANOVA power by resampling n per group from the two observed groups. */
export function permanovaPower(D: number[][], idxA: number[], idxB: number[], ns: number[], reps: number, perms: number, alpha: number, seed = 1): { n: number; power: number; meanR2: number }[] {
  const rng = mulberry32(seed);
  const out: { n: number; power: number; meanR2: number }[] = [];
  const total = ns.length * reps;
  let done = 0;
  for (const n of ns) {
    let hits = 0, r2 = 0;
    for (let r = 0; r < reps; r++) {
      const pick = (idx: number[]) => Array.from({ length: n }, () => idx[Math.floor(rng() * idx.length)]);
      const s = [...pick(idxA), ...pick(idxB)];
      const sub = s.map((i) => s.map((j) => D[i][j]));
      const res = permanova(sub, [...Array(n).fill('A'), ...Array(n).fill('B')], perms, 1 + r);
      if (res.p < alpha) hits++;
      r2 += res.R2;
      reportProgress(++done / total);
    }
    out.push({ n, power: hits / reps, meanR2: r2 / reps });
  }
  return out;
}
