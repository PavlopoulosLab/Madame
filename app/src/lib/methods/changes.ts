// "How does the result change?" The same taxa in two analyses that differ in one decision, side by side. Nothing is tested here:
// the values come from fits that were made elsewhere.
import { figureTable, type Note } from '../io/figureTable';

/** NaN where an estimate does not exist, never 0 */
export interface Value { effect: number; p: number; /** adjusted P */ q: number; /** 95% interval of the effect */ ci?: [number, number] }
/** null: the taxon was not tested on that side; `lostBecause` says why */
export interface ChangeRow { taxon: string; from: Value | null; to: Value | null; lostBecause?: string }
/** what may be compared: only quantities that mean the same on both sides */
export type Quantity = 'effect' | 'q' | 'rank';
export interface Comparison {
  id: string; /** in the menu of comparisons */ label: string;
  /** names of the two sides */ from: string; to: string;
  /** what differs between the sides, and what a change does and does not mean, in full sentences */ why: string;
  /** every taxon tested on either side, not only the findings, so that the families of tests can be counted */ rows: ChangeRow[];
  quantities: Quantity[];
  /** the name of `q`, for example "FDR"; "P, not corrected" where it is not adjusted */ pName: string;
  /** the scale of the effect, for example "log2 change" */ effectName?: string;
  /** samples behind each side */ samples?: [number, number];
}

/** found: below the threshold. lost and gained are seen from the left side to the right; apart: no estimate on one side or both */
export type Outcome = 'both' | 'lost' | 'gained' | 'neither' | 'apart';
export interface Judged extends ChangeRow { outcome: Outcome; /** the effects point in opposite directions */ turned: boolean; /** by P among the taxa that can be compared, 1 is the smallest; ties share a rank */ ranks: [number, number] | null }

const usable = (v: Value | null, c: Comparison) => !!v && Number.isFinite(v.q) && (!c.quantities.includes('effect') || Number.isFinite(v.effect));
function rank(ps: number[]): number[] {
  const sorted = [...ps].sort((a, b) => a - b), first = new Map<number, number>();
  sorted.forEach((p, i) => { if (!first.has(p)) first.set(p, i + 1); });
  return ps.map((p) => first.get(p)!);
}
export function judge(c: Comparison, alpha: number): Judged[] {
  const fit = c.rows.filter((r) => usable(r.from, c) && usable(r.to, c)), by = (v: Value) => (Number.isFinite(v.p) ? v.p : v.q);
  const from = rank(fit.map((r) => by(r.from!))), to = rank(fit.map((r) => by(r.to!))), at = new Map(fit.map((r, i) => [r, i]));
  return c.rows.map((r): Judged => {
    const i = at.get(r);
    if (i === undefined) return { ...r, outcome: 'apart', turned: false, ranks: null };
    const a = r.from!.q < alpha, b = r.to!.q < alpha;
    return { ...r, outcome: a && b ? 'both' : a ? 'lost' : b ? 'gained' : 'neither', turned: c.quantities.includes('effect') && r.from!.effect * r.to!.effect < 0, ranks: [from[i], to[i]] };
  });
}
/** how many taxa were tested on each side: the family that the correction for many tests used */
export const tested = (c: Comparison): [number, number] => [c.rows.filter((r) => r.from && Number.isFinite(r.from.q)).length, c.rows.filter((r) => r.to && Number.isFinite(r.to.q)).length];
export const counts = (rows: Judged[]) => {
  const n: Record<Outcome, number> = { both: 0, lost: 0, gained: 0, neither: 0, apart: 0 };
  for (const r of rows) n[r.outcome]++;
  const turned = rows.filter((r) => r.turned);
  return { ...n, turned: turned.length, turnedFound: turned.filter((r) => r.outcome !== 'neither').length };
};
/** why a taxon stands apart */
export const reason = (r: ChangeRow) => r.lostBecause ?? (r.from && r.to ? 'no estimate' : 'not tested on one side');
const crosses = (r: Judged) => r.outcome === 'lost' || r.outcome === 'gained';
const least = (r: ChangeRow) => Math.min(1, ...[r.from?.q, r.to?.q].filter((q): q is number => Number.isFinite(q)));
/** What changes comes first, then the strongest evidence on either side; equal ones by name. */
export const byChange = (a: Judged, b: Judged) => Number(crosses(b) || b.turned && b.outcome !== 'neither') - Number(crosses(a) || a.turned && a.outcome !== 'neither') || least(a) - least(b) || a.taxon.localeCompare(b.taxon, 'en', { numeric: true });

/** Places for labels that want to stand at `ys`: in the same order, at least `gap` apart, as close as possible to where they want
 * to be (least squares: labels that would overlap share the average of their group), and between the limits when there is room. */
export function apart(ys: number[], gap: number, low: number, high: number): number[] {
  const order = ys.map((_, i) => i).sort((a, b) => ys[a] - ys[b] || a - b), groups: { sum: number; n: number }[] = [], out = [...ys];
  order.forEach((i, k) => {
    groups.push({ sum: ys[i] - k * gap, n: 1 });
    for (let g = groups.length - 1; g > 0 && groups[g - 1].sum / groups[g - 1].n > groups[g].sum / groups[g].n; g--) { groups[g - 1].sum += groups[g].sum; groups[g - 1].n += groups[g].n; groups.pop(); }
  });
  let k = 0;
  for (const g of groups) for (let j = 0; j < g.n; j++, k++) out[order[k]] = Math.max(low, Math.min(high - (ys.length - 1) * gap, g.sum / g.n)) + k * gap;
  return out;
}

const OUTCOME: Record<Outcome, string> = { both: 'found on both sides', lost: 'found only on the first side', gained: 'found only on the second side', neither: 'found on neither side', apart: 'cannot be compared' };
const text = (v: number | undefined) => (v !== undefined && Number.isFinite(v) ? v : 'NA');
export function changesTable(c: Comparison, rows: Judged[], alpha: number, selected: ReadonlySet<string>, notes: Note[]): string {
  const [a, b] = tested(c), sides = [[c.from, 'from'], [c.to, 'to']] as const;
  return figureTable([...notes, ['comparison', c.label], ['first side', c.from], ['second side', c.to], ['what differs', c.why], ['threshold', `${c.pName} below ${alpha}`], ['tested', `${a} on the first side, ${b} on the second`],
    ...(c.samples ? [['samples', `${c.samples[0]} on the first side, ${c.samples[1]} on the second`] as Note] : []), ['effect', `${c.effectName ?? 'effect'}${c.quantities.includes('effect') ? '' : '; not comparable between the sides'}`], ['rank', 'by P, among the taxa with an estimate on both sides'], ['NA', 'not tested or not estimated, which is not an effect of zero']],
  ['taxon', ...sides.flatMap(([name]) => [`${name}: effect`, `${name}: P`, `${name}: ${c.pName}`, `${name}: rank`]), 'result', 'direction', 'why_not_compared', 'selected'],
  rows.map((r) => [r.taxon, ...sides.flatMap(([, side], k) => [text(r[side]?.effect), text(r[side]?.p), text(r[side]?.q), r.ranks?.[k] ?? 'NA']), OUTCOME[r.outcome],
    r.outcome === 'apart' || !c.quantities.includes('effect') ? 'NA' : r.turned ? 'opposite' : 'same', r.outcome === 'apart' ? reason(r) : '', selected.has(r.taxon) ? 'yes' : 'no']));
}
