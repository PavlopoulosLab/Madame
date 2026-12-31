// Minimal linear scale and tick helpers for hand-drawn SVG charts.
/** Simple linear scale. */
export function lin(d0: number, d1: number, r0: number, r1: number) {
  const f = (x: number) => (d1 === d0 ? (r0 + r1) / 2 : r0 + ((x - d0) / (d1 - d0)) * (r1 - r0));
  return f;
}
export function niceTicks(min: number, max: number, n = 5): number[] {
  // equal values can differ in the last digit after a calculation (0.3 and 0.30000000000000004): that is no range to divide
  if (!isFinite(min) || !isFinite(max) || min === max || (max > min && max - min <= 1e-12 * Math.max(Math.abs(min), Math.abs(max)))) return [min];
  const step0 = (max - min) / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || mag * 10;
  const out: number[] = [];
  // counted in steps, so that a small range has as many ticks as a large one
  for (let k = Math.ceil(min / step - 1e-9), last = Math.floor(max / step + 1e-9); k <= last; k++) out.push(+(k * step).toPrecision(14));
  return out;
}
