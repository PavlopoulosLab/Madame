// Virome support: vOTU tables annotated with the outputs of the usual viral tools.
//   geNomad  *_virus_summary.tsv    → ICTV taxonomy (Viruses;realm;kingdom;phylum;class;order;family), length, topology
//   CheckV   quality_summary.tsv    → checkv_quality, completeness, contamination, provirus
//   iPHoP    Host_prediction_to_genus*.csv → host lineage (GTDB) + confidence
//   BACPHLIP (*.bacphlip) / PhaTYP / generic "lifestyle" column → virulent | temperate
//   PhaBOX 2 (PhaTYP, CHERRY, PhaGCN) → lifestyle, host with score, lineage
//   vConTACT2 genome_by_genome_overview.csv → viral cluster (≈ genus)
//   any table with an id column and some of: taxonomy, host, lifestyle, quality, completeness, length, cluster
// Viruses get their own hierarchy: realm → kingdom → phylum → class → order → family → vOTU.
import { isNumberColumn, noValue, numberReader } from './numbers';
import { parseGrid } from './parse';
import { parseLineage } from './taxonomy';
import type { Dataset } from './types';

export const VIRAL_RANKS = ['Realm', 'Kingdom', 'Phylum', 'Class', 'Order', 'Family', 'vOTU'];
export const QUALITY_ORDER = ['Not-determined', 'Low-quality', 'Medium-quality', 'High-quality', 'Complete'] as const;
export type CheckVQuality = (typeof QUALITY_ORDER)[number];
export type Lifestyle = 'virulent' | 'temperate';

export interface VirusInfo {
  /** ICTV lineage: realm, kingdom, phylum, class, order, family ('' when unknown) */
  taxonomy?: string[];
  length?: number;
  topology?: string;
  quality?: CheckVQuality;
  completeness?: number;
  contamination?: number;
  provirus?: boolean;
  /** predicted host as a 7-rank bacterial/archaeal lineage (domain … species): the best prediction */
  host?: string[];
  /** every predicted or observed host (iPHoP predictions above its cut-off, CRISPR matches, host-range assays) */
  hosts?: { lineage: string[]; confidence?: number }[];
  hostConfidence?: number;
  hostMethod?: string;
  lifestyle?: Lifestyle;
  lifestyleScore?: number;
  cluster?: string;
}
export type ViromeAnnotation = Record<string, VirusInfo>;

export interface ParsedAnnotation { tool: string; records: ViromeAnnotation; fields: string[] }

const lower = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, '_');

const NAMED_RANKS = ['realm', 'kingdom', 'phylum', 'class', 'order', 'family'];
/** A host in a cell of its own: a lineage, or the name of a genus or species. Undefined for an empty cell or a dash. */
function hostLineage(cell: string | undefined): string[] | undefined {
  if (noValue(cell)) return undefined;
  if (/[;|]/.test(cell!)) return parseLineage(cell!);
  const name = cell!.replace(/^(genus|species):|^[gs]__/i, '').replace(/_/g, ' ').trim(), species = /^([A-Z][a-z]+) (?!sensu )[a-z]/.exec(name);
  return parseLineage(species && !/^(Candidatus|Uncultured)$/i.test(species[1]) ? `g__${species[1]};s__${name}` : `g__${name}`);
}

/** geNomad/ICTV string ("Viruses;Duplodnaviria;Heunggongvirae;Uroviricota;Caudoviricetes;;") → 6 ranks realm…family. */
export function ictvLineage(s: string): string[] {
  const parts = s.split(/[;|]/).map((p) => p.trim().replace(/^[a-z]__/i, ''));
  if (/^viruses$/i.test(parts[0] ?? '')) parts.shift();
  const out = ['', '', '', '', '', ''];
  // ranked by ICTV suffixes when present, else positional
  const suffix: [RegExp, number][] = [[/viria$/, 0], [/virae$/, 1], [/viricota$/, 2], [/viricetes$/, 3], [/virales$/, 4], [/viridae$/, 5]];
  let positional = 0;
  for (const part of parts) {
    // PhaGCN names the rank: realm:Duplodnaviria
    const [, rank, name] = /^(\w+):(.*)$/.exec(part) ?? [], p = (name ?? part).trim();
    if (rank) { const k = NAMED_RANKS.indexOf(rank.toLowerCase()); if (k >= 0 && !noValue(p) && !/^unclassified/i.test(p)) out[k] = p; continue; }
    if (noValue(p) || /^unclassified/i.test(p)) { positional++; continue; }
    const hit = suffix.find(([re]) => re.test(p.toLowerCase()));
    if (hit) { out[hit[1]] = p; positional = hit[1] + 1; } else if (positional < 6) out[positional++] = p;
  }
  return out;
}

