// Biosynthetic gene clusters (BGCs) of genomes: antiSMASH JSON (one file per genome), GECCO clusters.tsv, or any
// table with a genome and a product/type column. Products are grouped into broad classes, and the community BGC
// potential of a sample is Σ (genome relative abundance × number of BGCs of a class in that genome).
import type { Dataset } from './types';

/** `alt`: a second genome name to try when `genome` matches nothing (antiSMASH: the input file it records).
 *  `example`: made up by exampleBgcs, replaced as a whole when real results are added. */
export interface Bgc { genome: string; id: string; product: string; cls: string; contigEdge?: boolean; alt?: string; example?: boolean }

const strip = (s: string) => s.replace(/^.*[\\/]/, '').replace(/\.(json|tsv|txt|csv|gbk|fa|fna|fasta|clusters)(\.gz)?$/gi, '').replace(/\.(clusters|regions)$/i, '');

/** Broad class of an antiSMASH product or GECCO type. */
export function bgcClass(product: string): string {
  const p = product.toLowerCase().split(/[;,]/).map((x) => x.trim()).filter(Boolean);
  const has = (re: RegExp) => p.some((x) => re.test(x));
  const nrps = has(/nrps|^nrp$|nrp-metallophore/), pks = has(/pks|polyketide|^hgle-ks|^prodigiosin/);
  if (nrps && pks) return 'NRPS–PKS hybrid';
  if (nrps) return 'NRPS';
  if (pks) return 'PKS';
  if (has(/ripp|lanthipeptide|lassopeptide|sactipeptide|thiopeptide|bacteriocin|ranthipeptide|linaridin|^lap$|proteusin|cyanobactin|microviridin|bottromycin|glycocin|thioamitides|redox-cofactor|ras-ripp|epipeptide|cyclic-lactone-autoinducer/)) return 'RiPP';
  if (has(/terpene/)) return 'Terpene';
  if (has(/siderophore|metallophore/)) return 'Siderophore';
  if (has(/arylpolyene/)) return 'Aryl polyene';
  if (has(/betalactone/)) return 'β-lactone';
  if (has(/saccharide|oligosaccharide|aminoglycoside/)) return 'Saccharide';
  if (has(/alkaloid|indole|phenazine|hserlactone|butyrolactone|ectoine|nucleoside|resorcinol|phosphonate/)) return 'Other small molecule';
  return 'Other / unknown';
}

/** Parse one antiSMASH JSON result. The genome is the uploaded file name, as the UI asks; the input file antiSMASH
 *  records (often a shared Prokka/Bakta name such as PROKKA_01012024.gbk) is only tried when the file name does not
 *  match, or first when the file name is a generic antiSMASH output name. */
export function parseAntismashJson(text: string, filename: string): Bgc[] {
  const j = JSON.parse(text);
  if (!Array.isArray(j.records)) throw new Error('Not an antiSMASH JSON result (no "records").');
  const fromFile = strip(filename), fromInput = typeof j.input_file === 'string' && j.input_file ? strip(j.input_file) : '';
  const generic = /^(regions|results?|output|antismash|index|data)$/i.test(fromFile);
  const [genome, alt] = generic && fromInput ? [fromInput, fromFile] : [fromFile, fromInput && fromInput !== fromFile ? fromInput : undefined];
  const out: Bgc[] = [];
  for (const r of j.records) {
    const regions = (r.features ?? []).filter((f: { type: string }) => f.type === 'region');
    if (regions.length) {
      regions.forEach((f: { qualifiers?: Record<string, string[]> }, k: number) => {
        const q = f.qualifiers ?? {};
        const product = (q.product ?? ['unknown']).join(';');
        out.push({ genome, alt, id: `${r.id}.region${String(q.region_number?.[0] ?? k + 1).padStart(3, '0')}`, product, cls: bgcClass(product), contigEdge: /true/i.test(q.contig_edge?.[0] ?? '') });
      });
    } else for (const [k, a] of (r.areas ?? []).entries()) {
      const product = (a.products ?? ['unknown']).join(';');
      out.push({ genome, alt, id: `${r.id}.region${String(k + 1).padStart(3, '0')}`, product, cls: bgcClass(product) });
    }
  }
  return out;
}

