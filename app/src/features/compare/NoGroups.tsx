// Shown where two groups are needed and there are none yet: says what is missing and has the button that fixes it.
import type { ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { groupProblem } from '../../lib/core/checks';
import { Empty } from '../../ui';

/** `what` is missing its groups ("Comparing groups"); children: a further sentence about this page;
 * inCompare: shown inside the Compare settings, where a button that opens them would do nothing */
export default function NoGroups({ ctx, what = 'Comparing groups', children, inCompare }: { ctx: Ctx; what?: string; children?: ReactNode; inCompare?: boolean }) {
  const { title, detail, goto, settings, action } = !ctx.dsAll.metaFields.length
    ? { title: 'These data have no sample metadata', detail: `${what} needs a table with one row per sample that says, for example, who it came from and which group it belongs to.`, goto: 'data' as const, settings: undefined, action: 'Add metadata' }
    : groupProblem(ctx, what) ?? { title: 'Choose two groups with at least two samples each', detail: '', goto: undefined, settings: 'compare' as const, action: 'Choose groups' };
  const button = !(inCompare && settings === 'compare') && <button className="btn" onClick={() => (settings ? ctx.openSettings(settings) : ctx.goto(goto!))}>{action}</button>;
  return <Empty text={<>{title}.{detail && ` ${detail}`}{children && <> {children}</>}</>}>{button}</Empty>;
}
