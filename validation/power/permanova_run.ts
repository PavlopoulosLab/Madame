// MADAME's subsampling estimate for every simulated pilot (needs work/pilots_*.bin of permanova_reference.R).
import { readFileSync, writeFileSync } from 'node:fs';
import { permanovaPower } from '../../app/src/lib/methods/power';
import { permanova } from '../../app/src/lib/stats/diversity';
const N = 40, m = 2 * N, ns = [5, 10, 20, 30, 40], A = [...Array(N).keys()], B = A.map((i) => i + N);
const rows = ['effect\tpilot\tn\tbefore\tafter\tR2'], full = ['F\tR2\tp'];
[0, 0.5, 0.8].forEach((effect, k) => {
  const buf = readFileSync(`work/pilots_${k + 1}.bin`), v = new Float64Array(buf.buffer, buf.byteOffset, buf.length / 8);
  for (let q = 0; q < v.length / (m * m); q++) {
    const D = Array.from({ length: m }, (_, i) => Array.from(v.subarray((q * m + i) * m, (q * m + i + 1) * m)));
    const f = permanova(D, [...A.map(() => 'A'), ...B.map(() => 'B')], 999, q + 1);
    full.push([f.F, f.R2, f.p].join('\t'));
    // until 2026-12-31 the page counted p < 0.05, which with 99 permutations is p <= 0.04
    const before = permanovaPower(D, A, B, ns, 40, 99, 0.045, q + 1), after = permanovaPower(D, A, B, ns, 40, 99, 0.05, q + 1);
    after.forEach((r, i) => rows.push([effect, q + 1, r.n, before[i].power, r.power, r.meanR2].join('\t')));
  }
});
writeFileSync('work/permanova_madame.tsv', rows.join('\n') + '\n');
writeFileSync('work/permanova_f.tsv', full.join('\n') + '\n');
