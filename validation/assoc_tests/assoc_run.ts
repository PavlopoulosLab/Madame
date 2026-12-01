// MADAME ANOSIM / MiRKAT (app/src/lib/stats/assoc.ts) vs vegan::anosim and MiRKAT::MiRKAT.
// Stage 1 (`dist`): process the tables with the app code and write the distance matrices + metadata the R reference reads.
// Stage 2 (`compare`, after assoc_ref.R): run the app code (a) with R's own permutations (exact p) and (b) with its own
// RNG and many permutations (p within Monte-Carlo error), and print the comparison.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseAbundanceTable, parseMetadata } from '../../app/src/lib/core/parse';
import { processDataset } from '../../app/src/lib/core/process';
import { distanceMatrix, type BasicDistance } from '../../app/src/lib/stats/diversity';
import { buildDesign } from '../../app/src/lib/stats/lm';
import { mulberry32 } from '../../app/src/lib/stats/stats';
import { anosim, assocTests, d2k, mirkat, sampleDistances, type DistSource } from '../../app/src/lib/stats/assoc';
import { parseNewick } from '../../app/src/lib/core/newick';
import { matchTree, unifrac, PHYLO_DISTANCES } from '../../app/src/lib/stats/phylo';
import type { Settings } from '../../app/src/lib/core/types';

const mode = process.argv[2];
const DATA = '../data';
const st: Settings = { rank: 'Genus', minPrevalence: 0, minRelAbundance: 0, minDepth: 0, normalisation: 'relative', groupField: 'group', groupA: '', groupB: '', alpha: 0.05, topN: 15 } as Settings;
const load = (name: string, metaFile: string) => {
  const ds = parseAbundanceTable(readFileSync(`${DATA}/${name}_counts.tsv`, 'utf8'));
  const md = parseMetadata(readFileSync(`${DATA}/${metaFile}`, 'utf8'));
  ds.metadata = md.metadata; ds.metaFields = md.fields;
  return { ds, p: processDataset(ds, st) };
};
const KS: BasicDistance[] = ['Bray–Curtis', 'Jaccard', 'Aitchison'];
const slug = (k: string) => k.replace('–', '').replace(/\W/g, '').toLowerCase();
const writeM = (f: string, M: ArrayLike<number>[], names: string[]) => writeFileSync(f, ['id\t' + names.join('\t'), ...M.map((r, i) => names[i] + '\t' + Array.from(r).map(String).join('\t'))].join('\n'));
const readM = (f: string) => readFileSync(f, 'utf8').trimEnd().split('\n').slice(1).map((l) => l.split('\t').slice(1).map(Number));

const ibd = load('ibd_sim', 'ibd_sim_meta.tsv');
const diet = load('dietswap', 'dietswap_groups.tsv');

