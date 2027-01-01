// Marker-gene (amplicon) specifics: 16S rRNA, 18S rRNA and ITS.
//   · which marker the table looks like (from the kingdoms in its taxonomy)
//   · removal of non-target reads: chloroplasts and mitochondria (16S primers amplify organelle 16S), unassigned
//     features, and off-target kingdoms (eukaryotes in a 16S table, non-fungi in an ITS table)
//   · a classification-confidence filter (QIIME 2 / naive Bayes "Confidence"): below the threshold the deepest
//     assigned rank is dropped, so the feature is reported one level up (e.g. "unclassified Lachnospiraceae")
//   · 16S copy-number correction with rrnDB means (Stoddard et al. 2015): reads ÷ copies of the lowest matching
//     rank, rescaled to each sample's original depth; the user opens the table (lib/io/referenceCopyNumbers.ts)
//   · ASV identifiers: DADA2 tables name ASVs by their sequence, QIIME 2 by the MD5 of that sequence; sequences are
//     converted to MD5 IDs on import so tables from either pipeline (same primers) match ASV by ASV.
import { isNumberColumn, numberReader } from './numbers';
import type { Grid } from './parse';
import type { Dataset } from './types';

export type Marker = '16S' | '18S' | 'ITS' | 'unknown';
export interface MarkerSettings {
  organelles?: boolean;
  unassigned?: boolean;
  offTarget?: boolean;
  /** 0 = off; else the minimum classification confidence for the deepest rank */
  minConfidence?: number;
  copyNumber?: boolean;
}

const ORGANELLE = /^(chloroplast|chloroplasts|mitochondria|mitochondrion)$/i;
const isUnassigned = (k: string | undefined) => !k || /^(unassigned|unclassified|unknown)$/i.test(k);

export function kingdomShares(ds: Dataset): { kingdom: string; reads: number; features: number }[] {
  const m = new Map<string, { reads: number; features: number }>();
  ds.features.forEach((f, i) => {
    const k = isUnassigned(ds.taxonomy[f]?.[0]) ? 'Unassigned' : ds.taxonomy[f][0];
    const e = m.get(k) ?? { reads: 0, features: 0 };
    e.reads += ds.counts[i].reduce((a, b) => a + b, 0); e.features++;
    m.set(k, e);
  });
  return [...m.entries()].map(([kingdom, e]) => ({ kingdom, ...e })).sort((a, b) => b.reads - a.reads);
}

/** Guess the marker from the dominant kingdom (by reads). */
export function detectMarker(ds: Dataset): Marker {
  if (ds.kind === 'functions' || ds.kind === 'virome' || ds.mags) return 'unknown';
  const sh = kingdomShares(ds).filter((s) => s.kingdom !== 'Unassigned');
  const tot = sh.reduce((a, s) => a + s.reads, 0);
  if (!tot) return 'unknown';
  const share = (re: RegExp) => sh.filter((s) => re.test(s.kingdom)).reduce((a, s) => a + s.reads, 0) / tot;
  if (share(/^(bacteria|archaea)$/i) > 0.6) return '16S';
  if (share(/^fungi$/i) > 0.6) return 'ITS';
  if (share(/^(eukaryota|eukarya|eukaryote)$/i) > 0.6 || sh.some((s) => /^(Alveolata|Rhizaria|Stramenopiles|Archaeplastida|Opisthokonta|Excavata|Amoebozoa|Hacrobia)$/.test(s.kingdom))) return '18S';
  return 'unknown';
}

export const isOrganelle = (lineage: string[] | undefined) => !!lineage?.some((n) => ORGANELLE.test(n));
export function isOffTarget(lineage: string[] | undefined, marker: Marker): boolean {
  const k = lineage?.[0];
  if (isUnassigned(k)) return false;
  if (marker === '16S') return !/^(bacteria|archaea)$/i.test(k!);
  if (marker === 'ITS') return !/^fungi$/i.test(k!);
  return false;
}

/** Features removed by the non-target filters, with the reason. */
export function nonTargetFeatures(ds: Dataset, ms: MarkerSettings | undefined, marker = detectMarker(ds)): Map<string, 'organelle' | 'unassigned' | 'off-target'> {
  const out = new Map<string, 'organelle' | 'unassigned' | 'off-target'>();
  if (!ms) return out;
  for (const f of ds.features) {
    const l = ds.taxonomy[f];
    if (ms.organelles && isOrganelle(l)) out.set(f, 'organelle');
    else if (ms.unassigned && isUnassigned(l?.[0])) out.set(f, 'unassigned');
    else if (ms.offTarget && isOffTarget(l, marker)) out.set(f, 'off-target');
  }
  return out;
}

