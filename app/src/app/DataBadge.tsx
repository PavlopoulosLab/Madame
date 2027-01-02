// The open data in the header: a picture of the community with the name; on a phone the name alone, on a line of its own.
// Clicking it opens a short summary with the whole name, which may not fit in the header, and the way to the other open analyses.
import { useEffect, useId } from 'react';
import type { Ctx } from './context';
import { Chevron } from './StepPath';
import { usePopover } from './usePopover';
import { MEASURES, measureOf } from '../lib/core/types';
import { CommunityStrip, samplesOf } from '../ui';

export function DataBadge({ ctx, source, others = 0, showAnalyses }: { ctx: Ctx; source: string; /** analyses that are open beside this one */ others?: number; /** opens their list */ showAnalyses: () => void }) {
  const { dsAll, proc, groups, levels, st } = ctx, { open, setOpen, box, button } = usePopover(), id = useId();
  useEffect(() => setOpen(false), [dsAll, setOpen]);
  const go = (tab: 'data' | 'check') => { setOpen(false); ctx.goto(tab); };
  const n = proc.samples.length, all = dsAll.samples.length;
  return (
    <div className="data-menu" ref={box}>
      <button ref={button} className="data-badge" title={dsAll.name} aria-label={`Open data: ${dsAll.name}, ${samplesOf(n)}, ${source}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <CommunityStrip proc={proc} groups={groups} levels={levels} />
        <span><b>{dsAll.name}</b><small>{samplesOf(n)}, {source}</small></span><Chevron />
      </button>
      {open && <div className="session-panel data-panel" id={id} data-panel role="group" aria-label="Open data">
        <h2>{dsAll.name}</h2>
        <dl>
          <dt>Source</dt><dd>{source}</dd>
          <dt>Samples</dt><dd>{n === all ? `${n}, all analysed` : `${n} of ${all} analysed`}</dd>
          <dt>Features</dt><dd>{dsAll.features.length.toLocaleString('en')}</dd>
          <dt>Values</dt><dd>{MEASURES[measureOf(dsAll)].plural}</dd>
          <dt>Metadata</dt><dd>{dsAll.metaFields.length ? `${dsAll.metaFields.length} ${dsAll.metaFields.length === 1 ? 'field' : 'fields'}${st.groupField ? `, grouped by ${st.groupField}` : ''}` : 'none'}</dd>
        </dl>
        <div className="row">{others > 0 && <button className="btn small" onClick={() => { setOpen(false); showAnalyses(); }}>Switch analysis ({others + 1} open)</button>}<button className="btn small" onClick={() => go('data')}>Load other data</button><button className="btn small" onClick={() => go('check')}>Check these data</button></div>
      </div>}
    </div>
  );
}
