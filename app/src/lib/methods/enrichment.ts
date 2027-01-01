// Taxon-set enrichment (TaxSEA-style KS on a ranking, Fisher over-representation), BugSigDB signature
// matching and a cross-study replication view. The libraries are read on demand (lib/io/referenceLibraries.ts).
import { bh, lgamma, median } from '../stats/stats';

// ---------------- libraries ----------------
export interface BugSigLib {
  /** date and time of the export */
  release: string;
  conditions: string[]; sites: string[]; hosts: string[];
  names: { genus: string[]; family: string[]; species: string[]; phylum: string[] };
  /** [id, condition, site, host, direction, pmid, group0, group1, year, genus[], family[], species[], phylum[]] */
  signatures: [string, number, number, number, 1 | -1, string, string, string, number, number[], number[], number[], number[]][];
}
export interface TraitLib { sets: { trait: string; value: string; genera: string[] }[] }

// ---------------- name harmonisation ----------------
// Phylum renames (2021 ICNP / NCBI) and reclassified genera, so SILVA 138 / Greengenes names meet BugSigDB's current names.
const PHYLUM_SYN: Record<string, string[]> = {
  firmicutes: ['bacillota'], bacteroidetes: ['bacteroidota'], bacteroidota: ['bacteroidetes'], proteobacteria: ['pseudomonadota'],
  actinobacteria: ['actinomycetota'], actinobacteriota: ['actinomycetota', 'actinobacteria'], verrucomicrobia: ['verrucomicrobiota'],
  verrucomicrobiota: ['verrucomicrobia'], fusobacteria: ['fusobacteriota'], fusobacteriota: ['fusobacteria'], euryarchaeota: ['methanobacteriota'],
  desulfobacterota: ['thermodesulfobacteriota'], synergistetes: ['synergistota'], synergistota: ['synergistetes'], tenericutes: ['mycoplasmatota'],
  spirochaetes: ['spirochaetota'], spirochaetota: ['spirochaetes'], cyanobacteria: ['cyanobacteriota'], chloroflexi: ['chloroflexota'],
  campilobacterota: ['campylobacterota'], epsilonbacteraeota: ['campylobacterota'], patescibacteria: [], saccharibacteria: ['candidatus saccharibacteria'],
};
const GENUS_SYN: Record<string, string[]> = {
  // Lactobacillus split into 25 genera (Zheng et al. 2020, IJSEM)
  lactobacillus: ['limosilactobacillus', 'lacticaseibacillus', 'lactiplantibacillus', 'ligilactobacillus', 'latilactobacillus', 'levilactobacillus', 'liquorilactobacillus', 'loigolactobacillus', 'lentilactobacillus', 'secundilactobacillus', 'companilactobacillus', 'furfurilactobacillus', 'fructilactobacillus', 'acetilactobacillus', 'agrilactobacillus', 'amylolactobacillus', 'apilactobacillus', 'bombilactobacillus', 'dellaglioa', 'holzapfelia', 'paralactobacillus', 'schleiferilactobacillus'],
  erysipelatoclostridium: ['thomasclavelia'],
  thomasclavelia: ['erysipelatoclostridium'],
};
/** a taxon can have the name of something every object has, such as constructor */
const namesIn = (table: Record<string, string[]>, k: string): string[] => (Object.prototype.hasOwnProperty.call(table, k) ? table[k] : []);
const SPECIES_SYN: Record<string, string[]> = {
  'ruminococcus gnavus': ['mediterraneibacter gnavus'], 'ruminococcus torques': ['mediterraneibacter torques'],
  'eubacterium rectale': ['agathobacter rectalis'], 'eubacterium hallii': ['anaerobutyricum hallii'],
  'eubacterium eligens': ['lachnospira eligens'], 'clostridium innocuum': ['thomasclavelia innocua'], 'clostridium ramosum': ['thomasclavelia ramosa'],
};

