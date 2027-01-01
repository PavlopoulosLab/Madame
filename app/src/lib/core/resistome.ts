// Resistome: antimicrobial resistance genes (ARGs) per sample or per genome, with drug class, mechanism and gene
// family, and whether they sit on plasmids (mobile).
//   RGI main output (CARD; contigs or MAGs)          → hits: ARO gene, drug class, mechanism, AMR gene family
//   RGI bwt gene_mapping_data.txt (reads → CARD)      → read counts per gene (one file per sample)
//   AMRFinderPlus output                              → hits: gene symbol, class/subclass, element type
//   any genes × samples table with a class column     → abundance matrix (e.g. ARGs-OAP, ShortBRED)
//   geNomad plasmid_summary.tsv (or a list of contigs) → plasmid contigs, so ARGs can be flagged as mobile
// A file belongs to a sample (or to a genome) when its name contains that sample's (genome's) ID.
import { leftOutNote, noValue, numberReader } from './numbers';
import { parseGrid } from './parse';
import { holdsId } from './strains';
import type { Dataset, OmicsLayer } from './types';

export interface ArgHit { gene: string; drugClass: string; mechanism: string; family: string; contig: string; owner: string; ownerKind: 'sample' | 'genome' | 'file'; identity?: number; coverage?: number; tool: string; reads?: number; /** the file it was read from */ source?: string }
export interface Resistome { hits: ArgHit[]; matrix?: { genes: string[]; samples: string[]; values: number[][]; unit: string }; plasmids: string[]; sources: string[] }

export const emptyResistome = (): Resistome => ({ hits: [], plasmids: [], sources: [] });
const col = (h: string[], ...re: RegExp[]) => h.findIndex((x) => re.some((r) => r.test(x.trim().toLowerCase())));
/** "fluoroquinolone antibiotic; tetracycline antibiotic" → "fluoroquinolone; tetracycline"; several classes → "multidrug" */
export function tidyClass(s: string): string {
  const parts = [...new Set(s.split(/[;/,]/).map((x) => {
    const raw = x.trim(), t = raw.toLowerCase().replace(/ antibiotic$/, '');
    // a plural s is dropped, but not from an abbreviation such as MLS, which would become "ml"
    const word = /^[A-Z][A-Z0-9-]*$/.test(raw) ? t : t.replace(/s$/, '');
    return /^mls[ab]?$/.test(word) ? 'macrolide-lincosamide-streptogramin' : word;
  }).filter(Boolean))];
  if (!parts.length) return 'unknown';
  // one methylase (erm) protects from these three, which is one class of resistance and not resistance to many drugs
  if (parts.length > 2 && parts.every((x) => /^(macrolide|lincosamide|streptogramin( [ab])?)$/.test(x))) return 'macrolide-lincosamide-streptogramin';
  return parts.length > 2 ? 'multidrug' : parts.join('; ');
}
const tidyMech = (s: string) => (s || 'unknown').split(';').map((x) => x.trim().replace(/^antibiotic /, '')).filter(Boolean).slice(0, 2).join('; ') || 'unknown';

/** Which sample or genome a file belongs to, from its name (longest ID contained in the name wins). */
export function ownerOf(name: string, samples: string[], genomes: string[]): { owner: string; kind: ArgHit['ownerKind'] } {
  const base = name.replace(/\.(txt|tsv|csv|tab)$/i, '');
  const pick = (ids: string[]) => ids.filter((id) => holdsId(base, id)).sort((a, b) => b.length - a.length)[0];
  const g = pick(genomes); if (g) return { owner: g, kind: 'genome' };
  const s = pick(samples); if (s) return { owner: s, kind: 'sample' };
  return { owner: base.replace(/[._-]?(rgi|amrfinder(plus)?|card|resfinder|args?|gene_mapping_data|overall_mapping_stats).*$/i, '') || base, kind: 'file' };
}