/** Lineage with its deepest named rank removed. */
export function dropDeepest(l: string[]): string[] {
  const out = [...l];
  for (let i = out.length - 1; i > 0; i--) if (out[i]) { out[i] = ''; break; }
  return out;
}

// ---------- 16S copy numbers ----------
export interface CopyNumberSource { /** of rrnDB, such as 5.10 */ release: string; /** of the table, unpacked */ sha256?: string }
/** `table`: for each rank from domain to genus, name → mean copy number and number of taxa below it */
export interface CopyNumberTable extends CopyNumberSource { table: Record<string, [number, number]>[] }
export interface CopyNumber { cn: number; rank: string; name: string }
/** Files saved before the release was recorded hold copy numbers of release 5.10, the only one that MADAME had. */
export const copyNumberRelease = (ds: Dataset) => String(ds.copyNumberTable?.release ?? '5.10');

/** NCBI renamed many phyla (2021); rrnDB uses the new names, SILVA ≤138 and Greengenes the old ones. */
const PHYLUM_SYNONYMS: Record<string, string> = {
  Firmicutes: 'Bacillota', Bacteroidetes: 'Bacteroidota', Proteobacteria: 'Pseudomonadota', Actinobacteria: 'Actinomycetota',
  Verrucomicrobia: 'Verrucomicrobiota', Fusobacteria: 'Fusobacteriota', Tenericutes: 'Mycoplasmatota', Cyanobacteria: 'Cyanobacteriota',
  Chloroflexi: 'Chloroflexota', Spirochaetes: 'Spirochaetota', Deinococcus_Thermus: 'Deinococcota', 'Deinococcus-Thermus': 'Deinococcota',
  Planctomycetes: 'Planctomycetota', Acidobacteria: 'Acidobacteriota', Gemmatimonadetes: 'Gemmatimonadota', Nitrospirae: 'Nitrospirota',
  Synergistetes: 'Synergistota', Thermotogae: 'Thermotogota', Aquificae: 'Aquificota', Chlamydiae: 'Chlamydiota', Euryarchaeota: 'Methanobacteriota',
  Desulfobacterota: 'Thermodesulfobacteriota', Campylobacterota: 'Campylobacterota', Bacillota: 'Bacillota', Bacteroidota: 'Bacteroidota',
};
const RANK_LABEL = ['Domain', 'Phylum', 'Class', 'Order', 'Family', 'Genus'];

/** Copy number of the lowest rank of the lineage found in rrnDB (genus → domain); bacterial mean as a last resort. */
export function copyNumberFor(lineage: string[] | undefined, t: CopyNumberTable): CopyNumber {
  const l = lineage ?? [];
  for (let r = 5; r >= 0; r--) {
    let name = (l[r] || '').replace(/^Candidatus /, '');
    if (!name) continue;
    name = name.replace(/[ _][A-Z]$/, ''); // GTDB placeholder suffixes: Firmicutes_A → Firmicutes
    const hit = t.table[r][name] ?? (r === 1 ? t.table[1][PHYLUM_SYNONYMS[name] ?? ''] : undefined) ?? t.table[r][name.split(' ')[0]];
    if (hit) return { cn: hit[0], rank: RANK_LABEL[r], name };
  }
  const dom = /archaea/i.test(l[0] || '') ? 'Archaea' : 'Bacteria';
  return { cn: t.table[0][dom]?.[0] ?? 2, rank: 'default', name: dom };
}

export function copyNumbers(ds: Dataset, t: CopyNumberTable): Record<string, CopyNumber> {
  return Object.fromEntries(ds.features.map((f) => [f, copyNumberFor(ds.taxonomy[f], t)]));
}

/** Copy numbers belong to the taxonomy they were looked up with. When that has changed they are looked up again in the table that
 *  is open, or taken away when there is none. */
export function renewCopyNumbers(old: Dataset, d: Dataset, t: CopyNumberTable | null): Dataset {
  const lineage = (x: Dataset, f: string) => (x.taxonomy[f] ?? []).join('\t');
  if (!d.copyNumbers || d.copyNumbers !== old.copyNumbers || d.taxonomy === old.taxonomy || d.features.every((f) => lineage(d, f) === lineage(old, f))) return d;
  return { ...d, ...(t?.release === copyNumberRelease(d) ? { copyNumbers: copyNumbers(d, t) } : { copyNumbers: undefined, copyNumberTable: undefined }) };
}

