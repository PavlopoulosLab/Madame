// Published studies that open with one click. Diet swap is part of MADAME (CC0). The others are read from the official repository of
// an R package at a fixed commit, and the table is made here by the same rules every time. MADAME keeps no copy of them.
import { fullRef, reference, type RefKey } from '../references';
import type { Dataset } from '../core/types';
import { download } from './download';
import { recordProvenance, sha256 } from './provenance';
import { asText, crc32, element, matrix, readRda, rowNames, slot, textOf, unpackR, type RValue } from './rdata';
import { termsOf } from './sources';

/** What a study needs from its source: bytes, CRC-32 and SHA-256 of each file are pinned. SHA-256 needs a secure page, CRC-32 does not. */
interface SourceFile { path: string; bytes: number; crc32: string; sha256: string }
export interface PublicExample {
  id: string; title: string; /** one line on the card */ about: string; /** what can mislead, always in sight */ care?: string; study: string; type: string; size: string; goodFor: string; open: string;
  /** the repository on GitHub that the files come from; none for the study that is part of MADAME */
  from?: { repo: string; commit: string; package: string; files: SourceFile[] };
  /** keys of lib/references.ts */
  refs: RefKey[];
}
const MIA = { repo: 'microbiome/mia', commit: 'b266f884dcbe47ca6c00fff8577ea78257fc6173', package: 'mia' };
export const PUBLIC_EXAMPLES: PublicExample[] = [
  { id: 'globalpatterns', title: 'GlobalPatterns', about: 'From soil and ocean to skin and gut, with a real tree', study: 'Caporaso et al. 2011, PNAS', type: '16S OTUs + phylogeny', size: '26 samples, 9 environments, 1,500 OTUs', goodFor: 'Diversity, UniFrac and Faith’s PD with a real tree, ordination, iTOL export', open: 'beta', refs: ['globalpatterns'],
    from: { repo: 'joey711/phyloseq', commit: '8a6c2350b985afb909428d396081605e9b3e2f0b', package: 'phyloseq', files: [
      { path: 'data/GlobalPatterns.RData', bytes: 435652, crc32: '0bcbaaf1', sha256: 'bea90c3c48275ea874e0c9400b133da1647e4cddd11b39f89a3d8ffd78512d2d' }] } },
  { id: 'smokers', title: 'Smokers’ throat', about: 'The throats of smokers and non-smokers', study: 'Charlson et al. 2010, PLoS One', type: '16S OTU read counts', size: '73 people, one sample each, 460 OTUs', goodFor: 'Differential abundance with all four methods, two independent groups', open: 'differential', refs: ['charlson'],
    from: { repo: 'cran/MicrobiomeStat', commit: '67a6cc7d7254a67dcbde91f7fba7819405345626', package: 'MicrobiomeStat', files: [
      { path: 'data/smokers.rda', bytes: 108833, crc32: 'b2dcce2a', sha256: '5931fc39c40f14f7d094dcdf4e14d61c88051cc50bd882a8bd88dc417cc5e953' }] } },
  { id: 'dietswap', title: 'Diet swap', about: 'African Americans and rural Africans on each other’s diet', study: 'O’Keefe et al. 2015, Nat Commun', type: 'HITChip microarray signals of genera, repeated sampling', size: '222 samples, 38 subjects, up to 6 time points', goodFor: 'Longitudinal views, design formulas with subject as block, nationality and diet effects', open: 'longitudinal', refs: ['dietswap'] },
  { id: 'crc_zeller', title: 'Colorectal cancer (France)', about: 'Patients and controls in one country', care: 'The patients are older: compare with and without age in the model.', study: 'Zeller et al. 2014, Mol Syst Biol', type: 'Shotgun, mOTU species', size: '141 metagenomes, 368 species', goodFor: 'Prediction (SIAMCAT-style), differential abundance, BugSigDB enrichment', open: 'ml', refs: ['zeller'],
    from: { repo: 'zellerlab/siamcat', commit: '6fcb862126985515560c663df6fb187bf1bd3d9c', package: 'SIAMCAT', files: [
      { path: 'data/feat_crc_zeller.RData', bytes: 238644, crc32: '1c934d13', sha256: '80d2814c0fc50fb98139c19de965e4958c2f561afbe9ea3d53c052e0265676a3' },
      { path: 'data/meta_crc_zeller.RData', bytes: 1496, crc32: '91c8fc67', sha256: '5596fb8442d168512677aa2fc794001d1aa910817e85ec87f21c5ff997610751' }] } },
  { id: 'crc_multistudy', title: 'Colorectal cancer, 5 cohorts', about: 'Patients and controls of five independent studies', study: 'curatedMetagenomicData (Pasolli et al. 2017), via MMUPHin', type: 'Shotgun, MetaPhlAn2 species', size: '551 metagenomes, 5 studies, 232 species', goodFor: 'Batch correction (batch = study), meta-analysis, cross-study ML', open: 'batch', refs: ['cmd', 'mmuphin'],
    from: { repo: 'biobakery/MMUPHin', commit: '2c6cd74813ed574d4883dcf30eb72ceb2cd83a48', package: 'MMUPHin', files: [
      { path: 'data/CRC_abd.RData', bytes: 567168, crc32: '1c80de7d', sha256: 'c53afa466a19c58a8e682d3fc8e7f67dc79e4e425e1faab0fc2c11ffd8891124' },
      { path: 'data/CRC_meta.RData', bytes: 25110, crc32: 'e3944c0c', sha256: '6f98c83ee3cec23616b82f497fe4e06bcb57ab5a107ea9df86f8929f007ad0ee' }] } },
  { id: 'hmp2_ibd', title: 'Inflammatory bowel disease', about: 'Patients and controls followed over a year', study: 'Lloyd-Price et al. 2019, Nature (HMP2)', type: 'Shotgun, MetaPhlAn species', size: '1,527 metagenomes of 120 people, 151 species', goodFor: 'Repeated samples over a year, design formulas with subject as block, antibiotics and dysbiosis', open: 'longitudinal', refs: ['hmp2'],
    from: { repo: 'biobakery/maaslin3', commit: '4daba5424ba8b9c94a816da1b0d7d64ba0ceb2be', package: 'maaslin3', files: [
      { path: 'inst/extdata/HMP2_taxonomy.tsv', bytes: 1217306, crc32: 'c25622d9', sha256: '425aaef124056c2be50b3afd5f77c4f7df6f256855ce95b98fafa23aa1629a01' },
      { path: 'inst/extdata/HMP2_metadata.tsv', bytes: 338295, crc32: '902c1a4a', sha256: 'beb2cc6979d251e63e556dce257ea94eb79a73926a73f310919f4bd7d19e2308' }] } },
  { id: 'twins', title: 'Lean and obese twins', about: 'Lean, overweight and obese twins and their mothers', study: 'Turnbaugh et al. 2009, Nature', type: '16S genera', size: '278 samples, 130 genera', goodFor: 'Community types (Dirichlet-multinomial mixtures), SparCC networks', open: 'types', refs: ['twins'],
    from: { repo: 'mtmorgan/DirichletMultinomial', commit: '87ba13842eb0f2f6b38e27e3f68d4f0887eae473', package: 'DirichletMultinomial', files: [
      { path: 'inst/extdata/Twins.csv', bytes: 80573, crc32: 'e1dae928', sha256: 'b6a231acded317b49b7fd800bf8b4ce12a75340c5b88499b51e92d72528f93ba' },
      { path: 'inst/extdata/TwinStudy.t', bytes: 556, crc32: '460f9c24', sha256: '4286c3f9255f7f1ce7f5c5ac5e60d4e27284fe358ceb553108748c67ab4d8b05' }] } },
  { id: 'hintikka_xo', title: 'Dietary fat and a prebiotic in rats', about: 'Rats on four diets: bacteria and metabolites', study: 'Hintikka et al. 2021, Int J Environ Res Public Health', type: '16S OTU read counts + NMR metabolites', size: '40 rats, 2,594 OTUs, 38 metabolites of the same samples', goodFor: 'Multi-omics (bacteria with metabolites), differential abundance, design formulas with two factors', open: 'integration', refs: ['hintikka'],
    from: { ...MIA, files: [{ path: 'data/HintikkaXOData.rda', bytes: 209288, crc32: 'a44abfef', sha256: '4235bfc0ba53a42fad51dde82ade31e2d5e5f0b56991dd18294f5b0b8d0f3957' }] } },
  { id: 'tito2024_qmp', title: 'Colorectal cancer in cells per gram', about: 'Cancer, polyps and controls, with measured loads', care: 'Age, weight and gut inflammation differ between the groups but are not in the file, so a difference may come from them.', study: 'Tito et al. 2024, Nat Med', type: '16S species, quantitative profiles', size: '589 people, 595 species and unclassified groups', goodFor: 'Absolute abundance with measured loads, three diagnosis groups', open: 'absolute', refs: ['tito'],
    from: { ...MIA, files: [{ path: 'data/Tito2024QMP.rda', bytes: 189804, crc32: '8eede04e', sha256: '06f8974e8cbc22589a369a59d149d00e6b4be174e4da59e74a1ef7886e8cb40c' }] } },
];

