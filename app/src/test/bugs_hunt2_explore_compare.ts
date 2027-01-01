// Explore and Compare: the direction of a clade with equal medians, two taxa of one name in a tree, colours that repeat,
// taxa that no method could test, and sentences that did not fit what was done. Every block failed before its fix.
import { strict as assert } from 'node:assert';
import { defaultSettings } from '../lib/core/defaults';
import { processDataset } from '../lib/core/process';
import type { Dataset } from '../lib/core/types';
import { TWO_GROUP_METHODS, hitDirection, runDA, treeStats } from '../lib/methods/da';
import { d2k } from '../lib/stats/assoc';
import { repeatedText } from '../features/compare/Evidence';
import { rowsAre, rowsName, wasTested } from '../features/compare/wording';
import { neutralText } from '../features/explore/NeutralModel';
import { taxTree, type TaxNode } from '../features/explore/taxonomyTree';
import { unadjusted } from '../features/explore/diversityControls';
import { PALETTES, SHADES, TAXON_COLORS, shade } from '../ui/palette';
import { fixed } from '../ui/format';

// two groups of 20: "Often" is in 9 cases and no control (median 0 in both), "Gone" only in a third group
const samples = Array.from({ length: 50 }, (_, j) => `s${j}`), groupOf = (j: number) => (j < 20 ? 'Control' : j < 40 ? 'Case' : 'Other');
const features = ['Often', 'Gone', 'Dup1', 'Dup2', 'Base1', 'Base2', 'Base3', 'Base4'];
const level = (f: string, j: number) => (f === 'Often' ? (j >= 20 && j < 29 ? 40 : 0) : f === 'Gone' ? (j >= 40 ? 30 : 0) : 60 + ((f.charCodeAt(f.length - 1) * 31 + j * 17) % 23));
const ds: Dataset = {
  name: 'made', source: 'test', samples, features, counts: features.map((f) => samples.map((_, j) => level(f, j))), isRelative: false, notes: [],
  taxonomy: Object.fromEntries(features.map((f, i) => [f, ['Bacteria', 'P', 'C', 'O', `F${i}`, f.startsWith('Dup') ? 'Dup' : f, '']])),
  metaFields: ['group'], metadata: Object.fromEntries(samples.map((s, j) => [s, { group: groupOf(j) }])),
};
const st = { ...defaultSettings(ds), groupField: 'group', groupA: 'Control', groupB: 'Case', rank: 'Genus' as const, minPrevalence: 0, minDepth: 0 };
const proc = processDataset(ds, st), A = samples.map((_, j) => j).slice(0, 20), B = samples.map((_, j) => j).slice(20, 40);

// ---------- trees ----------
{
  const stats = treeStats(proc, A, B), often = stats.find((s) => s.name === 'Often')!, swapped = treeStats(proc, B, A).find((s) => s.name === 'Often')!;
  assert.equal(often.log2fc, 0);
  assert.ok(often.q < 0.05);
  assert.deepEqual([often.side, swapped.side], [1, -1]); // higher in Case, whichever group comes first
  assert.equal(stats.find((s) => s.name === 'Gone')!.side, 0); // in neither group
  // the app calls two genera of one name by different names, and the trees have to use these to select them
  const dup = proc.taxa.filter((t) => t.startsWith('Dup'));
  assert.equal(new Set(dup).size, 2);
  const leaves = stats.filter((s) => s.depth === proc.lineage[0].length - 1).map((s) => s.name);
  for (const t of proc.taxa) assert.ok(leaves.includes(t), `${t} has no leaf of its name`);
  const names: string[] = [], walk = (n: TaxNode): void => (n.children?.length ? n.children.forEach(walk) : void names.push(n.name));
  walk(taxTree(proc.lineage, proc.taxa.map(() => 1), proc.taxa));
  assert.deepEqual([...names].sort(), [...proc.taxa].sort());
}

