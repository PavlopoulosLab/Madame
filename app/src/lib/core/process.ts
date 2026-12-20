import { RANKS, type Dataset, type Processed, type Settings } from './types';
import { labelAt } from './taxonomy';
import { rarefy } from './rarefy';
export { rarefy };
import { absoluteMatrix, validLoad } from './absolute';

export function clrColumn(col: number[], pseudo: number): number[] {
  const logs = col.map((v) => Math.log(v + pseudo));
  const g = logs.reduce((s, x) => s + x, 0) / logs.length;
  return logs.map((l) => l - g);
}

// Walk rows in memory order while preserving the summation order for every sample.
export function columnTotals(rows: number[][], n: number): number[] {
  const sums = new Array<number>(n).fill(0);
  for (const row of rows) for (let j=0; j<n; j++) sums[j] += row[j];
  return sums;
}

/** Collapse to rank, filter samples/taxa, normalise. */
export function processDataset(ds: Dataset, st: Settings): Processed {
  const rankIdx = RANKS.indexOf(st.rank);
  // 1. drop shallow samples
  const depthAll = columnTotals(ds.counts, ds.samples.length);
  const minDepth = ds.isRelative ? 0 : st.minDepth;
  const keepS = ds.samples.map((_, j) => depthAll[j] >= minDepth && depthAll[j] > 0 &&
    (st.normalisation !== 'absolute' || validLoad(ds.sampleLoad?.[ds.samples[j]])));
  let samples = ds.samples.filter((_, j) => keepS[j]);
  const droppedSamples = ds.samples.filter((_, j) => !keepS[j]);
  const sIdx = ds.samples.map((_, j) => j).filter((j) => keepS[j]);

  // 2. collapse to rank
  const anyTax = ds.features.some((f) => ds.taxonomy[f]?.some((x) => x));
  const groups = new Map<string, { label: string; path: string[]; row: number[] }>();
  ds.features.forEach((f, i) => {
    const lin = ds.taxonomy[f] || ['', '', '', '', '', '', ''];
    const hasAny = lin.some((x) => x);
    // features without any lineage: "Unassigned" when the table has taxonomy elsewhere (e.g. MGnify's Root row), else keep the ID
    const { label, path } = hasAny ? labelAt(lin, rankIdx) : anyTax ? labelAt(['', '', '', '', '', '', ''], rankIdx) : { label: f, path: [...Array(rankIdx).fill('Unassigned'), f] };
    const key = path.join('|');
    let g = groups.get(key);
    if (!g) { g = { label, path, row: new Array(sIdx.length).fill(0) }; groups.set(key, g); }
    sIdx.forEach((j, k) => (g!.row[k] += ds.counts[i][j]));
  });
  let entries = [...groups.values()];
  const depth = columnTotals(entries.map(e=>e.row),samples.length);

  // 3. prevalence/abundance filter (on relative abundance)
  const before = entries.length;
  entries = entries.filter((e) => {
    let detected = 0;
    e.row.forEach((v, k) => { if (depth[k] > 0 && v / depth[k] > st.minRelAbundance) detected++; });
    return detected / Math.max(1, samples.length) >= st.minPrevalence && e.row.some((v) => v > 0);
  });
  const filtered: { lowCount?: number; lowVariance?: number } = {};
  // 3b. low-count filter (counts only): ≥ minCount reads in ≥ minCountPrev of samples
  if (st.minCount && !ds.isRelative) {
    const n0 = entries.length;
    const need = (st.minCountPrev ?? 0.2) * samples.length;
    entries = entries.filter((e) => { let n = 0; for (const v of e.row) if (v >= st.minCount!) n++; return n >= need; });
    filtered.lowCount = n0 - entries.length;
  }
  // 3c. low-variance filter: drop the least variable share by IQR, SD or CV of relative abundance
  if (st.varFilter && st.varDrop && entries.length > 10) {
    const stat = (e: { row: number[] }) => {
      const r = e.row.map((v, k) => (depth[k] > 0 ? v / depth[k] : 0));
      const m = r.reduce((a, b) => a + b, 0) / r.length;
      if (st.varFilter === 'iqr') { const s = [...r].sort((a, b) => a - b); const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]; return q(0.75) - q(0.25); }
      const sd = Math.sqrt(r.reduce((a, v) => a + (v - m) ** 2, 0) / Math.max(1, r.length - 1));
      return st.varFilter === 'sd' ? sd : m > 0 ? sd / m : 0;
    };
    const scored = entries.map((e) => ({ e, s: stat(e) })).sort((a, b) => a.s - b.s);
    const drop = Math.floor(scored.length * st.varDrop);
    const keep = new Set(scored.slice(drop).map((x) => x.e));
    entries = entries.filter((e) => keep.has(e));
    filtered.lowVariance = drop;
  }

  // unique labels
  const labelCount = new Map<string, number>();
  entries.forEach((e) => labelCount.set(e.label, (labelCount.get(e.label) || 0) + 1));
  const taxa = entries.map((e) => (labelCount.get(e.label)! > 1 ? `${e.label} (${e.path[Math.max(0, rankIdx - 1)]})` : e.label));

  // Filtering can remove every read in a previously valid sample.
  const remaining = entries.length === before ? depth : columnTotals(entries.map(e=>e.row),samples.length);
  const totals = remaining.filter((v) => v > 0);
  if (totals.length !== samples.length) {
    samples = samples.filter((sample, k) => {
      if (remaining[k] > 0) return true;
      droppedSamples.push(sample);
      return false;
    });
    for (const e of entries) e.row = e.row.filter((_, k) => remaining[k] > 0);
  }
  const rel = entries.map((e) => e.row.map((v, k) => v / totals[k]));
  // Relative input has no measured library size. Keep rare proportions intact.
  const counts = ds.isRelative ? rel : entries.map(e => e.row);
  // CLR with pseudocount 0.5 on counts, or half the minimum non-zero proportion for relative data
  // a loop, not Math.min(...array): spreading millions of values overflows the call stack on large tables
  let minNZ = 1;
  if (ds.isRelative) for (const r of rel) for (const v of r) if (v > 0 && v < minNZ) minNZ = v;
  // Accumulate log means in feature order without materialising a second transposed CLR table.
  const means = new Float64Array(samples.length);
  const pseudo = ds.isRelative ? minNZ / 2 : 0.5;
  const clr = (ds.isRelative ? rel : counts).map(row => row.map((v, j) => {
    const log = Math.log(v + pseudo);
    means[j] += log;
    return log;
  }));
  for (let j = 0; j < means.length; j++) means[j] /= clr.length;
  for (const row of clr) for (let j = 0; j < row.length; j++) row[j] -= means[j];

  let norm: number[][];
  if (st.normalisation === 'clr') norm = clr;
  else if (st.normalisation === 'none' && !ds.isRelative) norm = counts;
  else if (st.normalisation === 'rarefy' && !ds.isRelative) norm = rarefy(counts, totals.reduce((a, b) => Math.min(a, b), Infinity));
  else if (st.normalisation === 'absolute' && ds.sampleLoad) norm = absoluteMatrix(rel, counts, samples.map((s) => ds.sampleLoad![s] ?? NaN), !!st.absolute?.qmp, ds.isRelative);
  else norm = rel;

  return {
    rank: st.rank, samples, taxa, lineage: entries.map((e) => e.path), counts, rel, clr, norm,
    depth: totals, dropped: { samples: droppedSamples, taxa: before - entries.length }, filtered, isRelative: ds.isRelative,
  };
}

export function groupsOf(ds: Dataset, samples: string[], field: string): Map<string, number[]> {
  const m = new Map<string, number[]>();
  samples.forEach((s, j) => {
    const v = ds.metadata[s]?.[field] ?? 'NA';
    if (!m.has(v)) m.set(v, []);
    m.get(v)!.push(j);
  });
  return m;
}

/** Fields with 2–12 distinct values, good for grouping. */
export function categoricalFields(ds: Dataset): string[] {
  return ds.metaFields.filter((f) => {
    const vals = new Set(Object.values(ds.metadata).map((m) => m[f]));
    return vals.size >= 2 && vals.size <= 12;
  });
}