/** Studies of earlier versions. Links and sessions may still name them, so the reason is given. */
const RETIRED = new Map([
  ['americangut', 'The American Gut study is no longer part of MADAME: the file that it came from also holds birth dates and postal codes of the participants. The data of the project are public in Qiita (study 10317) and in MGnify (MGYS00000596), which you can open under Search repositories.'],
  ['hiv_msm', 'The study of HIV and sexual practice is no longer part of MADAME, because it gives the HIV status and the sexual practice of single people. To see how a confounder works, open the study “Colorectal cancer (France)” and compare with and without age in the model.'],
]);

export const fileUrl = (from: NonNullable<PublicExample['from']>, path: string) => `https://raw.githubusercontent.com/${from.repo}/${from.commit}/${path}`;
type Progress = (text: string, done?: number) => void;

// --- the rules by which the tables are made

const clean = (v: string) => { const x = v.replace(/^[a-zA-Z]__/, ''); return ['NA', 'uncultured', 'unidentified'].includes(x) ? '' : x.replace(/_/g, ' '); };
/** Values with six decimals, or seven significant digits when they are below 0.00001: the precision of the tables since the first version. */
function rounded(v: number): number {
  const a = Math.abs(v);
  if (a > 9e9) return v; // cells per gram: a double has no six decimals left at this size
  if (!(a > 1e-5)) return a ? Number(v.toPrecision(7)) : 0;
  const whole = Math.trunc(a), part = (a - whole) * 1e6, low = Math.trunc(part), rest = part - low;
  return (Math.sign(v) * (whole * 1e6 + low + (rest > 0.5 || (rest === 0.5 && (low === 0 || low % 2 === 1)) ? 1 : 0))) / 1e6;
}