export type ResistomeFile = 'rgi' | 'rgi-bwt' | 'amrfinder' | 'matrix' | 'plasmids' | null;
export function sniffResistome(text: string): ResistomeFile {
  let g; try { g = parseGrid(text); } catch { return null; }
  const h = g.header.map((x) => x.trim().toLowerCase());
  if (h.includes('best_hit_aro') || (h.includes('aro') && h.includes('cut_off'))) return 'rgi';
  if (h.includes('aro term') && h.some((x) => /all mapped reads|completely mapped reads/.test(x))) return 'rgi-bwt';
  if ((h.includes('gene symbol') || h.includes('element symbol')) && h.includes('class')) return 'amrfinder';
  if (h.includes('seq_name') && !h.includes('virus_score') && (h.includes('conjugation_genes') || h.includes('plasmid_score') || h.includes('n_hallmarks'))) return 'plasmids';
  if (g.header.length > 2 && g.rows.length && col(g.header, /^(class|drug_class|drug class|type)$/) >= 0) return 'matrix';
  return null;
}

/** Parse one resistome file; hits get the owner (sample or genome) of the file. */
export function addResistomeFile(r: Resistome, text: string, name: string, samples: string[], genomes: string[]): { res: Resistome; kind: string; n: number; notes: string[] } {
  const kind = sniffResistome(text);
  const res: Resistome = { hits: r.hits.filter((h) => h.source !== name), matrix: r.matrix, plasmids: [...r.plasmids], sources: r.sources.includes(name) ? r.sources : [...r.sources, name] };
  const before = res.hits.length; // a file that is loaded again takes the place of its earlier hits
  const g = parseGrid(text);
  const num = numberReader(g);
  const { owner, kind: ok } = ownerOf(name, samples, genomes);
  let n = 0;
  const notes: string[] = [];
  if (kind === 'rgi') {
    const iG = col(g.header, /^best_hit_aro$/), iC = col(g.header, /^contig$/), iD = col(g.header, /^drug class$/), iM = col(g.header, /^resistance mechanism$/), iF = col(g.header, /^amr gene family$/);
    const iI = col(g.header, /^best_identities$/), iL = col(g.header, /percentage length of reference/), iCut = col(g.header, /^cut_off$/);
    for (const row of g.rows) {
      if (!row[iG]) continue;
      if (iCut >= 0 && /loose/i.test(row[iCut] ?? '')) continue; // Perfect and Strict only, as CARD recommends
      res.hits.push({ gene: row[iG], drugClass: tidyClass(row[iD] ?? ''), mechanism: tidyMech(row[iM] ?? ''), family: row[iF] || row[iG], contig: (row[iC] ?? '').replace(/_\d+$/, ''), owner, ownerKind: ok, identity: num(row, iI), coverage: num(row, iL), tool: 'RGI' });
      n++;
    }
  } else if (kind === 'rgi-bwt') {
    const iG = col(g.header, /^aro term$/), iR = col(g.header, /^all mapped reads$/), iD = col(g.header, /^drug class$/), iM = col(g.header, /^resistance mechanism$/), iF = col(g.header, /^amr gene family$/), iCov = col(g.header, /^(average )?percent coverage$/);
    for (const row of g.rows) {
      const reads = num(row, iR, true) ?? 0;
      if (!row[iG] || !reads) continue;
      // the owner stays a "file" when no sample ID is in its name, so that the page can report the file as unassigned
      res.hits.push({ gene: row[iG], drugClass: tidyClass(row[iD] ?? ''), mechanism: tidyMech(row[iM] ?? ''), family: row[iF] || row[iG], contig: '', owner, ownerKind: ok, coverage: num(row, iCov), tool: 'RGI bwt', reads });
      n++;
    }
  } else if (kind === 'amrfinder') {
    const iG = col(g.header, /^(gene|element) symbol$/), iN = col(g.header, /^(sequence|element) name$/), iC = col(g.header, /^contig id$/), iT = col(g.header, /^element type$/, /^type$/);
    const iCl = col(g.header, /^class$/), iI = col(g.header, /% identity to reference/), iL = col(g.header, /% coverage of reference/);
    const iSam = col(g.header, /^name$/); // amrfinder --name adds the sample as the first column
    for (const row of g.rows) {
      if (!row[iG] || (iT >= 0 && row[iT] && !/^AMR$/i.test(row[iT]))) continue; // resistance genes only (not stress/virulence)
      const own = iSam >= 0 && row[iSam] ? ownerOf(row[iSam], samples, genomes) : { owner, kind: ok };
      res.hits.push({ gene: row[iG], drugClass: tidyClass(row[iCl] ?? ''), mechanism: 'unknown' /* the file has none; its subclass lists drugs */, family: row[iN] || row[iG], contig: row[iC] ?? '', owner: own.owner, ownerKind: own.kind, identity: num(row, iI), coverage: num(row, iL), tool: 'AMRFinderPlus' });
      n++;
    }
  } else if (kind === 'plasmids') {
    const iS = col(g.header, /^seq_name$/);
    // assemblers give every sample the same contig names, so a file of one sample marks the contigs of that sample only
    const own = ok === 'file' ? '' : `${owner}\t`;
    res.plasmids = [...new Set([...res.plasmids, ...g.rows.map((row) => row[iS]).filter(Boolean).map((x) => own + x)])];
    n = g.rows.length;
  } else if (kind === 'matrix') {
    const iCl = col(g.header, /^(class|drug_class|drug class|type)$/), iM = col(g.header, /^(mechanism|resistance mechanism)$/);
    // other columns, such as gene lengths, look like samples but are none
    const others = g.header.map((h, c) => ({ h, c })).filter(({ c }) => c > 0 && c !== iCl && c !== iM), sCols = others.filter(({ h }) => samples.includes(h));
    if (!sCols.length) throw new Error(`${name}: no column has the name of a loaded sample. Check that both tables use the same sample IDs.`);
    const unused = leftOutNote(others.filter((x) => !sCols.includes(x)).map(({ h, c }) => h || `column ${c + 1}`), 'no loaded sample has this name');
    if (unused) notes.push(unused);
    const empty = sCols.filter(({ c }) => g.rows.some((row) => row[0] && noValue(row[c]))).map(({ h }) => h);
    if (empty.length) notes.push(`Cells without a value were read as 0, gene not found (${empty.slice(0, 5).join(', ')}${empty.length > 5 ? ' …' : ''}).`);
    for (const row of g.rows) {
      if (!row[0]) continue;
      for (const { h, c } of sCols) { const v = num(row, c) ?? 0; if (v > 0) res.hits.push({ gene: row[0], drugClass: tidyClass(row[iCl] ?? ''), mechanism: iM >= 0 ? tidyMech(row[iM]) : 'unknown', family: row[0], contig: '', owner: h, ownerKind: 'sample', tool: 'ARG table', reads: v }); }
      n++;
    }
  } else if (g.header.some((h) => /^virus_score$/i.test(h))) {
    throw new Error(`${name}: this table of geNomad also holds contigs that are not plasmids. Choose the file whose name ends in _plasmid_summary.tsv.`);
  } else {
    throw new Error(`${name}: not recognised as RGI output (main or bwt), AMRFinderPlus output, a genes × samples ARG table with a class column, or a geNomad plasmid summary.`);
  }
  for (const h of res.hits.slice(before)) h.source = name;
  const { there } = oneMeasure(res.hits);
  if (there.length > 1) notes.push(`The files measure the genes in different ways (${there.map((k) => COUNTED[k]).join('; ')}), which cannot be added up. The amounts use only the ${COUNTED[there[0]]}; load the other files on their own to see theirs.`);
  return { res, kind: kind!, n, notes };
}

