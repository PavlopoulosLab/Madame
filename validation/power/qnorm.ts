// Quantile of the normal distribution, for the earlier formula that these scripts compare with. The app no longer has one.
import { normCdf } from '../../app/src/lib/stats/stats';

export function qnorm(p: number): number {
  let lo = -40, hi = 40;
  for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (normCdf(mid) < p) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