/** Lineages by name, from NCBI Taxonomy. */
type Lineages = Map<string, string[]>;
async function readLineages(signal?: AbortSignal): Promise<Lineages> {
  const t = JSON.parse(new TextDecoder().decode(await download('./data/ncbi_lineages.json', { from: 'MADAME', signal }))) as { columns: string[]; rows: string[][] };
  const first = t.columns.indexOf('kingdom');
  return new Map(t.rows.map((r) => [r[0], r.slice(first, first + 6)]));
}
/** The lineage of a species. A name such as "unclassified Lachnospiraceae" or "Lachnospiraceae bacterium 3_1_57FAA" says a family, not a
 * genus: its genus stays empty and the ranks above it are filled. Genus names stay those of the profile, except for species that NCBI
 * has moved out of a genus ("[Ruminococcus] torques"), which get their present genus. */
function lineage(species: string, ncbi: Lineages): string[] {
  const s = species.replace(/^(unnamed|unclassified) /, ''), two = /^[^ ]+ [^ ]+/.exec(s.replace(/[[\]]/g, ''))?.[0] ?? s;
  const key = s.startsWith('butyrate-producing bacterium') ? 'butyrate-producing bacterium SS3/4' : s.startsWith('candidate division TM7') ? 'Candidatus Saccharibacteria'
    : s.startsWith('Dasheen mosaic virus') ? 'Dasheen mosaic virus' : ncbi.has(two) ? two : s.split(' ')[0];
  const ranks = ncbi.get(key);
  if (!ranks) throw new Error(`No lineage is known for ${species}.`);
  return [...ranks, species];
}

interface Table { samples: string[]; features: string[]; counts: number[][]; taxonomy: string[][]; fields: Record<string, string[]> }
type Made = Table & Pick<Dataset, 'name' | 'notes' | 'isRelative' | 'newick' | 'measure' | 'omics'>;
/** Rows of a matrix that fulfil a condition. */
const rowsOf = (rows: string[], columns: number[], at: (i: number, j: number) => number, keep: (row: number[], name: string) => boolean) => rows.flatMap((name, i) => { const row = columns.map((j) => at(i, j)); return keep(row, name) ? [{ name, row, i }] : []; });
const share = (row: number[]) => row.filter((v) => v > 0).length / row.length;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const shotgun = 'Lineages come from NCBI Taxonomy; taxa without a genus are kept under their family or order.';
const text = (b: Uint8Array) => new TextDecoder().decode(b);
const lines = (b: Uint8Array, separator: string) => text(b).trimEnd().split(/\r?\n/).map((l) => l.split(separator).map((c) => c.replace(/^"(.*)"$/, '$1')));
const rda = (b: Uint8Array, name: string): RValue => { const all = readRda(unpackR(b)); if (!(name in all)) throw new Error(`The file has no object ${name}.`); return all[name]; };

/** Columns of a DataFrame and a table of values of a SummarizedExperiment (Bioconductor). */
const columnOf = (frame: RValue, name: string) => asText(element(slot(frame, 'listData'), name));
const assay = (se: RValue, name: string) => matrix(element(slot(slot(slot(se, 'assays'), 'data'), 'listData'), name));
const aboutRows = (se: RValue) => slot(slot(se, 'rowRanges'), 'elementMetadata');

