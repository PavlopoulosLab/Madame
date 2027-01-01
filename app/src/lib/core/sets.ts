// Overlaps between named sets of taxa, genes or other entities, as an UpSet plot shows them (Lex et al. 2014). Only combinations
// that occur are worked out, never all 2^n of them.

/** Why it is not known whether an entity belongs to a set. None of these is the same as not belonging to it. */
export type Unknown = 'absent' | 'filtered' | 'untested' | 'shared';
export const UNKNOWN: Record<Unknown, string> = {
  absent: 'not in this table', // never measured here, or removed before the table was made
  filtered: 'removed by a filter before the test',
  untested: 'no estimate',
  shared: 'several rows carry this name',
};
export interface EntitySet { id: string; name: string; members: ReadonlySet<string>; unknown?: ReadonlyMap<string, Unknown>; color?: string }

export interface Intersection {
  /** one character per set, in the order of the sets: 1 is a member */
  key: string;
  degree: number;
  /** exact: in these sets and in no other; inclusive: in these sets, whatever the others say */
  entities: string[];
  /** per set, how many of the entities could not be judged there */
  unknown: number[];
}
export type Counting = 'exact' | 'inclusive';
/** more combinations than this are not worked out */
export const MOST_COMBINATIONS = 4000;

const degreeOf = (key: string) => [...key].filter((c) => c === '1').length;
const unknownIn = (sets: EntitySet[], key: string, entities: string[]) => sets.map((s, k) => (key[k] === '1' || !s.unknown ? 0 : entities.filter((e) => s.unknown!.has(e)).length));

/** Every entity in exactly one combination; entities of no set are left out. */
export function exactIntersections(sets: EntitySet[]): Intersection[] {
  const found = new Map<string, string[]>();
  for (const e of new Set(sets.flatMap((s) => [...s.members]))) {
    const key = sets.map((s) => (s.members.has(e) ? '1' : '0')).join('');
    const own = found.get(key);
    if (own) own.push(e); else found.set(key, [e]);
  }
  return [...found].map(([key, entities]) => ({ key, degree: degreeOf(key), entities, unknown: unknownIn(sets, key, entities) }));
}

/** Combinations counted with everything that is also in other sets, so an entity can be in several. Two combinations with the same
 * entities are one: the one with more sets is kept. `cut` says that there were too many to list. */
export function inclusiveIntersections(sets: EntitySet[], exact = exactIntersections(sets)): { list: Intersection[]; cut: boolean } {
  const own = exact.map((x) => ({ mask: BigInt(`0b${x.key}`), entities: x.entities })), masks = new Set<bigint>();
  let cut = false;
  const add = (m: bigint, always = false) => { if (!m || masks.has(m)) return; if (always || masks.size < MOST_COMBINATIONS) masks.add(m); else cut = true; };
  // what two combinations have in common is a combination too, for example A and B from ABC and ABD. Where there are too many, the ones that
  // matter most must not be the missing ones: first those that occur, then the one around each set, which holds the most entities.
  for (const { mask } of own) add(mask, true);
  for (let k = 0n; k < sets.length; k++) add(own.reduce((m, x) => ((x.mask >> k) & 1n ? (m ? m & x.mask : x.mask) : m), 0n), true);
  for (const { mask } of own) { if (cut) break; for (const x of [...masks]) add(x & mask); }
  return { cut, list: [...masks].map((m) => {
    const key = m.toString(2).padStart(sets.length, '0'), entities = own.flatMap((x) => ((x.mask & m) === m ? x.entities : []));
    return { key, degree: degreeOf(key), entities, unknown: unknownIn(sets, key, entities) };
  }) };
}

export type SortBy = 'size' | 'degree' | 'sets';
export interface Arrange { sort: SortBy; minSize: number; minDegree: number; maxDegree: number; limit: number }
/** The combinations to draw, and how many the choices leave out. Ties keep one order, so a chart does not change by itself. */
export function arrange(list: Intersection[], { sort, minSize, minDegree, maxDegree, limit }: Arrange): { shown: Intersection[]; filtered: number; beyond: number } {
  const size = (a: Intersection, b: Intersection) => b.entities.length - a.entities.length, sets = (a: Intersection, b: Intersection) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0);
  const fit = list.filter((x) => x.entities.length >= minSize && x.degree >= minDegree && x.degree <= maxDegree)
    .sort((a, b) => (sort === 'size' ? size(a, b) || b.degree - a.degree : sort === 'degree' ? b.degree - a.degree || size(a, b) : 0) || sets(a, b));
  return { shown: fit.slice(0, limit), filtered: list.length - fit.length, beyond: Math.max(0, fit.length - limit) };
}

/** Sets in the order the user gave them by id; sets that the order does not name follow in their own order. */
export const inOrder = (sets: EntitySet[], order: string[] | 'size'): EntitySet[] => (order === 'size' ? [...sets].sort((a, b) => b.members.size - a.members.size)
  : [...order.flatMap((id) => sets.filter((s) => s.id === id)), ...sets.filter((s) => !order.includes(s.id))]);

/** "A and B only", "A and B, and perhaps others" */
export function nameOf(sets: EntitySet[], x: Pick<Intersection, 'key' | 'degree'>, counting: Counting): string {
  const names = sets.filter((_, k) => x.key[k] === '1').map((s) => s.name);
  const list = names.length < 2 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return x.degree === sets.length ? (sets.length === 2 ? `both ${list}` : `all ${sets.length}: ${list}`) : counting === 'exact' ? `${list} only` : `${list}, with or without the others`;
}

/** Both counts of every combination that occurs exactly, and its entities. */
export function intersectionTable(sets: EntitySet[]): { head: string[]; rows: (string | number)[][] } {
  const exact = exactIntersections(sets), inclusive = new Map(inclusiveIntersections(sets, exact).list.map((x) => [x.key, x.entities.length]));
  const one = new Map(exact.map((x) => [x.key, x]));
  const keys = [...new Set([...exact].sort((a, b) => b.entities.length - a.entities.length || (a.key < b.key ? 1 : -1)).map((x) => x.key).concat([...inclusive.keys()]))];
  return {
    head: ['combination', 'sets', 'n_exact', 'n_inclusive', 'not_judged_in', 'entities_exact'],
    rows: keys.map((key) => { const x = one.get(key); return [sets.filter((_, k) => key[k] === '1').map((s) => s.name).join(' & '), degreeOf(key), x?.entities.length ?? 0, inclusive.get(key) ?? '',
      x ? sets.flatMap((s, k) => (x.unknown[k] ? [`${s.name}: ${x.unknown[k]}`] : [])).join('; ') : '', x?.entities.join(';') ?? '']; }),
  };
}
/** One row per entity of any set: member, not a member, or why that is not known. */
export function membershipTable(sets: EntitySet[], entities = [...new Set(sets.flatMap((s) => [...s.members, ...(s.unknown?.keys() ?? [])]))]): { head: string[]; rows: string[][] } {
  return { head: ['entity', ...sets.map((s) => s.name)], rows: entities.map((e) => [e, ...sets.map((s) => { const why = s.unknown?.get(e); return s.members.has(e) ? 'yes' : why ? UNKNOWN[why] : 'no'; })]) };
}
