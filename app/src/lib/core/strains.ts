// Strain-level analysis: is the same strain of a species found in two samples? Used for strain persistence within a
// person, and for transmission between people (mother–infant, household, donor–recipient after faecal transplant).
//   StrainPhlAn: one Newick tree per species (tips = samples) → normalised phylogenetic distance
//                (patristic distance / total branch length; Valles-Colomer et al. 2023)
//   inStrain compare genomeWide_compare.tsv → popANI per genome and sample pair (same strain at ≥ 99.999%)
//   any table: species, sample1, sample2 and a distance or an ANI column
// Two samples share a strain when their distance is below the species' threshold (by default the 3rd percentile of
// distances between unrelated people, as in Valles-Colomer et al., and of all pairs of different people when there are
// fewer than ten unrelated ones; or a fixed value) or their ANI is above a cut-off.
import { notRecorded } from './missing';
import { isNumberColumn, numberReader } from './numbers';
import { parseGrid } from './parse';
import { parseNewick } from './newick';
import type { Dataset } from './types';

export interface StrainPair { a: string; b: string; d: number }
export interface StrainData { measure: 'distance' | 'ani'; species: Record<string, StrainPair[]>; sources: string[] }
export type Relation = 'same person' | 'related' | 'unrelated';

/** Whether a label holds this ID as a whole: S1 is not in S10, nor 1_A in 21_A. */
export function holdsId(label: string, id: string): boolean {
  for (let at = label.indexOf(id); id && at >= 0; at = label.indexOf(id, at + 1)) {
    const before = label[at - 1] ?? '', after = label[at + id.length] ?? '';
    if (!(/^\d/.test(id) && /\d/.test(before)) && !(/\d$/.test(id) && /\d/.test(after))) return true;
  }
  return false;
}

/** Match a label to a sample ID (exact, else the longest sample ID contained in it). */
export function matchSample(label: string, samples: string[]): string | undefined {
  if (samples.includes(label)) return label;
  return samples.filter((s) => holdsId(label, s)).sort((x, y) => y.length - x.length)[0];
}

/** Patristic distances between the tips of a tree, normalised by the total branch length. */
export function treeDistances(newick: string, samples: string[]): StrainPair[] {
  const t = parseNewick(newick);
  const n = t.parent.length;
  const depth = new Float64Array(n);
  const order: number[] = [];
  const stack = [t.root];
  while (stack.length) { const v = stack.pop()!; order.push(v); for (const c of t.children[v]) { depth[c] = depth[v] + t.length[c]; stack.push(c); } }
  const total = t.length.reduce((a, b) => a + b, 0) || 1;
  const anc = (v: number) => { const s = new Set<number>(); for (let u = v; u >= 0; u = t.parent[u]) s.add(u); return s; };
  const tips = t.tips.map((k) => ({ k, s: matchSample(t.label[k], samples) })).filter((x) => x.s);
  const ancs = tips.map((x) => anc(x.k));
  const out: StrainPair[] = [];
  for (let i = 0; i < tips.length; i++) for (let j = i + 1; j < tips.length; j++) {
    if (tips[i].s === tips[j].s) continue; // two runs of one sample are no pair of samples
    let lca = tips[j].k; while (lca >= 0 && !ancs[i].has(lca)) lca = t.parent[lca];
    out.push({ a: tips[i].s!, b: tips[j].s!, d: (depth[tips[i].k] + depth[tips[j].k] - 2 * depth[Math.max(0, lca)]) / total });
  }
  return out;
}

export type StrainFile = 'tree' | 'instrain' | 'pairs' | null;
export function sniffStrain(text: string): StrainFile {
  const t = text.trimStart();
  if (/^(\[[^\]]*\]\s*)*\(/.test(t)) return 'tree'; // a tree may start with a comment, such as [&R]
  let g; try { g = parseGrid(text); } catch { return null; }
  const h = g.header.map((x) => x.trim().toLowerCase());
  if (h.includes('popani') && h.includes('name1') && h.includes('name2')) return 'instrain';
  if (h.some((x) => /^(sample_?1|sample_?a|name1|s1)$/.test(x)) && h.some((x) => /^(sample_?2|sample_?b|name2|s2)$/.test(x)) && h.some((x) => /dist|ani|ngd/.test(x))) return 'pairs';
  return null;
}