export const isMobile = (h: ArgHit, plasmids: Set<string>) => !!h.contig && (plasmids.has(h.contig) || plasmids.has(`${h.owner}\t${h.contig}`) || /plasmid/i.test(h.contig));

const COUNTED = { genome: 'genome-weighted copies per million', reads: 'reads or the values of a table', hits: 'numbers of genes found' };
/** The hits that can be added up: copies in genomes, reads and numbers of genes are different measures. The first of them that is there is used. */
function oneMeasure(hits: ArgHit[]) {
  const by: Record<keyof typeof COUNTED, ArgHit[]> = { genome: [], reads: [], hits: [] };
  for (const h of hits) by[h.ownerKind === 'genome' ? 'genome' : h.reads !== undefined ? 'reads' : 'hits'].push(h);
  const there = (Object.keys(by) as (keyof typeof COUNTED)[]).filter((k) => by[k].length);
  return { used: there.length ? by[there[0]] : [], there };
}

/** Genes × samples abundance: reads (mapping, tables) or hit counts (assemblies); genome hits are weighted by genome abundance. */
export function resistomeMatrix(r: Resistome, ds: Dataset): { genes: string[]; meta: Record<string, ArgHit>; values: number[][]; unit: string } {
  const { used } = oneMeasure(r.hits), genes = [...new Set(used.map((h) => h.gene))].sort();
  const meta: Record<string, ArgHit> = Object.create(null); // a gene may be called “constructor”
  for (const h of used) meta[h.gene] ??= h;
  const gi = new Map(genes.map((g, i) => [g, i]));
  const values = genes.map(() => new Array(ds.samples.length).fill(0));
  const si = new Map(ds.samples.map((s, j) => [s, j]));
  const reads = used.some((h) => h.reads !== undefined), whole = used.every((h) => h.reads === undefined || Number.isInteger(h.reads)); // RPKM, TPM and the like are not reads
  const byGenome = used.filter((h) => h.ownerKind === 'genome');
  if (byGenome.length) {
    const fi = new Map(ds.features.map((f, i) => [f, i]));
    const tot = ds.samples.map((_, j) => ds.counts.reduce((s, row) => s + row[j], 0) || 1);
    for (const h of byGenome) { const i = fi.get(h.owner); if (i === undefined) continue; ds.samples.forEach((_, j) => (values[gi.get(h.gene)!][j] += (ds.counts[i][j] / tot[j]) * 1e6)); }
  }
  for (const h of used) if (h.ownerKind !== 'genome') { const j = si.get(h.owner); if (j !== undefined) values[gi.get(h.gene)!][j] += h.reads ?? 1; }
  return { genes, meta, values, unit: byGenome.length ? 'genome-weighted copies per million' : reads ? (whole ? 'reads' : 'abundance as in the file') : 'gene hits' };
}

