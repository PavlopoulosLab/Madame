// Which taxa differ, and how sure is it? The answer comes first, then how robust it is, one figure at a time, the table behind it,
// and everything about the methods in one folded section.
import { useEffect, useRef, useState } from 'react';
import type { Ctx } from '../../app/context';
import { oneOf, useKept } from '../../app/kept';
import { useReturn } from './place';
import { requiredVotes, type DARow } from '../../lib/methods/da';
import { navigateTabs } from '../../ui';
import { bringIntoView } from '../../ui/bringIntoView';
import { SamplesNotice } from '../data/Completeness';
import Answer from './Answer';
import DesignChecks, { downloadUncertainty } from './Diagnostics';
import { RobustSummary } from './Evidence';
import DiffViews, { type Only, type View } from './DiffViews';
import { GroupOccurrence, MethodOverlap, type Shown } from './MethodOverlap';
import { MethodsHeatmap } from './MethodPlots';
import RBackend from './RBackend';
import ResultsTable from './ResultsTable';
import RunTests from './RunTests';
import { TaxonBar } from './TaxonBar';
import { DesignValidation, Validation } from './Validation';
import Volcano from './Volcano';
import './compare.css';

export default function Differential({ ctx }: { ctx: Ctx }) {
  const { da } = ctx;
  // the button that started the tests is replaced by the results: hand its keyboard focus to the answer
  const asked = useRef(false);
  useEffect(() => {
    if (da && asked.current) document.getElementById('da-answer')?.focus({ preventScroll: true });
    if (da) asked.current = false;
  }, [da]);
  return <>
    {ctx.st.groupField && <DesignChecks ctx={ctx} />}
    {da ? <Results ctx={ctx} da={da} /> : <RunTests ctx={ctx} title="Test every taxon" onRun={() => { asked.current = true; }} />}
  </>;
}

/** 'plots': the one of bars, bubble, bump and forest that was chosen last, which has a name of its own in older sessions */
type Kind = 'volcano' | 'plots' | 'overlap' | 'heatmap' | 'prevalence';
type Figure = Exclude<Kind, 'plots'> | View;
const PLOTS: readonly Figure[] = ['bars', 'bubble', 'bump', 'forest'];

function Results({ ctx, da }: { ctx: Ctx; da: DARow[] }) {
  const figures = useRef<HTMLElement>(null), table = useRef<HTMLDivElement>(null);
  const [selectedOnly, setSelectedOnly] = useKept('view differential selected only', false);
  const [kind, setKind] = useKept<Kind>('view differential figure', 'volcano', oneOf('volcano', 'plots', 'overlap', 'heatmap', 'prevalence')), [plot, setPlot] = useKept<View>('differential view', 'bars', oneOf(...PLOTS));
  const [only, setOnly] = useKept<Only>('differential only', 'hits', oneOf('hits', 'all', 'selected')), [shown, setShown] = useKept<Shown>('view differential prevalence', 'hits', oneOf('hits', 'any', 'selected', 'all'));
  useReturn();
  const tabs: [Figure, string][] = [['volcano', 'Volcano'], ['bars', 'Bars'], ['bubble', 'Bubble'], ['forest', 'Forest'], ['bump', 'Bump'], ['overlap', 'Overlap'], ['heatmap', 'Heatmap'], ['prevalence', 'Prevalence']];
  const offered = tabs.filter(([f]) => (f === 'overlap' ? ctx.methods.length > 1 : f !== 'prevalence' || !ctx.contrast.numeric));
  const wanted: Figure = kind === 'plots' ? plot : kind, figure = offered.some(([f]) => f === wanted) ? wanted : 'volcano';
  const choose = (f: Figure) => { if (PLOTS.includes(f)) { setPlot(f as View); setKind('plots'); } else setKind(f as Kind); };
  const open = (f: Figure) => { choose(f); bring(figures.current); };
  return (
    <>
      <Answer ctx={ctx} da={da} />
      <SamplesNotice ctx={ctx} />
      <RobustSummary ctx={ctx} da={da} />
      <section className="card da-figures" ref={figures}>
        <h2>Figures</h2>
        <div className="subtab-list" role="tablist" aria-label="Figures of the results" onKeyDown={navigateTabs}>
          {offered.map(([f, name]) => <button key={f} type="button" role="tab" id={`da-tab-${f}`} aria-controls="da-figure" aria-selected={figure === f} tabIndex={figure === f ? 0 : -1} onClick={() => choose(f)}>{name}</button>)}
        </div>
        <div id="da-figure" role="tabpanel" aria-labelledby={`da-tab-${figure}`}>
          {figure === 'volcano' ? <Volcano ctx={ctx} da={da} />
            : figure === 'overlap' ? <MethodOverlap ctx={ctx} da={da} aside={<PerMethod ctx={ctx} da={da} />} onTable={(taxa) => { ctx.setSelected(new Set(taxa)); setSelectedOnly(true); bring(table.current); }}
              onCompare={ctx.contrast.numeric ? undefined : (taxa) => { ctx.setSelected(new Set(taxa)); setShown('selected'); open('prevalence'); }} />
            : figure === 'heatmap' ? <MethodsHeatmap ctx={ctx} da={da} />
            : figure === 'prevalence' ? <GroupOccurrence ctx={ctx} da={da} only={shown} setOnly={setShown} />
            : <DiffViews ctx={ctx} da={da} view={figure} only={only} setOnly={setOnly} />}
        </div>
      </section>
      <div className="card" ref={table}><ResultsTable ctx={ctx} da={da} selectedOnly={selectedOnly} setSelectedOnly={setSelectedOnly} /></div>
      <Details ctx={ctx} da={da} />
      <TaxonBar ctx={ctx} da={da} show={(f) => { if (f === 'prevalence') setShown('selected'); if (f === 'forest') setOnly('selected'); open(f); }} />
    </>
  );
}

