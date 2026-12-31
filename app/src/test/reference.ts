// Fails when a method drifts from the R reference results stored in validation/ (vegan, phyloseq, picante, GUniFrac,
// SpiecEasi, mixOmics). The compare.ts scripts next to each reference print the full comparison; this one only asserts,
// and only values that do not depend on random draws. Run from app/: npm run test:reference
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { consensusRows, type MethodDef, type MethodResult } from '../lib/methods/da';
import { parseNewick } from '../lib/core/newick';
import { parseAbundanceTable } from '../lib/core/parse';
import type { Processed } from '../lib/core/types';
import { corTest, euclideanSamples, mantel, protest, scaleColumns, spls } from '../lib/methods/integration';
import { sparcc, sparccInner, variationMatrix } from '../lib/methods/sparcc';
import { distanceMatrix } from '../lib/stats/diversity';
import { betadisper, permdisp } from '../lib/stats/permdisp';
import { faithPD, matchTree, unifrac } from '../lib/stats/phylo';

const TOL = 1e-8;
const root = '../validation/';
const text = (f: string) => readFileSync(root + f, 'utf8').trimEnd();
const json = (f: string) => JSON.parse(text(f));
const table = (f: string) => text(f).split('\n').slice(1).map((l) => l.split('\t').slice(1).map(Number));
let checked = 0;
/** largest absolute difference between two vectors or matrices */
const gap = (a: number[] | number[][], b: number[] | number[][]): number => {
  assert.equal(a.length, b.length, 'different sizes');
  return a.reduce<number>((m, v, i) => { const d = Array.isArray(v) ? gap(v, b[i] as number[]) : Math.abs(v - (b[i] as number)); return Number.isNaN(d) ? NaN : Math.max(m, d); }, 0);
};
const same = (what: string, a: number[] | number[][], b: number[] | number[][], tol = TOL) => {
  const d = gap(a, b);
  assert.ok(d <= tol, `${what}: differs from R by ${d}`);
  checked++;
};
const close = (what: string, a: number, b: number) => same(what, [a / Math.max(1, Math.abs(b))], [b / Math.max(1, Math.abs(b))]);

// ---------- Bray–Curtis and PERMDISP against vegan ----------
const dispersion = json('permdisp/reference.json');
for (const [study, file] of Object.entries({ dietswap: 'dietswap', ibd_sim: 'ibd_sim', ibd_subtype: 'ibd_sim', smokers: 'smokers' })) {
  const R = dispersion[study], counts = table(`data/${file}_counts.tsv`);
  const total = counts[0].map((_, j) => counts.reduce((s, r) => s + r[j], 0));
  const rel = counts.map((r) => r.map((v, j) => v / total[j]));
  const D = distanceMatrix({ samples: R.samples, rel, clr: [] } as unknown as Processed, 'Bray–Curtis');
  same(`${study} Bray–Curtis`, D, R.D);
  const res = permdisp(D, R.group, 99, 1, { groups: R.levels, method: 'eigen' });
  same(`${study} PERMDISP eigenvalues`, res.eig, R.eig);
  same(`${study} distances to centroid`, res.distances, R.distances);
  same(`${study} distances to centroid, direct`, betadisper(D, R.group, { groups: R.levels, method: 'direct' }).distances, R.distances);
  same(`${study} mean distance per group`, res.groupMean, R.group_distances);
  close(`${study} PERMDISP F`, res.F, R.F);
  close(`${study} PERMDISP p`, res.pParam, R.p_param);
}

// ---------- UniFrac and Faith PD against phyloseq, GUniFrac and picante ----------
const phylo = json('phylo/reference.json');
const tree = parseNewick(text('phylo/gp_tree.nwk'));
const full = parseAbundanceTable(text('phylo/gp_otu.tsv'), 'GlobalPatterns');
for (const [key, ids] of [['full', null], ['sub', new Set(text('phylo/gp_bacteroidetes_ids.txt').split('\n'))]] as const) {
  const R = phylo[key];
  const keep = full.features.map((_, i) => i).filter((i) => !ids || ids.has(full.features[i]));
  const ds = { ...full, features: keep.map((i) => full.features[i]), counts: keep.map((i) => full.counts[i]) };
  const at = (R.samples as string[]).map((s) => ds.samples.indexOf(s)), m = matchTree(tree, ds);
  same(`${key} unweighted UniFrac`, unifrac(tree, m, ds, at, 'Unweighted UniFrac'), R.unweighted);
  same(`${key} weighted UniFrac`, unifrac(tree, m, ds, at, 'Weighted UniFrac'), R.weighted);
  same(`${key} generalised UniFrac`, unifrac(tree, m, ds, at, 'Generalised UniFrac (α=0.5)'), R.gunifrac);
  same(`${key} Faith PD`, faithPD(tree, m, ds, at), R.pd, 1e-4); // the reference is stored with four decimals
}

