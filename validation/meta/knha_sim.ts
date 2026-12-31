// Type I error and power of the two tests of the pooled effect (REML), with fixed settings and seed.
// Per study: known variance v ~ U(0.02, 0.42) (the range of rma_check.ts), effect ~ N(mu, tau^2), estimate ~ N(effect, v).
import { writeFileSync } from 'node:fs';
import { rma } from '../../app/src/lib/methods/meta';
import { mulberry32, randNormal } from '../../app/src/lib/stats/stats';
const N = 20000, out = ['k\ttau\tmean_I2\terror_z\terror_knha\tpower_z\tpower_knha\tknha_CI_narrower\tknha_sig_only'];
for (const k of [2, 3, 4, 5, 7, 10, 20]) for (const tau of [0, 0.2, 0.5]) {
  const rng = mulberry32(2026 + 100 * k + Math.round(10 * tau));
  let I2 = 0, narrow = 0, only = 0; const hit = { z0: 0, h0: 0, z1: 0, h1: 0 };
  for (let r = 0; r < N; r++) {
    const v = Array.from({ length: k }, () => 0.02 + rng() * 0.4);
    const y = v.map((x) => tau * randNormal(rng) + Math.sqrt(x) * randNormal(rng));
    const z = rma(y, v, 'REML', 'z'), h = rma(y, v, 'REML', 'knha');
    I2 += z.I2; hit.z0 += +(z.p < 0.05); hit.h0 += +(h.p < 0.05); only += +(h.p < 0.05 && z.p >= 0.05);
    narrow += +(h.ci[1] - h.ci[0] < z.ci[1] - z.ci[0]);
    const y1 = y.map((x) => x + 0.5);
    hit.z1 += +(rma(y1, v, 'REML', 'z').p < 0.05); hit.h1 += +(rma(y1, v, 'REML', 'knha').p < 0.05);
  }
  out.push([k, tau, (I2 / N).toFixed(1), ...[hit.z0, hit.h0, hit.z1, hit.h1, narrow, only].map((x) => (x / N).toFixed(4))].join('\t'));
}
writeFileSync('meta/knha_sim.tsv', out.join('\n') + '\n');
console.log(out.join('\n'));