/** GECCO clusters.tsv or a generic genome / product table. */
export function parseBgcTable(text: string, filename: string): Bgc[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'));
  if (lines.length < 2) throw new Error('The table has no rows.');
  const sep = lines[0].includes('\t') ? '\t' : ',';
  const h = lines[0].split(sep).map((x) => x.trim().toLowerCase());
  const col = (...names: string[]) => h.findIndex((x) => names.includes(x));
  const gi = col('genome', 'bin', 'mag', 'genome_id', 'user_genome', 'organism');
  const pi = col('type', 'product', 'products', 'class', 'bgc_type', 'product prediction', 'bigscape class');
  const ii = col('bgc_id', 'bgc', 'region', 'cluster', 'id', 'cluster_id');
  const ci = col('sequence_id', 'contig', 'record', 'record_id');
  const ei = col('contig_edge', 'edge');
  if (pi < 0) throw new Error('No product/type column (GECCO clusters.tsv has "type"; antiSMASH summaries have "product").');
  const fileGenome = strip(filename);
  return lines.slice(1).map((l, k) => {
    const c = l.split(sep);
    const product = (c[pi] ?? '').trim() || 'unknown';
    return {
      genome: gi >= 0 ? strip((c[gi] ?? '').trim()) : fileGenome,
      id: (ii >= 0 ? c[ii] : ci >= 0 ? `${c[ci]}_${k + 1}` : `${fileGenome}_${k + 1}`).trim(),
      product, cls: bgcClass(product), contigEdge: ei >= 0 ? /true|yes|1/i.test(c[ei] ?? '') : undefined,
    };
  });
}

export function parseBgcFile(text: string, filename: string): Bgc[] {
  return text.trimStart().startsWith('{') ? parseAntismashJson(text, filename) : parseBgcTable(text, filename);
}

/** Map BGC genome names onto the features of the table (exact, then without extensions, then by prefix), trying the
 *  alternative name when the first matches nothing. */
export function matchBgcs(ds: Dataset, bgcs: Bgc[]): { bgcs: Bgc[]; matched: number; unmatched: string[] } {
  const exact = new Set(ds.features);
  const byStrip = new Map(ds.features.map((f) => [strip(f), f]));
  const out: Bgc[] = [];
  const unmatched = new Set<string>();
  const find = (g: string) => exact.has(g) ? g : byStrip.get(strip(g)) ?? ds.features.find((x) => g.startsWith(x + '_') || g.startsWith(x + '.'));
  for (const { alt, ...b } of bgcs) {
    const f = find(b.genome) ?? (alt ? find(alt) : undefined);
    if (f) out.push({ ...b, genome: f }); else unmatched.add(b.genome);
  }
  return { bgcs: out, matched: new Set(out.map((b) => b.genome)).size, unmatched: [...unmatched] };
}

/** BGC count per genome and class, and community BGC potential per sample. */
export function bgcPotential(ds: Dataset, bgcs: Bgc[], sampleIdx: number[]) {
  const classes = [...new Set(bgcs.map((b) => b.cls))].sort();
  const per = new Map<string, number[]>();
  for (const b of bgcs) { const v = per.get(b.genome) ?? per.set(b.genome, classes.map(() => 0)).get(b.genome)!; v[classes.indexOf(b.cls)]++; }
  const tot = sampleIdx.map((j) => ds.counts.reduce((s, r) => s + r[j], 0) || 1);
  const values = classes.map(() => new Array(sampleIdx.length).fill(0));
  ds.features.forEach((f, i) => {
    const v = per.get(f);
    if (!v) return;
    sampleIdx.forEach((j, k) => { const a = ds.counts[i][j] / tot[k]; if (a) v.forEach((n, c) => { values[c][k] += a * n; }); });
  });
  return { classes, perGenome: per, values };
}

/** A small antiSMASH-like example for the MAG example (deterministic, labelled as an example). */
export function exampleBgcs(ds: Dataset): Bgc[] {
  const products = ['NRPS', 'T1PKS', 'terpene', 'lanthipeptide-class-ii', 'RiPP-like', 'arylpolyene', 'NI-siderophore', 'betalactone', 'NRPS;T1PKS', 'sactipeptide', 'cyclic-lactone-autoinducer', 'lassopeptide'];
  const out: Bgc[] = [];
  ds.features.forEach((f, i) => {
    const n = (i * 7 + 3) % 5;
    for (let k = 0; k < n; k++) {
      const product = products[(i * 5 + k * 3) % products.length];
      out.push({ genome: f, id: `${f}_region${k + 1}`, product, cls: bgcClass(product), contigEdge: (i + k) % 4 === 0, example: true });
    }
  });
  return out;
}
