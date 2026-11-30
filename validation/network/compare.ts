// MADAME SparCC vs SpiecEasi on amgut1.filt.
import { readFileSync } from 'node:fs';
import { sparcc, sparccInner, variationMatrix } from '../../app/src/lib/methods/sparcc';
const ref = JSON.parse(readFileSync('reference.json', 'utf8'));
const lines = readFileSync('amgut_counts.tsv', 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t').slice(1).map(Number));
const counts = lines; // taxa x samples
const p = counts.length, n = counts[0].length;
const offd = (a: number[][], b: number[][]) => { const d: number[] = []; for (let i = 0; i < p; i++) for (let j = i + 1; j < p; j++) d.push(a[i][j] - b[i][j]); return d; };
const f4 = (x: number) => (x < 1e-4 ? x.toExponential(2) : x.toFixed(4));
const summ = (d: number[]) => { const a = d.map(Math.abs).sort((x, y) => x - y); return `max |diff| ${f4(a[a.length - 1])}, median ${f4(a[a.length >> 1])}, 99th pct ${f4(a[Math.floor(a.length * 0.99)])}`; };
const corr = (a: number[][], b: number[][]) => { const x = offd(a, a.map((r) => r.map(() => 0))), y = offd(b, b.map((r) => r.map(() => 0))); const mx = x.reduce((s, v) => s + v, 0) / x.length, my = y.reduce((s, v) => s + v, 0) / y.length; let sxy = 0, sxx = 0, syy = 0; x.forEach((v, k) => { sxy += (v - mx) * (y[k] - my); sxx += (v - mx) ** 2; syy += (y[k] - my) ** 2; }); return sxy / Math.sqrt(sxx * syy); };
// deterministic core
const frac = Array.from({ length: n }, (_, k) => { const s = counts.reduce((a, r) => a + r[k] + 1, 0); return counts.map((r) => (r[k] + 1) / s); });
const t0 = Date.now();
const inner = sparccInner(variationMatrix(frac), 10, 0.1);
console.log(`${p} taxa, ${n} samples`);
console.log(`sparccinner (fixed fractions) vs SpiecEasi: ${summ(offd(inner, ref.inner))}  [${Date.now() - t0} ms]`);
const t1 = Date.now();
const mine = sparcc(counts, { iter: 20 });
console.log(`full SparCC (20 Dirichlet draws) in ${Date.now() - t1} ms`);
console.log(`  SpiecEasi seed 1 vs seed 2 (Monte Carlo noise): ${summ(offd(ref.s1, ref.s2))}, r = ${corr(ref.s1, ref.s2).toFixed(5)}`);
console.log(`  MADAME vs SpiecEasi seed 1:                     ${summ(offd(mine, ref.s1))}, r = ${corr(mine, ref.s1).toFixed(5)}`);
console.log(`  MADAME vs SpiecEasi seed 2:                     ${summ(offd(mine, ref.s2))}, r = ${corr(mine, ref.s2).toFixed(5)}`);
const edges = (C: number[][], t = 0.3) => { const s = new Set<string>(); for (let i = 0; i < p; i++) for (let j = i + 1; j < p; j++) if (Math.abs(C[i][j]) >= t) s.add(`${i}-${j}`); return s; };
const jac = (a: Set<string>, b: Set<string>) => { let k = 0; a.forEach((x) => b.has(x) && k++); return k / (a.size + b.size - k); };
const e1 = edges(ref.s1), e2 = edges(ref.s2), em = edges(mine);
console.log(`  edges |r|>=0.3: SpiecEasi ${e1.size}/${e2.size}, MADAME ${em.size}; Jaccard R1-R2 ${jac(e1, e2).toFixed(3)}, MADAME-R1 ${jac(em, e1).toFixed(3)}, MADAME-R2 ${jac(em, e2).toFixed(3)}`);
