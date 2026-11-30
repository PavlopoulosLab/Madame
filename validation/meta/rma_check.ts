import { writeFileSync } from 'node:fs';
import { rma } from '../../app/src/lib/methods/meta';
import { mulberry32, randNormal } from '../../app/src/lib/stats/stats';
const rng = mulberry32(77);
const out: string[] = ['case\tmethod\ty\tv\test\tse\ttau2\tI2\tQ\tp'];
for (let c = 0; c < 200; c++) {
  const k = 2 + Math.floor(rng() * 9);
  const tau = c % 3 === 0 ? 0 : rng() * 0.8;
  const v = Array.from({ length: k }, () => 0.02 + rng() * 0.4);
  const y = v.map((vi) => 0.5 * (rng() - 0.5) + tau * randNormal(rng) + Math.sqrt(vi) * randNormal(rng));
  for (const m of ['REML', 'DL'] as const) { const f = rma(y, v, m); out.push([c, m, y.join(','), v.join(','), f.est, f.se, f.tau2, f.I2, f.Q, f.p].join('\t')); }
}
writeFileSync('meta/rma_madame.tsv', out.join('\n'));
