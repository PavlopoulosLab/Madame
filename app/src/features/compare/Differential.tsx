// Which taxa differ, and how sure is it? The answer comes first, then the plot and the table behind it, and everything
// about the methods in one folded section.
import { useEffect, useRef, useState } from 'react';
import type { Ctx } from '../../app/context';
import { oneOf, useKept } from '../../app/kept';
import { requiredVotes, type DARow } from '../../lib/methods/da';
import { SamplesNotice } from '../data/Completeness';
import Answer from './Answer';
import Cautions from './Cautions';
import DesignChecks, { downloadUncertainty } from './Diagnostics';
import { RobustSummary } from './Evidence';
import DiffViews from './DiffViews';
import { GroupOccurrence, MethodOverlap, type Shown } from './MethodOverlap';
import { MethodsHeatmap } from './MethodPlots';
import RBackend from './RBackend';
import ResultsTable from './ResultsTable';
import RunTests from './RunTests';
import { DesignValidation, Validation } from './Validation';
import Volcano from './Volcano';
import './compare.css';
import { bringIntoView } from '../../ui/bringIntoView';

export default function Differential({ ctx }: { ctx: Ctx }) {
  const { da } = ctx;
  // the button that started the tests is replaced by the results: hand its keyboard focus to the answer
  const asked = useRef(false), table = useRef<HTMLDivElement>(null);
  const [selectedOnly, setSelectedOnly] = useKept('view differential selected only', false);
  useEffect(() => {
    if (da && asked.current) document.getElementById('da-answer')?.focus({ preventScroll: true });
    if (da) asked.current = false;
  }, [da]);
  if (!da) return <>
    <Cautions ctx={ctx} />
    <RunTests ctx={ctx} title="Test every taxon" onRun={() => { asked.current = true; }} />
    {ctx.st.groupField && <section className="card"><DesignChecks ctx={ctx} /></section>}
  </>;
  return (
    <>
      <Answer ctx={ctx} da={da} />
      <SamplesNotice ctx={ctx} />
      <RobustSummary ctx={ctx} da={da} />
      <div className="card"><Volcano ctx={ctx} da={da} /></div>
      <div className="card" ref={table}><ResultsTable ctx={ctx} da={da} selectedOnly={selectedOnly} setSelectedOnly={setSelectedOnly} /></div>
      <HowSure ctx={ctx} da={da} onTable={(taxa) => { ctx.setSelected(new Set(taxa)); setSelectedOnly(true); bring(table.current); }} />
    </>
  );
}

/** Brings a section into view once it is drawn with what was asked for, and the keyboard with it. */
const bring = (el: HTMLElement | null) => requestAnimationFrame(() => {
  const head = el?.querySelector('h2');
  if (head) { head.tabIndex = -1; head.focus({ preventScroll: true }); }
  bringIntoView(el);
});

/** Folded; the contents are first drawn when it is opened, and then stay, so a job in R keeps being followed. */
function HowSure({ ctx, da, onTable }: { ctx: Ctx; da: DARow[]; onTable: (taxa: string[]) => void }) {
  const [opened, setOpened] = useState(false), samples = useRef<HTMLElement>(null);
  const [shown, setShown] = useKept<Shown>('view differential prevalence', 'hits', oneOf('hits', 'any', 'selected', 'all'));
  const { methods, st, design, proc } = ctx;
  const votes = requiredVotes(methods.length), several = methods.length > 1;
  const agreeing = (n: number) => da.filter((r) => r.call !== 'ns' && r.nSig >= n).length;
  const found = <>
    <h3>Taxa found (FDR below {st.alpha})</h3>
    <ul className="plain-list">
      {methods.map((m) => <li key={m.id} title={m.desc}><span>{m.name}</span><b>{da.filter((r) => r.methods[m.id].q < st.alpha).length}</b></li>)}
      {several && methods.slice(votes - 1).map((_, i) => <li key={i}><span>{votes + i === methods.length ? `${methods.length === 2 ? 'Both' : `All ${methods.length}`} methods agree` : `At least ${votes + i} of ${methods.length} methods agree`}</span><b>{agreeing(votes + i)}</b></li>)}
    </ul>
    {several && <p className="small muted">Shared confounding can affect every method.</p>}
    {!design && ctx.idxA.length + ctx.idxB.length < 12 && <p className="note">Small groups: with fewer than about 6 samples per group, rank tests can only give a few distinct p-values.</p>}
    {!st.design?.enabled && <button className="btn small" onClick={() => downloadUncertainty(ctx)}>Download CLR uncertainty</button>}
  </>;
  return (
    <section className="card">
      <details className="da-sure" onToggle={(e) => { if (e.currentTarget.open) setOpened(true); }}>
        <summary><h2>How sure is this? Methods and checks</h2><span className="small muted">Hits per method, where the methods agree, other plots, R packages and validation</span></summary>
        {opened && <>
          <section>
            <h2>Hits per method</h2>
            <p className="lede">{several ? `Each method alone at FDR ${st.alpha}. A taxon is listed when ${votes} of ${methods.length} find it in the same direction, more than find the opposite, and the median change points that way.` : `One model available at FDR ${st.alpha}. Consensus calls are disabled.`}{proc.isRelative && (several ? ' These data hold proportions, so two methods run and both must agree. In our tests this rule rarely reported a taxon when nothing differed, unless a batch was ignored. It shows changes relative to the rest of the community: if many taxa, or one dominant taxon, rise, others can appear to fall. Methods for counts and the R submission are switched off.' : ' These data hold proportions, so a design formula uses one model, and there is no agreement between methods to show. When a batch or another field is spread unevenly over the groups, one model that includes it is still better than two methods that ignore it.')}{design && !proc.isRelative && (design.d.terms.some((t) => t.type === 'block') ? ' The prevalence model is left out because it cannot account for subject blocks.' : ' The prevalence model votes, but its effect (a log odds ratio) is not part of the median change.')}</p>
            {several ? <div className="sub"><MethodOverlap ctx={ctx} da={da} aside={found} onTable={onTable} onCompare={ctx.contrast.numeric ? undefined : (taxa) => { ctx.setSelected(new Set(taxa)); setShown('selected'); bring(samples.current); }} /></div> : found}
          </section>
          {!ctx.contrast.numeric && <section ref={samples}><GroupOccurrence ctx={ctx} da={da} only={shown} setOnly={setShown} /></section>}
          <section><MethodsHeatmap ctx={ctx} da={da} /></section>
          <section><DiffViews ctx={ctx} da={da} /></section>
          {!proc.isRelative && <section><RBackend ctx={ctx} /></section>}
          <section>{design ? <DesignValidation /> : <Validation />}</section>
        </>}
      </details>
    </section>
  );
}
