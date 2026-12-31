// Power and sample size, estimated from the loaded data (used as a pilot study).
//   Differential abundance: two-sample t test on CLR values. For each taxon, the within-group standard deviation σ comes
//   from the data; the power to detect a fold change f with n samples per group at the per-taxon level α* is the
//   noncentral t power with 2n − 2 degrees of freedom and noncentrality |ln f| / (σ √(2/n)), as in R's power.t.test.
//   α* is the p-value cut-off at which Benjamini–Hochberg settles when a share π of taxa truly differ: the largest
//   solution of α* = α (π · mean power(α*) + (1 − π) α*) (Genovese & Wasserman 2002; Jung 2005 solves the same balance
//   for a chosen power). It depends on n. A fixed α* = α·π assumes that every changed taxon is found and is too
//   optimistic for small studies (validation/power). For real tables σ is replaced by changedSpread, because zeros and
//   low counts do not take part in the full change.
//   Beta diversity: subsampling. Draw n samples per group WITHOUT replacement from the two pilot groups, run PERMANOVA,
//   and count how often p ≤ α. A random subset of a random sample is itself a random sample, so under no difference
//   the expected power is α. n is limited to the pilot group sizes: drawing with replacement beyond them puts exact
//   duplicates (distance 0) inside each group, which inflates F and drives power to 1 even when nothing differs. The
//   curve therefore cannot extrapolate past the pilot; near the pilot size it approaches whether the pilot itself was
//   significant. (micropower, Kelly et al. 2015, instead simulates new distance matrices for a chosen effect.)
import { normCdf, mulberry32, tTwoSided } from '../stats/stats';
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

/** Spread that a t test on CLR values meets when each taxon rises, or falls, foldChange-fold in one group: the SD that gives
 *  the full log fold change the same noncentrality. The change is put into the loaded samples themselves. Zeros stay zeros,
 *  low counts move less because of the pseudocount, and the changed group has its own SD. Returns [rises, falls].
 *  counts: the table before the CLR; pseudo: the value added to it. */
export function changedSpread(clr: number[][], counts: number[][], pseudo: number, idxA: number[], idxB: number[], foldChange: number): [number[], number[]] {
  const own = 1 - 1 / clr.length; // the change also moves the sample's mean log a little
  const all = [...idxA, ...idxB], sd = pooledSD(clr, idxA, idxB);
  const one = (f: number) => {
    const shift = counts.map((r) => r.map((v) => own * Math.log((v * f + pseudo) / (v + pseudo))));
    const changed = pooledSD(clr.map((r, i) => r.map((v, j) => v + shift[i][j])), idxA, idxB);
    return sd.map((s, i) => {
      const mean = Math.abs(all.reduce((t, j) => t + shift[i][j], 0) / all.length);
      return mean > 0 ? (Math.sqrt((s * s + changed[i] ** 2) / 2) * Math.abs(Math.log(foldChange))) / mean : NaN;
    });
  };
  return [one(foldChange), one(1 / foldChange)];
}

/** two-sided critical value of the t distribution; the same few levels come back for every taxon */
const critical = new Map<string, number>();
function tCritical(alpha: number, df: number): number {
  const key = alpha + ' ' + df, seen = critical.get(key);
  if (seen !== undefined) return seen;
  let lo = 0, hi = Math.max(2, -qnorm(alpha / 2));
  while (tTwoSided(hi, df) > alpha && hi < 1e12) { lo = hi; hi *= 2; }
  for (let k = 0; k < 60 && hi - lo > 1e-10 * hi; k++) { const mid = (lo + hi) / 2; if (tTwoSided(mid, df) > alpha) lo = mid; else hi = mid; }
  if (critical.size > 5000) critical.clear();
  critical.set(key, (lo + hi) / 2);
  return (lo + hi) / 2;
}

/** Simpson nodes and weights for s = √(χ²_df / df), the ratio of the estimated to the true SD. */
const nodes = new Map<number, { s: Float64Array; w: Float64Array }>();
function sdRatio(df: number) {
  const seen = nodes.get(df);
  if (seen) return seen;
  const K = 200, half = 8 / Math.sqrt(2 * df), lo = Math.max(0, 1 - half), h = (1 + half - lo) / K;
  const s = new Float64Array(K + 1), w = new Float64Array(K + 1);
  let sum = 0;
  for (let k = 0; k <= K; k++) {
    s[k] = lo + k * h;
    w[k] = (k === 0 || k === K ? 1 : k % 2 ? 4 : 2) * (s[k] > 0 ? Math.exp((df - 1) * Math.log(s[k]) - (df * (s[k] ** 2 - 1)) / 2) : 0);
    sum += w[k];
  }
  for (let k = 0; k <= K; k++) w[k] /= sum;
  const out = { s, w };
  nodes.set(df, out);
  return out;
}

