// How the files of BugSigDB and of Madin et al. become the libraries of the enrichment analysis: the rules of
// enrichment/build_libraries.py, which checks this file (validation/enrichment). Runs in reference.worker.ts.
import type { BugSigLib, TraitLib } from '../methods/enrichment';

/** Rows of a CSV text as Python's csv module reads them: cells keep their spaces, quotes and line breaks. */
export function* csvRows(text: string, at = 0): Generator<string[]> {
  const n = text.length;
  while (at < n) {
    const row: string[] = [];
    for (let more = true; more;) {
      let cell = '';
      if (text[at] === '"') for (at++; ;) {
        const end = text.indexOf('"', at);
        if (end < 0) throw new Error('the file ends inside a cell');
        cell += text.slice(at, end);
        at = end + 1;
        if (text[at] !== '"') break;
        cell += '"'; at++;
      }
      const start = at;
      for (let c = text.charCodeAt(at); at < n && c !== 44 && c !== 10 && c !== 13;) c = text.charCodeAt(++at);
      row.push(cell + text.slice(start, at));
      more = text[at] === ',';
      if (more) at++;
    }
    if (text[at] === '\r') at++;
    if (text[at] === '\n') at++;
    if (row.length > 1 || row[0]) yield row;
  }
}

/** Rows with their cells by column name; a cell that a short row lacks is undefined. */
function* records<K extends string>(text: string, at: number, columns: readonly K[]): Generator<Record<K, string | undefined>> {
  const rows = csvRows(text, at), header: string[] = rows.next().value ?? [];
  const missing = columns.filter((c) => !header.includes(c));
  if (missing.length) throw new Error(`the file has no column ${missing[0]}`);
  const where = columns.map((c) => header.indexOf(c));
  for (const row of rows) yield Object.fromEntries(columns.map((c, k) => [c, row[where[k]]])) as Record<K, string | undefined>;
}

/** a list in the order of first mention, and the place of each name in it */
function places() {
  const list: string[] = [], index = new Map<string, number>();
  return { list, of: (name: string) => { let i = index.get(name); if (i === undefined) { index.set(name, i = list.length); list.push(name); } return i; } };
}
const first70 = (s = '') => [...s].slice(0, 70).join('');
const ascending = (s: Set<number>) => [...s].sort((a, b) => a - b);

export function buildBugSigDB(text: string): BugSigLib {
  const line = text.indexOf('\n'), release = text.slice(0, Math.max(0, line)).match(/BugSigDB ([^,\s]+)/)?.[1];
  if (!release) throw new Error('the first line does not name a release of BugSigDB');
  const ranks = { p__: places(), f__: places(), g__: places(), s__: places() };
  const conditions = places(), sites = places(), hosts = places();
  const signatures: BugSigLib['signatures'] = [];
  for (const r of records(text, line + 1, ['BSDB ID', 'Abundance in Group 1', 'Review state', 'State', 'MetaPhlAn taxon names', 'Condition', 'Body site', 'Host species', 'PMID', 'Group 0 name', 'Group 1 name', 'Year'])) {
    const direction = r['Abundance in Group 1'] === 'increased' ? 1 : r['Abundance in Group 1'] === 'decreased' ? -1 : 0;
    const reviewed = r['Review state'] === undefined || r['Review state'] === 'Reviewed' || r.State === 'Complete';
    if (!direction || !reviewed) continue;
    const members = { p__: new Set<number>(), f__: new Set<number>(), g__: new Set<number>(), s__: new Set<number>() };
    for (const lineage of (r['MetaPhlAn taxon names'] ?? '').split(',')) for (const part of lineage.trim().split('|')) {
      const rank = part.slice(0, 3) as keyof typeof ranks;
      if (rank in ranks && part.length > 3) members[rank].add(ranks[rank].of(part.slice(3).replace(/_/g, ' ').trim()));
    }
    if (!Object.values(members).some((m) => m.size)) continue;
    signatures.push([
      (r['BSDB ID'] ?? '').replace('bsdb:', ''), conditions.of(r.Condition || 'NA'), sites.of(r['Body site'] || 'NA'), hosts.of(r['Host species'] || 'NA'), direction,
      r.PMID && r.PMID !== 'NA' ? r.PMID : '', first70(r['Group 0 name']), first70(r['Group 1 name']), /^\d+$/.test(r.Year ?? '') ? Number(r.Year) : 0,
      ascending(members.g__), ascending(members.f__), ascending(members.s__), ascending(members.p__),
    ]);
  }
  if (!signatures.length) throw new Error('the file holds no signatures');
  return {
    release, conditions: conditions.list, sites: sites.list, hosts: hosts.list, signatures,
    names: { genus: ranks.g__.list, family: ranks.f__.list, species: ranks.s__.list, phylum: ranks.p__.list },
  };
}

const OXYGEN: Record<string, string> = { 'obligate anaerobic': 'anaerobe', anaerobic: 'anaerobe', 'obligate aerobic': 'aerobe', aerobic: 'aerobe', facultative: 'facultative anaerobe', microaerophilic: 'microaerophile' };
const GRAM: Record<string, string> = { positive: 'Gram-positive', negative: 'Gram-negative' };
const SPORE: Record<string, string> = { yes: 'spore-forming', no: 'non-spore-forming' };
const MOTILE: Record<string, string> = { yes: 'motile', flagella: 'motile', gliding: 'motile', 'axial filament': 'motile', no: 'non-motile' };
/** part of the species with data that must share a value before the genus gets it */
const AGREE = 0.7;

export function buildTraits(text: string): TraitLib {
  const genera = new Map<string, Map<string, Map<string, number>>>(); // genus → trait → value → species
  for (const r of records(text, 0, ['genus', 'metabolism', 'gram_stain', 'sporulation', 'motility'])) {
    const genus = (r.genus ?? '').trim();
    if (!genus || genus === 'NA') continue;
    for (const [trait, value] of [['oxygen', OXYGEN[r.metabolism ?? '']], ['gram', GRAM[r.gram_stain ?? '']], ['spore', SPORE[r.sporulation ?? '']], ['motility', MOTILE[r.motility ?? '']]]) {
      if (!value) continue;
      const traits = genera.get(genus) ?? new Map<string, Map<string, number>>(), counts = traits.get(trait) ?? new Map<string, number>();
      genera.set(genus, traits.set(trait, counts.set(value, (counts.get(value) ?? 0) + 1)));
    }
  }
  const sets = new Map<string, { trait: string; value: string; genera: string[] }>();
  for (const [genus, traits] of genera) for (const [trait, counts] of traits) {
    const all = [...counts.values()].reduce((a, b) => a + b, 0), [value, n] = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a));
    if (n / all < AGREE) continue;
    const key = `${trait}\t${value}`, set = sets.get(key) ?? { trait, value, genera: [] };
    sets.set(key, set);
    set.genera.push(genus);
  }
  if (!sets.size) throw new Error('the file holds no traits of genera');
  return { sets: [...sets].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, s]) => ({ ...s, genera: s.genera.sort() })) };
}