/** Species name from a StrainPhlAn file name such as RAxML_bestTree.s__Bifidobacterium_longum.StrainPhlAn4.tre */
export const speciesFromFile = (name: string) => (name.match(/(s__[A-Za-z0-9_.-]+?|SGB\d+(_group)?)(\.StrainPhlAn\d*|\.tre|\.nwk|\.tree|\.newick|$)/)?.[1] ?? name.replace(/\.(tre|tree|nwk|newick|txt)$/i, '')).replace(/^s__/, '').replace(/_/g, ' ');

export function addStrainFile(d: StrainData | undefined, text: string, name: string, samples: string[]): { data: StrainData; kind: string; n: number } {
  const kind = sniffStrain(text);
  // no prototype: species names come from the file, and "constructor" is one of the keys of a plain object
  const species: StrainData['species'] = Object.assign(Object.create(null), d?.species);
  // copies, so that a file refused halfway leaves the loaded data as they were
  for (const k of Object.keys(species)) species[k] = [...species[k]];
  const data: StrainData = d ? { ...d, species, sources: d.sources.includes(name) ? d.sources : [...d.sources, name] } : { measure: kind === 'instrain' ? 'ani' : 'distance', species, sources: [name] };
  let n = 0;
  const read: StrainData['species'] = Object.create(null);
  if (kind === 'tree') {
    if (data.measure !== 'distance') throw new Error(`${name}: trees give distances, but ANI tables are loaded; load one kind.`);
    const pairs = treeDistances(text, samples);
    data.species[speciesFromFile(name)] = pairs; n = pairs.length;
  } else if (kind === 'instrain') {
    if (data.measure !== 'ani') throw new Error(`${name}: inStrain gives ANI, but distance data are loaded; load one kind.`);
    const g = parseGrid(text), num = numberReader(g);
    const c = (re: RegExp) => g.header.findIndex((x) => re.test(x.trim().toLowerCase()));
    const iG = c(/^(genome|scaffold)$/), i1 = c(/^name1$/), i2 = c(/^name2$/), iA = c(/^popani$/), iP = c(/^percent_(genome_)?compared$/);
    for (const r of g.rows) {
      const a = matchSample(r[i1].replace(/\.(sorted\.)?bam$|\.is$/i, ''), samples), b = matchSample(r[i2].replace(/\.(sorted\.)?bam$|\.is$/i, ''), samples);
      if (!a || !b || a === b) continue;
      const ani = num(r, iA), comp = iP >= 0 ? num(r, iP) : 1;
      if (ani === undefined || comp === undefined || comp < 0.5) continue; // at least half the genome compared
      (read[r[iG] || 'genome'] ??= []).push({ a, b, d: ani > 1 ? ani / 100 : ani });
    }
  } else if (kind === 'pairs') {
    const g = parseGrid(text), num = numberReader(g);
    const c = (re: RegExp) => g.header.findIndex((x) => re.test(x.trim().toLowerCase()));
    const iS = c(/^(species|sgb|genome|taxon|organism)$/), i1 = c(/^(sample_?1|sample_?a|name1|s1)$/), i2 = c(/^(sample_?2|sample_?b|name2|s2)$/), values = g.header.flatMap((x, i) => (i !== iS && /dist|ngd|ani/i.test(x) ? [i] : []));
    const iD = values.find((i) => isNumberColumn(g, i)) ?? values[0]; // “organism” has “ani” in it
    if (iD === undefined) throw new Error(`${name}: no column holds the distance or the ANI of the pairs.`);
    const isAni = /ani/i.test(g.header[iD]);
    if (d && (isAni ? 'ani' : 'distance') !== data.measure) throw new Error(`${name}: mixes ANI and distances with the data already loaded.`);
    if (!d) data.measure = isAni ? 'ani' : 'distance';
    for (const r of g.rows) {
      const a = matchSample(r[i1], samples), b = matchSample(r[i2], samples), v = a && b ? num(r, iD) : undefined;
      if (!a || !b || a === b || v === undefined) continue;
      (read[iS >= 0 ? r[iS] : 'all'] ??= []).push({ a, b, d: isAni && v > 1 ? v / 100 : v });
    }
  } else throw new Error(`${name}: not a StrainPhlAn tree (Newick), an inStrain genomeWide_compare.tsv, or a species/sample1/sample2/distance table.`);
  const pairOf = (p: StrainPair) => [p.a, p.b].sort().join('\t');
  for (const [sp, all] of Object.entries(read)) {
    // a full matrix written as a list holds each pair twice, as a, b and as b, a
    const pairs = [...new Map(all.map((p) => [`${pairOf(p)}\t${p.d}`, p])).values()];
    n += pairs.length;
    // a file that is loaded again, for example after a correction, takes the place of its earlier pairs
    const again = new Set(d?.sources.includes(name) ? pairs.map(pairOf) : []);
    data.species[sp] = [...(data.species[sp] ?? []).filter((p) => !again.has(pairOf(p))), ...pairs];
  }
  if (!n) throw new Error(`${name}: no two loaded samples are compared in it${kind === 'instrain' ? ' over at least half of a genome' : ''}. Check that it uses the same sample IDs as your table.`);
  return { data, kind: kind!, n };
}

