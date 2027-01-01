// Read-mapping and assembly side information:
//  - breadth of coverage (CoverM "Covered Fraction", samtools coverage "coverage" %) and feature lengths, so a feature
//    only counts as present when enough of its length is covered (detection threshold), and abundances can be
//    normalised by length;
//  - mapping statistics per sample (samtools flagstat summaries, MultiQC general stats, any sample/total/mapped table);
//  - assembly statistics per sample (QUAST / MetaQUAST report.tsv or transposed_report.tsv).
import { numberReader } from './numbers';
import type { Grid } from './parse';
import type { Dataset } from './types';

export interface CoverageInfo {
  /** features × samples (dataset order), fraction 0–1 of each feature's length covered by reads; NaN = unknown */
  breadth?: number[][];
  /** feature length in bp */
  lengths?: Record<string, number>;
  source: string;
}
export type MappingStats = Record<string, { total?: number; mapped?: number; rate?: number }>;
export type AssemblyStats = Record<string, Record<string, number>>;

const COVERM_METRICS = ['Read Count', 'Trimmed Mean', 'Mean', 'RPKM', 'TPM', 'Covered Fraction', 'Covered Bases', 'Variance', 'Relative Abundance (%)', 'Reads per base', 'Length', 'Count'];

/** CoverM contig/genome output: one column per sample × metric. Returns null when the grid is not CoverM. */
export function parseCoverM(g: Grid): { features: string[]; samples: string[]; metrics: Record<string, number[][]> } | null {
  if (!/^(contig|genome)$/i.test(g.header[0] ?? '')) return null;
  const parsed = g.header.slice(1).map((h) => { const m = COVERM_METRICS.find((x) => h.endsWith(` ${x}`)); return m ? { sample: h.slice(0, -m.length - 1).replace(/(\.(sorted|bam))+$/i, ''), metric: m } : null; });
  if (!parsed.length || parsed.some((p) => !p)) return null;
  const samples = [...new Set(parsed.map((p) => p!.sample))];
  const metrics: Record<string, number[][]> = {};
  const num = numberReader(g);
  const rows = g.rows.filter((r) => r[0] && !/^unmapped$/i.test(r[0]));
  parsed.forEach((p, c) => {
    const m = (metrics[p!.metric] ??= rows.map(() => new Array(samples.length).fill(NaN)));
    const j = samples.indexOf(p!.sample);
    rows.forEach((r, i) => { m[i][j] = num(r, c + 1) ?? NaN; });
  });
  return { features: rows.map((r) => r[0]), samples, metrics };
}

/** Pick the abundance metric (read counts preferred) and coverage side information from a CoverM table. */
export function coverMDataset(cm: NonNullable<ReturnType<typeof parseCoverM>>, name: string): Dataset {
  const pref = ['Read Count', 'Count', 'Trimmed Mean', 'Mean', 'RPKM', 'TPM', 'Relative Abundance (%)'].find((m) => cm.metrics[m]);
  if (!pref) throw new Error('CoverM table without an abundance metric (read count, mean coverage, RPKM or TPM).');
  const counts = cm.metrics[pref];
  counts.forEach((row,i)=>row.forEach((v,j)=>{
    if (!Number.isFinite(v) || v<0) throw Error('Invalid CoverM abundance for '+cm.samples[j]+' at '+cm.features[i]+'.');
  }));
  const integer = counts.every((r) => r.every((v) => v % 1 === 0));
  const breadth = cm.metrics['Covered Fraction'];
  // Mean, trimmed mean, RPKM and TPM already divide by the length: dividing again would make long features look rare
  const reads = /^(Read Count|Count)$/.test(pref);
  const len = reads ? cm.metrics['Length'] : undefined;
  const coverage: CoverageInfo = { source: 'CoverM', breadth, lengths: len ? Object.fromEntries(cm.features.map((f, i) => [f, len[i].find(Number.isFinite) ?? NaN])) : undefined };
  return {
    name, source: 'CoverM', samples: cm.samples, features: cm.features, counts, isRelative: !integer || !reads,
    taxonomy: Object.fromEntries(cm.features.map((f) => [f, ['', '', '', '', '', '', '']])), metadata: {}, metaFields: [],
    coverage,
    notes: [`CoverM: abundance = ${pref}${breadth ? '; breadth of coverage kept for the detection filter' : ' (add "-m covered_fraction" to CoverM to enable the breadth-of-coverage filter)'}${len ? '; lengths kept for length normalisation' : cm.metrics['Length'] ? '; lengths are not used, because this metric is already divided by the length' : ''}.`],
  };
}

