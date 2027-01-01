// What can explain a difference between the groups other than the groups: said before the results, not after them.
import type { Ctx, TabId } from '../../app/context';
import type { DataCheck } from '../../lib/core/checks';

/** another field, unequal read depth, or several samples of one subject can produce a finding by themselves */
const SERIOUS = ['spread', 'depth', 'repeats'];
const serious = (ctx: Ctx): DataCheck[] => ctx.review.design.checks.filter((c) => (c.level === 'warn' || c.level === 'stop') && (c.id === 'confounding' || c.id === 'repeats' || SERIOUS.includes(c.kind ?? '')));

/** Pages that show or use the comparison of the two groups, where one line is enough. */
const READS_COMPARISON: TabId[] = ['heattree', 'enrichment', 'taxon', 'robustness', 'diversity', 'beta', 'ml'];

function go(ctx: Ctx, c: DataCheck) {
  if (c.settings) ctx.openSettings(c.settings);
  else if (c.kind === 'depth') ctx.open({ tab: 'check', section: 'Read depth of the groups' });
  else if (c.goto) ctx.goto(c.goto);
}

/** The full list, above the answer. */
export default function Cautions({ ctx }: { ctx: Ctx }) {
  const list = serious(ctx), other = list.filter((c) => c.id !== 'confounding');
  if (!list.length) return null;
  return (
    <section className="note cautions" aria-label="Before you read the results">
      <h2>Before you read the results</h2>
      <ul>{list.map((c) => <li key={c.id + (c.kind ?? '')}>
        {c.id === 'confounding' ? <span role="alert"><b>{c.title}.</b> {c.detail}</span> : <b>{c.title}.</b>}{' '}
        {c.kind === 'depth' ? <button type="button" className="link-btn" onClick={() => go(ctx, c)}>See the depth of the groups</button>
          : c.action && c.goto !== 'differential' && <button type="button" className="link-btn" onClick={() => go(ctx, c)}>{c.action}</button>}
      </li>)}</ul>
      {other.length > 0 && <details><summary>Why this matters, and what to do</summary>{other.map((c) => <p key={c.id + (c.kind ?? '')}>{c.detail}</p>)}</details>}
    </section>
  );
}

/** One line at the top of the pages that build on the comparison. */
export function CautionLine({ ctx, tab }: { ctx: Ctx; tab: TabId }) {
  const list = READS_COMPARISON.includes(tab) ? serious(ctx) : [];
  if (!list.length) return null;
  return <p className="note caution-line"><b>Before you interpret the comparison:</b> {list.map((c) => c.title).join('. ')}. <button type="button" className="link-btn" onClick={() => ctx.open({ tab: 'check', section: 'Study design' })}>What to do</button></p>;
}
