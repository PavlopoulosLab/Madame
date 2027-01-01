// Platt scaling (Platt 1999) with the targets and the Newton steps of Lin, Lin & Weng (2007, Mach Learn 68:267): a score becomes the
// probability 1 / (1 + exp(−(slope × score + shift))). It is fitted on scores of training samples given by models that had not seen them.

export interface Platt { slope: number; shift: number }
const sigmoid = (t: number) => (t >= 0 ? 1 / (1 + Math.exp(-t)) : Math.exp(t) / (1 + Math.exp(t)));
export const applyPlatt = (p: Platt, score: number[]) => score.map((s) => sigmoid(p.slope * s + p.shift));

/** Null when there is nothing to fit: no finite score in one of the classes.
 * A slope is never negative. Where the training scores point the wrong way, which happens when there is nothing to learn, the fitted line would
 * turn the order of the scores round. Then the slope is as good as zero: every sample gets the share of class 1, and the order stays. */
export function platt(score: number[], y: number[]): Platt | null {
  const at = score.flatMap((s, i) => (Number.isFinite(s) ? [i] : [])), n1 = at.filter((i) => y[i] === 1).length, n0 = at.length - n1;
  if (!n0 || !n1) return null;
  // in units of their spread, so that large distances of an SVM do not upset the steps
  const mean = at.reduce((t, i) => t + score[i], 0) / at.length, sd = Math.sqrt(at.reduce((t, i) => t + (score[i] - mean) ** 2, 0) / at.length);
  const hi = (n1 + 1) / (n1 + 2), lo = 1 / (n0 + 2), f = at.map((i) => (sd > 0 ? (score[i] - mean) / sd : 0)), t = at.map((i) => (y[i] ? hi : lo));
  const loss = (a: number, b: number) => f.reduce((s, x, i) => { const z = a * x + b; return s + Math.max(z, 0) + Math.log1p(Math.exp(-Math.abs(z))) - t[i] * z; }, 0);
  let a = 0, b = Math.log((n1 + 1) / (n0 + 1)), now = loss(a, b);
  for (let step = 0; step < 100; step++) {
    let ga = 0, gb = 0, haa = 1e-12, hbb = 1e-12, hab = 0;
    f.forEach((x, i) => { const p = sigmoid(a * x + b), d = p - t[i], w = p * (1 - p); ga += x * d; gb += d; haa += x * x * w; hbb += w; hab += x * w; });
    if (Math.abs(ga) < 1e-9 && Math.abs(gb) < 1e-9) break;
    const det = haa * hbb - hab * hab, da = -(hbb * ga - hab * gb) / det, db = -(haa * gb - hab * ga) / det;
    let size = 1;
    while (size > 1e-10 && loss(a + size * da, b + size * db) > now + 1e-4 * size * (ga * da + gb * db)) size /= 2;
    if (size <= 1e-10) break;
    a += size * da; b += size * db; now = loss(a, b);
  }
  if (!(a > 1e-6)) { a = sd > 0 ? 1e-6 : 0; const p = t.reduce((s, v) => s + v, 0) / t.length; b = Math.log(p / (1 - p)); }
  const slope = sd > 0 ? a / sd : 0;
  return { slope, shift: b - slope * mean };
}
