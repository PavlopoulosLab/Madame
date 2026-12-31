// The settings of the open page as one sentence: which samples, what is compared, which taxa, which cut-off. The marked
// words are buttons; each opens its part of the settings drawer. Only the settings a page uses are mentioned.
import { useId, useState, type ReactNode } from 'react';
import { categoricalFields, rankLabel } from '../lib/core/process';
import type { Dataset, Settings } from '../lib/core/types';
import type { Ctx, SettingsSection, TabId } from './context';
import { samplesOf, useNarrow } from '../ui';
import { Chevron } from './StepPath';
import { isPlain, workspaceOf } from './navigation';
import { moduleHasData } from './needs';

const NO_GROUPS: TabId[] = ['mapping', 'marker', 'lists', 'qc', 'batch', 'sources'];
/** these show every group of the chosen field, not two of them */
const ALL_GROUPS: TabId[] = ['composition', 'core', 'types', 'samples', 'groups'];
const NO_FEATURES: TabId[] = ['mapping', 'lists', 'metadata'];
const USES_FDR: TabId[] = ['robustness', 'taxon', 'differential', 'heattree', 'enrichment', 'network', 'integration', 'functions', 'virome', 'mags', 'longitudinal', 'meta', 'code'];
/** only these draw the most abundant taxa up to this number */
const USES_TOPN: TabId[] = ['composition', 'longitudinal'];

/** the scale changes these figures; tests use proportions and CLR values whatever it is */
const USES_SCALE: TabId[] = ['composition', 'code', 'absolute'];

export const SCALE_LABEL: Record<Settings['normalisation'], string> = { relative: 'relative abundance', clr: 'CLR values', rarefy: 'rarefied counts', none: 'raw counts', absolute: 'absolute abundance' };

export const scaleLabel = (st: Settings, ds: Dataset) => (st.normalisation === 'none' && ds.isRelative ? 'values as measured' : SCALE_LABEL[st.normalisation]);

export interface DesignSummary { formula: string; n: number; dropped: number; label: string; error?: string }

export function SettingsLine({ tab, ctx, design, open }: { tab: TabId; ctx: Ctx; design: DesignSummary | null; open: SettingsSection | null }) {
  // on a phone the sentence is one line that opens on a tap; it stays open until it is closed again
  const narrow = useNarrow(), [shown, setShown] = useState(false), id = useId();
  // nothing to set where the data are chosen, or on a page that still waits for its own file
  if (isPlain(tab) || workspaceOf(tab)?.id === 'load' || !moduleHasData(tab, ctx.dsAll)) return null;
  const { ds, dsAll, st, proc, selected } = ctx;
  /** a marked word; what follows it (a comma) stays on its line */
  const tape = (section: SettingsSection, what: string, text: string, after: string, unset = false) => (
    <span className="tape-word"><button type="button" className={'tape' + (unset ? ' unset' : '')} title={`Change ${what}`} aria-label={`${text}. Change ${what}`} aria-expanded={open === section} onClick={() => ctx.openSettings(section)}>{text}</button>{after}</span>
  );
  const n = proc.samples.length, all = dsAll.samples.length;
  const compared = !!st.groupField && !!st.groupA && !!st.groupB && st.groupA !== st.groupB;
  const level = rankLabel(ds, proc);
  // each part gets the mark that follows it: a comma, or the full stop at the end
  const parts: ((after: string) => ReactNode)[] = [(after) => tape('data', 'the samples', n === all ? (n === 1 ? '1 sample' : `All ${n} samples`) : `${n} of ${all} samples`, after)];
  if (dsAll.batchCorrection) parts.push((after) => <>corrected for {dsAll.batchCorrection!.field}{after}</>);
  if (ALL_GROUPS.includes(tab)) parts.push((after) => st.groupField ? <>grouped by {tape('compare', 'the groups', st.groupField, after)}</> : tape('compare', 'the groups', categoricalFields(ds).length ? 'choose a field to group by' : 'no groups', after, true));
  else if (!NO_GROUPS.includes(tab)) {
    if (design?.error) parts.push((after) => <>design formula: {tape('compare', 'the design formula', design.error!, after, true)}</>);
    else if (design) parts.push((after) => <>modelled as {tape('compare', 'the design formula', design.formula, '')} ({samplesOf(design.n)}){after}</>);
    else if (compared) parts.push((after) => <>comparing {tape('compare', 'the groups', `${st.groupB} with ${st.groupA}`, '')} ({ctx.idxB.length} and {ctx.idxA.length} samples){after}</>);
    else parts.push((after) => tape('compare', 'the groups', categoricalFields(ds).length ? 'choose two groups to compare' : 'no groups to compare', after, true));
  }
  if (!NO_FEATURES.includes(tab)) {
    parts.push((after) => proc.unranked ? tape('features', 'the filters', `${proc.taxa.length} features as supplied`, after) : <>at {tape('features', 'the taxonomic level and filters', `${ds.rankNames ? level : level.toLowerCase()} level`, after)}</>);
    parts.push((after) => <>present in {tape('features', 'the prevalence filter', `at least ${Number((st.minPrevalence * 100).toFixed(4))}% of samples`, after)}</>);
    if (st.normalisation !== 'relative' && (USES_SCALE.includes(tab) || (tab === 'diversity' && st.normalisation === 'rarefy'))) parts.push((after) => <>plotted as {tape('features', 'the scale', scaleLabel(st, ds), after)}</>);
  }
  if (USES_FDR.includes(tab)) parts.push((after) => <span className="tape-word">FDR below {tape('results', 'the significance threshold', String(st.alpha), after)}</span>);
  if (USES_TOPN.includes(tab)) parts.push((after) => <>showing the {tape('results', 'the number of taxa shown', `top ${st.topN} taxa`, after)}</>);
  const missing = !!design?.error || (!NO_GROUPS.includes(tab) && !(ALL_GROUPS.includes(tab) ? st.groupField : design || compared)); // a choice to make is never folded away
  const fold = narrow && !missing;
  const short = [samplesOf(n), NO_GROUPS.includes(tab) ? '' : ALL_GROUPS.includes(tab) ? `by ${st.groupField}` : design ? design.formula : `${st.groupB} with ${st.groupA}`, NO_FEATURES.includes(tab) ? '' : level.toLowerCase()].filter(Boolean).join(', ');
  return (
    <section aria-label="Settings of this page">
      {fold && <button type="button" className="settings-fold" aria-expanded={shown} aria-controls={id} onClick={() => setShown(!shown)}><span><b>Settings</b> {short}</span><Chevron /></button>}
      <p className="settings-line" id={id} hidden={fold && !shown}>
        {parts.map((part, i) => <span key={i}>{part(i < parts.length - 1 ? ',' : '.')} </span>)}
        {selected.size > 0 && <>{tape('selected', 'the selected taxa', `${selected.size} ${selected.size === 1 ? 'taxon' : 'taxa'} selected`, '.')} </>}
        <button type="button" className="link-btn" onClick={() => ctx.openSettings('data')}>All settings</button>
      </p>
    </section>
  );
}
