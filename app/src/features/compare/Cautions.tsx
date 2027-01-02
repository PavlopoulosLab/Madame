// What can explain a difference between the groups other than the groups: said before the results, not after them.
import type { Ctx, TabId } from '../../app/context';
import type { DataCheck } from '../../lib/core/checks';

/** another field, unequal read depth, or several samples of one subject can produce a finding by themselves */
const SERIOUS = ['spread', 'depth', 'repeats'];
/** every weak point of the design, as on Check data, and those that can produce a finding by themselves */
export const weakPoints = (ctx: Ctx): DataCheck[] => ctx.review.design.checks.filter((c) => c.level === 'warn' || c.level === 'stop');
/** those that can, with total confounding first: it is named even where there is room for two */
export const serious = (ctx: Ctx): DataCheck[] => weakPoints(ctx).filter((c) => c.id === 'confounding' || c.id === 'repeats' || SERIOUS.includes(c.kind ?? ''))
  .sort((a, b) => +(b.id === 'confounding') - +(a.id === 'confounding'));
/** the titles of the first two in one line, and how many points are left */
const NAMED = 2;
export const named = (list: DataCheck[], points = list.length): string => {
  const more = points - Math.min(list.length, NAMED);
  return list.slice(0, NAMED).map((c) => c.title).join('. ') + (more > 0 ? `, and ${more} more` : '') + '.';
};

/** Pages that show or use the comparison of the two groups, where one line is enough. */
const READS_COMPARISON: TabId[] = ['heattree', 'enrichment', 'taxon', 'robustness', 'diversity', 'beta', 'ml'];

/** the points that this line says, so that the page below does not say them again */
export const saidAbove = (ctx: Ctx): string[] => serious(ctx).slice(0, NAMED).map((c) => c.title);

/** What to do about a point, and where. A point that only the design checks explain has no button: its text says it all. */
export const actionOf = (c: DataCheck) => (c.kind === 'depth' ? 'See the depth of the groups' : c.goto === 'differential' ? undefined : c.action);
export function act(ctx: Ctx, c: DataCheck) {
  if (c.settings) ctx.openSettings(c.settings);
  else if (c.kind === 'depth') ctx.open({ tab: 'check', section: 'Read depth of the groups' });
  else if (c.goto) ctx.goto(c.goto);
}

/** One line at the top of the pages that build on the comparison. */
export function CautionLine({ ctx, tab }: { ctx: Ctx; tab: TabId }) {
  const list = READS_COMPARISON.includes(tab) ? serious(ctx) : [];
  if (!list.length) return null;
  return <p className="note caution-line"><b>Read with care:</b> {named(list)} <button type="button" className="link-btn" onClick={() => ctx.open({ tab: 'check', section: 'Important warnings' })}>What to do</button></p>;
}
