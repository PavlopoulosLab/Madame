// Write the six test tables, and three very small or unequal ones for reference.py, for the LEfSe comparison to validation/build/lefse/<name>.tsv:
// column 1 the lineage (ranks joined by |), then the relative abundances; the header holds the class of each sample.
// Real tables pass through the app's own processDataset with its default settings at genus rank.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { processDataset, groupsOf } from '../../app/src/lib/core/process';
import { defaultSettings } from '../../app/src/lib/core/defaults';
import type { Dataset } from '../../app/src/lib/core/types';
import { mulberry32, randNormal } from '../../app/src/lib/stats/stats';

const [exampleDir, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const write = (name: string, paths: string[][], rel: number[][], cls: string[]) => {
  writeFileSync(`${out}/${name}.tsv`, [['lineage', ...cls].join('\t'), ...paths.map((p, i) => [p.join('|'), ...rel[i]].join('\t'))].join('\n') + '\n');
  console.log(`${name}: ${paths.length} taxa, ${[...new Set(cls)].map((c) => `${cls.filter((x) => x === c).length} ${c}`).join(' / ')}`);
};

function real(name: string, file: string, field: string, A: string, B: string, keep?: (m: Record<string, string>) => boolean, perGroup = [Infinity, Infinity]) {
  const ds: Dataset = JSON.parse(readFileSync(`${exampleDir}/${file}.json`, 'utf8'));
  if (keep) {
    const ix = ds.samples.map((s, j) => (keep(ds.metadata[s] as Record<string, string>) ? j : -1)).filter((j) => j >= 0);
    ds.counts = ds.counts.map((r) => ix.map((j) => r[j])); ds.samples = ix.map((j) => ds.samples[j]);
  }
  const p = processDataset(ds, { ...defaultSettings(ds), rank: 'Genus', normalisation: 'relative', groupField: field, groupA: A, groupB: B });
  const g = groupsOf(ds, p.samples, field);
  const a = g.get(A)!.slice(0, perGroup[0]), b = g.get(B)!.slice(0, perGroup[1]), ix = [...a, ...b];
  write(name, p.lineage, p.rel.map((r) => ix.map((j) => r[j])), ix.map((_, k) => (k < a.length ? A : B)));
}
real('crc_zeller', 'crc_zeller', 'Group', 'Control', 'CRC');
real('smokers', 'smokers', 'smoker', 'nonsmoker', 'smoker');
real('dietswap', 'dietswap', 'nationality', 'AAM', 'AFR', (m) => String(m.timepoint) === '1');
// small groups: the first five baseline subjects of each group
real('dietswap_5v5', 'dietswap', 'nationality', 'AAM', 'AFR', (m) => String(m.timepoint) === '1', [5, 5]);
// very small and very unequal groups, for reference.py
real('dietswap_3v3', 'dietswap', 'nationality', 'AAM', 'AFR', (m) => String(m.timepoint) === '1', [3, 3]);
real('dietswap_21v4', 'dietswap', 'nationality', 'AAM', 'AFR', (m) => String(m.timepoint) === '1', [21, 4]);
real('crc_88v5', 'crc_zeller', 'Group', 'Control', 'CRC', undefined, [88, 5]);

/** Log-normal genera in a 6-rank tree (3 phyla, 3 families per phylum, 5 genera per family = 45 genera); changes on the log scale in class B. */
function simulate(name: string, seed: number, nA: number, nB: number, change: (g: number) => number, fixed: { a: number; b: number }[] = [], absentInA: number[] = []) {
  const rng = mulberry32(seed), n = nA + nB, G = 45;
  const paths = Array.from({ length: G }, (_, g) => { const p = Math.floor(g / 15), f = Math.floor(g / 5); return ['Bacteria', `Phylum${p}`, `Class${p}`, `Order${f}`, `Family${f}`, `Genus${g}`]; });
  const raw = Array.from({ length: G }, (_, g) => {
    const mu = 1.5 * randNormal(rng);
    return Array.from({ length: n }, (_, j) => { const z = Math.exp(mu + 0.8 * randNormal(rng) + (j >= nA ? change(g) : 0)); return rng() < 0.1 || (j < nA && absentInA.includes(g)) ? 0 : z; });
  });
  const rel = raw.map((r) => r.map((v, j) => { const share = 1 - fixed.reduce((s, x) => s + (j < nA ? x.a : x.b), 0); return (v / raw.reduce((s, q) => s + q[j], 0)) * share; }));
  fixed.forEach((x, k) => { paths.push(['Bacteria', 'PhylumFixed', 'ClassFixed', 'OrderFixed', 'FamilyFixed', `GenusFixed${k}`]); rel.push(Array.from({ length: n }, (_, j) => (j < nA ? x.a : x.b))); });
  write(name, paths, rel, Array.from({ length: n }, (_, j) => (j < nA ? 'A' : 'B')));
}
// known changes: genera 0-4 (a whole family) up, 20-22 down, in 30 v 30
simulate('sim_known', 11, 30, 30, (g) => (g < 5 ? 1.5 : g >= 20 && g < 23 ? -1.5 : 0));
// constant features: genera 7 and 33 absent from class A; two genera with the same value in every sample of a class; 8 v 8
simulate('sim_constant', 12, 8, 8, (g) => (g < 5 ? 1.5 : 0), [{ a: 0.01, b: 0.03 }, { a: 0.002, b: 0.001 }], [7, 33]);