/** reads ÷ copy number, rescaled so every sample keeps its original total (rounded for count data). */
export function correctCopyNumbers(ds: Dataset, cn: Record<string, CopyNumber>): number[][] {
  const out = ds.features.map((f, i) => ds.counts[i].map((v) => v / (cn[f]?.cn || 1)));
  for (let j = 0; j < ds.samples.length; j++) {
    const before = ds.counts.reduce((a, r) => a + r[j], 0), after = out.reduce((a, r) => a + r[j], 0);
    const k = after > 0 ? before / after : 0;
    for (const r of out) r[j] = ds.isRelative ? r[j] * k : Math.round(r[j] * k);
  }
  return out;
}

/** Non-target removal, confidence filter and copy-number correction, in that order. Same object when off. Features in `stay`, the
 *  spike-ins that the load is computed from, are not removed. */
export function applyMarker(ds: Dataset, ms: MarkerSettings | undefined, stay: readonly string[] = []): Dataset {
  if (!ms || !(ms.organelles || ms.unassigned || ms.offTarget || ms.minConfidence || (ms.copyNumber && ds.copyNumbers))) return ds;
  let out = ds;
  const drop = nonTargetFeatures(ds, ms);
  for (const f of stay) drop.delete(f);
  if (drop.size) {
    const keep = ds.features.map((f, i) => [f, i] as const).filter(([f]) => !drop.has(f));
    out = { ...out, features: keep.map(([f]) => f), counts: keep.map(([, i]) => ds.counts[i]) };
  }
  if (ms.minConfidence && ds.taxConfidence) {
    const conf = ds.taxConfidence;
    const tax = { ...out.taxonomy };
    for (const f of out.features) if (conf[f] !== undefined && conf[f] < ms.minConfidence) tax[f] = dropDeepest(tax[f] ?? []);
    out = { ...out, taxonomy: tax };
  }
  if (ms.copyNumber && ds.copyNumbers) out = { ...out, counts: correctCopyNumbers(out, ds.copyNumbers) };
  return out;
}

export function describeMarker(ms: MarkerSettings | undefined): string[] {
  if (!ms) return [];
  const p: string[] = [];
  const rm = [ms.organelles && 'chloroplast/mitochondria', ms.unassigned && 'unassigned', ms.offTarget && 'off-target'].filter(Boolean);
  if (rm.length) p.push(`${rm.join(', ')} features removed`);
  if (ms.minConfidence) p.push(`confidence ≥ ${ms.minConfidence}`);
  if (ms.copyNumber) p.push('16S copy numbers corrected');
  return p;
}

// ---------- classification confidence ----------
/** QIIME 2 taxonomy.tsv "Confidence" (or "Consensus" for VSEARCH/BLAST consensus) per feature; null when absent. */
export function parseConfidence(g: Grid): Record<string, number> | null {
  const c = g.header.findIndex((h) => /^(confidence|consensus|bootstrap)$/i.test(h.trim()));
  if (c < 0 || !isNumberColumn(g, c)) return null;
  const num = numberReader(g);
  const out: Record<string, number> = Object.create(null);
  // bootstrap values out of 100: then a 1 in the same column is 1 of 100
  const percent = g.rows.some((r) => (num(r, c) ?? 0) > 1);
  for (const r of g.rows) { const v = num(r, c); if (r[0] && v !== undefined) out[r[0]] = percent ? v / 100 : v; }
  return Object.keys(out).length ? out : null;
}

// ---------- ASV identifiers ----------
export const isSequenceId = (s: string) => /^[ACGTUNRYSWKMBDHV]{50,}$/i.test(s);

export function idKind(ds: Dataset): 'sequence' | 'md5' | 'other' {
  const n = Math.min(ds.features.length, 50);
  const ids = ds.features.slice(0, n);
  if (ids.length && ids.every(isSequenceId)) return 'sequence';
  if (ids.length && ids.every((f) => /^[0-9a-f]{32}$/.test(f))) return 'md5';
  return 'other';
}

