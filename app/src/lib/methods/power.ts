// Power and sample size, estimated from the loaded data (used as a pilot study).
//   Differential abundance: two-sample test on CLR values. For each taxon, the within-group standard deviation comes
//   from the data; power to detect a fold change f with n samples per group is
//     Φ(|ln f| / (σ √(2/n)) − z(1 − α*/2)),
//   with α* the per-taxon level that keeps the FDR at α when a fraction π of taxa truly differ (α* ≈ α·π, the
//   usual approximation for Benjamini–Hochberg; Jung 2005).
//   Beta diversity: subsampling. Draw n samples per group WITHOUT replacement from the two pilot groups, run PERMANOVA,
//   and count how often p < α. A random subset of a random sample is itself a random sample, so under no difference
//   the expected power is α. n is limited to the pilot group sizes: drawing with replacement beyond them puts exact
//   duplicates (distance 0) inside each group, which inflates F and drives power to 1 even when nothing differs. The
//   curve therefore cannot extrapolate past the pilot; near the pilot size it approaches whether the pilot itself was
//   significant. (micropower, Kelly et al. 2015, instead simulates new distance matrices for a chosen effect.)
import { normCdf, mulberry32 } from '../stats/stats';
import { permanova } from '../stats/diversity';
import { reportProgress, subProgress } from '../progress';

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

/** PERMANOVA power by subsampling n per group without replacement (sizes above the smaller group are dropped). */
export function permanovaPower(D: number[][], idxA: number[], idxB: number[], ns: number[], reps: number, perms: number, alpha: number, seed = 1): { n: number; power: number; meanR2: number }[] {
  const rng = mulberry32(seed);
  const out: { n: number; power: number; meanR2: number }[] = [];
  const sizes = ns.filter((n) => n >= 2 && n <= idxA.length && n <= idxB.length);
  const total = sizes.length * reps;
  // partial Fisher–Yates: n distinct indices
  const pick = (idx: number[], n: number) => { const v = [...idx]; for (let i = 0; i < n; i++) { const j = i + Math.floor(rng() * (v.length - i)); [v[i], v[j]] = [v[j], v[i]]; } return v.slice(0, n); };
  let done = 0;
  for (const n of sizes) {
    let hits = 0, r2 = 0;
    for (let r = 0; r < reps; r++) {
      const s = [...pick(idxA, n), ...pick(idxB, n)];
      const sub = s.map((i) => s.map((j) => D[i][j]));
      const res = subProgress(done / total, (done + 1) / total, () => permanova(sub, [...Array(n).fill('A'), ...Array(n).fill('B')], perms, 1 + r));
      if (res.p < alpha) hits++;
      r2 += res.R2;
      reportProgress(++done / total);
    }
    out.push({ n, power: hits / reps, meanR2: r2 / reps });
  }
  return out;
}
