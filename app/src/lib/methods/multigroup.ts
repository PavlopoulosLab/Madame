// More than two groups: a global test per taxon with all pairwise contrasts, global and pairwise PERMANOVA, and a
// group × time test for repeated measures.
//   Global: Kruskal–Wallis on CLR values, Benjamini–Hochberg across taxa.
//   Pairwise: Wilcoxon rank-sum for every pair of groups, BH across taxa within each pair; effect = log2 ratio of mean
//   relative abundances.
//   Group × time: each subject's trend is summarised by the least-squares slope of CLR against time; slopes are then
//   compared between groups (Kruskal–Wallis), a summary-statistic approach that respects repeated measures without a
//   mixed model (Matthews et al. 1990, BMJ).
import { bh, kruskalWallis, mannWhitney } from '../stats/stats';
import { permanova } from '../stats/diversity';
import { reportProgress, subProgress } from '../progress';
import { isMissing } from '../core/missing';

export interface PairResult { a: string; b: string; fc: number[]; p: number[]; q: number[] }
export interface MultiGroupResult { levels: string[]; pGlobal: number[]; qGlobal: number[]; means: number[][]; pairs: PairResult[] }

export function multiGroup(clr: number[][], rel: number[][], groups: Record<string, number[]>): MultiGroupResult {
  const levels = Object.keys(groups).filter((l) => !isMissing(l) && groups[l].length >= 2);
  // a taxon without a read in the compared groups is the same in all of them (p = 1); its CLR values only follow the sequencing depth
  const found = (i: number, ...names: string[]) => names.some((l) => groups[l].some((j) => rel[i][j] > 0));
  const pGlobal = clr.map((row, i) => (found(i, ...levels) ? kruskalWallis(levels.map((l) => groups[l].map((j) => row[j]))).p : 1));
  const means = rel.map((row) => levels.map((l) => groups[l].reduce((s, j) => s + row[j], 0) / groups[l].length));
  const pairs: PairResult[] = [];
  for (let i = 0; i < levels.length; i++) for (let k = i + 1; k < levels.length; k++) {
    const a = levels[i], b = levels[k];
    const p = clr.map((row, i) => (found(i, a, b) ? mannWhitney(groups[a].map((j) => row[j]), groups[b].map((j) => row[j])).p : 1));
    const fc = means.map((m) => Math.log2((m[k] + 1e-6) / (m[i] + 1e-6)));
    pairs.push({ a, b, fc, p, q: bh(p) });
  }
  return { levels, pGlobal, qGlobal: bh(pGlobal), means, pairs };
}

/** Global and pairwise PERMANOVA (BH-adjusted pairwise p-values). */
export function pairwisePermanova(D: number[][], labels: string[], perms: number) {
  const levels = [...new Set(labels)].filter((l) => !isMissing(l) && labels.filter((x) => x === l).length >= 2);
  const keepAll = labels.map((l, i) => (levels.includes(l) ? i : -1)).filter((i) => i >= 0);
  const sub = (idx: number[]) => idx.map((i) => idx.map((j) => D[i][j]));
  // one slot of the progress range per test (global + pairs), so permanova's own progress does not reset the bar
  const total = 1 + (levels.length * (levels.length - 1)) / 2;
  const global = subProgress(0, 1 / total, () => permanova(sub(keepAll), keepAll.map((i) => labels[i]), perms));
  const pairs: { a: string; b: string; R2: number; F: number; p: number; q: number }[] = [];
  for (let i = 0; i < levels.length; i++) for (let k = i + 1; k < levels.length; k++) {
    const idx = labels.map((l, j) => (l === levels[i] || l === levels[k] ? j : -1)).filter((j) => j >= 0);
    const done = 1 + pairs.length;
    const r = subProgress(done / total, (done + 1) / total, () => permanova(sub(idx), idx.map((j) => labels[j]), perms, 7 + i * 31 + k));
    pairs.push({ a: levels[i], b: levels[k], R2: r.R2, F: r.F, p: r.p, q: NaN });
    reportProgress((1 + pairs.length) / total);
  }
  // a pair without a test (identical samples) must not raise the q-values of the others
  const tested = pairs.filter((x) => Number.isFinite(x.p)), q = bh(tested.map((x) => x.p));
  tested.forEach((x, i) => (x.q = q[i]));
  return { levels, global, pairs };
}

/** Per-subject slopes of CLR against time, compared between groups. `rel`, when given, leaves out taxa without a read in these samples:
 * their CLR values only follow the sequencing depth. */
export function groupByTime(clr: number[][], subjectOf: string[], timeOf: number[], groupOf: string[], rel?: number[][]) {
  const subjects = [...new Set(subjectOf.filter((s, j) => !isMissing(s) && Number.isFinite(timeOf[j])))];
  const idx = subjects.map((s) => subjectOf.map((x, j) => (x === s && Number.isFinite(timeOf[j]) ? j : -1)).filter((j) => j >= 0)).map((v, k) => ({ s: subjects[k], v }));
  // a subject whose samples lie in several groups belongs to none of them: its trend cannot be given to one
  const grpOfSubject = (v: number[]) => { const g = [...new Set(v.map((j) => groupOf[j]).filter((x) => !isMissing(x)))]; return g.length === 1 ? g[0] : ''; };
  const usable = idx.filter((x) => new Set(x.v.map((j) => timeOf[j])).size >= 2 && !isMissing(grpOfSubject(x.v)));
  const levels = [...new Set(usable.map((x) => grpOfSubject(x.v)))];
  const slopeOf = (row: number[], v: number[]) => {
    const t = v.map((j) => timeOf[j]), y = v.map((j) => row[j]);
    const mt = t.reduce((a, b) => a + b, 0) / t.length, my = y.reduce((a, b) => a + b, 0) / y.length;
    const sxx = t.reduce((s, x) => s + (x - mt) ** 2, 0);
    return sxx > 0 ? t.reduce((s, x, i) => s + (x - mt) * (y[i] - my), 0) / sxx : NaN;
  };
  const rows = clr.map((row, i) => {
    const sl = (rel && !usable.some((x) => x.v.some((j) => rel[i][j] > 0)) ? [] : usable).map((x) => ({ g: grpOfSubject(x.v), s: slopeOf(row, x.v) })).filter((x) => Number.isFinite(x.s));
    const by = levels.map((l) => sl.filter((x) => x.g === l).map((x) => x.s));
    const p = by.filter((g) => g.length >= 2).length >= 2 ? kruskalWallis(by.filter((g) => g.length >= 2)).p : NaN;
    return { slopes: by, mean: by.map((g) => (g.length ? g.reduce((a, b) => a + b, 0) / g.length : NaN)), p };
  });
  const q = bh(rows.map((r) => (Number.isFinite(r.p) ? r.p : 1)));
  return { levels, nSubjects: usable.length, rows: rows.map((r, i) => ({ ...r, q: Number.isFinite(r.p) ? q[i] : NaN })) };
}