if (mode === 'speed') {
  // main-thread cost of the card's Run at n = 1000 samples, 2000 taxa: building the worker arguments + structured clone;
  // then the worker-side basic distances
  const n = 1000, T = 2000, rng = mulberry32(3);
  const rel = Array.from({ length: T }, () => Array.from({ length: n }, () => (rng() < 0.4 ? rng() / T : 0)));
  const clr = rel.map((r) => r.map((v) => Math.log(v + 1e-6)));
  const U = Array.from({ length: n }, (_, j) => j);
  let t0 = performance.now();
  const cols = (m: number[][]) => m.map((r) => U.map((j) => r[j]));
  const src: DistSource = { n, rel: cols(rel), clr: cols(clr) };
  const t1 = performance.now();
  const cl = structuredClone({ src, kinds: KS });
  const t2 = performance.now();
  console.log(`main thread: build args ${(t1 - t0).toFixed(0)} ms, structured clone ${(t2 - t1).toFixed(0)} ms`);
  t0 = performance.now(); sampleDistances(cl.src, KS); console.log(`worker: Bray–Curtis + Jaccard + Aitchison ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  process.exit(0);
}
if (mode === 'dist') {
  for (const k of KS) writeM(`ibd_${slug(k)}.tsv`, distanceMatrix(ibd.p, k), ibd.p.samples);
  for (const k of ['Bray–Curtis', 'Jaccard'] as BasicDistance[]) writeM(`diet_${slug(k)}.tsv`, distanceMatrix(diet.p, k), diet.p.samples);
  writeFileSync('ibd_meta.tsv', ['sample\t' + ibd.ds.metaFields.join('\t'), ...ibd.p.samples.map((s) => s + '\t' + ibd.ds.metaFields.map((f) => ibd.ds.metadata[s][f]).join('\t'))].join('\n'));
  writeFileSync('diet_meta.tsv', ['sample\tgroup', ...diet.p.samples.map((s) => `${s}\t${diet.ds.metadata[s].group}`)].join('\n'));
  console.log(`wrote distances: ibd_sim ${ibd.p.samples.length} samples, dietswap ${diet.p.samples.length} samples`);
  process.exit(0);
}

const ref = JSON.parse(readFileSync('reference.json', 'utf8'));
const permsOf = (f: string) => readM(f).map((r) => r.map((v) => v - 1)); // R's 1-based indices
const ibdD = KS.map((k) => distanceMatrix(ibd.p, k));
const meta = (f: string) => ibd.p.samples.map((s) => ibd.ds.metadata[s][f]);
const out: string[] = [];
const log = (s: string) => { console.log(s); out.push(s); };
const md = (a: ArrayLike<number>, b: ArrayLike<number>) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };
const mcse = (p: number, N: number) => Math.sqrt((p * (1 - p)) / N);

// ---- kernels: D2K ----
for (let k = 0; k < KS.length; k++) {
  const K = d2k(ibdD[k]), R = readM(`K_${slug(KS[k])}.tsv`).flat();
  const scale = Math.max(...R.map(Math.abs));
  log(`D2K ${KS[k]}: max |K − MiRKAT::D2K| = ${md(K.K, R).toExponential(2)} (max |K| ${scale.toFixed(3)}); ${K.negEigen} negative eigenvalues set to 0 (${(K.negShare * 100).toFixed(1)}% of |λ|)`);
}

// covariates as the card builds them: buildDesign treatment coding, intercept dropped
const covX = (covs: { name: string; type: 'numeric' | 'categorical' }[]) => {
  const d = buildDesign(ibd.p.samples, ibd.ds.metadata, { main: covs[0], covariates: covs.slice(1), standardise: false });
  if (d.samples.length !== ibd.p.samples.length) throw new Error('missing covariates');
  return d.X.map((r) => r.slice(1));
};
const cases = [
  { id: 'bin', label: 'binary IBD vs Control ~ age + sex + country', type: 'D' as const, y: meta('diagnosis').map((v) => (v === 'IBD' ? 1 : 0)), X: covX([{ name: 'age', type: 'numeric' }, { name: 'sex', type: 'categorical' }, { name: 'country', type: 'categorical' }]) },
  { id: 'bin0', label: 'binary antibiotics_6m (no covariates)', type: 'D' as const, y: meta('antibiotics_6m').map((v) => (v === 'yes' ? 1 : 0)), X: null },
  { id: 'cont', label: 'continuous bmi ~ age + sex', type: 'C' as const, y: meta('bmi').map(Number), X: covX([{ name: 'age', type: 'numeric' }, { name: 'sex', type: 'categorical' }]) },
  { id: 'cont0', label: 'continuous age (no covariates)', type: 'C' as const, y: meta('age').map(Number), X: null },
];
for (const c of cases) {
  const R = ref.mirkat[c.id];
  const ex = mirkat(ibdD, c.y, c.X, c.type, permsOf(`perm_${c.id}.tsv`), 1, KS);
  log(`MiRKAT ${c.label} (n = ${ex.n}, ${ex.covariateDf} covariate df):`);
  ex.kernels.forEach((k, i) => log(`  ${k.name}: Q ${k.Q.toPrecision(10)} vs ${Number(R.Q[i]).toPrecision(10)} (rel diff ${(Math.abs(k.Q - R.Q[i]) / Math.abs(R.Q[i])).toExponential(1)}); R² ${k.R2.toPrecision(8)} vs ${Number(R.R2[i]).toPrecision(8)}; p (R's ${R.nperm} permutations) ${k.p} vs ${R.p[i]}`));
  log(`  omnibus p (R's permutations) ${ex.omnibusP} vs ${R.omnibus}`);
  const mc = mirkat(ibdD, c.y, c.X, c.type, R.nbig, 7, KS);
  mc.kernels.forEach((k, i) => log(`  MC ${k.name}: p ${k.p.toFixed(4)} (own RNG, ${R.nbig} perms) vs MiRKAT ${Number(R.pbig[i]).toFixed(4)} (seed 2, ${R.nbig}); |Δ| ${Math.abs(k.p - R.pbig[i]).toFixed(4)}, ${(Math.abs(k.p - R.pbig[i]) / Math.max(1e-12, Math.SQRT2 * mcse(R.pbig[i], R.nbig))).toFixed(2)} SE`));
  log(`  MC omnibus: p ${mc.omnibusP.toFixed(4)} vs ${Number(R.omnibig).toFixed(4)}; |Δ| ${Math.abs(mc.omnibusP - R.omnibig).toFixed(4)}, ${(Math.abs(mc.omnibusP - R.omnibig) / Math.max(1e-12, Math.SQRT2 * mcse(R.omnibig, R.nbig))).toFixed(2)} SE`);
}

// ---- ANOSIM ----
const an = [
  { id: 'ibd3_bray', label: 'ibd_sim subtype (Control/CD/UC), Bray–Curtis', D: ibdD[0], lab: meta('subtype') },
  { id: 'ibd2_jac', label: 'ibd_sim diagnosis, Jaccard', D: ibdD[1], lab: meta('diagnosis') },
  { id: 'ibd_country_ait', label: 'ibd_sim country (4 groups), Aitchison', D: ibdD[2], lab: meta('country') },
  { id: 'diet_bray', label: 'dietswap AAM vs AFR, Bray–Curtis', D: distanceMatrix(diet.p, 'Bray–Curtis'), lab: diet.p.samples.map((s) => diet.ds.metadata[s].group) },
  { id: 'diet_jac', label: 'dietswap AAM vs AFR, Jaccard (tied distances)', D: distanceMatrix(diet.p, 'Jaccard'), lab: diet.p.samples.map((s) => diet.ds.metadata[s].group) },
];
for (const a of an) {
  const R = ref.anosim[a.id];
  const ex = anosim(a.D, a.lab, permsOf(`perm_anosim_${a.id}.tsv`));
  const mc = anosim(a.D, a.lab, R.nbig, 7);
  const box = ex.classes.map((c) => { const i = R.box.names.indexOf(c.cls); return Math.max(md(c.q, R.box.stats[i]), Math.abs(c.out - R.box.nout[i])); });
  log(`ANOSIM ${a.label}: R ${ex.R.toPrecision(12)} vs vegan ${Number(R.R).toPrecision(12)} (|Δ| ${Math.abs(ex.R - R.R).toExponential(1)}); p (vegan's ${R.nperm} permutations) ${ex.p} vs ${R.p}; MC p ${mc.p.toFixed(4)} vs vegan ${Number(R.pbig).toFixed(4)} (${R.nbig} perms each, ${(Math.abs(mc.p - R.pbig) / Math.max(1e-12, Math.SQRT2 * mcse(R.pbig, R.nbig))).toFixed(2)} SE)`);
  log(`  rank boxes vs boxplot(dis.rank ~ class.vec) (plot.anosim), classes ${ex.classes.map((c) => c.cls).join('/')}: max |Δ| of stats and outlier counts ${Math.max(...box)} (${ex.classes.reduce((t, c) => t + c.out, 0)} outliers)`);
}
// ---- worker pipeline (assocTests): distances built from the columns the card sends, for a subset of samples ----
{
  const p = ibd.p, ds = ibd.ds, n = p.samples.length;
  // a deterministic binary tree over the features (UniFrac itself is validated in ../phylo; this checks the plumbing)
  const nw = (lo: number, hi: number, d: number): string => hi - lo === 1 ? `${ds.features[lo].replace(/[(),:;\s]/g, '_')}:${(0.1 + (lo % 7) / 10).toFixed(2)}` : `(${nw(lo, (lo + hi) >> 1, d + 1)},${nw((lo + hi) >> 1, hi, d + 1)}):${(0.05 * d + 0.01).toFixed(2)}`;
  const newick = nw(0, ds.features.length, 0) + ';';
  const dsT = { ...ds, features: ds.features.map((f) => f.replace(/[(),:;\s]/g, '_')) };
  const U = Array.from({ length: n }, (_, j) => j).filter((j) => j % 3 !== 1); // 2/3 of the samples
  const at = new Map(ds.samples.map((s, j) => [s, j])), sc = U.map((j) => at.get(p.samples[j])!);
  const cols = (m: number[][]) => m.map((r) => U.map((j) => r[j]));
  const src: DistSource = { n: U.length, rel: cols(p.rel), clr: cols(p.clr), phylo: { newick, features: dsT.features, taxonomy: ds.taxonomy, counts: ds.counts.map((r) => (r ? sc.map((j) => r[j]) : r)) } };
  const kinds = [...KS, ...PHYLO_DISTANCES];
  const t = parseNewick(newick), m = matchTree(t, dsT as typeof ds), allIdx = p.samples.map((s) => at.get(s)!);
  const full = kinds.map((k) => (KS as string[]).includes(k) ? distanceMatrix(p, k as BasicDistance) : unifrac(t, m, dsT as typeof ds, allIdx, k as (typeof PHYLO_DISTANCES)[number]));
  const sub = (M: number[][], idx: number[]) => idx.map((i) => idx.map((j) => M[i][j]));
  const aIdx = U.map((_, i) => i).filter((i) => i % 4 !== 0), mIdx = U.map((_, i) => i).filter((i) => i % 5 !== 0);
  const lab = meta('subtype'), y = meta('diagnosis').map((v) => (v === 'IBD' ? 1 : 0));
  const res = assocTests({ src, kinds, perms: 199, anosim: { idx: aIdx, labels: aIdx.map((i) => lab[U[i]]) }, mirkat: { idx: mIdx, y: mIdx.map((i) => y[U[i]]), X: null, type: 'D' } });
  const dA = res.anosim!.map((r, k) => { const d = anosim(sub(full[k], aIdx.map((i) => U[i])), aIdx.map((i) => lab[U[i]]), 199, 1); return Math.max(Math.abs(r.R - d.R), Math.abs(r.p - d.p)); });
  const dm = mirkat(full.map((M) => sub(M, mIdx.map((i) => U[i]))), mIdx.map((i) => y[U[i]]), null, 'D', 199, 1, kinds);
  const dM = res.mirkat!.kernels.map((k, i) => Math.max(Math.abs(k.Q - dm.kernels[i].Q) / Math.abs(dm.kernels[i].Q), Math.abs(k.p - dm.kernels[i].p)));
  log(`Worker pipeline (${kinds.length} distances incl. 3 UniFrac, ${U.length} of ${n} samples): ANOSIM max |Δ R|,|Δ p| vs full-matrix subset ${Math.max(...dA)}; MiRKAT max rel |Δ Q|,|Δ p| ${Math.max(...dM).toExponential(1)}, omnibus ${res.mirkat!.omnibusP} vs ${dm.omnibusP}; errors: ${res.anosimError ?? 'none'} / ${res.mirkatError ?? 'none'}`);
}
writeFileSync('compare.out', out.join('\n') + '\n');
