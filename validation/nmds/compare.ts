// NMDS stress of MADAME (the app code) on the Bray-Curtis distances of four published example datasets.
// Writes the distance matrices for nmds/reference.R, which runs vegan's metaMDS on the same matrices.
// Usage (in validation/): ../app/node_modules/.bin/esbuild nmds/compare.ts --bundle --platform=node --format=esm --outfile=build/nmds.mjs && node build/nmds.mjs && Rscript nmds/reference.R
import { readFileSync, writeFileSync } from 'node:fs';
import { nmds } from '../../app/src/lib/stats/nmds';

const out = ['dataset\tsamples\tmadame_stress'];
for (const name of ['dietswap', 'crc_zeller', 'globalpatterns', 'twins']) {
  const j = JSON.parse(readFileSync(`../app/public/examples/${name}.json`, 'utf8')) as { samples: string[]; counts: number[][] };
  const n = j.samples.length;
  const prop = j.samples.map((_, s) => { const v = j.counts.map((r) => r[s]), t = v.reduce((a, b) => a + b, 0); return v.map((x) => x / t); });
  const D = prop.map((a) => prop.map((b) => a.reduce((u, x, i) => u + Math.abs(x - b[i]), 0) / 2)); // Bray-Curtis on proportions
  writeFileSync(`build/nmds_${name}.tsv`, D.map((r) => r.join('\t')).join('\n'));
  // the same number of starts and iterations as the app (workers/tasks.ts)
  const r = nmds(D, 2, { tries: n > 300 ? 3 : n > 100 ? 10 : 30, iters: n > 300 ? 100 : 200 });
  out.push(`${name}\t${n}\t${r.stress.toFixed(4)}`);
}
writeFileSync('nmds/madame.tsv', out.join('\n') + '\n');
console.log(out.join('\n'));