/** P(|T| > crit) for a noncentral t with df degrees of freedom and noncentrality ncp */
function tPower(ncp: number, crit: number, df: number): number {
  const { s, w } = sdRatio(df);
  let p = 0;
  for (let k = 0; k < s.length; k++) p += w[k] * (normCdf(ncp - crit * s[k]) + normCdf(-ncp - crit * s[k]));
  return p;
}

const noncentrality = (sd: number, foldChange: number, n: number) => Math.abs(Math.log(foldChange)) / (sd * Math.sqrt(2 / n));

export function daPower(sd: number, foldChange: number, n: number, alphaStar: number): number {
  if (!(sd > 0) || n < 2) return NaN;
  if (!(alphaStar > 0)) return 0;
  return tPower(noncentrality(sd, foldChange, n), tCritical(alphaStar, 2 * n - 2), 2 * n - 2);
}

/** Per-taxon level at which Benjamini–Hochberg keeps the FDR at alpha when a share of the taxa differ foldChange-fold
 *  and n samples per group are tested. 0 when no level balances: the study is too small to expect discoveries. */
export function bhLevel(sds: number[], foldChange: number, n: number, alpha: number, share: number): number {
  const ok = sds.filter((s) => s > 0).sort((a, b) => a - b);
  if (!ok.length || n < 2) return NaN;
  // up to 100 evenly spaced quantiles stand for all taxa
  const use = ok.length <= 100 ? ok : Array.from({ length: 100 }, (_, k) => ok[Math.floor(((k + 0.5) / 100) * ok.length)]);
  const ncp = use.map((s) => noncentrality(s, foldChange, n)), df = 2 * n - 2;
  const holds = (t: number) => {
    const crit = tCritical(t, df);
    return alpha * (share * (ncp.reduce((s, d) => s + tPower(d, crit, df), 0) / ncp.length) + (1 - share) * t) >= t;
  };
  // step down from alpha to the first level that holds, then narrow it
  let hi = alpha, lo = alpha;
  while (!holds(lo)) { hi = lo; lo *= 0.8; if (lo < 1e-6 * alpha) return 0; }
  for (let k = 0; k < 14 && lo < hi; k++) { const mid = Math.sqrt(lo * hi); if (holds(mid)) lo = mid; else hi = mid; }
  return lo;
}

/** bhLevel for any n: exact at the sizes given, log-linear in between, constant outside. */
export function bhLevels(sds: number[], foldChange: number, sizes: number[], alpha: number, share: number): (n: number) => number {
  const level = sizes.map((n) => bhLevel(sds, foldChange, n, alpha, share));
  return (n) => {
    const k = sizes.findIndex((s) => s >= n);
    if (k < 0) return level[level.length - 1];
    if (k === 0 || sizes[k] === n || !(level[k - 1] > 0)) return sizes[k] === n || k === 0 ? level[k] : 0;
    const w = Math.log(n / sizes[k - 1]) / Math.log(sizes[k] / sizes[k - 1]);
    return Math.exp((1 - w) * Math.log(level[k - 1]) + w * Math.log(level[k]));
  };
}

/** Smallest n per group with power ≥ target (up to nMax; Infinity if never). The level may depend on n (bhLevels).
 *  Several SDs (a rise and a fall) count with their mean power. */
export function daSampleSize(sd: number | number[], foldChange: number, alphaStar: number | ((n: number) => number), target = 0.8, nMax = 2000): number {
  const sds = typeof sd === 'number' ? [sd] : sd;
  if (!sds.every((s) => s > 0)) return NaN;
  const reached = (n: number) => { const a = typeof alphaStar === 'number' ? alphaStar : alphaStar(n); return sds.reduce((t, s) => t + daPower(s, foldChange, n, a), 0) / sds.length >= target; };
  if (!reached(nMax)) return Infinity;
  let lo = 1, hi = nMax;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (reached(mid)) hi = mid; else lo = mid; }
  return hi;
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
      if (res.p <= alpha) hits++; // p ≤ α has size α; with 99 permutations p < 0.05 would be a 4% test
      r2 += res.R2;
      reportProgress(++done / total);
    }
    out.push({ n, power: hits / reps, meanR2: r2 / reps });
  }
  return out;
}
