// Metagenome-assembled genomes (MAGs): annotation from the usual tools, attached to a genome abundance table
// (CoverM genome mode, or any genomes × samples table).
//   CheckM2 quality_report.tsv / CheckM qa  → completeness, contamination, genome size, N50, GC  → MIMAG quality
//   GTDB-Tk *.summary.tsv                    → GTDB lineage; species-less genomes are putative novel species
//   dRep Cdb.csv                             → species-level cluster (95% ANI)
//   DRAM product.tsv (or any genome × function table, 0/1 or 0–1 completeness) → metabolic potential
//   CoPTR / iRep / GRiD-style genomes × samples tables → growth rates (peak-to-trough ratios)
import { parseGrid, type Grid } from './parse';
import { parseLineage } from './taxonomy';
import type { Dataset } from './types';

export type MimagQuality = 'high' | 'medium' | 'low';
export interface MagInfo {
  completeness?: number; contamination?: number; size?: number; gc?: number; n50?: number; contigs?: number;
  quality?: MimagQuality; lineage?: string[]; cluster?: string; novelty?: 'known species' | 'novel species' | 'novel genus' | 'unclassified';
}
export type MagAnnotation = Record<string, MagInfo>;
export interface MagFunctions { names: string[]; values: Record<string, number[]>; source: string }
export interface GrowthRates { samples: string[]; values: Record<string, number[]>; source: string }

/** MIMAG (Bowers et al. 2017) draft quality from completeness and contamination (rRNA/tRNA criteria not checked). */
export function mimag(completeness?: number, contamination?: number): MimagQuality | undefined {
  if (completeness === undefined || contamination === undefined) return undefined;
  if (completeness > 90 && contamination < 5) return 'high';
  if (completeness >= 50 && contamination < 10) return 'medium';
  return 'low';
}