/** ID of the person or family of a sample; '' when none is recorded, so "unknown" is never one person or family. */
function idOf(ds: Dataset, sample: string, field?: string): string {
  const v = field && ds.metadata[sample]?.[field];
  return !v || notRecorded(v) ? '' : v;
}

/** Relationship of two samples from the subject and family (household, donor–recipient pair…) fields. */
export function relation(ds: Dataset, a: string, b: string, subjectField?: string, familyField?: string): Relation {
  const same = (field?: string) => !!idOf(ds, a, field) && idOf(ds, a, field) === idOf(ds, b, field);
  return same(subjectField) ? 'same person' : same(familyField) ? 'related' : 'unrelated';
}

const quantile = (xs: number[], p: number) => { const s = [...xs].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))] : NaN; };

/** What the same-strain threshold was taken from. */
export type ThresholdBasis = 'unrelated' | 'different people' | 'fixed' | 'cut-off' | 'none';

export interface SharingResult {
  perSpecies: { species: string; threshold: number; basis: ThresholdBasis; pairs: number; shared: number; byRel: Record<Relation, { n: number; shared: number }> }[];
  /** per sample pair: species profiled in both, shared strains, relationship */
  pairRates: { a: string; b: string; rel: Relation; profiled: number; shared: number; rate: number; species: string[] }[];
}