// ---------- SparCC against SpiecEasi ----------
const net = json('network/reference.json');
const counts = table('network/amgut_counts.tsv');
const depth = counts[0].map((_, k) => counts.reduce((a, r) => a + r[k] + 1, 0));
const fractions = depth.map((d, k) => counts.map((r) => (r[k] + 1) / d));
same('SparCC on fixed fractions', sparccInner(variationMatrix(fractions), 10, 0.1), net.inner);
const drawn = sparcc(counts, { iter: 20 }).flatMap((r, i) => r.slice(i + 1).map((v, j) => Math.abs(v - net.s1[i][i + 1 + j]))).sort((a, b) => a - b);
assert.ok(drawn[drawn.length >> 1] < 0.02 && drawn[drawn.length - 1] < 0.1, 'SparCC with random draws left the Monte Carlo range of SpiecEasi');

// ---------- correlations, Mantel, Procrustes and sPLS against R, vegan and mixOmics ----------
const omics = json('integration/reference.json');
const X = table('integration/gene.tsv'), Y = table('integration/lipid.tsv');
const column = (M: number[][], c: number) => M.map((r) => r[c]);
const flip = (M: number[][]) => M[0].map((_, c) => column(M, c));
for (const m of ['spearman', 'pearson'] as const) {
  const mine = (omics[m] as number[][]).map(([i, k]) => { const t = corTest(column(X, i), column(Y, k), m); return [t.r, t.p]; });
  same(`${m} correlation and p`, mine, (omics[m] as number[][]).map(([, , r, p]) => [r, p]));
}
const DX = euclideanSamples(flip(scaleColumns(X))), DY = euclideanSamples(flip(scaleColumns(Y)));
close('Mantel r, Pearson', mantel(DX, DY, 'pearson').r, omics.mantel_pearson[0]);
close('Mantel r, Spearman', mantel(DX, DY, 'spearman').r, omics.mantel_spearman[0]);
const fit = protest(omics.PX, omics.PY);
close('PROTEST r', fit.r, omics.protest[0]);
close('PROTEST m12²', fit.ss, omics.protest[1]);
const model = spls(X, Y, 2, [25, 25], [5, 5]);
for (const [what, mine, theirs] of [['loadings X', model.loadingsX, omics.spls_lx], ['loadings Y', model.loadingsY, omics.spls_ly], ['variates X', model.variatesX, omics.spls_vx], ['variates Y', model.variatesY, omics.spls_vy]] as [string, number[][], number[][]][]) {
  mine.forEach((a, h) => { // a component's sign is arbitrary
    const b = column(theirs, h), sign = Math.sign(a.reduce((s, v, i) => s + v * b[i], 0)) || 1;
    same(`sPLS ${what}, component ${h + 1}`, a.map((v) => sign * v), b, 1e-6);
  });
}
// ---------- robust rank aggregation, with ties and missing p-values, against base R ----------
for (const [i, c] of (json('rank_aggregation/reference.json') as { p: (number | null)[][]; rho: number[]; q: number[] }[]).entries()) {
  const defs: MethodDef[] = c.p[0].map((_, m) => ({ id: `m${m}`, name: '', short: '', desc: '' })), taxa = c.p.map((_, t) => `t${t}`);
  const res = Object.fromEntries(defs.map((d, m) => [d.id, c.p.map((r): MethodResult => ({ effect: 1, p: r[m] ?? NaN, q: r[m] ?? NaN }))]));
  const proc = { taxa, samples: ['a'], lineage: taxa.map((t) => [t]), rel: taxa.map(() => [1]) } as unknown as Processed, none = taxa.map(() => 0);
  const rows = consensusRows(proc, defs, res, 0.05, none, none);
  same(`rank aggregation, case ${i + 1}`, rows.map((r) => [r.rra, r.rraQ]), c.rho.map((r, k) => [r, c.q[k]]), 1e-9);
}
console.log(`${checked} comparisons with R agree`);
