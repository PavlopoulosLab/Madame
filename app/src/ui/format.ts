// Number and text formatting helpers.
export const fmtP = (p: number) => (isNaN(p) ? '–' : p < 1e-16 ? '< 1e-16' : p < 1e-4 ? p.toExponential(1) : p < 0.01 ? p.toFixed(4) : p.toFixed(3));
export const fmtPct = (x: number) => (x >= 0.1 ? (x * 100).toFixed(1) : x >= 0.001 ? (x * 100).toFixed(2) : (x * 100).toPrecision(2)) + '%';
export const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** The name, or as much of it as fits in `room` (in em): narrow letters, wide letters and digits, and the rest. */
const em = (s: string) => [...s].reduce((w, c) => w + (/[iljtfr.,\-[\]() ]/.test(c) ? 0.36 : /[A-Z0-9mw…]/.test(c) ? 0.68 : 0.55), 0);
export const fitName = (name: string, room: number) => { let n = name; while (n.length > 1 && em(n === name ? n : n + '…') > room) n = n.slice(0, -1); return n === name ? n : n + '…'; };
