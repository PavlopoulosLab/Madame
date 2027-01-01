// CRISPR arrays, Cas systems and spacer–virus matching.
//   MinCED text output                      → arrays (contig, range, repeats, spacers)
//   CRISPRCasTyper crisprs_all.tab / cas_operons.tab → arrays with subtype; Cas operons with subtype
//   spacer FASTA (CRISPRCasTyper spacers/, any tool) → spacers grouped by array
//   contig → genome table (MetaBAT/DAS Tool contig2bin, two columns) → which genome (MAG) carries an array
//   GTDB-Tk summary (user_genome, classification)  → host lineage, so CRISPR links can name the host genus
// Spacers are matched to viral sequences (vOTUs) allowing up to k mismatches on either strand. With k mismatches,
// at least one of k+1 non-overlapping pieces of the spacer matches exactly (pigeonhole), so only those seeds are
// looked up and each hit is then verified over the whole spacer.
import { numberReader } from './numbers';
import { parseGrid, type Grid } from './parse';
import { matchSample } from './strains';
import { parseLineage } from './taxonomy';
import type { Dataset } from './types';
import { reportProgress } from '../progress';

export interface CrisprArray { id: string; contig: string; host: string; sample?: string; start?: number; end?: number; repeat?: string; subtype?: string; spacers: string[]; tool: string; /** the file it was read from */ source?: string }
export interface CasOperon { contig: string; host: string; subtype: string; sample?: string; source?: string }
export interface CrisprData { arrays: CrisprArray[]; cas: CasOperon[]; hostLineage: Record<string, string[]>; sources: string[] }
export interface SpacerMatch { array: string; host: string; spacer: number; virus: string; mismatches: number; strand: '+' | '-'; pos: number }

const DNA = /^[ACGTUNRYKMSWBDHV]+$/i;
const clean = (s: string) => s.toUpperCase().replace(/U/g, 'T');
const COMP: Record<string, string> = { A: 'T', C: 'G', G: 'C', T: 'A', N: 'N' };
export const revcomp = (s: string) => { let o = ''; for (let i = s.length - 1; i >= 0; i--) o += COMP[s[i]] ?? 'N'; return o; };

export const emptyCrispr = (): CrisprData => ({ arrays: [], cas: [], hostLineage: {}, sources: [] });