// ---------- colours (the eye cannot tell 60 greys apart, so Grayscale is left out) ----------
for (const colors of [TAXON_COLORS, ...Object.entries(PALETTES).filter(([id]) => id !== 'grayscale').map(([, p]) => p.colors)]) {
  const all = Array.from({ length: colors.length * SHADES }, (_, k) => shade(colors, k));
  assert.deepEqual(all.slice(0, colors.length), [...colors]);
  assert.equal(new Set(all.map((c) => c.toLowerCase())).size, new Set(colors.map((c) => c.toLowerCase())).size * SHADES);
  assert.ok(all.every((c) => /^#[0-9a-f]{6}$/i.test(c)));
}

// ---------- taxa that no method could test ----------
{
  const methods = TWO_GROUP_METHODS, da = runDA(proc, A, B), gone = da.find((r) => r.taxon === 'Gone')!;
  assert.equal(wasTested(gone, methods), false);
  assert.equal(hitDirection(gone, methods, 0.05), 'ns');
  assert.ok(da.filter((r) => r !== gone).every((r) => wasTested(r, methods)));
}

// ---------- numbers and sentences ----------
assert.deepEqual([fixed(-0.001, 2), fixed(-0.006, 2), fixed(0, 2), fixed(-3.2, 0)], ['0.00', '-0.01', '0.00', '-3']);
assert.deepEqual([1, 2].map((n) => rowsName(ds, proc, n)), ['genus-level taxon', 'genus-level taxa']);
assert.deepEqual([1, 2].map((n) => rowsAre(ds, proc, n)), ['1 taxon is', '2 taxa are']);

const matrix = (filters: number, covariates: number, studies: number) => repeatedText({ filters: Array(filters).fill({}), covariates: Array(covariates).fill({}), studies: Array(studies).fill({}) } as unknown as Parameters<typeof repeatedText>[0]);
assert.equal(matrix(5, 0, 0), 'The comparison was repeated with other filters.');
assert.equal(matrix(5, 1, 2), 'The comparison was repeated with other filters, with one other field in the model and by study.');
assert.match(matrix(1, 0, 0), /^Nothing could be varied/);

{
  const taxon = (freq: number, lwr: number, upr: number, cls: 'above' | 'within' | 'below') => neutralText({ taxon: 't', index: 0, p: 0.1, freq, pred: (lwr + upr) / 2, lwr, upr, cls });
  const close = taxon(1, 0.9, 0.99998, 'above');
  assert.notEqual(close.freq, close.band.split('–')[1]); // it is above the band, and the digits say so
  assert.equal(taxon(0.5, 0.4, 0.6, 'within').freq, '50.0%');
}

// a group test beside a design formula whose main variable is a number
{
  const ctx = (numeric: boolean) => ({ st: { groupField: 'group', design: { main: numeric ? 'age' : 'group' } }, contrast: { numeric }, design: { d: { terms: [{ name: numeric ? 'age' : 'group' }, { name: 'sex' }] } } }) as unknown as Parameters<typeof unadjusted>[0];
  assert.equal(unadjusted(ctx(false)), ' Not adjusted for sex.');
  assert.equal(unadjusted(ctx(true)), ' This compares the groups, not the change with age of your design formula. Not adjusted for sex.');
}

// ---------- MiRKAT: rounding is not a negative eigenvalue ----------
{
  const pts = Array.from({ length: 30 }, (_, i) => [Math.sin(i * 7.1), Math.cos(i * 3.3), ((i * 37) % 11) / 11]);
  const D = pts.map((p) => pts.map((q) => Math.hypot(...p.map((v, k) => v - q[k]))));
  assert.equal(d2k(D).negEigen, 0);
  const broken = D.map((r, i) => r.map((v, j) => ((i === 0 && j === 1) || (i === 1 && j === 0) ? v + 5 : v))); // not a metric
  assert.ok(d2k(broken).negEigen > 0);
}
