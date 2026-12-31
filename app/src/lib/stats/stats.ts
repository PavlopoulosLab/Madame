// Small, dependency-free statistics toolkit.

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Does a permuted F count as at least the observed one? Rounding decides ties unless the tolerance grows with F.
 *  Two infinite F values (perfect separation) are a tie as well. */
export const reaches = (F: number, observed: number) => F === observed || F >= observed - 1e-8 * Math.max(1, Math.abs(observed));

export function randNormal(rng: () => number) {
  let u = 0;
  while (u === 0) u = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** Marsaglia–Tsang gamma(shape, 1). */
export function randGamma(shape: number, rng: () => number): number {
  if (shape < 1) return randGamma(shape + 1, rng) * Math.pow(rng() || 1e-12, 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number, v: number;
    do { x = randNormal(rng); v = 1 + c * x; } while (v <= 0);
    v = v * v * v;
    const u = rng();
    if (u < 1 - 0.0331 * x ** 4) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

export function randPoisson(lambda: number, rng: () => number): number {
  if (lambda > 30) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * randNormal(rng)));
  const L = Math.exp(-lambda);
  let k = 0, p = 1;
  do { k++; p *= rng(); } while (p > L);
  return k - 1;
}

export const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
export const mean = (a: number[]) => (a.length ? sum(a) / a.length : NaN);
export function variance(a: number[]) {
  const m = mean(a);
  return a.length > 1 ? sum(a.map((x) => (x - m) ** 2)) / (a.length - 1) : 0;
}
export function quantile(a: number[], q: number) {
  const s = [...a].sort((x, y) => x - y);
  if (!s.length) return NaN;
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
export const median = (a: number[]) => quantile(a, 0.5);

// ---------- special functions ----------
export function lgamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x;
  const tmp = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let ser = 1.000000000190015;
  for (const ci of c) ser += ci / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function betacf(a: number, b: number, x: number) {
  const MAXIT = 200, EPS = 3e-14, FPMIN = 1e-300;
  let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/** Regularised incomplete beta I_x(a,b). */
export function ibeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/** Regularised lower incomplete gamma P(a,x). */
export function gammaP(a: number, x: number): number {
  if (x <= 0) return 0;
  if (x < a + 1) {
    let ap = a, del = 1 / a, s = del;
    for (let n = 0; n < 500; n++) { ap++; del *= x / ap; s += del; if (Math.abs(del) < Math.abs(s) * 1e-14) break; }
    return s * Math.exp(-x + a * Math.log(x) - lgamma(a));
  }
  return 1 - gammaTail(a, x);
}
/** 1 − P(a,x) for x ≥ a + 1, not taken as a difference: a small tail keeps its digits. */
function gammaTail(a: number, x: number): number {
  let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a); b += 2;
    d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d; const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
}

export function normCdf(z: number) {
  // Abramowitz–Stegun 7.1.26 via erf
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}
export const tTwoSided = (t: number, df: number) => (isFinite(t) && df > 0 ? ibeta(df / (df + t * t), df / 2, 0.5) : NaN);
export const chi2Upper = (x: number, df: number) => (x === Infinity ? 0 : x / 2 < df / 2 + 1 ? 1 - gammaP(df / 2, x / 2) : gammaTail(df / 2, x / 2));
/** Two-sided p of a standard normal z, exact also far in the tail, where 1 − normCdf(z) is 0. */
export const zTwoSided = (z: number) => chi2Upper(z * z, 1);
export const fUpper = (f: number, d1: number, d2: number) => ibeta(d2 / (d2 + d1 * f), d2 / 2, d1 / 2);

// ---------- tests ----------
export interface TestResult { stat: number; p: number; effect?: number; df?: number }

export function welchT(a: number[], b: number[]): TestResult {
  const ma = mean(a), mb = mean(b);
  // Summing repeated decimal values can create tiny spurious variances.
  const va = a.every(x => x === a[0]) ? 0 : variance(a);
  const vb = b.every(x => x === b[0]) ? 0 : variance(b);
  const se2 = va / a.length + vb / b.length;
  if (a.length < 2 || b.length < 2 || !(se2 > 0)) {
    return { stat: NaN, p: NaN, effect: mb - ma, df: NaN };
  }
  const t = (mb - ma) / Math.sqrt(se2);
  const df = se2 ** 2 / ((va / a.length) ** 2 / (a.length - 1) + (vb / b.length) ** 2 / (b.length - 1));
  return { stat: t, p: tTwoSided(t, df), effect: mb - ma, df };
}

function rankWithTies(values: number[]): { ranks: number[]; tieTerm: number } {
  const idx = values.map((v, i) => [v, i] as [number, number]).sort((x, y) => x[0] - y[0]);
  const ranks = new Array(values.length);
  let tieTerm = 0;
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const r = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[idx[k][1]] = r;
    const t = j - i + 1;
    tieTerm += t ** 3 - t;
    i = j + 1;
  }
  return { ranks, tieTerm };
}

/** Mann–Whitney U (Wilcoxon rank-sum), normal approximation with tie and continuity correction. */
export function mannWhitney(a: number[], b: number[]): TestResult {
  const n1 = a.length, n2 = b.length, N = n1 + n2;
  const { ranks, tieTerm } = rankWithTies([...a, ...b]);
  const r1 = sum(ranks.slice(0, n1));
  const U = r1 - (n1 * (n1 + 1)) / 2;
  const mu = (n1 * n2) / 2;
  const sigma = Math.sqrt(((n1 * n2) / 12) * (N + 1 - tieTerm / (N * (N - 1))));
  if (sigma === 0) return { stat: U, p: 1, effect: 0 };
  const z = (U - mu - Math.sign(U - mu) * 0.5) / sigma;
  return { stat: U, p: zTwoSided(z), effect: 1 - U / (n1 * n2) /* P(B > A) */ };
}

export function kruskalWallis(groups: number[][]): TestResult {
  const all = groups.flat();
  const N = all.length;
  const { ranks, tieTerm } = rankWithTies(all);
  let H = 0, off = 0;
  for (const g of groups) {
    const rs = sum(ranks.slice(off, off + g.length));
    H += (rs * rs) / g.length;
    off += g.length;
  }
  H = (12 / (N * (N + 1))) * H - 3 * (N + 1);
  const C = 1 - tieTerm / (N ** 3 - N);
  if (C > 0) H /= C;
  const df = groups.length - 1;
  return { stat: H, p: chi2Upper(H, df), df };
}

/** Benjamini–Hochberg adjustment. */
export function bh(p: number[]): number[] {
  const n = p.length;
  const idx = p.map((v, i) => [Number.isFinite(v) ? v : 1, i] as [number, number]).sort((a, b) => a[0] - b[0]);
  const q = new Array(n);
  let prev = 1;
  for (let k = n - 1; k >= 0; k--) {
    const v = Math.min(prev, (idx[k][0] * n) / (k + 1));
    prev = v;
    // Keep the full family size, but preserve missing results.
    const i = idx[k][1];
    q[i] = Number.isFinite(p[i]) ? Math.min(1, v) : NaN;
  }
  return q;
}

/** Largest / smallest value without spreading (Math.max(...a) overflows the call stack for very long arrays). */
export function maxOf(a: Iterable<number>, init = -Infinity): number { let m = init; for (const v of a) if (v > m) m = v; return m; }
export function minOf(a: Iterable<number>, init = Infinity): number { let m = init; for (const v of a) if (v < m) m = v; return m; }