const QUALITY_MAP: Record<string, CheckVQuality> = { complete: 'Complete', 'high-quality': 'High-quality', high: 'High-quality', 'medium-quality': 'Medium-quality', medium: 'Medium-quality', 'low-quality': 'Low-quality', low: 'Low-quality', 'not-determined': 'Not-determined' };

/** Read one annotation file and say which tool it came from. */
export function parseViralAnnotation(text: string, filename = ''): ParsedAnnotation {
  const g = parseGrid(text);
  const num = numberReader(g);
  const h = g.header.map(lower);
  const col = (...names: string[]) => h.findIndex((x) => names.includes(x));
  // no prototype: an ID such as "__proto__" in the file would otherwise change every object in the page
  const records: ViromeAnnotation = Object.create(null);
  const fields = new Set<string>();
  const put = (id: string, info: VirusInfo) => {
    if (!id) return;
    const r = (records[id] ??= {});
    for (const [k, v] of Object.entries(info)) if (v !== undefined && v !== '') { (r as Record<string, unknown>)[k] = v; fields.add(k); }
  };
  let tool = 'table';
  const iId = Math.max(0, col('seq_name', 'contig_id', 'virus', 'votu', 'genome', 'accession', 'contig', 'id', 'sequence', 'name', 'feature_id'));

  if (col('virus_score') >= 0 && col('taxonomy') >= 0) {
    tool = 'geNomad';
    const iT = col('taxonomy'), iL = col('length'), iTop = col('topology');
    for (const r of g.rows) put(r[iId], { taxonomy: ictvLineage(r[iT] ?? ''), length: num(r, iL, true), topology: r[iTop] });
  } else if (col('checkv_quality') >= 0) {
    tool = 'CheckV';
    const iQ = col('checkv_quality'), iC = col('completeness'), iX = col('contamination'), iL = col('contig_length'), iP = col('provirus');
    for (const r of g.rows) put(r[iId], { quality: QUALITY_MAP[(r[iQ] ?? '').toLowerCase()] ?? 'Not-determined', completeness: num(r, iC), contamination: num(r, iX), length: num(r, iL, true), provirus: /^yes$/i.test(r[iP] ?? '') });
  } else if (col('host_genus', 'host_taxonomy', 'host_lineage') >= 0 && (col('confidence_score') >= 0 || /iphop/i.test(filename))) {
    tool = 'iPHoP';
    const iH = col('host_genus', 'host_taxonomy', 'host_lineage'), iS = col('confidence_score'), iM = col('list_of_methods');
    // the highest-confidence prediction becomes the host; all predictions are kept for host-range analyses
    const best = new Map<string, number>();
    for (const r of g.rows) {
      const s = num(r, iS) ?? 0;
      const lin = parseLineage(r[iH] ?? '');
      const rec = (records[r[iId]] ??= {});
      rec.hosts = addHost(rec.hosts, lin, s);
      fields.add('hosts');
      if ((best.get(r[iId]) ?? -1) >= s) continue;
      best.set(r[iId], s);
      put(r[iId], { host: lin, hostConfidence: s, hostMethod: r[iM] });
    }
  } else if (col('virulent') >= 0 && col('temperate') >= 0) {
    tool = 'BACPHLIP';
    const iV = col('virulent'), iTm = col('temperate');
    for (const r of g.rows) { const v = num(r, iV) ?? 0, t = num(r, iTm) ?? 0; if (v || t) put(r[iId], { lifestyle: t >= 0.5 ? 'temperate' : 'virulent', lifestyleScore: Math.max(v, t) }); }
  } else if (col('vc') >= 0 && col('vc_status') >= 0) {
    tool = 'vConTACT2';
    const iVC = col('vc'), iSt = col('vc_status');
    for (const r of g.rows) if (r[iVC] && !/outlier|singleton/i.test(r[iSt] ?? '')) put(r[iId], { cluster: r[iVC] });
  } else if (isHostMatrix(g)) {
    // host-range matrix: phages as rows, hosts (genus or strain names) as columns, 1 = infects / predicted
    tool = 'host-range matrix';
    for (const r of g.rows) {
      const rec = (records[r[0]] ??= {});
      g.header.slice(1).forEach((h, j) => { if (Number(r[j + 1]) > 0) { rec.hosts = addHost(rec.hosts, parseLineage(/[;|]/.test(h) ? h : `g__${h}`)); fields.add('hosts'); } });
      if (rec.hosts?.length && !rec.host) rec.host = rec.hosts[0].lineage;
    }
  } else {
    // PhaTYP (Accession, Pred, Score), virus–host pairs (CRISPR spacer matches…) or any table with recognisable columns
    // words such as "high" in a score column are left out
    const scores = (c: number) => (c >= 0 && isNumberColumn(g, c) ? c : -1);
    const iT = col('taxonomy', 'lineage', 'viral_taxonomy', 'ictv'), iH = col('host', 'host_genus', 'predicted_host', 'host_lineage'), iHC = scores(col('host_confidence', 'confidence', 'cherryscore'));
    const iPha = col('phatypscore'); // PhaTYP in PhaBOX 2: Accession, Length, TYPE, PhaTYPScore
    const iLf = iPha >= 0 ? col('type') : col('lifestyle', 'pred', 'prediction'), iLs = scores(iPha >= 0 ? iPha : col('score', 'lifestyle_score')), iQ = col('quality', 'checkv_quality', 'miuvig_quality');
    const iC = col('completeness'), iL = col('length', 'contig_length'), iCl = col('cluster', 'vc', 'viral_cluster', 'genus_cluster');
    tool = iLf >= 0 && (iPha >= 0 || h.includes('pred')) ? 'PhaTYP' : 'annotation table';
    for (const r of g.rows) {
      const lf = iLf >= 0 ? (r[iLf] ?? '').toLowerCase() : '';
      const hostLin = iH >= 0 ? hostLineage(r[iH]) : undefined;
      const sure = num(r, iHC), before = records[r[iId]];
      // the best prediction becomes the host, together with its own confidence
      const best = hostLin && (!before?.host || (sure ?? 0) > (before.hostConfidence ?? 0));
      if (hostLin && r[iId]) { const rec = (records[r[iId]] ??= {}); rec.hosts = addHost(rec.hosts, hostLin, sure); fields.add('hosts'); }
      put(r[iId], {
        taxonomy: iT >= 0 && !noValue(r[iT]) ? ictvLineage(r[iT]) : undefined,
        host: best ? hostLin : undefined,
        hostConfidence: best ? sure : undefined,
        lifestyle: /temperate|lysogen/.test(lf) ? 'temperate' : /virulent|lytic/.test(lf) ? 'virulent' : undefined,
        lifestyleScore: num(r, iLs),
        quality: iQ >= 0 ? QUALITY_MAP[(r[iQ] ?? '').toLowerCase()] : undefined,
        completeness: num(r, iC), length: num(r, iL, true), cluster: iCl >= 0 ? r[iCl] || undefined : undefined,
      });
    }
    if (!fields.size) throw new Error('No viral annotation columns recognised (expected geNomad, CheckV, iPHoP, BACPHLIP, PhaTYP or vConTACT2 output, or a table with taxonomy / host / lifestyle / quality columns).');
  }
  return { tool, records, fields: [...fields] };
}