/** Ranks of SILVA 132 as QIIME writes them ("D_5__Blautia"), without the entries that name nobody. The species are those of the nearest
 *  reference sequence, strain included: only a binomial of the genus given before it is taken as a species. The file has no kingdom; its phyla
 *  are all bacteria, so that is filled in. */
function silvaRanks(ranks: string[]): string[] {
  const named = ranks.map((v) => v.replace(/^D_\d__/, '')).map((v) => (/uncultured|unidentified|metagenome|ambiguous|\bbacterium\b|\borganism\b|\bsp\./i.test(v) ? '' : v));
  const species = /^(\[?[A-Z][a-z]+\]?) [a-z]{3,}/.exec(named[5]);
  return [named[0] && 'Bacteria', ...named.slice(0, 5), species && named[4].split('-').includes(species[1]) ? species[0] : ''];
}

const NAMED_RANK: Record<string, number> = { p: 1, c: 2, o: 3, f: 4 };
/** The ranks down to a class, order or family that the list knows only as the rank of other names, such as Prevotellaceae. */
function higherTaxon(name: string, ncbi: Lineages): string[] | undefined {
  for (const ranks of ncbi.values()) { const i = ranks.slice(0, 5).indexOf(name); if (i > 0) return ranks.slice(0, 5).map((v, j) => (j <= i ? v : '')); }
}
/** A name of the DADA2 and SILVA 138.1 form: "Blautia_obeum", "Blautia_unclassified", or "uc_f_Lachnospiraceae_unclassified" when only the family
 *  is known. The ranks above come from NCBI for the names that the list of lineages holds; for others only what the name itself says
 *  is filled in. A genus in brackets ("[Eubacterium] hallii group") is not that genus, so it has a lineage only under its full name. */
function silvaName(name: string, ncbi: Lineages): string[] {
  const high = /^uc_([pcof])_(.+)_unclassified$/.exec(name), cut = name.lastIndexOf('_'), group = high ? high[2] : name.slice(0, cut), epithet = high ? '' : name.slice(cut + 1);
  const words = group.replace(/[[\]]/g, '').split(' '), single = group.startsWith('[') ? '' : words[0].replace(/_\d+$/, '');
  const own = (ncbi.get(words.slice(0, 2).join(' ')) ?? ncbi.get(single) ?? ncbi.get(single.split('-')[0]) ?? (single ? higherTaxon(single, ncbi) : undefined) ?? []).slice(0, 5);
  while (own.length < 5) own.push('');
  if (high) own[NAMED_RANK[high[1]]] ||= group;
  else if (/ /.test(group) && /aceae$/.test(single)) own[4] ||= single; // "Prevotellaceae UCG-001"
  // SILVA joins genera that 16S does not tell apart ("Escherichia-Shigella"); the species has the name of its own genus
  const joined = group.replace(/_\d+$| sensu stricto \d+$| [a-z]+ group$/, ''), genus = joined === 'Escherichia-Shigella' && /^(boydii|dysenteriae|flexneri|sonnei)$/.test(epithet) ? 'Shigella' : joined.split('-')[0];
  return [...own, high ? '' : group, epithet && !['unclassified', 'bacterium'].includes(epithet) ? `${genus} ${epithet}` : ''];
}

/** The tree with the kept tips only, as Newick: nodes with one child left are joined with it (drop.tip and write.tree of ape). */
export function prunedTree(tree: RValue, keep: Set<string>): { newick: string; tips: string[] } {
  const edge = (element(tree, 'edge') as { values: Int32Array }).values, lengths = (element(tree, 'edge.length') as { values: Float64Array }).values;
  const tip = textOf(element(tree, 'tip.label')), label = textOf(element(tree, 'node.label')), m = edge.length / 2, children = new Map<number, number[]>(), tips: string[] = [];
  for (let e = 0; e < m; e++) { const c = children.get(edge[e]); if (c) c.push(e); else children.set(edge[e], [e]); }
  const size = (v: number) => `:${Number(v.toPrecision(10))}`;
  /** what hangs below an edge, without the length of the edge; null when nothing is kept */
  const below = (node: number): { text: string; extra: number } | null => {
    if (node <= tip.length) { if (!keep.has(tip[node - 1])) return null; tips.push(tip[node - 1]); return { text: tip[node - 1], extra: 0 }; }
    const parts = children.get(node)!.flatMap((e) => { const b = below(edge[e + m]); return b ? [{ text: b.text, length: lengths[e] + b.extra }] : []; });
    if (!parts.length) return null;
    if (parts.length === 1) return { text: parts[0].text, extra: parts[0].length };
    return { text: `(${parts.map((p) => p.text + size(p.length)).join(',')})${label[node - tip.length - 1]}`, extra: 0 };
  };
  return { newick: `${below(tip.length + 1)!.text};`, tips };
}

