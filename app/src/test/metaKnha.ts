// Random-effects pooling with the z-test and the Hartung-Knapp test against metafor 5.2.1 (validation/meta/knha_ref.R has the
// large comparison). The prediction interval is predict(fit, predtype = "Riley"): t with k - 2 df for both tests.
import { strict as assert } from 'node:assert';
import { predictionInterval } from '../lib/methods/explorers';
import { rma, type PoolTest } from '../lib/methods/meta';

const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a}, expected ${b}`);
// name, effects, variances, tau2 estimator, test, [estimate, SE, CI low, CI high, p, tau2], prediction interval
const REF: [string, number[], number[], 'REML' | 'DL', PoolTest, number[], number[] | null][] = [
  ['two', [0.2, 0.9], [0.05, 0.1], 'REML', 'z', [0.5142857143, 0.3481730745, -0.1681209721, 1.196692401, 0.1396493986, 0.17], null],
  ['two', [0.2, 0.9], [0.05, 0.1], 'REML', 'knha', [0.5142857143, 0.3481730745, -3.909672654, 4.938244082, 0.3788680667, 0.17], null],
  ['two', [0.2, 0.9], [0.05, 0.1], 'DL', 'z', [0.5142857143, 0.3481730745, -0.1681209721, 1.196692401, 0.1396493986, 0.17], null],
  ['two', [0.2, 0.9], [0.05, 0.1], 'DL', 'knha', [0.5142857143, 0.3481730745, -3.909672654, 4.938244082, 0.3788680667, 0.17], null],
  ['spread', [-3, 0, 4], [0.01, 0.02, 0.01], 'REML', 'z', [0.3334233511, 2.028127741, -3.641633978, 4.30848068, 0.8694165933, 12.32657487], [-51.18530456, 51.85215126]],
  ['spread', [-3, 0, 4], [0.01, 0.02, 0.01], 'REML', 'knha', [0.3334233511, 2.02785757, -8.391743557, 9.058590259, 0.8845143557, 12.32657487], [-51.18358752, 51.85043422]],
  ['spread', [-3, 0, 4], [0.01, 0.02, 0.01], 'DL', 'z', [0.3334055811, 2.263907528, -4.103771638, 4.770582801, 0.8829189389, 15.3625], [-57.17923015, 57.84604131]],
  ['spread', [-3, 0, 4], [0.01, 0.02, 0.01], 'DL', 'knha', [0.3334055811, 2.027804262, -8.391531961, 9.058343123, 0.8845174332, 15.3625], [-55.73896237, 56.40577353]],
  ['flat', [0.31, 0.42, 0.28, 0.5], [0.1, 0.2, 0.05, 0.3], 'REML', 'z', [0.3252173913, 0.1615145706, 0.008654649916, 0.6417801327, 0.04405697765, 0], [-0.3697237169, 1.020158499]],
  ['flat', [0.31, 0.42, 0.28, 0.5], [0.1, 0.2, 0.05, 0.3], 'REML', 'knha', [0.3252173913, 0.04064229129, 0.1958754816, 0.4545593011, 0.004073711927, 0], [0.1503477257, 0.5000870569]],
  ['flat', [0.31, 0.42, 0.28, 0.5], [0.1, 0.2, 0.05, 0.3], 'DL', 'z', [0.3252173913, 0.1615145706, 0.008654649916, 0.6417801327, 0.04405697765, 0], [-0.3697237169, 1.020158499]],
  ['flat', [0.31, 0.42, 0.28, 0.5], [0.1, 0.2, 0.05, 0.3], 'DL', 'knha', [0.3252173913, 0.04064229129, 0.1958754816, 0.4545593011, 0.004073711927, 0], [0.1503477257, 0.5000870569]],
  ['five', [0.8, 1.4, -0.2, 0.6, 2.1], [0.04, 0.09, 0.12, 0.2, 0.07], 'REML', 'z', [0.9622579178, 0.3886879688, 0.2004434977, 1.724072338, 0.01329914411, 0.6551444202], [-1.895257691, 3.819773526]],
  ['five', [0.8, 1.4, -0.2, 0.6, 2.1], [0.04, 0.09, 0.12, 0.2, 0.07], 'REML', 'knha', [0.9622579178, 0.3875343403, -0.1137099045, 2.03822574, 0.06799027511, 0.6551444202], [-1.893670328, 3.818186163]],
  ['five', [0.8, 1.4, -0.2, 0.6, 2.1], [0.04, 0.09, 0.12, 0.2, 0.07], 'DL', 'z', [0.9637063054, 0.3760033595, 0.2267532627, 1.700659348, 0.01037643422, 0.6068889864], [-1.789187953, 3.716600563]],
  ['five', [0.8, 1.4, -0.2, 0.6, 2.1], [0.04, 0.09, 0.12, 0.2, 0.07], 'DL', 'knha', [0.9637063054, 0.3875314757, -0.1122535636, 2.039666174, 0.0677173096, 0.6068889864], [-1.805332217, 3.732744828]],
];
for (const [name, y, v, method, test, ref, pi] of REF) {
  const f = rma(y, v, method, test), what = `${name} ${method} ${test}`;
  [f.est, f.se, ...f.ci, f.p, f.tau2].forEach((x, i) => near(x, ref[i], i === 2 || i === 3 ? 1e-6 : 1e-7, `${what} [${i}]`));
  assert.equal(f.test, test);
  const got = predictionInterval(f);
  if (!pi) assert.equal(got, null);
  else pi.forEach((x, i) => near(got![i], x, 1e-6, `${what} prediction interval`));
}
assert.ok(REF.some(([name, , , , , ref]) => name === 'flat' && ref[5] === 0)); // tau2 = 0 is covered

// the z-test stays the default, and changing the test changes neither the estimate nor the heterogeneity
{
  const y = [0.8, 1.4, -0.2, 0.6, 2.1], v = [0.04, 0.09, 0.12, 0.2, 0.07], z = rma(y, v), h = rma(y, v, 'REML', 'knha');
  assert.deepEqual(z, rma(y, v, 'REML', 'z'));
  assert.deepEqual([h.est, h.tau2, h.I2, h.Q, h.Qp, h.k], [z.est, z.tau2, z.I2, z.Q, z.Qp, z.k]);
}
// one study, or studies with identical effects: the adjustment is undefined and the z-test is kept
for (const [y, v] of [[[0.3], [0.1]], [[0.3, 0.3, 0.3], [0.1, 0.2, 0.3]]]) {
  const h = rma(y, v, 'REML', 'knha');
  assert.equal(h.test, 'z');
  assert.deepEqual(h, rma(y, v));
}
// Fisher scoring alone swings around this maximum for ever (metafor stops with an error unless its steps are halved)
{
  const f = rma([0.623, 0.436, 0.1678, 0.4495, 0.905, -0.0909, 0.3589, 0.0508, 0.6864, 0.3329], [0.1588, 0.0859, 0.276, 0.3319, 0.3565, 0.0463, 0.2101, 0.26, 0.3305, 0.1375]);
  near(f.tau2, 0.01412353503, 1e-8, 'REML that does not settle');
  near(f.p, 0.02916886691, 1e-8, 'p of REML that does not settle');
}
// here the restricted likelihood has a local maximum at tau2 = 0.0731 and a higher one at 0, which metafor also returns
{
  const f = rma([1.1563, 0.0935, 0.1924, 0.6715, -1.3971, 0.2781, 0.2793, 1.0112, 0.7198, 0.9039], [0.3735, 0.06, 0.063, 0.2033, 0.2957, 0.0262, 0.369, 0.3118, 0.3071, 0.272]);
  assert.equal(f.tau2, 0);
  near(f.p, 0.006285497, 1e-8, 'p with the higher maximum at 0');
}
console.log('Meta-analysis: z-test, Hartung-Knapp test and prediction interval agree with metafor');