/** Shared-strain calls and strain-sharing rates (shared species / species profiled in both samples). */
export function strainSharing(ds: Dataset, data: StrainData, opts: { subjectField?: string; familyField?: string; fixed?: number; percentile?: number; aniCut?: number }): SharingResult {
  const perSpecies: SharingResult['perSpecies'] = [];
  const pairMap = new Map<string, SharingResult['pairRates'][number]>();
  for (const [sp, all] of Object.entries(data.species)) {
    // two samples with several runs are still one pair of samples: the closest strains count
    const closest = new Map<string, StrainPair>();
    for (const p of all) { const key = [p.a, p.b].sort().join('\t'), old = closest.get(key); if (!old || (data.measure === 'ani' ? p.d > old.d : p.d < old.d)) closest.set(key, p); }
    const pairs = [...closest.values()];
    const rels = pairs.map((p) => relation(ds, p.a, p.b, opts.subjectField, opts.familyField));
    let threshold: number, basis: ThresholdBasis = 'fixed';
    if (data.measure === 'ani') { threshold = opts.aniCut ?? 0.99999; basis = 'cut-off'; }
    else if (opts.fixed !== undefined) threshold = opts.fixed;
    else {
      // percentile of the distances between unrelated people (Valles-Colomer et al. 2023). With too few of those, all
      // pairs of different people are used: pairs of one person are near zero and would make the threshold far too low.
      const un = pairs.filter((_, i) => rels[i] === 'unrelated').map((p) => p.d);
      const others = pairs.filter((_, i) => rels[i] !== 'same person').map((p) => p.d);
      const from = un.length >= 10 ? un : others;
      basis = !from.length ? 'none' : from === un ? 'unrelated' : 'different people';
      threshold = from.length ? quantile(from, opts.percentile ?? 0.03) : NaN;
    }
    const byRel: Record<Relation, { n: number; shared: number }> = { 'same person': { n: 0, shared: 0 }, related: { n: 0, shared: 0 }, unrelated: { n: 0, shared: 0 } };
    let shared = 0;
    pairs.forEach((p, i) => {
      const s = data.measure === 'ani' ? p.d >= threshold : p.d <= threshold;
      byRel[rels[i]].n++; if (s) { byRel[rels[i]].shared++; shared++; }
      const key = p.a < p.b ? `${p.a}\t${p.b}` : `${p.b}\t${p.a}`;
      const e = pairMap.get(key) ?? { a: p.a < p.b ? p.a : p.b, b: p.a < p.b ? p.b : p.a, rel: rels[i], profiled: 0, shared: 0, rate: 0, species: [] };
      e.profiled++; if (s) { e.shared++; e.species.push(sp); }
      pairMap.set(key, e);
    });
    perSpecies.push({ species: sp, threshold, basis, pairs: pairs.length, shared, byRel });
  }
  const pairRates = [...pairMap.values()].map((e) => ({ ...e, rate: e.shared / Math.max(1, e.profiled) }));
  return { perSpecies: perSpecies.sort((x, y) => y.shared - x.shared), pairRates };
}

export interface SharingEdge { a: string; b: string; species: Set<string>; rel: Relation }
/** People and the strains they share. A sample without a subject ID stands for a person of its own. */
export function sharingNetwork(ds: Dataset, pairRates: SharingResult['pairRates'], opts: { subjectField?: string; familyField?: string; unrelated?: boolean }): { people: { id: string; family: string }[]; edges: SharingEdge[] } {
  const who = (s: string) => idOf(ds, s, opts.subjectField) || s;
  const edges = new Map<string, SharingEdge>();
  for (const p of pairRates) {
    if (!p.shared || p.rel === 'same person' || (p.rel === 'unrelated' && !opts.unrelated && opts.familyField)) continue;
    const [a, b] = [who(p.a), who(p.b)].sort();
    if (a === b) continue;
    const key = `${a}\t${b}`, e = edges.get(key) ?? { a, b, species: new Set<string>(), rel: p.rel };
    p.species.forEach((s) => e.species.add(s));
    edges.set(key, e);
  }
  const list = [...edges.values()].sort((x, y) => y.species.size - x.species.size).slice(0, 500);
  const familyOf = new Map<string, string>();
  for (const s of ds.samples) { const id = who(s); if (!familyOf.get(id)) familyOf.set(id, idOf(ds, s, opts.familyField)); }
  return { people: [...new Set(list.flatMap((e) => [e.a, e.b]))].map((id) => ({ id, family: familyOf.get(id) ?? '' })), edges: list };
}

