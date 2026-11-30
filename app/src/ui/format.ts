// Number and text formatting helpers.
export const fmtP = (p: number) => (isNaN(p) ? '–' : p < 1e-16 ? '< 1e-16' : p < 1e-4 ? p.toExponential(1) : p < 0.01 ? p.toFixed(4) : p.toFixed(3));
export const fmtPct = (x: number) => (x >= 0.1 ? (x * 100).toFixed(1) : x >= 0.001 ? (x * 100).toFixed(2) : (x * 100).toPrecision(2)) + '%';
export const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