export function normName(s: string): string {
  return s.replace(/[[\]']/g, '').replace(/_[A-Z]{1,2}\b/g, '').replace(/\s+sensu stricto(\s+\d+)?$/i, '').replace(/\s+group$/i, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Keys under which a user's taxon label may appear in the libraries. */
export function candidateKeys(label: string, rank: string): string[] {
  const keys = new Set<string>();
  const raw = label.replace(/\s*\(.*\)$/, ''); // drop "(Family)" disambiguation suffix
  const n = normName(raw);
  if (!n || /^unclassified|^unassigned/.test(n)) return [];
  keys.add(n);
  // "[Ruminococcus] gnavus group" → species "ruminococcus gnavus" (+ current name)
  const brack = raw.match(/^\[(\w+)\]\s+(\w+)/);
  if (brack) { const sp = `${brack[1]} ${brack[2]}`.toLowerCase(); keys.add(sp); namesIn(SPECIES_SYN, sp).forEach((k) => keys.add(k)); }
  // "Escherichia-Shigella" → both genera
  if (/^[A-Z][a-z]+-[A-Z][a-z]+$/.test(raw.trim())) raw.trim().split('-').forEach((g) => keys.add(g.toLowerCase()));
  for (const k of [...keys]) {
    namesIn(rank === 'Phylum' ? PHYLUM_SYN : rank === 'Species' ? SPECIES_SYN : GENUS_SYN, k).forEach((x) => keys.add(x));
  }
  return [...keys];
}

// ---------------- statistics ----------------
/**
 * Exact two-sided two-sample Smirnov upper tail P(D >= d), as in R >= 4.3 (stats:::psmirnov_exact, lower.tail = FALSE),
 * including the exact treatment of ties: lattice steps are only "visible" where the pooled sorted values change (z).
 */
function psmirnovUpper(d: number, m: number, n: number, z: Uint8Array | null): number {
  const q = (0.5 + Math.floor(d * m * n - 1e-7)) / (m * n);
  const hit = (i: number, j: number) => Math.abs(i / m - j / n) >= q && (z ? z[i + j] === 1 : true);
  const u = new Float64Array(n + 1);
  u[0] = 0;
  for (let j = 1; j <= n; j++) u[j] = hit(0, j) ? 1 : u[j - 1];
  for (let i = 1; i <= m; i++) {
    if (hit(i, 0)) u[0] = 1;
    for (let j = 1; j <= n; j++) {
      if (hit(i, j)) u[j] = 1;
      else u[j] = (i / (i + j)) * u[j] + (j / (i + j)) * u[j - 1];
    }
  }
  return u[n];
}
/** Asymptotic Kolmogorov distribution 1 − K(x). */
function kolmogorovUpper(x: number): number {
  if (x < 0.2) return 1;
  let s = 0;
  for (let k = 1; k < 100; k++) { const t = 2 * (k % 2 ? 1 : -1) * Math.exp(-2 * k * k * x * x); s += t; if (Math.abs(t) < 1e-12) break; }
  return Math.min(1, Math.max(0, s));
}
/** Two-sample two-sided KS test matching R's ks.test(x, y) (exact when m·n < 10000, ties handled exactly). */
export function ksTest(x: number[], y: number[]): { D: number; p: number; exact: boolean } {
  const m = x.length, n = y.length;
  if (!m || !n) return { D: 0, p: 1, exact: true };
  const xs = [...x].sort((a, b) => a - b), ys = [...y].sort((a, b) => a - b);
  let i = 0, j = 0, D = 0;
  while (i < m && j < n) {
    const v = Math.min(xs[i], ys[j]);
    while (i < m && xs[i] <= v) i++;
    while (j < n && ys[j] <= v) j++;
    D = Math.max(D, Math.abs(i / m - j / n));
  }
  const exact = m * n < 10000;
  if (!exact) return { D, p: kolmogorovUpper(Math.sqrt((m * n) / (m + n)) * D), exact };
  const w = [...xs, ...ys].sort((a, b) => a - b);
  let ties = false;
  const z = new Uint8Array(m + n + 1);
  for (let k = 1; k < m + n; k++) { z[k] = w[k] !== w[k - 1] ? 1 : 0; if (!z[k]) ties = true; }
  z[m + n] = 1;
  return { D, p: Math.min(1, Math.max(0, psmirnovUpper(D, m, n, ties ? z : null))), exact };
}
/** One-sided Fisher exact test (over-representation): P(X >= k) for hypergeometric(N, K, n). */
export function fisherGreater(k: number, K: number, n: number, N: number): number {
  const lchoose = (a: number, b: number) => lgamma(a + 1) - lgamma(b + 1) - lgamma(a - b + 1);
  const denom = lchoose(N, n);
  let p = 0;
  for (let x = k; x <= Math.min(K, n); x++) p += Math.exp(lchoose(K, x) + lchoose(N - K, n - x) - denom);
  return Math.min(1, p);
}

// ---------------- sets ----------------
export interface TaxonSet { id: string; name: string; group: string; direction?: 1 | -1; keys: Set<string>; info?: string }
export interface SetResult {
  set: TaxonSet; members: number[]; size: number; medianEffect: number; D: number; p: number; q: number;
  ora?: { up: { k: number; p: number; q: number }; down: { k: number; p: number; q: number } };
}

/** The taxa of the table that each name stands for. A taxon named so itself comes before one that has the name only as a synonym:
 * where the table has Limosilactobacillus, that name does not stand for Lactobacillus, too. Does not depend on the order of the rows. */
function taxaByName(userKeys: string[][]): Map<string, number[]> {
  const out = new Map<string, number[]>(), add = (k: string, i: number) => { const own = out.get(k); if (own) own.push(i); else out.set(k, [i]); };
  userKeys.forEach((ks, i) => { if (ks.length) add(ks[0], i); });
  const named = new Set(out.keys());
  userKeys.forEach((ks, i) => ks.slice(1).forEach((k) => { if (!named.has(k)) add(k, i); }));
  return out;
}
const membersOf = (set: TaxonSet, byName: Map<string, number[]>) => [...new Set([...set.keys].flatMap((k) => byName.get(k) ?? []))].sort((a, b) => a - b);
/** Indices of user taxa that belong to the set. */
export const matchSet = (set: TaxonSet, userKeys: string[][]): number[] => membersOf(set, taxaByName(userKeys));

export interface SigFilter { host: string; site: string; minSignatures: number; minYear?: number }
const rankField = (rank: string) => (rank === 'Phylum' ? 12 : rank === 'Family' ? 10 : rank === 'Species' ? 11 : 9) as 9 | 10 | 11 | 12;
const rankNames = (lib: BugSigLib, rank: string) => (rank === 'Phylum' ? lib.names.phylum : rank === 'Family' ? lib.names.family : rank === 'Species' ? lib.names.species : lib.names.genus);

export function filteredSignatures(lib: BugSigLib, f: SigFilter) {
  return lib.signatures.filter((s) => (f.host === 'any' || lib.hosts[s[3]] === f.host) && (f.site === 'any' || lib.sites[s[2]] === f.site));
}

/** Condition-level consensus sets: taxa reported in the same direction by ≥ minSignatures signatures of a condition. */
export function conditionSets(lib: BugSigLib, rank: string, f: SigFilter): TaxonSet[] {
  const field = rankField(rank), names = rankNames(lib, rank);
  const counts = new Map<string, Map<number, number>>(); // "cond|dir" → taxon index → count
  for (const s of filteredSignatures(lib, f)) {
    const key = `${s[1]}|${s[4]}`;
    if (!counts.has(key)) counts.set(key, new Map());
    const m = counts.get(key)!;
    for (const t of s[field] as number[]) m.set(t, (m.get(t) || 0) + 1);
  }
  const out: TaxonSet[] = [];
  for (const [key, m] of counts) {
    const [c, d] = key.split('|').map(Number);
    const members = [...m.entries()].filter(([, n]) => n >= f.minSignatures).map(([t]) => normName(names[t]));
    if (members.length < 3) continue;
    out.push({ id: `bsdb:${key}`, name: `${lib.conditions[c]} ${d > 0 ? '↑' : '↓'}`, group: 'BugSigDB condition', direction: d as 1 | -1, keys: new Set(members), info: `${members.length} taxa reported ${d > 0 ? 'increased' : 'decreased'} in ≥ ${f.minSignatures} ${lib.conditions[c]} signatures` });
  }
  return out;
}

export function traitSets(lib: TraitLib): TaxonSet[] {
  return lib.sets.map((s) => ({ id: `trait:${s.trait}:${s.value}`, name: s.value, group: `Trait: ${s.trait}`, keys: new Set(s.genera.map(normName)) }));
}

/**
 * TaxSEA-style test: for each set, two-sided KS test of the members' effects against the annotated ranking,
 * plus optional one-sided Fisher over-representation in the up / down calls. BH within each library.
 */
export function enrich(sets: TaxonSet[], userKeys: string[][], effects: number[], calls: ('up' | 'down' | 'ns')[] | null, minSize = 5, maxSize = 1000): SetResult[] {
  const family = (s: TaxonSet) => s.group.split(':')[0];
  const res: SetResult[] = [], byName = taxaByName(userKeys);
  // As TaxSEA (taxsea_prepare): per library, the background is the set of ranked taxa annotated in at least one
  // set that passes the size filter; sets are then tested against that background.
  for (const fam of new Set(sets.map(family))) {
    const cand = sets.filter((s) => family(s) === fam).map((set) => ({ set, members: membersOf(set, byName).filter((i) => Number.isFinite(effects[i])) })).filter((c) => c.members.length >= minSize && c.members.length <= maxSize);
    const bg = [...new Set(cand.flatMap((c) => c.members))].sort((x, y) => x - y);
    if (bg.length < 3) continue;
    const bgEff = bg.map((i) => effects[i]);
    const bgSet = new Set(bg);
    const upIdx = calls ? bg.filter((i) => calls[i] === 'up') : [];
    const downIdx = calls ? bg.filter((i) => calls[i] === 'down') : [];
    const grp: SetResult[] = [];
    for (const { set, members } of cand) {
      if (members.length >= bg.length) continue;
      const inSet = new Set(members);
      const x = members.map((i) => effects[i]);
      const ks = ksTest(x, bgEff); // members vs the whole (annotated) ranking, as TaxSEA
      const r: SetResult = { set, members, size: members.length, medianEffect: median(x), D: ks.D, p: ks.p, q: 1 };
      if (calls) {
        const ku = upIdx.filter((i) => inSet.has(i)).length, kd = downIdx.filter((i) => inSet.has(i)).length;
        r.ora = { up: { k: ku, p: fisherGreater(ku, members.length, upIdx.length, bgSet.size), q: 1 }, down: { k: kd, p: fisherGreater(kd, members.length, downIdx.length, bgSet.size), q: 1 } };
      }
      grp.push(r);
    }
    const q = bh(grp.map((r) => r.p));
    grp.forEach((r, k) => (r.q = q[k]));
    if (calls) {
      const qu = bh(grp.map((r) => r.ora!.up.p)), qd = bh(grp.map((r) => r.ora!.down.p));
      grp.forEach((r, k) => { r.ora!.up.q = qu[k]; r.ora!.down.q = qd[k]; });
    }
    res.push(...grp);
  }
  return res.sort((a, b) => a.p - b.p);
}

/** GSEA-style running score path for the barcode plot (KS walk over the ranking, descending effect). */
export function runningScore(effects: number[], members: number[]) {
  const order = effects.map((e, i) => [e, i] as [number, number]).filter(([e]) => Number.isFinite(e)).sort((a, b) => b[0] - a[0]).map(([, i]) => i);
  const inSet = new Set(members);
  const m = order.filter((i) => inSet.has(i)).length, n = order.length - m;
  let s = 0, best = 0, bestAt = 0;
  const path = order.map((i, k) => { s += inSet.has(i) ? 1 / m : -1 / n; if (Math.abs(s) > Math.abs(best)) { best = s; bestAt = k; } return s; });
  return { order, path, hits: order.map((i, k) => (inSet.has(i) ? k : -1)).filter((k) => k >= 0), best, bestAt };
}

// ---------------- signature similarity & replication ----------------
export interface SigMatch { sig: BugSigLib['signatures'][number]; concordant: string[]; discordant: string[]; score: number; p: number; q: number; matched: number }

/** Direction-aware overlap of the user's up/down calls with each published signature (Fisher on concordant overlap). */
export function signatureMatches(lib: BugSigLib, rank: string, f: SigFilter, taxa: string[], userKeys: string[][], calls: ('up' | 'down' | 'ns')[]): SigMatch[] {
  const field = rankField(rank), names = rankNames(lib, rank);
  const byName = taxaByName(userKeys);
  const N = taxa.length;
  const nCalled = calls.filter((c) => c !== 'ns').length;
  const out: SigMatch[] = [];
  for (const s of filteredSignatures(lib, f)) {
    const hit = new Set<number>();
    for (const t of s[field] as number[]) byName.get(normName(names[t]))?.forEach((u) => hit.add(u));
    if (hit.size < 2) continue;
    const dir = s[4] > 0 ? 'up' : 'down';
    const conc: string[] = [], disc: string[] = [];
    hit.forEach((u) => { if (calls[u] === dir) conc.push(taxa[u]); else if (calls[u] !== 'ns') disc.push(taxa[u]); });
    if (!conc.length && !disc.length) continue;
    const sameDir = calls.filter((c) => c === dir).length;
    out.push({ sig: s, concordant: conc, discordant: disc, matched: hit.size, score: (conc.length - disc.length) / Math.max(1, Math.min(hit.size, nCalled)), p: fisherGreater(conc.length, hit.size, sameDir, N), q: 1 });
  }
  const q = bh(out.map((m) => m.p));
  out.forEach((m, k) => (m.q = q[k]));
  return out.sort((a, b) => a.p - b.p || b.score - a.score);
}

export interface Replication { taxon: string; index: number; up: number; down: number; studies: number; call: 'up' | 'down' | 'ns'; agrees: boolean | null }

/** How often each of the user's taxa is reported increased / decreased in a condition across BugSigDB signatures. */
export function replication(lib: BugSigLib, rank: string, f: SigFilter, conditionIdx: number[], taxa: string[], userKeys: string[][], calls: ('up' | 'down' | 'ns')[]): Replication[] {
  const field = rankField(rank), names = rankNames(lib, rank);
  const byName = taxaByName(userKeys);
  const cs = new Set(conditionIdx);
  const up = new Array(taxa.length).fill(0), down = new Array(taxa.length).fill(0);
  const studies = taxa.map(() => new Set<string>());
  for (const s of filteredSignatures(lib, f)) {
    if (!cs.has(s[1])) continue;
    for (const u of new Set((s[field] as number[]).flatMap((t) => byName.get(normName(names[t])) ?? []))) { (s[4] > 0 ? up : down)[u]++; studies[u].add(s[0].split('/')[0]); }
  }
  return taxa.map((t, i) => {
    const tot = up[i] + down[i];
    const lit = tot === 0 ? null : up[i] > down[i] ? 'up' : down[i] > up[i] ? 'down' : null;
    return { taxon: t, index: i, up: up[i], down: down[i], studies: studies[i].size, call: calls[i], agrees: lit && calls[i] !== 'ns' ? lit === calls[i] : null };
  });
}