/** A features × samples table of covered fractions (0–1 or %), e.g. CoverM -m covered_fraction or samtools coverage merged. */
export function parseBreadthTable(g: Grid, ds: Dataset): CoverageInfo {
  const fIdx = new Map(ds.features.map((f, i) => [f, i]));
  const sCols = g.header.slice(1).map((h) => ds.samples.indexOf(h.replace(/ Covered Fraction$/, '').replace(/(\.(sorted|bam))+$/i, '')));
  if (sCols.filter((j) => j >= 0).length === 0) throw new Error('No column of this breadth table matches a sample of the loaded table.');
  const B = ds.features.map(() => new Array(ds.samples.length).fill(NaN));
  const num = numberReader(g);
  let hits = 0, maxV = 0;
  for (const r of g.rows) {
    const i = fIdx.get(r[0]);
    if (i === undefined) continue;
    hits++;
    sCols.forEach((j, c) => { if (j >= 0) { const v = num(r, c + 1); if (v !== undefined) { B[i][j] = v; maxV = Math.max(maxV, v); } } });
  }
  if (!hits) throw new Error('No row of this breadth table matches a feature of the loaded table.');
  if (maxV > 1.0001) B.forEach((row) => row.forEach((v, j) => (row[j] = v / 100))); // percentages
  return { breadth: B, lengths: ds.coverage?.lengths, source: 'breadth table' };
}

const lower = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, '_');

/** Mapping statistics: any table with a sample column and total/mapped reads or a mapping rate (flagstat summaries, MultiQC). */
export function parseMappingStats(g: Grid): MappingStats {
  // reads that are not mapped, or only some of those that are, are other numbers
  const h = g.header.map(lower).map((x) => (/un_?(mapped|aligned)|(not|non)_(mapped|aligned)|paired|duplicate/.test(x) ? '' : x));
  const find = (...re: RegExp[]) => h.findIndex((x) => re.some((r) => r.test(x)));
  const iS = Math.max(0, find(/^sample/, /^name$/, /^file/));
  const iT = find(/total(_reads)?$/, /^(raw_)?total_sequences$/, /reads_total$/, /^in_total/, /total_reads/);
  const iM = find(/^mapped(_reads)?$/, /reads_mapped$/, /mapped_passed/, /^mapped_reads/);
  const iR = find(/mapped.*(percent|pct|%)/, /(percent|pct).*mapped/, /mapping_rate/, /alignment_rate/, /overall_alignment/);
  if (iT < 0 && iM < 0 && iR < 0) throw new Error('No total / mapped reads or mapping rate column found.');
  const num = numberReader(g);
  // the whole column is one or the other: 0.8 beside 95 is 0.8%, not 80%. When all are below 1, the read counts beside them tell.
  const percent = g.rows.some((r) => {
    const rate = num(r, iR) ?? 0, total = num(r, iT, true), mapped = num(r, iM, true), share = total && mapped !== undefined ? mapped / total : NaN;
    return /%\s*$/.test(r[iR] ?? '') || rate > 1 || Math.abs(rate / 100 - share) < Math.abs(rate - share);
  });
  const out: MappingStats = Object.create(null);
  for (const r of g.rows) {
    if (!r[iS]) continue;
    const total = num(r, iT, true), mapped = num(r, iM, true);
    let rate = num(r, iR);
    if (rate !== undefined && percent) rate /= 100;
    if (rate === undefined && total && mapped !== undefined) rate = mapped / total;
    out[r[iS].replace(/(\.(sorted|bam|flagstat|txt))+$/i, '')] = { total, mapped, rate };
  }
  return out;
}

