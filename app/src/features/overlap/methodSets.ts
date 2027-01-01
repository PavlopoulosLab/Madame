// Which method finds which taxon, and in which direction. The thresholds, the direction of a method and the agreement rule are
// those of lib/methods/da; here they are only turned into sets. A method without an estimate has not said "no".
import type { EntitySet, Unknown } from '../../lib/core/sets';
import { direction, hitDirection, type DARow, type MethodDef } from '../../lib/methods/da';

export type MethodView = 'all' | 'up' | 'down' | 'conflict';

/** What one method says about one taxon: 1 or -1 a significant change, 0 none, null no estimate. Significant without a direction is NaN. */
function says(r: DARow, m: MethodDef, alpha: number): number | null {
  const x = r.methods[m.id];
  if (!x || !Number.isFinite(x.q)) return null;
  return x.q < alpha ? Math.sign(direction(x)) || NaN : 0;
}
/** at least one significant method in each direction */
export const inConflict = (r: DARow, methods: MethodDef[], alpha: number) => { const s = methods.map((m) => says(r, m, alpha)); return s.includes(1) && s.includes(-1); };

/** One set per method; for the conflicts one per method and direction, without those that hold nothing. */
export function methodSets(da: DARow[], methods: MethodDef[], alpha: number, view: MethodView, words: { up: string; down: string }): EntitySet[] {
  const rows = view === 'conflict' ? da.filter((r) => inConflict(r, methods, alpha)) : da;
  const set = (m: MethodDef, way: 0 | 1 | -1): EntitySet => {
    const members = new Set<string>(), unknown = new Map<string, Unknown>();
    for (const r of rows) { const s = says(r, m, alpha); if (s === null) unknown.set(r.taxon, 'untested'); else if (way ? s === way : s !== 0) members.add(r.taxon); }
    return { id: `${m.id} ${view}${view === 'conflict' ? way : ''}`, name: view === 'conflict' ? `${m.short} ${way > 0 ? `↑ ${words.up}` : `↓ ${words.down}`}` : m.short, members, unknown, color: way ? `var(--${way > 0 ? 'coral' : 'teal'})` : undefined };
  };
  return view === 'conflict' ? methods.flatMap((m) => [set(m, 1), set(m, -1)]).filter((s) => s.members.size) : methods.map((m) => set(m, view === 'all' ? 0 : view === 'up' ? 1 : -1));
}

export interface Agreement { significant: number; consensus: number; /** found by exactly one method */ single: number; conflicting: number; /** no estimate from at least one method */ untested: number }
export function agreement(da: DARow[], methods: MethodDef[], alpha: number): Agreement {
  const finds = (r: DARow) => methods.filter((m) => r.methods[m.id]?.q < alpha).length, count = (keep: (r: DARow) => boolean) => da.filter(keep).length;
  return {
    significant: count((r) => finds(r) > 0), consensus: count((r) => hitDirection(r, methods, alpha) !== 'ns'), single: count((r) => finds(r) === 1),
    conflicting: count((r) => inConflict(r, methods, alpha)), untested: count((r) => methods.some((m) => says(r, m, alpha) === null)),
  };
}