/** Add a host to a list, once per genus (keeping the highest confidence). */
function addHost(list: VirusInfo['hosts'], lineage: string[], confidence?: number): NonNullable<VirusInfo['hosts']> {
  const out = [...(list ?? [])];
  const key = lineage[5] || lineage.filter(Boolean).pop() || '';
  if (!key) return out;
  const k = out.findIndex((h) => (h.lineage[5] || h.lineage.filter(Boolean).pop()) === key);
  if (k < 0) out.push({ lineage, confidence });
  else if ((confidence ?? 0) > (out[k].confidence ?? 0)) out[k] = { lineage, confidence };
  return out.sort((x, y) => (y.confidence ?? 0) - (x.confidence ?? 0));
}

/** A 0/1 matrix with phages as rows (first column) and hosts as the other columns. */
function isHostMatrix(g: { header: string[]; rows: string[][] }): boolean {
  if (g.header.length < 3 || g.rows.length < 2) return false;
  const known = /^(taxonomy|lineage|host|lifestyle|quality|completeness|length|cluster|score|pred|confidence|virus_score|checkv_quality)/i;
  if (g.header.slice(1).some((h) => known.test(h.trim()))) return false;
  return g.rows.slice(0, 50).every((r) => r.slice(1).every((v) => v === '0' || v === '1' || v === ''));
}

