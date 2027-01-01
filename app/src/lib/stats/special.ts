// Gamma and beta functions, written from the formulas of the NIST Digital Library of Mathematical Functions
// (https://dlmf.nist.gov, equation numbers below). Compared with R in validation/special_functions.

const HALF_LOG_2PI = Math.log(2 * Math.PI) / 2;
/** B_2k / (2k (2k - 1)) for k = 1, 2, ...: the terms of Stirling's series (DLMF 5.11.1, Bernoulli numbers of 24.2) */
const STIRLING = [1 / 12, -1 / 360, 1 / 1260, -1 / 1680, 1 / 1188, -691 / 360360, 1 / 156];

/** log Γ(x) for x > 0. Small x are raised to at least 10 with Γ(x + 1) = x Γ(x), then Stirling's series is used. */
export function lgamma(x: number): number {
  let raised = 1;
  while (x < 10) raised *= x++;
  let series = 0, power = 1 / x;
  const step = power * power;
  for (const term of STIRLING) { series += term * power; power *= step; }
  return (x - 0.5) * Math.log(x) - x + HALF_LOG_2PI + series - Math.log(raised);
}

/**
 * Value of 1 / (1 + t1 / (1 + t2 / (1 + ...))). The fraction is rewritten as the series 1 + u1 + u1 u2 + ... of the differences
 * between its convergents (forward series recurrence, DLMF 3.10(iii)), which needs one running ratio only.
 */
function unitFraction(t: (k: number) => number): number {
  let ratio = 0, term = 1, value = 1;
  for (let k = 1; k <= 100_000; k++) {
    const tk = t(k);
    ratio = -tk * (1 + ratio) / (1 + tk * (1 + ratio));
    term *= ratio;
    value += term;
    if (Math.abs(term) <= 1e-16 * Math.abs(value)) break;
  }
  return value;
}

/** Regularised incomplete beta function I_x(a, b) (DLMF 8.17.22, and 8.17.4 to stay where the fraction converges fast). */
export function ibeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(a * Math.log(x) + b * Math.log1p(-x) + lgamma(a + b) - lgamma(a) - lgamma(b));
  const lower = (z: number, p: number, q: number) => (front / p) * unitFraction((k) => {
    const m = k >> 1, at = p + k;
    return k % 2 ? (-(p + m) * (p + q + m) * z) / ((at - 1) * at) : (m * (q - m) * z) / ((at - 1) * at);
  });
  return x * (a + b + 2) < a + 1 ? lower(x, a, b) : 1 - lower(1 - x, b, a);
}

/** x^a e^-x / Γ(a), the factor in front of both forms of the incomplete gamma function */
const gammaFront = (a: number, x: number) => Math.exp(a * Math.log(x) - x - lgamma(a));

/** Regularised lower incomplete gamma function P(a, x): its power series (DLMF 8.7.1) below a + 1, else 1 - Q. */
export function gammaP(a: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= a + 1) return 1 - gammaQ(a, x);
  let term = 1 / a, total = term;
  for (let k = 1; term > 1e-16 * total; k++) { term *= x / (a + k); total += term; }
  return gammaFront(a, x) * total;
}

/** Upper tail Q(a, x) = 1 - P(a, x). From a + 1 on it is computed itself (DLMF 8.9.2, even part), so small tails keep their digits. */
export function gammaQ(a: number, x: number): number {
  if (x < a + 1) return 1 - gammaP(a, x);
  if (x === Infinity) return 0;
  const b = (k: number) => x + 2 * k + 1 - a;
  return (gammaFront(a, x) / b(0)) * unitFraction((k) => (-k * (k - a)) / (b(k - 1) * b(k)));
}
