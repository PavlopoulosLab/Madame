// The estimates of the page Power and sample size for single taxa, in one call, so that a large table can be calculated in a worker.
import { bhLevels, changedSpread, daPower, daSampleSize, pooledSD } from './power';
import { median, quantile } from '../stats/stats';

export const SIZES = [3, 5, 8, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 125, 150, 200, 250, 300];
const LARGER = [500, 1000, 2000]; // for the sample sizes of single taxa

/** pseudo: the value added to the counts before the CLR, as in processDataset; now: the samples per group of these data; share: of taxa that truly differ */
export interface PowerInput { clr: number[][]; counts: number[][]; pseudo: number; idxA: number[]; idxB: number[]; foldChange: number; alpha: number; share: number; target: number; now: number }
export interface PowerTaxa { curve: { n: number; med: number; lo: number; hi: number }[]; /** i: the row of the taxon; those without a spread are left out */ rows: { i: number; sd: number; found: number; now: number; need: number }[] }

export function powerTaxa({ clr, counts, pseudo, idxA, idxB, foldChange: fc, alpha, share, target, now }: PowerInput): PowerTaxa {
  const sd = pooledSD(clr, idxA, idxB), all = [...idxA, ...idxB];
  // the spread that counts, for a rise and for a fall of each taxon; power is the mean of the two
  const [up, down] = changedSpread(clr, counts, pseudo, idxA, idxB, fc);
  const level = bhLevels([...up, ...down], fc, [...SIZES, ...LARGER], alpha, share);
  const power = (i: number, n: number) => (daPower(up[i], fc, n, level(n)) + daPower(down[i], fc, n, level(n))) / 2;
  return {
    curve: SIZES.map((n) => {
      const p = up.map((_, i) => power(i, n)).filter(Number.isFinite);
      return { n, med: median(p), lo: quantile(p, 0.25), hi: quantile(p, 0.75) };
    }),
    rows: counts.map((r, i) => ({ i, sd: sd[i], found: all.filter((j) => r[j] > 0).length / Math.max(1, all.length), now: power(i, now), need: daSampleSize([up[i], down[i]], fc, level, target) })).filter((r) => Number.isFinite(r.now)),
  };
}