/** All hosts of a virus (the host list, or the single best host). */
export function hostsOf(info: VirusInfo | undefined): { lineage: string[]; confidence?: number }[] {
  if (!info) return [];
  if (info.hosts?.length) return info.hosts;
  return info.host && info.host.some((x) => x) ? [{ lineage: info.host, confidence: info.hostConfidence }] : [];
}

const hostKey = (lineage: string[] | undefined) => (lineage ? lineage[5] || lineage.filter(Boolean).pop() || '' : '');

/** Merge annotations (later files fill in or override fields; host lists are combined). */
export function mergeAnnotations(a: ViromeAnnotation, b: ViromeAnnotation): ViromeAnnotation {
  const out: ViromeAnnotation = Object.assign(Object.create(null), a);
  for (const [id, info] of Object.entries(b)) {
    const prev = out[id] ?? {};
    let hosts = prev.hosts;
    for (const h of info.hosts ?? []) hosts = addHost(hosts, h.lineage, h.confidence);
    const merged: VirusInfo = { ...prev, ...info, ...(hosts ? { hosts } : {}) };
    // the best host of the merged list is the host, whichever file it came from: a later file with no confidence must
    // not replace a confident prediction, and the confidence and method must stay with their own host
    const best = hosts?.[0];
    if (best) {
      const method = (r: VirusInfo) => (hostKey(r.host) === hostKey(best.lineage) ? r.hostMethod : undefined);
      merged.host = best.lineage;
      merged.hostConfidence = best.confidence;
      merged.hostMethod = method(info) ?? method(prev);
    }
    out[id] = merged;
  }
  return out;
}

/** Match annotation ids to table features: exact, then without a "|provirus_…" suffix or a trailing "_1"-style ORF index. */
function matchIds(features: string[], ann: ViromeAnnotation): Map<string, VirusInfo> {
  const norm = (s: string) => s.trim().replace(/\|provirus.*$/, '').replace(/\s.*$/, '');
  const byNorm = new Map<string, VirusInfo>();
  for (const [id, info] of Object.entries(ann)) { const k = norm(id); byNorm.set(k, mergeAnnotations({ x: byNorm.get(k) ?? {} }, { x: info }).x); }
  const out = new Map<string, VirusInfo>();
  // merge every annotation of the same contig (e.g. CheckV on "c2" and geNomad on "c2|provirus_10_5000"); exact ids win
  for (const f of features) { const a = byNorm.get(norm(f)), b = ann[f]; if (a || b) out.set(f, mergeAnnotations({ x: a ?? {} }, { x: b ?? {} }).x); }
  return out;
}

