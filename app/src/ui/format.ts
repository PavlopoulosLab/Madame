// Number and text formatting helpers.
export const fmtP = (p: number) => (isNaN(p) ? '–' : p < 1e-16 ? '< 1e-16' : p < 1e-4 ? p.toExponential(1) : p < 0.01 ? p.toFixed(4) : p.toFixed(3));
export const fmtPct = (x: number) => (x >= 0.1 ? (x * 100).toFixed(1) : x >= 0.001 ? (x * 100).toFixed(2) : (x * 100).toPrecision(2)) + '%';
/** toFixed without "-0.00": what rounds to zero has no sign */
export const fixed = (x: number, digits: number) => { const t = x.toFixed(digits); return Number(t) === 0 ? t.replace('-', '') : t; };
/** 1 sample, 2 samples */
export const samplesOf = (n: number) => `${n} ${n === 1 ? 'sample' : 'samples'}`;
/** the first n characters; an emoji or a rare Chinese character counts as two, and is never cut in half */
export const trunc = (s: string, n: number) => (s.length > n ? whole(s.slice(0, n - 1)) + '…' : s);
/** Names in at most n characters. Where cutting the end makes two of them equal, the middle is cut instead: the samples of a study often begin alike. */
export const shortNames = (names: string[], n: number) => {
  const cut = names.map((s) => trunc(s, n));
  return new Set(cut).size === new Set(names).size ? cut : names.map((s) => (s.length > n ? `${whole(s.slice(0, Math.ceil(n / 2) - 1))}…${s.slice(-Math.floor(n / 2)).replace(/^[\udc00-\udfff]/, '')}` : s));
};
const whole = (s: string) => s.replace(/[\ud800-\udbff]$/, '');

/** Widths of the characters from space to ~ in Arial Bold, in hundredths of the font size: regular text is a little narrower. */
const ARIAL = '28 33 47 56 56 89 72 24 33 33 39 58 28 33 28 28 56 56 56 56 56 56 56 56 56 56 33 33 58 58 58 61 98 72 72 72 72 67 61 78 72 28 56 72 61 83 72 78 67 78 72 67 61 72 67 94 67 67 61 33 28 33 58 56 33 56 61 56 61 56 33 61 61 28 28 56 28 89 61 61 61 61 39 56 33 61 56 78 56 56 50 39 28 39 58'.split(' ').map((w) => +w / 100);
/** the width of a text in em, before it is drawn */
export const em = (s: string) => [...s].reduce((w, c) => w + (ARIAL[c.charCodeAt(0) - 32] ?? (/[\u0080-\u052f\u2212]/.test(c) ? 0.62 : 1)), 0);
/** the name, or as much of it as fits in `room` (in em) */
export const fitName = (name: string, room: number) => { let n = name; while (n.length > 1 && em(n === name ? n : n + '…') > room) n = whole(n.slice(0, -1)); return n === name ? n : n + '…'; };
