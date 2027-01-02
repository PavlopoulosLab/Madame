// On a page that was opened from a taxon of the results: back to the same place there (features/compare/place.ts keeps it).
import type { Ctx, TabId } from './context';

export interface Place { y: number; /** of the table, which scrolls by itself */ inner: number }
/** `left`: where the user went from the results, and the data that were open. `wanted`: the button was pressed, so the page that opens next goes to this place. */
export const way: { left: { to: TabId; data: unknown; place: Place } | null; wanted: Place | null } = { left: null, wanted: null };

export function WayBack({ ctx, tab }: { ctx: Ctx; tab: TabId }) {
  const { left } = way;
  return left?.to === tab && left.data === ctx.dsAll ? <p className="way-back"><button type="button" className="link-btn" onClick={() => { way.wanted = left.place; ctx.goto('differential'); }}>Back to Differential abundance</button></p> : null;
}