const MAKE: Record<string, (files: Uint8Array[], ncbi: () => Promise<Lineages>) => Made | Promise<Made>> = {
  globalpatterns([file]) {
    const gp = rda(file, 'GlobalPatterns'), otu = matrix(slot(gp, 'otu_table')), tax = matrix(slot(gp, 'tax_table')), info = slot(gp, 'sam_data'), columns = range(otu.columns.length);
    const all = rowsOf(otu.rows, columns, otu.at as (i: number, j: number) => number, () => true).map((r) => ({ ...r, sum: r.row.reduce((a, b) => a + b, 0) }));
    const top = new Map(all.sort((a, b) => b.sum - a.sum).slice(0, 1500).map((r) => [r.name, r]));
    const { newick, tips } = prunedTree(slot(gp, 'phy_tree'), new Set(top.keys())), kept = tips.map((t) => top.get(t)!), at = new Map(tax.rows.map((n, i) => [n, i]));
    return {
      name: 'GlobalPatterns: 26 samples, 9 environments (Caporaso et al. 2011)', samples: otu.columns, features: tips, counts: kept.map((r) => r.row), newick, isRelative: false,
      taxonomy: tips.map((t) => range(7).map((r) => (tax.at(at.get(t)!, r) as string | null) ?? '')), fields: { SampleType: asText(element(info, 'SampleType')), Description: asText(element(info, 'Description')) },
      notes: ['16S rRNA (V4) OTUs, the 1,500 most abundant of 19,216, with their phylogeny (UniFrac, Faith\'s PD).', 'Good for diversity, phylogeny and ordination across environments.',
        'Source: Caporaso JG et al. Global patterns of 16S rRNA diversity at a depth of millions of sequences per sample. PNAS 108:4516 (2011); data from the phyloseq R package.'],
    };
  },
  smokers([file]) {
    const data = rda(file, 'smokers'), otu = matrix(element(data, 'otu')), tax = element(data, 'tax'), meta = element(data, 'meta'), of = (k: string) => asText(element(meta, k));
    const site = of('AIRWAYSITE'), side = of('SIDEOFBODY'), columns = range(otu.columns.length).filter((j) => site[j] === 'Throat' && side[j] === 'Left');
    const kept = rowsOf(otu.rows, columns, otu.at as (i: number, j: number) => number, (row) => row.filter((v) => v > 0).length >= 2), taxa = new Map(rowNames(tax).map((n, i) => [n, i]));
    const ranks = ['Kingdom', 'Phylum', 'Class', 'Order', 'Family', 'Genus', 'Species'].map((r) => asText(element(tax, r))), pick = (v: string[]) => columns.map((j) => v[j]);
    return {
      name: 'Smokers and nonsmokers, throat (Charlson et al. 2010)', samples: columns.map((j) => otu.columns[j]), features: kept.map((r) => r.name), counts: kept.map((r) => r.row), isRelative: false,
      taxonomy: kept.map((r) => ranks.map((v) => v[taxa.get(r.name)!].replace(/ \(class\)$/, ''))), fields: { smoker: pick(of('SMOKER')).map((v) => (v === 'y' ? 'smoker' : 'nonsmoker')), sex: pick(of('SEX')), age: pick(of('AGE_IN_YEARS')) },
      notes: ['16S rRNA OTU read counts of the left throat of 73 people, one sample each; OTUs found in at least two samples.', 'Good for comparing two independent groups with all four differential-abundance methods.',
        'Source: Charlson ES et al. Disordered microbial communities in the upper respiratory tract of cigarette smokers. PLoS One 5:e15216 (2010); data from the MicrobiomeStat R package.'],
    };
  },
  async crc_zeller([abundance, clinical], ncbi) {
    const f = rda(abundance, 'feat.crc.zeller') as { list: { values: Float64Array }[]; attributes: Record<string, RValue> }, meta = rda(clinical, 'meta.crc.zeller'), known = await ncbi();
    const samples = textOf(f.attributes.names), person = new Map(rowNames(meta).map((n, i) => [n, i])), of = (k: string) => { const v = asText(element(meta, k)); return samples.map((s) => v[person.get(s)!]); };
    const kept = rowsOf(rowNames(f as RValue), range(samples.length), (i, j) => f.list[j].values[i], (row, name) => name !== 'UNMAPPED' && share(row) >= 0.05);
    return {
      name: 'Colorectal cancer vs control, France (Zeller et al. 2014)', samples, features: kept.map((r) => r.name), counts: kept.map((r) => r.row), isRelative: true,
      // without the mOTU number, but with the brackets of "[Clostridium] difficile"
      taxonomy: kept.map((r) => lineage(r.name.replace(/ \[[a-z]:[0-9]+\]$/, ''), known)),
      // stage "-1" marks the controls, who have no tumour: a missing value, not a level
      fields: { Group: of('Group').map((g) => (g === 'CRC' ? 'CRC' : 'Control')), Age: of('Age'), BMI: of('BMI'), Gender: of('Gender'), AJCC_stage: of('AJCC_stage').map((v) => (v === '-1' ? '' : v)), FOBT: of('FOBT') },
      notes: ['Shotgun metagenomes profiled with mOTUs (relative abundances), species present in at least 5% of samples.', shotgun, 'Good for machine learning (SIAMCAT-style), differential abundance and enrichment against BugSigDB.',
        'Source: Zeller G et al. Potential of fecal microbiota for early-stage detection of colorectal cancer. Mol Syst Biol 10:766 (2014); data from the SIAMCAT R package.'],
    };
  },
  async crc_multistudy([abundance, clinical], ncbi) {
    const a = matrix(rda(abundance, 'CRC_abd')), meta = rda(clinical, 'CRC_meta'), known = await ncbi(), person = new Map(rowNames(meta).map((n, i) => [n, i]));
    const of = (k: string) => { const v = asText(element(meta, k)); return a.columns.map((s) => v[person.get(s)!]); };
    const kept = rowsOf(a.rows, range(a.columns.length), a.at as (i: number, j: number) => number, (row) => share(row) >= 0.1);
    return {
      name: 'Colorectal cancer across 5 cohorts (curatedMetagenomicData, via MMUPHin)', samples: a.columns, features: kept.map((r) => r.name), counts: kept.map((r) => r.row), isRelative: true,
      taxonomy: kept.map((r) => lineage(r.name.replace(/^s__/, '').replace(/_/g, ' '), known)),
      fields: { study: of('studyID').map((v) => v.replace(/\.metaphlan.*$/, '')), ...Object.fromEntries(['study_condition', 'age', 'gender', 'BMI', 'country'].map((k) => [k, of(k)])) },
      notes: ['MetaPhlAn2 species relative abundances of 551 stool metagenomes from 5 studies; species in at least 10% of samples.', shotgun, 'Good for batch correction (batch = study), meta-analysis across studies and cross-study machine learning.',
        'Source: Pasolli E et al. Accessible, curated metagenomic data through ExperimentHub. Nat Methods 14:1023 (2017); subset from the MMUPHin R package (Ma et al. 2022).'],
    };
  },
  async hmp2_ibd([abundance, clinical], ncbi) {
    const [head, ...rows] = lines(abundance, '\t'), features = head.slice(head.length === rows[0].length ? 1 : 0), samples = rows.map((r) => r[0]), known = await ncbi();
    const [columns, ...people] = lines(clinical, '\t'), shift = people[0].length - columns.length, row = new Map(people.map((p) => [p[0], p])); // the first column may have no name
    const of = (k: string) => { const i = columns.indexOf(k) + shift; if (i < shift) throw new Error(`The metadata have no column ${k}.`); return samples.map((s) => { const v = row.get(s)?.[i] ?? ''; return v === 'NA' ? '' : v; }); };
    const number = (v: string) => (v ? String(Number(v)) : ''), lower = (v: string) => v.toLowerCase();
    return {
      name: 'Inflammatory bowel disease, sampled for up to a year (Lloyd-Price et al. 2019)', samples, features, counts: features.map((_, i) => rows.map((r) => Number(r[i + 1]))), isRelative: true,
      // genome bins without a name, and a genus that NCBI does not list: the profile gives a genus, NCBI no lineage
      taxonomy: features.map((f) => { const s = f.replace(/_/g, ' '), own = s.startsWith('GGB') ? s.split(' ')[0] : s.startsWith('Candidatus Cibionibacter') ? 'Candidatus Cibionibacter' : ''; return own ? ['Bacteria', '', '', '', '', own, s] : lineage(s, known); }),
      fields: {
        subject: of('participant_id'), diagnosis: of('diagnosis').map((v) => ({ CD: 'Crohn\'s disease', UC: 'Ulcerative colitis', nonIBD: 'non-IBD control' })[v] ?? ''),
        dysbiosis: of('dysbiosis_state').map((v) => ({ none: 'no', dysbiosis_CD: 'yes', dysbiosis_UC: 'yes' })[v] ?? ''), antibiotics: of('antibiotics').map(lower),
        week: of('week_num').map(number), age: of('age').map(number), sex: of('sex').map(lower), site: of('site_name'), reads: of('reads').map(number),
      },
      notes: ['MetaPhlAn species relative abundances of 1,527 stool metagenomes from 120 people, up to 25 samples each.', 'Samples of one person are not independent: use a design formula with subject as block.',
        'Lineages come from NCBI Taxonomy; names such as GGB3746 are genome bins without a described genus.', 'Source: Lloyd-Price J et al. Multi-omics of the gut microbial ecosystem in inflammatory bowel diseases. Nature 569:655 (2019); data from the maaslin3 R package.'],
    };
  },
  twins([table, groups]) {
    const [head, ...rows] = lines(table, ','), samples = head.slice(head.length === rows[0].length ? 1 : 0), group = text(groups).trim().split(/\s+/).map((v) => ['Lean', 'Obese', 'Overweight'][Number(v)]);
    const kept = rows.map((r) => ({ name: r[0], row: r.slice(1).map(Number) })).filter((r) => r.row.some((v) => v > 0));
    return {
      name: 'Obese and lean twins (Turnbaugh et al. 2009)', samples, features: kept.map((r) => r.name), counts: kept.map((r) => r.row), isRelative: false,
      taxonomy: kept.map((r) => ['Bacteria', '', '', '', '', r.name, '']), fields: { phenotype: group },
      notes: ['16S rRNA genus-level counts of 278 stool samples from lean, overweight and obese twins and their mothers.', 'Good for community types (Dirichlet-multinomial mixtures; Holmes et al. 2012 found 4 types).',
        'Source: Turnbaugh PJ et al. A core gut microbiome in obese and lean twins. Nature 457:480 (2009); data from the DirichletMultinomial R package (Holmes et al. 2012).'],
    };
  },
  hintikka_xo([file]) {
    const all = rda(file, 'HintikkaXOData'), parts = slot(slot(all, 'ExperimentList'), 'listData'), rats = slot(all, 'colData'), otu = assay(element(parts, 'microbiota'), 'counts'), nmr = assay(element(parts, 'metabolites'), 'nmr');
    const ranks = ['Phylum', 'Class', 'Order', 'Family', 'Genus', 'Species'].map((r) => columnOf(aboutRows(element(parts, 'microbiota')), r)), at = new Map(columnOf(rats, 'Sample').map((s, i) => [s, i])), of = (k: string) => { const v = columnOf(rats, k); return otu.columns.map((s) => v[at.get(s)!]); };
    const kept = rowsOf(otu.rows, range(otu.columns.length), otu.at as (i: number, j: number) => number, (row) => share(row) >= 0.1);
    return {
      name: 'Dietary fat and a prebiotic in rats (Hintikka et al. 2021)', samples: otu.columns, features: kept.map((r) => r.name), counts: kept.map((r) => r.row), isRelative: false, taxonomy: kept.map((r) => silvaRanks(ranks.map((v) => v[r.i]))),
      fields: { fat: of('Fat').map((v) => ({ Low: '10% fat (low)', High: '60% fat (high)' })[v] ?? ''), xos: of('XOS').map((v) => ({ 0: 'no XOS', 1: 'XOS' })[v] ?? ''), diet: of('Diet') },
      omics: [{ name: 'Metabolites of the caecum (NMR)', features: nmr.rows, samples: nmr.columns, values: nmr.rows.map((_, i) => nmr.columns.map((_, j) => nmr.at(i, j) as number)) }],
      notes: ['16S rRNA OTU read counts of the caecum contents of 40 male rats, ten on each of four diets for 12 weeks; OTUs found in at least 4 rats (10%).', 'The second table holds 38 metabolites of the same samples, measured by NMR. The file gives no unit for them, and 27 values are missing.',
        'Diets: 10% or 60% of the energy from fat, with or without xylo-oligosaccharides (XOS). The field diet joins fat and xos, so groups of fat never share a diet. The lineages are those of the file (SILVA). It gives no kingdom, and as all its phyla are bacteria, Bacteria was added.', 'Good for comparing bacteria with metabolites, and for design formulas with fat and XOS as two factors.',
        'Source: Hintikka J et al. Xylo-oligosaccharides in prevention of hepatic steatosis and adipose tissue inflammation. Int J Environ Res Public Health 18:4049 (2021); data from the mia R package.'],
    };
  },
  async tito2024_qmp([file], ncbi) {
    const all = rda(file, 'Tito2024QMP'), cells = assay(all, 'counts'), people = slot(all, 'colData'), names = columnOf(aboutRows(all), 'species'), known = await ncbi(), columns = range(cells.columns.length);
    const at = new Map(columnOf(people, 'sampleID').map((s, i) => [s, i])), diagnosis = columnOf(people, 'diagnosis');
    const kept = rowsOf(names, columns, cells.at as (i: number, j: number) => number, (row) => row.some((v) => v > 0)), load = columns.map((j) => Math.round(kept.reduce((n, r) => n + r.row[j], 0)));
    return {
      name: 'Colorectal cancer, polyps and controls in cells per gram (Tito et al. 2024)', samples: cells.columns, features: kept.map((r) => r.name), counts: kept.map((r) => r.row), isRelative: true, measure: 'absolute', taxonomy: kept.map((r) => silvaName(r.name, known)),
      // the reason for the colonoscopy is in the file too, and is left out: no analysis here needs it
      fields: { diagnosis: cells.columns.map((s) => ({ CTL: 'Control', ADE: 'Polyps', CRC: 'CRC' })[diagnosis[at.get(s)!]] ?? ''), cells_per_g: load.map(String) },
      notes: ['Cells per gram of stool of 589 people (quantitative 16S profiles), species and unclassified groups found in at least one person.', 'The values are amounts, not read counts, so methods that need read counts are off.',
        'The load (cells_per_g) is the sum of the table for each person. The authors scaled every profile to the cells counted by flow cytometry, so the sum is the load that they measured.', 'Controls had a colonoscopy without lesions; they are patients, not a sample of healthy people. Age, weight and gut inflammation differ between the groups and are not in the file.',
        'NCBI lineages were added for 398 names. The other 197 (24% of the cells) keep the ranks that their own names tell, so genus and species are better levels here than phylum.', 'Source: Tito RY et al. Microbiome confounders and quantitative profiling challenge predicted microbial targets in colorectal cancer development. Nat Med 30:1339 (2024); data from the mia R package.'],
    };
  },
};

