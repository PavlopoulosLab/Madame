// Hartung-Knapp fits of MADAME for knha_ref.R: 200 new random meta-analyses, four hand-made edge
// cases, two sets on which plain Fisher scoring does not converge, and the 57 taxa of the simulated IBD cohorts.
import { writeFileSync } from 'node:fs';
import { cohortDataset, COHORT_COUNT } from '../../app/src/data/multicohort';
import { predictionInterval } from '../../app/src/lib/methods/explorers';
import { metaAnalyse, rma, studyEffects, type RMA } from '../../app/src/lib/methods/meta';
import { mulberry32, randNormal } from '../../app/src/lib/stats/stats';

const num = (x: number) => String(+x.toPrecision(12));
const result = (f: RMA) => [f.est, f.se, f.ci[0], f.ci[1], f.p, f.tau2, ...(predictionInterval(f) ?? [NaN, NaN])].map((x) => (Number.isNaN(x) ? 'NA' : num(x)));
const cases: { set: string; y: number[]; v: number[] }[] = [];
const rng = mulberry32(4711);
for (const k of [2, 3, 5, 8, 15]) for (const tau of [0, 0.5]) for (let i = 0; i < 20; i++) {
  const v = Array.from({ length: k }, () => +(0.02 + rng() * 0.4).toFixed(4));
  cases.push({ set: `random_tau${tau}`, y: v.map((x) => +(0.3 + tau * randNormal(rng) + Math.sqrt(x) * randNormal(rng)).toFixed(4)), v });
}
cases.push({ set: 'edge_close', y: [0.5, 0.51], v: [0.1, 0.2] }, { set: 'edge_spread', y: [-3, 0, 4], v: [0.01, 0.02, 0.01] },
  { set: 'edge_unequal_weights', y: [0.2, 0.9, -0.4], v: [0.0001, 1, 4] }, { set: 'edge_zero_mean', y: [-1, 1], v: [0.1, 0.1] });
// Fisher scoring swings around the REML maximum here and never settles
cases.push({ set: 'hard_reml', y: [0.623, 0.436, 0.1678, 0.4495, 0.905, -0.0909, 0.3589, 0.0508, 0.6864, 0.3329], v: [0.1588, 0.0859, 0.276, 0.3319, 0.3565, 0.0463, 0.2101, 0.26, 0.3305, 0.1375] },
  { set: 'hard_reml', y: [0.2352, 0.1666, 0.7644, -0.2496, 0.1803, -0.737, -0.0018, 0.8237, -0.2352, -0.1721, 0.4092, 0.1116, -0.2563, -0.0018, -0.4632, 0.3446, 0.3444, -0.2964, 0.095, 0.1176], v: [0.2261, 0.0556, 0.386, 0.2546, 0.1494, 0.3343, 0.0865, 0.3238, 0.1122, 0.1469, 0.0256, 0.2899, 0.0318, 0.1094, 0.3012, 0.1461, 0.1189, 0.1323, 0.0886, 0.1587] });
const out = [['case', 'set', 'method', 'test', 'y', 'v', 'est', 'se', 'ci_lb', 'ci_ub', 'p', 'tau2', 'pi_lb', 'pi_ub'].join('\t')];
cases.forEach((c, i) => { for (const method of ['REML', 'DL'] as const) for (const test of ['z', 'knha'] as const) out.push([i, c.set, method, test, method === 'REML' && test === 'z' ? c.y.join(',') : '', method === 'REML' && test === 'z' ? c.v.join(',') : '', ...result(rma(c.y, c.v, method, test))].join('\t')); });
writeFileSync('meta/knha_random.tsv', out.join('\n') + '\n');

const settings = { rank: 'Genus', minPrevalence: 0, minRelAbundance: 0, minDepth: 1000, normalisation: 'relative', groupField: 'diagnosis', groupA: 'Control', groupB: 'IBD', alpha: 0.05, topN: 15 } as any;
const eff = Array.from({ length: COHORT_COUNT }, (_, k) => studyEffects({ id: `s${k}`, name: `C${k + 1}`, ds: cohortDataset(k), field: 'diagnosis', a: 'Control', b: 'IBD' }, settings, 'linda'));
const pipe = [['taxon', 'method', 'test', 'est', 'se', 'ci_lb', 'ci_ub', 'p', 'tau2', 'pi_lb', 'pi_ub', 'q', 'robust'].join('\t')];
for (const method of ['REML', 'DL'] as const) for (const test of ['z', 'knha'] as const) {
  const rows = metaAnalyse(eff, 'Genus', method, 2, 0.1, test);
  rows.forEach((r) => pipe.push([r.taxon, method, test, ...result(r.fit), num(r.q), r.robust ?? 'NA'].join('\t')));
  const sig = rows.filter((r) => r.q < 0.05);
  console.log(`${method} ${test}: ${rows.length} taxa, k = 2/3/4: ${[2, 3, 4].map((k) => rows.filter((r) => r.k === k).length).join('/')}, FDR < 0.05: ${sig.length}, of them robust: ${sig.filter((r) => r.robust).length}, tau2 = 0: ${rows.filter((r) => r.fit.tau2 === 0).length}`);
}
writeFileSync('meta/knha_pipeline.tsv', pipe.join('\n') + '\n');