const QUAST_KEYS: Record<string, string> = {
  '# contigs': 'contigs', '# contigs (>= 0 bp)': 'contigs_all', 'Total length': 'total_length', 'Total length (>= 0 bp)': 'total_length_all',
  'Largest contig': 'largest_contig', N50: 'N50', N90: 'N90', L50: 'L50', L90: 'L90', 'GC (%)': 'GC', "# N's per 100 kbp": 'Ns_per_100kbp',
  'Genome fraction (%)': 'genome_fraction', 'Reads mapped (%)': 'reads_mapped_pct',
};
export const isQuast = (g: Grid) => /^assembly$/i.test(g.header[0] ?? '') && (g.rows.some((r) => QUAST_KEYS[r[0]] !== undefined) || g.header.some((h) => QUAST_KEYS[h] !== undefined));

/** QUAST report.tsv (metrics as rows, assemblies as columns) or transposed_report.tsv (assemblies as rows). */
export function parseQuast(g: Grid): AssemblyStats {
  const out: AssemblyStats = Object.create(null);
  const num = numberReader(g);
  const clean = (s: string) => s.replace(/\.(contigs|scaffolds|final\.contigs|fa|fasta|fna)$/gi, '').replace(/[._-](contigs|scaffolds)$/i, '');
  if (g.rows.some((r) => QUAST_KEYS[r[0]] !== undefined)) {
    g.header.slice(1).forEach((a, c) => {
      const rec: Record<string, number> = {};
      for (const r of g.rows) { const k = QUAST_KEYS[r[0]]; const v = k ? num(r, c + 1) : undefined; if (v !== undefined) rec[k] = v; }
      out[clean(a)] = rec;
    });
  } else {
    for (const r of g.rows) {
      const rec: Record<string, number> = {};
      g.header.forEach((h, c) => { const k = QUAST_KEYS[h]; const v = k ? num(r, c) : undefined; if (v !== undefined) rec[k] = v; });
      out[clean(r[0])] = rec;
    }
  }
  return out;
}

/** Feature lengths from any source the dataset carries: coverage table, virome (CheckV/geNomad) or MAG genome sizes. */
export function featureLengths(ds: Dataset): Record<string, number> | null {
  const out: Record<string, number> = Object.create(null);
  for (const f of ds.features) {
    const L = ds.coverage?.lengths?.[f] ?? ds.virome?.[f]?.length ?? ds.mags?.[f]?.size;
    if (L && Number.isFinite(L)) out[f] = L;
  }
  return Object.keys(out).length ? out : null;
}

/** Features whose length is unknown, so reads per kb cannot be computed for them. */
export function withoutLength(ds: Dataset): string[] {
  const L = featureLengths(ds);
  return L ? ds.features.filter((f) => !L[f]) : [];
}

/**
 * Apply the read-mapping settings to the counts: zero a feature in a sample when its breadth of coverage is below
 * minBreadth (it is not detected, whatever the read count), and optionally divide by length (reads per kb).
 * Reads per kb needs a length: a feature without one is left out and named, never silently set to zero.
 */
export function applyCoverage(ds: Dataset, minBreadth?: number, lengthNorm?: boolean): Dataset {
  const B = ds.coverage?.breadth;
  const L = lengthNorm ? featureLengths(ds) : null;
  if (!(B && minBreadth && minBreadth > 0) && !L) return ds;
  const gone = L ? ds.features.filter((f) => !L[f]) : [];
  const idx = ds.features.map((_, i) => i).filter((i) => !L || !!L[ds.features[i]]);
  const counts = idx.map((i) => ds.counts[i].map((v, j) => {
    let x = v;
    if (B && minBreadth && minBreadth > 0) { const b = B[i]?.[j]; if (Number.isFinite(b) && b < minBreadth) x = 0; }
    if (L) x = x / (L[ds.features[i]] / 1000);
    return x;
  }));
  if (!gone.length) return { ...ds, counts, isRelative: ds.isRelative || !!L };
  return {
    ...ds,
    features: idx.map((i) => ds.features[i]),
    counts,
    ...(B ? { coverage: { ...ds.coverage!, breadth: idx.map((i) => B[i]) } } : {}),
    isRelative: true,
    notes: [...ds.notes, `Reads per kb: ${gone.length === 1 ? '1 feature has' : `${gone.length.toLocaleString('en')} features have`} no known length and ${gone.length === 1 ? 'is' : 'are'} left out (${gone.slice(0, 3).join(', ')}${gone.length > 3 ? ' …' : ''}).`],
  };
}