/** A file of a source, exactly the one that the rules were written for. */
async function original(from: NonNullable<PublicExample['from']>, file: SourceFile, progress: (read: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
  const bytes = await download(fileUrl(from, file.path), { from: 'GitHub', signal, progress, maxBytes: 5e6 }), sum = await sha256(bytes);
  if (bytes.length !== file.bytes || crc32(bytes).toString(16).padStart(8, '0') !== file.crc32 || (sum && sum !== file.sha256)) {
    throw new Error(`The file ${file.path.split('/').pop()} from GitHub (${from.repo}) is not the one that MADAME expects, so the study was not opened: its values may have changed or the file did not arrive complete. Try again. If the message comes back, tell the authors of MADAME.`);
  }
  return bytes;
}

/** Opens a published study: the files come from their official repository, except for the one study that is part of MADAME. */
export async function loadPublicExample(id: string, progress: Progress = () => {}, signal?: AbortSignal): Promise<Dataset> {
  const e = PUBLIC_EXAMPLES.find((x) => x.id === id);
  if (!e) throw new Error(RETIRED.get(id) ?? `MADAME has no featured study named “${id}”. Choose one under Load data.`);
  const publications = e.refs.map((k) => ({ text: fullRef(k), doi: reference(k).doi, pmid: reference(k).pmid }));
  const ref = { kind: 'public' as const, id }, { from } = e;
  if (!from) {
    progress('Loading the study');
    const bytes = await download(`./examples/${id}.json`, { from: 'MADAME', signal });
    return recordProvenance({ ...(JSON.parse(text(bytes)) as Dataset), ref }, {
      source: id, repository: 'Dryad, in the form of the microbiome R package', accessions: ['10.5061/dryad.1mn1n'], urls: ['https://doi.org/10.5061/dryad.1mn1n'], publications, terms: termsOf(id),
    });
  }
  const all = from.files.reduce((n, f) => n + f.bytes, 0), read = from.files.map(() => 0), label = `Reading ${e.title} from GitHub`;
  progress(label, 0);
  const files = await Promise.all(from.files.map((f, i) => original(from, f, (n) => { read[i] = n; progress(label, Math.min(1, read.reduce((a, b) => a + b, 0) / all)); }, signal)));
  progress('Making the table', 1);
  const t = await MAKE[id](files, () => readLineages(signal)), metaFields = Object.keys(t.fields);
  const ds: Dataset = {
    name: t.name, source: 'example-public', samples: t.samples, features: t.features, counts: t.counts.map((r) => r.map(rounded)),
    taxonomy: Object.fromEntries(t.features.map((f, i) => [f, t.taxonomy[i].map(clean)])), metadata: Object.fromEntries(t.samples.map((s, j) => [s, Object.fromEntries(metaFields.map((k) => [k, t.fields[k][j]]))])),
    metaFields, isRelative: t.isRelative, ...(t.measure ? { measure: t.measure } : {}), notes: t.notes, ref, ...(t.newick ? { newick: t.newick } : {}), ...(t.omics ? { omics: t.omics } : {}),
  };
  return recordProvenance(ds, {
    source: id, repository: `the ${from.package} package on GitHub`, accessions: [from.repo], release: `commit ${from.commit.slice(0, 7)}`, urls: [`https://github.com/${from.repo}`, ...from.files.map((f) => fileUrl(from, f.path))],
    publications, terms: termsOf(id), settings: { table: t.notes[0] }, files: Object.fromEntries(from.files.map((f) => [f.path.split('/').pop()!, f.sha256])),
  });
}
