// One taxon in every study: in how many samples of each group it is found, one row per study, and the way on to its pooled effect.
import { useState } from 'react';
import type { Ctx } from '../../app/context';
import { share, type Occurrence } from '../../lib/core/occurrence';
import { UNKNOWN } from '../../lib/core/sets';
import { resultOf } from '../../lib/methods/crossStudy';
import type { MetaRow } from '../../lib/methods/meta';
import type { Note } from '../../lib/io/figureTable';
import { fmtP } from '../../ui';
import { PrevalenceFigure } from '../overlap/Prevalence';
import type { Row } from '../overlap/Dumbbell';
import { RESULT, type Across } from './CrossStudy';
import { useWords } from './words';

const NOTHING: Occurrence = { n: 0, of: 0, mean: NaN, median: NaN };

/** Goes to a part of this page, with the keyboard too. */
function show(id: string) {
  const to = document.getElementById(id);
  if (!to) return;
  to.tabIndex = -1;
  to.focus({ preventScroll: true });
  to.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

export function TaxonAcross({ ctx, across, row, taxon, notes, detection, setDetection, pick, minPrev }: {
  ctx: Ctx; across: Across; /** its pooled result, if it has one */ row?: MetaRow; taxon: string | null; notes: Note[]; detection: number; setDetection: (d: number) => void; pick: (t: string) => void; minPrev: number;
}) {
  const say = useWords(), [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const t = across.taxa.find((x) => x.taxon === taxon), { on, studies, eff, tests, groups } = across;
  if (!t) return null;
  const rows = on.flatMap((k): Row[] => {
    const a = t.a[k], b = t.b[k], r = tests && resultOf(t, k, eff, tests);
    const why = t.in[k];
    if (why === 'absent' || why === 'shared') return [{ id: String(k), label: studies[k], a: NOTHING, b: NOTHING, none: UNKNOWN[why] }];
    return a && b ? [{ id: String(k), label: studies[k], a, b, strong: r === 'up' || r === 'down', tip: r ? RESULT[r](groups[1]) : undefined }] : [];
  });
  const without = rows.filter((r) => r.none).map((r) => `${r.label}: ${r.none}`), known = rows.length - without.length;
  const more = (x: Occurrence, y: Occurrence) => share(x) > share(y);
  const higher = rows.filter((r) => more(r.b, r.a)).length, lower = rows.filter((r) => more(r.a, r.b)).length;
  const own = groups.every((g) => ctx.levels.includes(g)), colors: [string, string] = own ? [ctx.groupColor(groups[0]), ctx.groupColor(groups[1])] : ['var(--teal)', 'var(--coral)'];
  const here = ctx.proc.taxa.includes(t.taxon);
  return (
    <div className="card">
      <PrevalenceFigure ctx={ctx} name="cross_study_prevalence" title={say`${t.taxon} in every study`} rows={rows} names={groups} colors={colors} what={say('studies')} rowWord={say('Study')} column="study" top={0}
        picked={marked} onPick={(id) => setMarked((old) => { const s = new Set(old); if (!s.delete(id)) s.add(id); return s; })} detection={detection} setDetection={setDetection} empty={say('No study has this row in its table.')}
        notes={[['taxon', t.taxon], ...notes.filter(([k]) => k !== 'found in a sample' && k !== 'shown'), ...(without.length ? [[say('studies without a row'), without.join('; ')] as Note] : [])]}
        lead={<>{say('One row per study, each with its own samples. It is found in a larger share of samples in ')}{groups[1]} in {higher} of {known} {known === 1 ? say('study') : say('studies')}, and in {groups[0]} in {lower}.{tests && say(' A study in bold found a difference in its own test.')}{without.length > 0 && say(' A study without this row in its table is not a study with zero.')}</>} />
      {row ? <p>Pooled over {row.k}{say(' studies: log2 fold change ')}<b>{row.fit.est.toFixed(2)}</b> [{row.fit.ci[0].toFixed(2)}, {row.fit.ci[1].toFixed(2)}], FDR {fmtP(row.q)}{say('. Heterogeneity between the studies: I² ')}{row.fit.I2.toFixed(0)}%. {row.robust === null ? say('Leaving one study out needs three studies.') : row.robust ? say('P stays below 0.05, with the same direction, when any one study is left out.') : row.fit.p < 0.05 ? say('The result depends on single studies: when one of them is left out, P is not below 0.05 or the direction changes.') : say('P is not below 0.05 over all studies.')}</p>
        : <p className="small">This one has no pooled effect: it is found in at least {Math.round(100 * minPrev)}{say('% of the samples of too few studies. The limits are at the top of this page.')}</p>}
      <div className="row">
        {row && <><button type="button" className="btn small" onClick={() => { pick(t.taxon); show('meta-forest'); }}>Forest plot, heterogeneity and leave-one-out</button>
          <button type="button" className="btn small" onClick={() => { pick(t.taxon); show('meta-effects'); }}>{say('Effects per study')}</button></>}
        {here && <button type="button" className="btn small" onClick={() => { ctx.focus('taxa', t.taxon); ctx.goto('robustness'); }}>Robustness in the open data</button>}
        <button type="button" className="btn small" aria-pressed={ctx.selected.has(t.taxon)} onClick={() => ctx.toggle(t.taxon)}>{ctx.selected.has(t.taxon) ? 'Deselect' : 'Select on every page'}</button>
      </div>
    </div>
  );
}
