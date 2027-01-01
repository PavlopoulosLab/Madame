import { RANKS, asMeasured, measureOf, type Dataset, type Processed, type Rank, type Settings } from './types';
import { labelAt } from './taxonomy';
import { isMissing } from './missing';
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

/** Unique display labels, because results are looked up by name. A repeated label gets its parent in brackets. Labels that
 * still collide get the nearest higher rank that tells them apart, then several ranks, then a number. */
function uniqueLabels(entries: { label: string; path: string[] }[], rankIdx: number): string[] {
  const count = new Map<string, number>();
  for (const e of entries) count.set(e.label, (count.get(e.label) ?? 0) + 1);
  const out = entries.map((e) => (count.get(e.label)! > 1 ? `${e.label} (${e.path[Math.max(0, rankIdx - 1)]})` : e.label));

  const sets = new Map<string, number[]>();
  out.forEach((l, i) => { const same = sets.get(l); if (same) same.push(i); else sets.set(l, [i]); });
  const higher = Array.from({ length: Math.max(0, rankIdx - 1) }, (_, k) => rankIdx - 2 - k);
  const options = [...higher.map((r) => [r]), ...higher.map((_, k) => higher.slice(0, k + 1))];
  for (const same of sets.values()) {
    if (same.length < 2) continue;
    const suffix = (i: number, ranks: number[]) => ranks.map((r) => entries[i].path[r]).join(', ');
    const ranks = options.find((o) => new Set(same.map((i) => suffix(i, o))).size === same.length);
    if (ranks) for (const i of same) out[i] = `${entries[i].label} (${suffix(i, ranks)})`;
  }

  const taken = new Set(out), seen = new Set<string>();
  return out.map((l) => {
    let name = l;
    for (let n = 2; seen.has(l) && taken.has(name); n++) name = l.endsWith(')') ? `${l.slice(0, -1)}, ${n})` : `${l} (${n})`;
    seen.add(l); taken.add(name);
    return name;
  });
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

  const taxa = uniqueLabels(entries, rankIdx);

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
  const all = depth.filter((_, k) => remaining[k] > 0), kept = totals.map((v, k) => (v / all[k]) * (ds.loadShare?.[samples[k]] ?? 1));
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
  else if (st.normalisation === 'none' && (!ds.isRelative || asMeasured(ds))) norm = entries.map((e) => e.row);
  else if (st.normalisation === 'rarefy' && !ds.isRelative) norm = rarefy(counts, totals.reduce((a, b) => Math.min(a, b), Infinity));
  else if (st.normalisation === 'absolute' && ds.sampleLoad) norm = absoluteMatrix(rel, counts, samples.map((s) => ds.sampleLoad![s] ?? NaN), !!st.absolute?.qmp, ds.isRelative, undefined, kept);
  else norm = rel;

  return {
    rank: st.rank, samples, taxa, lineage: entries.map((e) => e.path), counts, rel, clr, norm,
    unranked: !anyTax || undefined,
    depth: totals, kept, dropped: { samples: droppedSamples, taxa: before - entries.length }, filtered, isRelative: ds.isRelative, measure: measureOf(ds),
  };
}

/** What a row of the processed table is called: the rank, the level of a functional hierarchy, or "feature" when the
 * table came without a taxonomy (nothing was collapsed). */
export function rankLabel(ds: Dataset, proc: Pick<Processed, 'rank' | 'unranked'>): string {
  if (ds.rankNames) return ds.rankNames[RANKS.indexOf(proc.rank)] ?? proc.rank;
  return proc.unranked ? 'feature' : proc.rank;
}
/** The same inside a sentence: "genus", but "vOTU" stays as it is. */
export function levelWord(ds: Dataset, proc: Pick<Processed, 'rank' | 'unranked'>): string {
  const label = rankLabel(ds, proc);
  return /^[A-Z][a-z]/.test(label) ? label.toLowerCase() : label;
}
/** The levels to choose from, with their names, and always the one in use. A functional or viral hierarchy is stored in seven ranks
 * but can have fewer levels: each is offered once, and one that puts all features together is left out. */
export function levelChoices(ds: Dataset, now: Rank): { rank: Rank; name: string }[] {
  const names = ds.rankNames;
  return RANKS.map((rank, i) => ({ rank, i, name: names?.[i] ?? rank })).filter(({ rank, i }) => rank === now || i === RANKS.length - 1
    || (i > 0 && (!names || (names[i] !== names[i - 1] && ds.features.some((f) => ds.taxonomy[f]?.[i] !== ds.taxonomy[f]?.[0])))));
}

/** Sample indices per level of a field. Samples without a value share the key 'NA': show it, but leave it out of tests. */
export function groupsOf(ds: Dataset, samples: string[], field: string): Map<string, number[]> {
  const m = new Map<string, number[]>();
  samples.forEach((s, j) => {
    const value = ds.metadata[s]?.[field], v = isMissing(value) ? 'NA' : value;
    if (!m.has(v)) m.set(v, []);
    m.get(v)!.push(j);
  });
  return m;
}

/** Fields with 2–12 distinct values among the samples of the table, good for grouping. */
export function categoricalFields(ds: Dataset): string[] {
  return ds.metaFields.filter((f) => {
    const vals = new Set(ds.samples.map((s) => ds.metadata[s]?.[f]).filter((v) => !isMissing(v)));
    return vals.size >= 2 && vals.size <= 12;
  });
}
