// Shown by pages that need the differential tests while they are not there yet. One button starts and cancels, so it
// keeps the keyboard focus; only the progress bar re-renders on each tick.
import type { ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { daProgress, useProgress } from '../../workers/progressStore';
import { Empty, TaskProgress } from '../../ui';
import NoGroups from './NoGroups';
import { twoGroups } from './wording';

export function canTest(ctx: Ctx): boolean {
  return !!ctx.design || (!ctx.st.design?.enabled && twoGroups(ctx) && ctx.proc.taxa.length > 1);
}

function Ticks() {
  return <TaskProgress label="Testing every taxon" progress={useProgress(daProgress)} />;
}

/** What stops the tests, with the button that opens the setting to change. */
export function Blocked({ ctx, why }: { ctx: Ctx; why?: ReactNode }) {
  const design = !!ctx.st.design?.enabled && ctx.dsAll.metaFields.length > 0;
  if (!design && !twoGroups(ctx)) return <NoGroups ctx={ctx}>{why}</NoGroups>;
  return (
    <Empty text={<>{design ? 'The design formula could not be fitted. Check the variable of interest, the covariates and missing values.' : 'Fewer than two taxa are left to test. Loosen the feature filters.'}{why && <> {why}</>}</>}>
      <button className="btn" onClick={() => ctx.openSettings(design ? 'compare' : 'features')}>{design ? 'Check the design' : 'Change the filters'}</button>
    </Empty>
  );
}

/** `why`: what this page needs the tests for; `onRun` is called when the user starts them here */
export default function RunTests({ ctx, title, why, onRun }: { ctx: Ctx; title: string; why?: ReactNode; onRun?: () => void }) {
  const { busy, error, run, cancel } = ctx.daStatus;
  if (!canTest(ctx)) return (
    <section className="card"><h2>{title}</h2>
      <Blocked ctx={ctx} why={why} />
    </section>
  );
  return (
    <section className="card"><h2>{title}</h2>
      {why && <p className="lede">{why}</p>}
      {error && <p className="note" role="alert">The tests stopped: {error}</p>}
      {busy && <Ticks />}
      <button className="btn" onClick={() => { if (busy) cancel(); else { onRun?.(); run(); } }}>{busy ? 'Cancel calculation' : error ? 'Try again' : 'Run differential analysis'}</button>
    </section>
  );
}