/** The resistome as a dataset (genes as features, drug class → mechanism → gene family → gene), so every view can use it. */
export function resistomeDataset(r: Resistome, ds: Dataset): Dataset {
  const m = resistomeMatrix(r, ds);
  const keep = m.genes.map((_, i) => i).filter((i) => m.values[i].some((v) => v > 0));
  const genes = keep.map((i) => m.genes[i]);
  return {
    name: `${ds.name}: resistome`, source: 'resistome', kind: 'functions', rankNames: ['Resistome', 'Drug class', 'Mechanism', 'Gene family', 'Gene family', 'Gene family', 'Gene'],
    samples: [...ds.samples], features: genes, counts: keep.map((i) => m.values[i]),
    taxonomy: Object.fromEntries(genes.map((g) => { const h = m.meta[g]; return [g, ['Resistome', h.drugClass, h.mechanism, h.family, h.family, h.family, g]]; })),
    metadata: ds.metadata, metaFields: ds.metaFields, isRelative: m.unit !== 'reads' && m.unit !== 'gene hits',
    ...(ds.provenance ? { provenance: ds.provenance, edited: true } : {}), // the metadata are still those of the source
    resistome: r,
    notes: [`Resistome of ${ds.name}: ${genes.length} resistance genes (${m.unit}); hierarchy drug class → mechanism → gene family → gene.`],
  };
}

/** The resistome as a second table for the Multi-omics view (genes × samples). */
export function resistomeLayer(r: Resistome, ds: Dataset): OmicsLayer {
  const m = resistomeMatrix(r, ds);
  return { name: `Resistome (${m.unit})`, features: m.genes, samples: [...ds.samples], values: m.values };
}