// ---------- simulated tutorial: mother–infant cohort ----------
export function strainExample(): Dataset {
  let seed = 77;
  const r = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const SPECIES = ['Bifidobacterium longum', 'Bifidobacterium breve', 'Bifidobacterium bifidum', 'Bacteroides fragilis', 'Bacteroides vulgatus', 'Bacteroides uniformis', 'Parabacteroides distasonis', 'Escherichia coli', 'Enterococcus faecalis', 'Klebsiella pneumoniae', 'Faecalibacterium prausnitzii', 'Ruminococcus gnavus', 'Akkermansia muciniphila', 'Veillonella parvula', 'Streptococcus salivarius'];
  // vertical transmission is most common for Bifidobacterium and Bacteroides (Ferretti et al. 2018, Valles-Colomer et al. 2023)
  const VERT: Record<string, number> = { 'Bifidobacterium longum': 0.6, 'Bifidobacterium breve': 0.4, 'Bifidobacterium bifidum': 0.4, 'Bacteroides fragilis': 0.5, 'Bacteroides vulgatus': 0.55, 'Bacteroides uniformis': 0.45, 'Parabacteroides distasonis': 0.4, 'Escherichia coli': 0.3, 'Enterococcus faecalis': 0.1, 'Klebsiella pneumoniae': 0.05, 'Faecalibacterium prausnitzii': 0.15, 'Ruminococcus gnavus': 0.2, 'Akkermansia muciniphila': 0.25, 'Veillonella parvula': 0.15, 'Streptococcus salivarius': 0.2 };
  const samples: string[] = [], metadata: Dataset['metadata'] = {};
  const fam = 18, months = [1, 4, 12];
  for (let f = 1; f <= fam; f++) {
    const F = `F${String(f).padStart(2, '0')}`;
    const mode = r() < 0.7 ? 'vaginal' : 'caesarean';
    samples.push(`${F}_M`); metadata[`${F}_M`] = { family: F, subject: `${F}_mother`, role: 'mother', month: '0', delivery: mode };
    for (const mo of months) { const s = `${F}_I_m${mo}`; samples.push(s); metadata[s] = { family: F, subject: `${F}_infant`, role: 'infant', month: String(mo), delivery: mode }; }
  }
  // each subject's strain of each species = a point in "strain space"; distances between strains ≈ |x−y| scaled
  const strainOf = new Map<string, number>();
  const present = (s: string, sp: string) => r() < (metadata[s].role === 'mother' ? 0.75 : sp.startsWith('Bifido') ? 0.85 : 0.5);
  const species: Record<string, StrainPair[]> = {};
  for (const sp of SPECIES) {
    const have = samples.filter((s) => present(s, sp));
    const strain = new Map<string, number>();
    for (let f = 1; f <= fam; f++) {
      const F = `F${String(f).padStart(2, '0')}`;
      const m = r() * 1000; strainOf.set(`${F}_mother|${sp}`, m);
      const cs = metadata[`${F}_I_m1`].delivery === 'caesarean' ? 0.4 : 1;
      const inf = r() < VERT[sp] * cs ? m : r() * 1000;
      strainOf.set(`${F}_infant|${sp}`, inf);
    }
    for (const s of have) {
      let v = strainOf.get(`${metadata[s].subject}|${sp}`)!;
      if (metadata[s].role === 'infant' && Number(metadata[s].month) === 12 && r() < 0.25) v = r() * 1000; // strain replacement by 12 months
      strain.set(s, v);
    }
    const pairs: StrainPair[] = [];
    for (let i = 0; i < have.length; i++) for (let j = i + 1; j < have.length; j++) {
      const x = strain.get(have[i])!, y = strain.get(have[j])!;
      const d = x === y ? 0.0005 + r() * 0.004 : 0.02 + Math.min(1, Math.abs(x - y) / 600) * 0.08 + r() * 0.02;
      pairs.push({ a: have[i], b: have[j], d: +d.toFixed(5) });
    }
    species[sp] = pairs;
  }
  // abundance table (species × samples) so the other views have something to show
  const counts = SPECIES.map((sp) => samples.map((s) => (species[sp].some((p) => p.a === s || p.b === s) ? Math.round(200 + r() * 4000) : 0)));
  return {
    name: 'Example: mother–infant strain sharing (simulated)', source: 'example', samples, features: SPECIES, counts,
    taxonomy: Object.fromEntries(SPECIES.map((sp) => [sp, ['Bacteria', '', '', '', '', sp.split(' ')[0], sp]])),
    metadata, metaFields: ['family', 'subject', 'role', 'month', 'delivery'], isRelative: false,
    strains: { measure: 'distance', species, sources: ['simulated StrainPhlAn-like distances'] },
    notes: ['Simulated mother–infant cohort: 18 families, mothers and infants at 1, 4 and 12 months, 15 species. Vertical transmission is more frequent for Bifidobacterium and Bacteroides and lower after caesarean delivery; some infant strains are replaced by 12 months. Not real data.'],
  };
}
