// The gamma and beta functions behind the P values (app/src/lib/stats/special.ts) against R (reference.tsv, written by reference.R).
// Run in this folder: ../../app/node_modules/.bin/esbuild compare.ts --bundle --platform=node --format=esm --outfile=/tmp/special.mjs && node /tmp/special.mjs
import { readFileSync } from 'node:fs';
import { gammaP, gammaQ, ibeta, lgamma } from '../../app/src/lib/stats/special';
import { fUpper, tTwoSided, zTwoSided } from '../../app/src/lib/stats/stats';
const F: Record<string, (x: number, a: number, b: number) => number> = {
  lgamma: (x) => lgamma(x), ibeta, gammaP: (x, a) => gammaP(a, x), gammaQ: (x, a) => gammaQ(a, x), zTwoSided: (x) => zTwoSided(x), tTwoSided: (x, a) => tTwoSided(x, a), fUpper: (x, a, b) => fUpper(x, a, b),
};
const rows = readFileSync('reference.tsv', 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t'));
let bad = 0;
for (const name of Object.keys(F)) {
  let rel = 0, abs = 0, n = 0, at = '';
  for (const [f, ...v] of rows) {
    if (f !== name) continue;
    const [x, a, b, r] = v.map(Number), m = F[name](x, a, b), d = Math.abs(m - r);
    n++; abs = Math.max(abs, d / Math.max(1, Math.abs(r)));
    if (r !== 0 && Math.abs(r) > 1e-300 && d / Math.abs(r) > rel) { rel = d / Math.abs(r); at = `x=${x} a=${a} b=${b}: ${m} / R ${r}`; }
  }
  if (!(abs < 1e-9)) bad++;
  console.log(`${name.padEnd(10)} ${String(n).padStart(4)} values  largest difference ${abs.toExponential(1)}, relative ${rel.toExponential(1)}  (${at})`);
}
if (bad) process.exitCode = 1;
