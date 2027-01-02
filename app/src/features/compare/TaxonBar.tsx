// The selected taxon at the foot of the results: everything else MADAME can show about it, one click away.
import { useEffect, useRef, useState } from 'react';
import type { Ctx, TabId } from '../../app/context';
import { useKept } from '../../app/kept';
import { useStudyIdentity } from '../../app/studyIdentity';
import { leaveFor } from './place';
import { hitDirection, type DARow } from '../../lib/methods/da';
import { checkTaxon } from './Evidence';
import { useSeen } from './ml/seen';

export function TaxonBar({ ctx, da, show }: { ctx: Ctx; da: DARow[]; /** a figure of this page, with the selected taxa */ show: (figure: 'prevalence' | 'heatmap' | 'forest') => void }) {
  const { selected, methods, st } = ctx, rows = new Map(da.map((r) => [r.taxon, r])), names = [...selected].filter((t) => rows.has(t));
  const last = names[names.length - 1] ?? '', before = useRef(last), [at, setAt] = useState(ctx.focused.taxa);
  useEffect(() => { if (before.current !== last) { before.current = last; setAt(last); } }, [last]);
  const seen = useSeen(ctx), split = useStudyIdentity(ctx.ds, st).now, [, openModels] = useKept('view evidence models', false);
  const name = names.includes(at) ? at : last, row = rows.get(name);
  if (!row) return null;
  const found = hitDirection(row, methods, st.alpha) !== 'ns', two = !ctx.contrast.numeric;
  const go = (to: TabId) => () => { leaveFor(ctx, to); ctx.focus('taxa', name); ctx.goto(to); };
  return (
    <section className="taxon-bar" aria-label="Selected taxon">
      <span className="taxon-bar-name">{names.length > 1
        ? <select className="input" aria-label="Selected taxon" value={name} onChange={(e) => { setAt(e.target.value); ctx.focus('taxa', e.target.value, true); }}>{names.map((t) => <option key={t}>{t}</option>)}</select>
        : <b>{name}</b>}</span>
      <div>
        {found && <button type="button" className="btn small" onClick={() => checkTaxon(ctx, name)}>Inspect robustness</button>}
        <button type="button" className="link-btn" onClick={go('taxon')}>Abundance</button>
        {two && <button type="button" className="link-btn" onClick={() => show('prevalence')}>Prevalence</button>}
        {methods.length > 1 && <button type="button" className="link-btn" onClick={() => show('heatmap')}>Agreement of methods</button>}
        <button type="button" className="link-btn" onClick={() => show('forest')}>Forest plot</button>
        {two && ctx.studies.length > 1 ? <button type="button" className="link-btn" onClick={go('meta')}>Results per study</button>
          : two && found && split && <button type="button" className="link-btn" onClick={() => checkTaxon(ctx, name)}>Results per study</button>}
        {found && two && (seen.comparison || seen.cross) && <button type="button" className="link-btn" onClick={() => { openModels(true); checkTaxon(ctx, name); }}>Predictive evidence</button>}
        <button type="button" className="link-btn" onClick={() => ctx.setSelected(new Set())}>Clear</button>
      </div>
    </section>
  );
}