// ---------- simulated tutorial (on the IBD example) ----------
const GENES: [string, string, string, string, number, boolean][] = [
  // gene, drug class, mechanism, family, link to Enterobacteriaceae (0–1), often on plasmids
  ['tet(Q)', 'tetracycline', 'target protection', 'tetracycline-resistant ribosomal protection protein', 0, false],
  ['tet(W)', 'tetracycline', 'target protection', 'tetracycline-resistant ribosomal protection protein', 0, false],
  ['tet(O)', 'tetracycline', 'target protection', 'tetracycline-resistant ribosomal protection protein', 0, false],
  ['ErmB', 'macrolide; lincosamide', 'target alteration', 'Erm 23S ribosomal RNA methyltransferase', 0.2, true],
  ['ErmF', 'macrolide; lincosamide', 'target alteration', 'Erm 23S ribosomal RNA methyltransferase', 0, false],
  ['mefA', 'macrolide', 'efflux', 'major facilitator superfamily (MFS) antibiotic efflux pump', 0, false],
  ['cfxA2', 'cephalosporin; penam', 'inactivation', 'CfxA beta-lactamase', 0, false],
  ['TEM-1', 'multidrug', 'inactivation', 'TEM beta-lactamase', 0.9, true],
  ['CTX-M-15', 'cephalosporin', 'inactivation', 'CTX-M beta-lactamase', 0.95, true],
  ["APH(3')-IIIa", 'aminoglycoside', 'inactivation', "APH(3')", 0.3, true],
  ['ANT(6)-Ia', 'aminoglycoside', 'inactivation', 'ANT(6)', 0.1, false],
  ['sul1', 'sulfonamide', 'target replacement', 'sulfonamide resistant sul', 0.8, true],
  ['sul2', 'sulfonamide', 'target replacement', 'sulfonamide resistant sul', 0.8, true],
  ['dfrA1', 'diaminopyrimidine', 'target replacement', 'trimethoprim resistant dihydrofolate reductase dfr', 0.7, true],
  ['acrB', 'multidrug', 'efflux', 'resistance-nodulation-cell division (RND) antibiotic efflux pump', 1, false],
  ['qnrS1', 'fluoroquinolone', 'target protection', 'quinolone resistance protein (qnr)', 0.9, true],
  ['lnuC', 'lincosamide', 'inactivation', 'lincosamide nucleotidyltransferase (LNU)', 0.1, false],
  ['catA1', 'phenicol', 'inactivation', 'chloramphenicol acetyltransferase (CAT)', 0.6, true],
];

export function resistomeExample(base: Dataset): Dataset {
  let seed = 23;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const tot = base.samples.map((_, j) => base.counts.reduce((s, r) => s + r[j], 0) || 1);
  const entero = base.samples.map((_, j) => base.features.reduce((s, f, i) => s + (/Enterobacter|Escherichia|Klebsiella/i.test((base.taxonomy[f] ?? []).join(' ')) ? base.counts[i][j] / tot[j] : 0), 0));
  const hits: ArgHit[] = [];
  const plasmids: string[] = [];
  base.samples.forEach((s, j) => {
    for (const [gene, cls, mech, fam, link, mobile] of GENES) {
      const lam = 40 * (1 - link) * (0.5 + rnd()) + 4000 * link * entero[j] * (0.5 + rnd());
      const reads = Math.round(lam * Math.exp(0.6 * (rnd() - 0.5)));
      if (reads < 2 || rnd() < 0.12) continue;
      const contig = mobile && rnd() < 0.7 ? `${s}_plasmid_${Math.floor(rnd() * 999)}` : `${s}_contig_${Math.floor(rnd() * 99999)}`;
      if (contig.includes('plasmid')) plasmids.push(contig);
      hits.push({ gene, drugClass: cls, mechanism: mech, family: fam, contig, owner: s, ownerKind: 'sample', tool: 'simulated RGI bwt', reads, coverage: 80 + rnd() * 20 });
    }
  });
  return { ...base, name: 'Example: IBD vs control with resistome (simulated)', resistome: { hits, plasmids, sources: ['simulated'] },
    notes: [...base.notes, 'Resistome simulated: resistance-gene read counts per sample, with β-lactamases, sul and qnr genes following Enterobacteriaceae abundance and often on plasmids. Gene names and classes follow CARD; the numbers are not measurements.'] };
}