/** Turn a table into a virome dataset: ICTV hierarchy (realm … family → vOTU) and per-vOTU annotation. */
export function applyVirome(ds: Dataset, ann: ViromeAnnotation): { ds: Dataset; matched: number } {
  const m = matchIds(ds.features, ann);
  const virome: ViromeAnnotation = Object.assign(Object.create(null), ds.virome);
  const taxonomy: Record<string, string[]> = Object.create(null);
  for (const f of ds.features) {
    const info = mergeAnnotations({ x: virome[f] ?? {} }, { x: m.get(f) ?? {} }).x;
    if (Object.keys(info).length) virome[f] = info;
    // keep an earlier viral lineage; else read one from the table's own taxonomy column if it looks ICTV-like
    const own = ds.taxonomy[f] ?? [];
    const fromTable = own.some((x) => /viri(a|ae|cota|cetes|ales|dae)$/.test(x)) ? ictvLineage(own.join(';')) : null;
    const lin = info.taxonomy ?? fromTable ?? ['', '', '', '', '', ''];
    taxonomy[f] = [...lin.slice(0, 6), f];
  }
  return {
    ds: { ...ds, kind: 'virome', rankNames: VIRAL_RANKS, taxonomy, virome, notes: [...ds.notes.filter((n) => !n.startsWith('Virome:')), `Virome: ${m.size} of ${ds.features.length} vOTUs annotated.`] },
    matched: m.size,
  };
}

export interface ViralFilter { minQuality?: CheckVQuality; minLength?: number; minCompleteness?: number }
/** vOTUs failing the quality filter (MIUViG: medium quality = ≥ 50% complete, high = ≥ 90%). Unannotated vOTUs fail a quality threshold. */
export function viralFilterDrops(ds: Dataset, f: ViralFilter | undefined): Set<string> {
  const drop = new Set<string>();
  if (!f || !ds.virome) return drop;
  const qi = f.minQuality ? QUALITY_ORDER.indexOf(f.minQuality) : -1;
  for (const id of ds.features) {
    const v = ds.virome[id] ?? {};
    if (qi > 0 && QUALITY_ORDER.indexOf(v.quality ?? 'Not-determined') < qi) drop.add(id);
    else if (f.minLength && (v.length ?? 0) < f.minLength) drop.add(id);
    else if (f.minCompleteness && (v.completeness ?? 0) < f.minCompleteness) drop.add(id);
  }
  return drop;
}

/** vOTU abundances summed by predicted host (at a bacterial rank index, 1 = phylum … 5 = genus), as a new taxon table. */
export function hostLevelDataset(ds: Dataset, rankIdx = 5): Dataset {
  const groups = new Map<string, { lineage: string[]; row: number[] }>();
  ds.features.forEach((f, i) => {
    const host = ds.virome?.[f]?.host;
    const known = host && host.some((x) => x);
    const lin = known ? [...host!.slice(0, rankIdx + 1), ...Array(6 - rankIdx).fill('')] : ['No host predicted', '', '', '', '', '', ''];
    const key = known ? lin.slice(0, rankIdx + 1).map((x, k) => x || `unclassified ${k}`).join('|') : 'none';
    const g = groups.get(key) ?? { lineage: lin, row: new Array(ds.samples.length).fill(0) };
    ds.counts[i].forEach((v, j) => (g.row[j] += v));
    groups.set(key, g);
  });
  const entries = [...groups.entries()];
  const features = entries.map(([k]) => (k === 'none' ? 'No host predicted' : `host:${k}`));
  return {
    name: `${ds.name}: viral abundance by predicted host`, source: 'virome-host', kind: 'taxa',
    samples: [...ds.samples], features, counts: entries.map(([, g]) => g.row),
    taxonomy: Object.fromEntries(entries.map(([, g], k) => [features[k], g.lineage])),
    metadata: ds.metadata, metaFields: ds.metaFields, isRelative: ds.isRelative,
    ...(ds.provenance ? { provenance: ds.provenance, edited: true } : {}), // the metadata are still those of the source
    notes: ['Each feature is the summed abundance of the vOTUs predicted to infect one host (iPHoP or similar). vOTUs without a prediction are pooled as "No host predicted".'],
    hostOf: ds,
  };
}

/** Abundance-weighted fraction of temperate vOTUs per sample (NaN when no vOTU in the sample has a lifestyle call). */
export function temperateFraction(ds: Dataset): number[] {
  return ds.samples.map((_, j) => {
    let t = 0, all = 0;
    ds.features.forEach((f, i) => { const l = ds.virome?.[f]?.lifestyle; if (!l) return; all += ds.counts[i][j]; if (l === 'temperate') t += ds.counts[i][j]; });
    return all > 0 ? t / all : NaN;
  });
}