/** genome ids are matched without FASTA extensions and directories */
export const genomeId = (s: string) => s.trim().replace(/^.*[\\/]/, '').replace(/\.(fa|fna|fasta|fas)(\.gz)?$/i, '');
const lower = (s: string) => s.trim().toLowerCase().replace(/[\s_()#%-]+/g, '_').replace(/_+$/, '');
const num = (s: string | undefined) => { const v = Number(String(s ?? '').replace(/[,%]/g, '')); return Number.isFinite(v) ? v : undefined; };

export type MagFile =
  | { kind: 'quality' | 'taxonomy' | 'clusters'; tool: string; records: MagAnnotation }
  | { kind: 'functions'; tool: string; functions: MagFunctions }
  | { kind: 'growth'; tool: string; growth: GrowthRates };

export function parseMagFile(text: string, filename = ''): MagFile {
  const g: Grid = parseGrid(text);
  const h = g.header.map(lower);
  const col = (...n: string[]) => h.findIndex((x) => n.includes(x));
  const recs: MagAnnotation = {};
  if (col('completeness') >= 0 && col('contamination') >= 0) {
    const iId = Math.max(0, col('name', 'bin_id', 'genome', 'user_genome', 'bin'));
    const iC = col('completeness'), iX = col('contamination'), iS = col('genome_size', 'genome_size_bp', 'size'), iG = col('gc_content', 'gc'), iN = col('contig_n50', 'n50_scaffolds', 'n50'), iK = col('total_contigs', 'scaffolds', 'contigs');
    for (const r of g.rows) {
      const c = num(r[iC]), x = num(r[iX]);
      let gc = iG >= 0 ? num(r[iG]) : undefined; if (gc !== undefined && gc <= 1) gc *= 100;
      recs[genomeId(r[iId])] = { completeness: c, contamination: x, quality: mimag(c, x), size: iS >= 0 ? num(r[iS]) : undefined, gc, n50: iN >= 0 ? num(r[iN]) : undefined, contigs: iK >= 0 ? num(r[iK]) : undefined };
    }
    return { kind: 'quality', tool: h.includes('completeness_model_used') ? 'CheckM2' : 'CheckM', records: recs };
  }
  if (col('classification') >= 0 && col('user_genome') >= 0) {
    const iId = col('user_genome'), iT = col('classification');
    for (const r of g.rows) {
      const lin = parseLineage(r[iT] ?? '');
      const novelty: MagInfo['novelty'] = !lin.some((x) => x) ? 'unclassified' : lin[6] ? 'known species' : lin[5] ? 'novel species' : 'novel genus';
      recs[genomeId(r[iId])] = { lineage: lin, novelty };
    }
    return { kind: 'taxonomy', tool: 'GTDB-Tk', records: recs };
  }
  if (col('secondary_cluster') >= 0 && col('genome') >= 0) {
    const iId = col('genome'), iCl = col('secondary_cluster');
    for (const r of g.rows) recs[genomeId(r[iId])] = { cluster: r[iCl] };
    return { kind: 'clusters', tool: 'dRep', records: recs };
  }
  // growth: CoPTR ("log2(PTR):genome_id/sample_id") or a table named like growth/ptr/irep
  if (/ptr|irep|grid|growth/i.test(g.header[0] ?? '') || /ptr|irep|grid|growth/i.test(filename)) {
    const samples = g.header.slice(1);
    const values: Record<string, number[]> = {};
    for (const r of g.rows) if (r[0]) values[genomeId(r[0])] = samples.map((_, j) => num(r[j + 1]) ?? NaN);
    return { kind: 'growth', tool: /log2\(ptr\)/i.test(g.header[0] ?? '') ? 'CoPTR (log2 PTR)' : 'growth table', growth: { samples, values, source: filename || 'growth table' } };
  }
  // functions: genome rows × function columns with booleans or 0–1 completeness (DRAM product.tsv and similar)
  const iId = Math.max(0, col('genome', 'name', 'bin', 'mag'));
  const fcols = g.header.map((_, c) => c).filter((c) => c !== iId && g.rows.slice(0, 50).every((r) => r[c] === undefined || r[c] === '' || /^(true|false)$/i.test(r[c]) || Number.isFinite(Number(r[c]))));
  if (fcols.length >= 2 && g.rows.length >= 1) {
    const val = (s: string | undefined) => (s === undefined || s === '' ? 0 : /^true$/i.test(s) ? 1 : /^false$/i.test(s) ? 0 : Number(s));
    const values: Record<string, number[]> = {};
    for (const r of g.rows) if (r[iId]) values[genomeId(r[iId])] = fcols.map((c) => val(r[c]));
    return { kind: 'functions', tool: h.includes('genome') && /product/i.test(filename) ? 'DRAM' : 'genome × function table', functions: { names: fcols.map((c) => g.header[c]), values, source: filename || 'functions' } };
  }
  throw new Error('Not recognised as CheckM2/CheckM, GTDB-Tk, dRep, DRAM (genome × function) or growth-rate (CoPTR/iRep) output.');
}

/** Attach parsed MAG files to a genome abundance table (ids matched without FASTA extensions). */
export function applyMags(ds: Dataset, files: MagFile[]): { ds: Dataset; matched: number } {
  const byId = new Map(ds.features.map((f) => [genomeId(f), f]));
  const mags: MagAnnotation = { ...(ds.mags ?? {}) };
  let magFunctions = ds.magFunctions, growth = ds.growth;
  const hit = new Set<string>();
  for (const file of files) {
    if (file.kind === 'functions') {
      const values: Record<string, number[]> = {};
      for (const [id, v] of Object.entries(file.functions.values)) { const f = byId.get(id); if (f) { values[f] = v; hit.add(f); } }
      magFunctions = { ...file.functions, values };
    } else if (file.kind === 'growth') {
      const values: Record<string, number[]> = {};
      for (const [id, v] of Object.entries(file.growth.values)) { const f = byId.get(id); if (f) { values[f] = v; hit.add(f); } }
      growth = { ...file.growth, values };
    } else {
      for (const [id, info] of Object.entries(file.records)) { const f = byId.get(id); if (f) { mags[f] = { ...(mags[f] ?? {}), ...info }; hit.add(f); } }
    }
  }
  const taxonomy = { ...ds.taxonomy };
  // each genome stays its own taxon at species level: species-less (novel) genomes are named by their genome ID
  for (const f of ds.features) if (mags[f]?.lineage?.some((x) => x)) taxonomy[f] = magLineage(mags[f].lineage!, f);
  return { ds: { ...ds, mags, magFunctions, growth, taxonomy, notes: [...ds.notes.filter((n) => !n.startsWith('MAGs:')), `MAGs: ${hit.size} of ${ds.features.length} genomes annotated.`] }, matched: hit.size };
}

export function magLineage(lin: string[], id: string): string[] {
  const out = [...lin.slice(0, 6), lin[6] || ''];
  if (!out[6]) out[6] = `${[...out.slice(0, 6)].reverse().find(Boolean) ?? 'Unclassified'} ${id}`;
  return out;
}

/** Genomes below the requested MIMAG quality (genomes without quality information are kept). */
export function magFilterDrops(ds: Dataset, q: 'medium' | 'high' | undefined): Set<string> {
  const drop = new Set<string>();
  if (!q || !ds.mags) return drop;
  for (const f of ds.features) {
    const m = ds.mags[f]?.quality;
    if (!m) continue;
    if (q === 'high' && m !== 'high') drop.add(f);
    if (q === 'medium' && m === 'low') drop.add(f);
  }
  return drop;
}

/** Community metabolic potential: per sample, Σ over genomes of relative abundance × function value. */
export function communityPotential(ds: Dataset, sampleIdx: number[]): { names: string[]; values: number[][] } | null {
  const F = ds.magFunctions;
  if (!F) return null;
  const tot = sampleIdx.map((j) => ds.counts.reduce((s, r) => s + r[j], 0) || 1);
  const values = F.names.map(() => new Array(sampleIdx.length).fill(0));
  ds.features.forEach((f, i) => {
    const v = F.values[f];
    if (!v) return;
    sampleIdx.forEach((j, k) => { const a = ds.counts[i][j] / tot[k]; if (a) v.forEach((x, t) => { if (x) values[t][k] += a * x; }); });
  });
  return { names: F.names, values };
}

/** Turn MAG metabolic potential into a functional profile (functions × samples, per-MAG contributions) for the Functions view. */
export function potentialAsFunctions(ds: Dataset): Dataset | null {
  const F = ds.magFunctions;
  if (!F) return null;
  const sIdx = ds.samples.map((_, j) => j);
  const pot = communityPotential(ds, sIdx)!;
  const tot = sIdx.map((j) => ds.counts.reduce((s, r) => s + r[j], 0) || 1);
  const taxa = ds.features.map((f) => { const l = ds.mags?.[f]?.lineage ?? ds.taxonomy[f]; const name = [...(l ?? [])].reverse().find((x) => x); return name ? `${name} (${f})` : f; });
  const rows: NonNullable<Dataset['contrib']>['rows'] = {};
  F.names.forEach((fn, t) => {
    rows[fn] = ds.features.map((f, i) => ({ t: i, v: sIdx.map((j, k) => (ds.counts[i][j] / tot[k]) * (F.values[f]?.[t] ?? 0)) })).filter((x) => x.v.some((v) => v > 0));
  });
  return {
    name: `${ds.name}: community metabolic potential`, source: 'mags-potential', kind: 'functions', rankNames: ['Type', 'Type', 'Type', 'Type', 'Type', 'Type', 'Function'],
    samples: [...ds.samples], features: [...F.names], counts: pot.values.map((r) => r.map((v) => v * 1e6)),
    taxonomy: Object.fromEntries(F.names.map((n) => [n, ['Metabolic potential', '', '', '', '', '', n]])), metadata: ds.metadata, metaFields: ds.metaFields, isRelative: true,
    contrib: { taxa, samples: [...ds.samples], rows },
    notes: [`Community metabolic potential from ${F.source}: each function = Σ (genome relative abundance × function value), per million. Genomes are the contributors.`],
  };
}