/** Brings a section into view once it is drawn with what was asked for, and the keyboard with it. */
const bring = (el: HTMLElement | null) => requestAnimationFrame(() => {
  const head = el?.querySelector('h2');
  if (head) { head.tabIndex = -1; head.focus({ preventScroll: true }); }
  bringIntoView(el);
});

/** How many taxa each method finds, and how many more of them agree on. */
function PerMethod({ ctx: { methods, st }, da }: { ctx: Ctx; da: DARow[] }) {
  const votes = requiredVotes(methods.length), agreeing = (n: number) => da.filter((r) => r.call !== 'ns' && r.nSig >= n).length;
  return <>
    <h3>Taxa found (FDR below {st.alpha})</h3>
    <ul className="plain-list">
      {methods.map((m) => <li key={m.id} title={m.desc}><span>{m.name}</span><b>{da.filter((r) => r.methods[m.id].q < st.alpha).length}</b></li>)}
      {methods.length > 1 && methods.slice(votes - 1).map((_, i) => <li key={i}><span>{votes + i === methods.length ? `${methods.length === 2 ? 'Both' : `All ${methods.length}`} methods agree` : `At least ${votes + i} of ${methods.length} methods agree`}</span><b>{agreeing(votes + i)}</b></li>)}
    </ul>
  </>;
}

/** Folded; the contents are first drawn when it is opened, and then stay, so a job in R keeps being followed. */
function Details({ ctx, da }: { ctx: Ctx; da: DARow[] }) {
  const [opened, setOpened] = useState(false), { methods, st, design, proc } = ctx;
  const votes = requiredVotes(methods.length), several = methods.length > 1;
  return (
    <section className="card">
      <details className="da-sure" onToggle={(e) => { if (e.currentTarget.open) setOpened(true); }}>
        <summary><h2>Detailed methods</h2><span className="small muted">Hits per method, R packages and validation</span></summary>
        {opened && <>
          <section>
            <h2>Hits per method</h2>
            <p className="lede">{several ? `Each method alone at FDR ${st.alpha}. A taxon is listed when ${votes} of ${methods.length} find it in the same direction, more than find the opposite, and the median change points that way.` : `One model available at FDR ${st.alpha}. Consensus calls are disabled.`}{proc.isRelative && (several ? ' These data hold proportions, so two methods run and both must agree. In our tests this rule rarely reported a taxon when nothing differed, unless a batch was ignored. It shows changes relative to the rest of the community: if many taxa, or one dominant taxon, rise, others can appear to fall. Methods for counts and the R submission are switched off.' : ' These data hold proportions, so a design formula uses one model, and there is no agreement between methods to show. When a batch or another field is spread unevenly over the groups, one model that includes it is still better than two methods that ignore it.')}{design && !proc.isRelative && (design.d.terms.some((t) => t.type === 'block') ? ' The prevalence model is left out because it cannot account for subject blocks.' : ' The prevalence model votes, but its effect (a log odds ratio) is not part of the median change.')}</p>
            <PerMethod ctx={ctx} da={da} />
            {several && <p className="small muted">Shared confounding can affect every method.</p>}
            {!design && ctx.idxA.length + ctx.idxB.length < 12 && <p className="note">Small groups: with fewer than about 6 samples per group, rank tests can only give a few distinct p-values.</p>}
            {!st.design?.enabled && <button className="btn small" onClick={() => downloadUncertainty(ctx)}>Download CLR uncertainty</button>}
          </section>
          {!proc.isRelative && <section><RBackend ctx={ctx} /></section>}
          <section>{design ? <DesignValidation /> : <Validation />}</section>
        </>}
      </details>
    </section>
  );
}