/** What kind of CRISPR-related file is this? */
export function sniffCrispr(text: string, name: string): 'minced' | 'cctyper-crisprs' | 'cctyper-cas' | 'spacers' | 'contig2bin' | 'gtdbtk' | 'propagate' | 'generic-spacers' | null {
  const t = text.trimStart();
  if (/^Sequence '/m.test(t.slice(0, 2000)) && /CRISPR \d+\s+Range:/.test(t)) return 'minced';
  if (t.startsWith('>')) return 'spacers';
  let g; try { g = parseGrid(text); } catch { return null; }
  const h = g.header.map((x) => x.trim().toLowerCase());
  if (h.includes('user_genome') && h.includes('classification')) return 'gtdbtk';
  if (h.some((x) => /prophage/.test(x)) && h.some((x) => /active|activity|ratio/.test(x))) return 'propagate';
  if (h.includes('contig') && h.includes('crispr') && h.some((x) => /consensus_repeat/.test(x))) return 'cctyper-crisprs';
  if (h.includes('contig') && h.includes('operon') && h.some((x) => /best_type|prediction/.test(x))) return 'cctyper-cas';
  if (h.some((x) => /^spacer(_seq(uence)?)?$/.test(x))) return 'generic-spacers';
  if (g.header.length === 2 && g.rows.length > 2 && !g.rows.slice(0, 50).some((r) => DNA.test(r[1] ?? '') && (r[1] ?? '').length > 20)) return 'contig2bin';
  if (/contig2bin|bins?\.tsv|scaffolds2bin/i.test(name)) return 'contig2bin';
  return null;
}

export function parseMinced(text: string, tool = 'MinCED'): CrisprArray[] {
  const out: CrisprArray[] = [];
  let contig = '', cur: CrisprArray | null = null, repeats: string[] = [];
  const close = () => { if (cur) { cur.repeat = mode(repeats); out.push(cur); } cur = null; repeats = []; };
  for (const line of text.split(/\r\n?|\n/)) {
    const s = line.match(/^Sequence '(.+?)'/);
    if (s) { close(); contig = s[1].split(/\s/)[0]; continue; }
    const c = line.match(/^CRISPR (\d+)\s+Range:\s*(\d+)\s*-\s*(\d+)/);
    if (c) { close(); cur = { id: `${contig}_CRISPR${c[1]}`, contig, host: contig, start: +c[2], end: +c[3], spacers: [], tool }; continue; }
    const d = line.match(/^\s*(\d+)\s+([ACGTN]+)\s*([ACGTN]*)/i);
    if (d && cur) { repeats.push(clean(d[2])); if (d[3]) cur.spacers.push(clean(d[3])); }
  }
  close();
  return out;
}

function mode(xs: string[]): string | undefined {
  const c = new Map<string, number>(); let best: string | undefined, n = 0;
  for (const x of xs) { const k = (c.get(x) ?? 0) + 1; c.set(x, k); if (k > n) { n = k; best = x; } }
  return best;
}

const col = (h: string[], ...re: RegExp[]) => h.findIndex((x) => re.some((r) => r.test(x.trim().toLowerCase())));

export function parseCctyperCrisprs(text: string): CrisprArray[] {
  const g = parseGrid(text);
  const num = numberReader(g);
  const iC = col(g.header, /^contig$/), iA = col(g.header, /^crispr$/), iS = col(g.header, /^start$/), iE = col(g.header, /^end$/);
  const iR = col(g.header, /consensus_repeat/), iT = col(g.header, /^subtype$/, /^prediction$/), iX = col(g.header, /^sample$/);
  return g.rows.filter((r) => r[iC]).map((r) => ({
    id: r[iA] || `${r[iC]}_${r[iS]}`, contig: r[iC], host: r[iC], sample: (iX >= 0 && r[iX]) || undefined, start: num(r, iS, true), end: num(r, iE, true),
    repeat: iR >= 0 ? clean(r[iR] ?? '') : undefined, subtype: iT >= 0 && r[iT] && !/unknown|ambiguous/i.test(r[iT]) ? r[iT] : undefined, spacers: [], tool: 'CRISPRCasTyper',
  }));
}

/** PropagAtE output: is a prophage active (induced)? null when the table is of another kind. */
export function parseProphageActivity(g: Grid): { records: Record<string, { active: boolean; ratio?: number }>; n: number } | null {
  const iP = col(g.header, /prophage/), iA = col(g.header, /^active|activity/), iR = col(g.header, /ratio/);
  if (iP < 0 || iA < 0) return null;
  const num = numberReader(g);
  const records: Record<string, { active: boolean; ratio?: number }> = Object.create(null);
  for (const r of g.rows) {
    if (!r[iP]) continue;
    const contig = r[iP].split('|')[0], now = { active: /^(active|yes|true|1)/i.test(r[iA] ?? ''), ratio: num(r, iR) }, old = records[contig];
    // a contig with more than one provirus is active when one of them is
    if (!old || Number(now.active) - Number(old.active) > 0 || (now.active === old.active && (now.ratio ?? 0) > (old.ratio ?? 0))) records[contig] = now;
  }
  return { records, n: g.rows.length };
}

export function parseCasOperons(text: string): CasOperon[] {
  const g = parseGrid(text);
  const iC = col(g.header, /^contig$/), iT = col(g.header, /^best_type$/, /^prediction$/, /^subtype$/), iX = col(g.header, /^sample$/);
  return g.rows.filter((r) => r[iC] && r[iT] && !/^(false|unknown|ambiguous)/i.test(r[iT])).map((r) => ({ contig: r[iC], host: r[iC], subtype: r[iT], sample: (iX >= 0 && r[iX]) || undefined }));
}

/** Spacer FASTA: headers name the array and the spacer index (e.g. contig_1@1:3, arrayA_spacer_3, arrayA:3). */
export function parseSpacerFasta(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let key = '';
  for (const line of text.split(/\r\n?|\n/)) {
    if (line.startsWith('>')) {
      const id = line.slice(1).trim().split(/\s/)[0];
      key = id.replace(/([_:@.|-]?(spacer)?[_:@.|-]?\d+)$/i, '') || id;
      if (!out.has(key)) out.set(key, []);
      out.get(key)!.push('');
    } else if (key && line.trim()) { const a = out.get(key)!; a[a.length - 1] += clean(line.trim()); }
  }
  return out;
}

export function parseGenericSpacers(text: string): CrisprArray[] {
  const g = parseGrid(text);
  const iA = col(g.header, /^(array|crispr|array_id|crispr_id)$/), iC = col(g.header, /^(contig|sequence|scaffold)$/), iSp = col(g.header, /^spacer(_seq(uence)?)?$/);
  const iH = col(g.header, /^(host|genome|bin|mag)$/), iX = col(g.header, /^sample$/), iT = col(g.header, /^(subtype|cas_type|type)$/);
  const by = new Map<string, CrisprArray>();
  for (const r of g.rows) {
    const contig = r[iC >= 0 ? iC : iA] ?? '';
    const id = (iA >= 0 ? r[iA] : '') || contig;
    if (!id || !r[iSp]) continue;
    const sample = iX >= 0 ? r[iX] || undefined : undefined, key = `${sample ?? ''}\t${id}`; // A1 of one sample is not A1 of another
    const a = by.get(key) ?? { id, contig, host: (iH >= 0 && r[iH]) || contig, sample, subtype: iT >= 0 ? r[iT] || undefined : undefined, spacers: [], tool: 'spacer table' };
    a.spacers.push(clean(r[iSp]));
    by.set(key, a);
  }
  return [...by.values()];
}

export function parseContig2Bin(text: string): Record<string, string> {
  const g = parseGrid(text);
  const rows = [g.header, ...g.rows].filter((r) => r.length >= 2);
  return Object.fromEntries(rows.map((r) => [r[0].trim(), r[1].trim().replace(/\.(fa|fasta|fna)$/i, '')]));
}

export function parseGtdbtk(text: string): Record<string, string[]> {
  const g = parseGrid(text);
  const iG = col(g.header, /^user_genome$/), iC = col(g.header, /^classification$/);
  return Object.fromEntries(g.rows.filter((r) => r[iG]).map((r) => [r[iG].replace(/\.(fa|fasta|fna)$/i, ''), parseLineage(r[iC] ?? '')]));
}

/** Add a parsed file to the CRISPR data (arrays, spacers, Cas operons, host map or host lineages). `kind` also says which arrays were
 *  renamed or replaced. */
export function addCrisprFile(d: CrisprData, text: string, name: string, samples: string[] = []): { data: CrisprData; kind: string; n: number } {
  const kind = sniffCrispr(text, name);
  const data: CrisprData = { arrays: d.arrays.map((a) => ({ ...a })), cas: d.cas.map((o) => ({ ...o })), hostLineage: Object.assign(Object.create(null), d.hostLineage), sources: d.sources.includes(name) ? d.sources : [...d.sources, name] };
  const sampleOf = (contig: string) => { const p = contig.split(/[|]/)[0]; return samples.includes(p) ? p : undefined; };
  // assemblers give every sample the same contig names, so a file named after a sample speaks of the contigs of that sample only
  const own = matchSample(name, samples);
  const mine = (x: { sample?: string; source?: string }) => { const its = x.sample ?? (x.source && matchSample(x.source, samples)); return !own || !its || its === own; };
  let n = 0, renamed = 0, replaced = 0;
  if (kind === 'minced' || kind === 'cctyper-crisprs' || kind === 'generic-spacers') {
    const arr = kind === 'minced' ? parseMinced(text) : kind === 'cctyper-crisprs' ? parseCctyperCrisprs(text) : parseGenericSpacers(text);
    for (const a of arr) {
      a.sample ??= sampleOf(a.contig); a.source = name;
      const twin = data.arrays.find((x) => x.id === a.id);
      if (twin && isOther(twin, a)) { a.id = `${a.sample ?? name.replace(/\.[a-z]+$/i, '')}|${a.id}`; renamed++; }
      const old = data.arrays.findIndex((x) => x.id === a.id);
      if (old < 0) { data.arrays.push(a); continue; }
      data.arrays[old] = { ...data.arrays[old], ...a, spacers: a.spacers.length ? a.spacers : data.arrays[old].spacers };
      replaced++;
    }
    n = arr.length;
  } else if (kind === 'cctyper-cas') {
    const ops = parseCasOperons(text).map((o) => ({ ...o, sample: o.sample ?? sampleOf(o.contig), source: name }));
    data.cas = [...data.cas.filter((o) => o.source !== name), ...ops]; n = ops.length;
    // arrays on the same contig without a subtype inherit the operon's
    for (const a of data.arrays) if (!a.subtype && mine(a)) { const o = ops.find((x) => x.contig === a.contig && (!x.sample || !a.sample || x.sample === a.sample)); if (o) a.subtype = o.subtype; }
  } else if (kind === 'spacers') {
    const sp = parseSpacerFasta(text), arrays = data.arrays.filter(mine);
    for (const [key, seqs] of sp) {
      const id = key.replace(/_CRISPR_(\d+)$/, '_CRISPR$1'); // MinCED writes contig_CRISPR_1_spacer_1
      const a = arrays.find((x) => x.id === id) ?? arrays.find((x) => x.id.endsWith(`|${id}`) && x.contig === id.replace(/_CRISPR\d+$/, '')) ?? arrays.find((x) => x.contig === key);
      if (a) a.spacers = seqs;
      else data.arrays.push({ id: key, contig: key, host: key, sample: sampleOf(key), spacers: seqs, tool: 'spacer FASTA', source: name });
      n++;
    }
  } else if (kind === 'contig2bin') {
    const m = parseContig2Bin(text);
    for (const a of data.arrays) if (mine(a) && m[a.contig]) { a.host = m[a.contig]; n++; }
    for (const o of data.cas) if (mine(o) && m[o.contig]) o.host = m[o.contig];
  } else if (kind === 'gtdbtk') {
    const m = parseGtdbtk(text); Object.assign(data.hostLineage, m); n = Object.keys(m).length;
  } else {
    throw new Error(`${name}: not recognised as MinCED output, a CRISPRCasTyper table, a spacer FASTA or table, a contig-to-genome table or a GTDB-Tk summary.`);
  }
  const of = (k: number) => `${k} ${k === 1 ? 'array' : 'arrays'}`;
  const notes = [renamed && `${of(renamed)} renamed, because other arrays have the same names`, replaced && `${of(replaced)} replaced`].filter(Boolean);
  return { data, kind: [kind, ...notes].join('; '), n };
}

/** Whether two arrays with the same name are different ones: of other samples, or of two files that do not agree. */
function isOther(x: CrisprArray, a: CrisprArray): boolean {
  if (x.sample && a.sample && x.sample !== a.sample) return true;
  const differ = <T,>(p: T | undefined, q: T | undefined) => p !== undefined && q !== undefined && p !== q;
  return x.source !== a.source && (differ(x.start, a.start) || differ(x.end, a.end) || (!!x.spacers.length && !!a.spacers.length && x.spacers.join() !== a.spacers.join()));
}

/** Subtype of each host: from its arrays or Cas operons. */
export function hostSubtypes(d: CrisprData): Map<string, Set<string>> {
  const m = new Map<string, Set<string>>();
  const add = (h: string, t?: string) => { const s = m.get(h) ?? new Set<string>(); if (t) s.add(t.replace(/^CAS-/i, '')); m.set(h, s); };
  for (const a of d.arrays) add(a.host, a.subtype);
  for (const o of d.cas) add(o.host, o.subtype);
  return m;
}

export const subtypeClass = (t: string) => (/^(I|III|IV|VII)(-|$)/.test(t) ? 'Class 1' : /^(II|V|VI)(-|$)/.test(t) ? 'Class 2' : 'unknown');

/** Match spacers to viral sequences with ≤ maxMm mismatches; best (fewest mismatches) hit per spacer and virus. */
export function matchSpacers(arrays: { id: string; host: string; spacers: string[] }[], viruses: Record<string, string>, maxMm: number, minLen = 20): SpacerMatch[] {
  const sp: { a: number; k: number; seq: string }[] = [];
  arrays.forEach((a, ai) => a.spacers.forEach((s, k) => { if (s.length >= minLen) sp.push({ a: ai, k, seq: s }); }));
  if (!sp.length) return [];
  const pieces = maxMm + 1;
  // no longer than a piece of the shortest spacer, or its last piece would not fit and matches would be missed
  const L = Math.floor(sp.reduce((n, s) => Math.min(n, s.seq.length), Infinity) / pieces);
  const seed = new Map<string, { s: number; off: number }[]>();
  sp.forEach((s, si) => { for (let p = 0; p < pieces; p++) { const off = p * L; const key = s.seq.slice(off, off + L); if (key.length === L) { const l = seed.get(key) ?? []; l.push({ s: si, off }); seed.set(key, l); } } });
  const best = new Map<string, SpacerMatch>();
  const ids = Object.keys(viruses);
  ids.forEach((v, vi) => {
    if (vi % 20 === 0) reportProgress(vi / ids.length);
    const fwd = clean(viruses[v]);
    for (const [strand, seq] of [['+', fwd], ['-', revcomp(fwd)]] as const) {
      for (let i = 0; i + L <= seq.length; i++) {
        const hits = seed.get(seq.substr(i, L));
        if (!hits) continue;
        for (const h of hits) {
          const s = sp[h.s].seq, st = i - h.off;
          if (st < 0 || st + s.length > seq.length) continue;
          let mm = 0;
          for (let q = 0; q < s.length && mm <= maxMm; q++) if (s[q] !== seq[st + q]) mm++;
          if (mm > maxMm) continue;
          const a = arrays[sp[h.s].a], key = `${a.id}\t${sp[h.s].k}\t${v}`;
          const old = best.get(key);
          if (!old || mm < old.mismatches) best.set(key, { array: a.id, host: a.host, spacer: sp[h.s].k, virus: v, mismatches: mm, strand, pos: strand === '+' ? st : seq.length - st - s.length });
        }
      }
    }
  });
  reportProgress(1);
  return [...best.values()];
}

/** Spacer sets per sample (for arrays assembled per sample) and their pairwise Jaccard similarity. */
export function spacerSharing(d: CrisprData, samples: string[]) {
  const sets = samples.map((s) => new Set(d.arrays.filter((a) => a.sample === s).flatMap((a) => a.spacers)));
  const J = sets.map((a) => sets.map((b) => { if (!a.size && !b.size) return NaN; let i = 0; a.forEach((x) => { if (b.has(x)) i++; }); return i / (a.size + b.size - i || 1); }));
  return { sizes: sets.map((s) => s.size), J };
}

/** Viruses targeted by CRISPR, as host evidence for the virome (host lineage from GTDB-Tk, else the host name as genus). */
export function crisprHostEvidence(matches: SpacerMatch[], hostLineage: Record<string, string[]>): Record<string, string[][]> {
  const out: Record<string, string[][]> = Object.create(null); // keys come from the file
  for (const m of matches) {
    const lin = hostLineage[m.host] ?? ['Bacteria', '', '', '', '', m.host.replace(/[_ .-]?(MAG|bin)?[_ .-]?\d+$/i, ''), ''];
    const list = (out[m.virus] ??= []);
    if (!list.some((l) => l[5] === lin[5])) list.push(lin);
  }
  return out;
}

// ---------- simulated tutorial data (linked to the virome example) ----------
function rng(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const SUBTYPE: Record<string, string> = { Bacteroides: 'II-C', Faecalibacterium: 'I-C', Escherichia: 'I-E', 'Escherichia-Shigella': 'I-E', Streptococcus: 'II-A', Enterococcus: 'II-A', Ruminococcus: 'III-A', Blautia: 'I-C', Roseburia: 'I-B', Prevotella: 'II-C', Alistipes: 'I-B', Klebsiella: 'I-E', Lactobacillus: 'II-A', Bifidobacterium: 'I-G' };

/** Viral sequences for the vOTUs and per-sample CRISPR arrays of their hosts, with spacers taken from the viruses (simulated). */
export function crisprExample(ds: Dataset): { sequences: Record<string, string>; crispr: CrisprData } {
  const r = rng(11);
  const B = 'ACGT';
  const sequences: Record<string, string> = {};
  const byHost = new Map<string, string[]>();
  for (const f of ds.features) {
    const len = 3000 + Math.floor(r() * 3000);
    let s = ''; for (let i = 0; i < len; i++) s += B[Math.floor(r() * 4)];
    sequences[f] = s;
    const g = ds.virome?.[f]?.host?.[5];
    if (g) byHost.set(g, [...(byHost.get(g) ?? []), f]);
  }
  const arrays: CrisprArray[] = [], cas: CasOperon[] = [], hostLineage: Record<string, string[]> = {};
  const mutate = (s: string, k: number) => { const a = s.split(''); for (let i = 0; i < k; i++) { const p = Math.floor(r() * a.length); a[p] = B[(B.indexOf(a[p]) + 1 + Math.floor(r() * 3)) % 4]; } return a.join(''); };
  for (const [g, vs] of byHost) {
    const host = `${g}_MAG_1`;
    hostLineage[host] = ds.virome?.[vs[0]]?.host ?? ['Bacteria', '', '', '', '', g, ''];
    const subtype = SUBTYPE[g] ?? (r() < 0.5 ? 'I-E' : 'II-A');
    // a core of old spacers (shared by all samples) and recent ones (sample-specific): half of them target the host's phages
    const pick = () => { if (r() < 0.55) { const v = vs[Math.floor(r() * vs.length)]; const s = sequences[v]; const p = Math.floor(r() * (s.length - 34)); const sp = s.slice(p, p + 32); return mutate(r() < 0.5 ? sp : revcomp(sp), r() < 0.6 ? 0 : r() < 0.7 ? 1 : 2); } let s = ''; for (let i = 0; i < 32; i++) s += B[Math.floor(r() * 4)]; return s; };
    const core = Array.from({ length: 6 + Math.floor(r() * 6) }, pick);
    const repeat = 'GTTTTAGAGCTATGCTGTTTTGAATGGTCCCAAAAC'.slice(0, 30 + Math.floor(r() * 6));
    for (const smp of ds.samples) {
      if (r() < 0.45) continue;
      const recent = Array.from({ length: Math.floor(r() * 4) }, pick);
      const contig = `${smp}|${g}_k141_${Math.floor(r() * 90000)}`;
      arrays.push({ id: `${contig}_CRISPR1`, contig, host, sample: smp, start: 100, end: 100 + (core.length + recent.length) * 66, repeat, subtype, spacers: [...recent, ...core], tool: 'simulated' });
      if (r() < 0.8) cas.push({ contig, host, subtype, sample: smp });
    }
  }
  return { sequences, crispr: { arrays, cas, hostLineage, sources: ['simulated CRISPRCasTyper-like arrays'] } };
}