/** Rename sequence-named features to their MD5 (the QIIME 2 feature ID), keeping the sequences. */
export function hashSequenceIds(ds: Dataset): Dataset {
  if (!ds.features.length || !ds.features.every(isSequenceId)) return ds;
  const map = new Map(ds.features.map((f) => [f, md5(f.toUpperCase().replace(/U/g, 'T'))]));
  const sequences: Record<string, string> = {};
  map.forEach((h, s) => (sequences[h] = s.toUpperCase()));
  const re = <T,>(rec: Record<string, T> | undefined) => rec && Object.fromEntries(Object.entries(rec).map(([k, v]) => [map.get(k) ?? k, v]));
  return {
    ...ds,
    features: ds.features.map((f) => map.get(f)!),
    taxonomy: re(ds.taxonomy)!,
    taxConfidence: re(ds.taxConfidence),
    sequences: { ...(ds.sequences ?? {}), ...sequences },
    notes: [...ds.notes, `ASVs were named by their sequences (DADA2): renamed to the MD5 of the sequence, as QIIME 2 does, so tables from both pipelines match.`],
  };
}

/** Re-key a per-feature record whose keys are sequences to MD5 IDs. */
export function hashKeys<T>(rec: Record<string, T>): Record<string, T> {
  const keys = Object.keys(rec);
  if (!keys.length || !keys.slice(0, 20).every(isSequenceId)) return rec;
  return Object.fromEntries(keys.map((k) => [isSequenceId(k) ? md5(k.toUpperCase().replace(/U/g, 'T')) : k, rec[k]]));
}

/** A tree whose tips are the sequences themselves (phangorn on a DADA2 table), with the tips named as the features are. */
export function hashTips(newick: string, tips: string[]): string {
  if (!tips.length || !tips.every(isSequenceId)) return newick;
  return newick.replace(/[ACGTUNRYSWKMBDHV]{50,}/gi, (s) => md5(s.toUpperCase().replace(/U/g, 'T')));
}

export function parseFasta(text: string): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  let id = '';
  for (const line of text.split(/\r\n?|\n/)) {
    if (line.startsWith('>')) { id = line.slice(1).trim().split(/\s+/)[0]; out[id] = ''; }
    else if (id) out[id] += line.trim().toUpperCase();
  }
  return { ...out };
}

export function toFasta(seqs: Record<string, string>, ids: string[]): string {
  return ids.filter((f) => seqs[f]).map((f) => `>${f}\n${seqs[f].match(/.{1,80}/g)!.join('\n')}`).join('\n') + '\n';
}

/** ASVs shared with another table (by ID, after converting sequence IDs to MD5). */
export function matchAsvs(a: Dataset, b: Dataset) {
  const ta = (d: Dataset) => { const m = new Map<string, number>(); d.features.forEach((f, i) => m.set(f, d.counts[i].reduce((x, y) => x + y, 0))); return m; };
  const A = ta(a), B = ta(b);
  const totA = [...A.values()].reduce((x, y) => x + y, 0) || 1, totB = [...B.values()].reduce((x, y) => x + y, 0) || 1;
  const shared = [...A.keys()].filter((f) => B.has(f));
  const fracA = shared.reduce((s, f) => s + A.get(f)!, 0) / totA, fracB = shared.reduce((s, f) => s + B.get(f)!, 0) / totB;
  const rows = shared.map((f) => ({ id: f, a: A.get(f)! / totA, b: B.get(f)! / totB, taxonomy: a.taxonomy[f]?.filter(Boolean).slice(-1)[0] || b.taxonomy[f]?.filter(Boolean).slice(-1)[0] || '' }))
    .sort((x, y) => y.a + y.b - (x.a + x.b));
  return { nA: A.size, nB: B.size, shared: shared.length, jaccard: shared.length / (A.size + B.size - shared.length || 1), fracA, fracB, rows };
}

// ---------- MD5 (RFC 1321), for QIIME 2-compatible feature IDs ----------
export function md5(str: string): string {
  const bytes = new TextEncoder().encode(str);
  const n = (((bytes.length + 8) >>> 6) + 1) * 16;
  const w = new Uint32Array(n);
  for (let i = 0; i < bytes.length; i++) w[i >> 2] |= bytes[i] << ((i % 4) * 8);
  w[bytes.length >> 2] |= 0x80 << ((bytes.length % 4) * 8);
  w[n - 2] = (bytes.length * 8) >>> 0;
  w[n - 1] = Math.floor(bytes.length / 0x20000000);
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let o = 0; o < n; o += 16) {
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number, g: number;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const t = d; d = c; c = b;
      const x = (a + f + K[i] + w[o + g]) >>> 0;
      const s = S[(i >> 4) * 4 + (i % 4)];
      b = (b + ((x << s) | (x >>> (32 - s)))) >>> 0;
      a = t;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  return [a0, b0, c0, d0].map((v) => Array.from({ length: 4 }, (_, i) => ((v >>> (i * 8)) & 0xff).toString(16).padStart(2, '0')).join('')).join('');
}
