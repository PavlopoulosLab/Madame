// "In which of these sets is each taxon?" An UpSet chart with its choices, and beside it the entities of the bars that were
// clicked: select them in every view, save them as a list, download them, or carry on with them (children).
import { useMemo, useState, type ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { oneOf, useKept } from '../../app/kept';
import { arrange, exactIntersections, inclusiveIntersections, inOrder, intersectionTable, membershipTable, nameOf, UNKNOWN, type Counting, type EntitySet, type SortBy } from '../../lib/core/sets';
import { download } from '../../lib/io/export';
import { figureTable, type Note } from '../../lib/io/figureTable';
import { announce } from '../../lib/announce';
import { About, CopyButton, Empty, Field, Figure, Hint, NumberField, Seg, trunc } from '../../ui';
import { addList } from './addList';
import { UpSetPlot } from './UpSetPlot';
import './overlap.css';

const CHIPS = 60;
interface View { counting: Counting; sort: SortBy; minSize: number; minDegree: number; maxDegree: number; limit: number; order: 'given' | 'size' | 'own'; own: string[] }
const START: View = { counting: 'exact', sort: 'size', minSize: 1, minDegree: 1, maxDegree: 99, limit: 30, order: 'given', own: [] };
const isView = (v: View) => oneOf('exact', 'inclusive')(v.counting) && oneOf('size', 'degree', 'sets')(v.sort) && oneOf('given', 'size', 'own')(v.order) && [v.minSize, v.minDegree, v.maxDegree, v.limit].every((n) => Number.isInteger(n) && n > 0);

export interface OverlapProps {
  ctx: Ctx;
  /** names the saved files, the colours and the kept choices */ name: string;
  title: string; subtitle: ReactNode; sets: EntitySet[];
  /** "taxon" or "taxa" for n of them */ noun: (n: number) => string;
  /** what the files say about how the sets were made */ notes: Note[];
  tools?: ReactNode;
  /** shown where there is nothing to draw */ empty: string;
  /** clicking a bar selects its taxa in every view (default); false where the entities may not be in the data */ selects?: boolean;
  /** the entities are samples, which cannot be selected or saved as a list */ plain?: boolean;
  /** on the page with the lists itself, which needs no link to it */ onLists?: boolean;
  /** stands at the end of the panel beside the chart */ aside?: ReactNode;
  /** what can be done next with the entities of the chosen bars */ children?: (entities: string[], label: string) => ReactNode;
}

export function Overlap({ ctx, name, title, subtitle, sets: given, noun, notes, tools, empty, plain = false, selects = !plain, onLists = false, aside, children }: OverlapProps) {
  const [view, setView] = useKept<View>(`view overlap ${name}`, START, isView), set = (p: Partial<View>) => setView((v) => ({ ...v, ...p }));
  // a combination is remembered by the sets it is made of, so that another order of the sets does not change it
  const [chosen, setChosen] = useKept<string[]>(`view overlap picked ${name}`, []);
  const [several, setSeveral] = useState(false), [saved, setSaved] = useState('');
  const sets = useMemo(() => inOrder(given, view.order === 'size' ? 'size' : view.order === 'own' ? view.own : []), [given, view.order, view.own]);
  const exact = useMemo(() => exactIntersections(sets), [sets]);
  const inclusive = useMemo(() => (view.counting === 'inclusive' ? inclusiveIntersections(sets, exact) : null), [sets, exact, view.counting]);
  const list = inclusive?.list ?? exact;
  const maxDegree = Math.min(view.maxDegree, sets.length), minDegree = Math.min(view.minDegree, maxDegree);
  const { shown, filtered, beyond } = useMemo(() => arrange(list, { ...view, minDegree, maxDegree }), [list, view, minDegree, maxDegree]);

  const idsOf = (key: string) => sets.filter((_, k) => key[k] === '1').map((s) => s.id).sort().join('|');
  const byIds = new Map(list.map((x) => [idsOf(x.key), x])), picks = chosen.flatMap((id) => byIds.get(id) ?? []);
  const entitiesOf = (ids: string[]) => [...new Set(ids.flatMap((id) => byIds.get(id)?.entities ?? []))];
  const entities = entitiesOf(chosen), label = picks.map((x) => nameOf(sets, x, view.counting)).join('; or ');
  const count = (n: number) => `${n.toLocaleString('en')} ${noun(n)}`;
  const pick = (key: string, add: boolean) => {
    const id = idsOf(key), now = picks.length ? chosen.filter((c) => byIds.has(c)) : [], has = now.includes(id);
    const next = add || several ? (has ? now.filter((c) => c !== id) : [...now, id]) : has && now.length === 1 ? [] : [id];
    setChosen(next); setSaved('');
    const found = entitiesOf(next);
    if (selects) ctx.setSelected(new Set(found));
    announce(found.length ? `${count(found.length)} ${selects ? 'selected' : 'shown'}` : 'Nothing chosen');
  };
  const clear = () => { setChosen([]); if (selects) ctx.setSelected(new Set()); };
  const moveSet = (i: number, by: number) => { const ids = sets.map((s) => s.id), [x] = ids.splice(i, 1); ids.splice(i + by, 0, x); set({ order: 'own', own: ids }); };

  const filed: Note[] = [['figure', title], ...notes, ['sets', sets.map((s) => `${s.name} (${s.members.size})`).join('; ')], ['n_exact', 'in exactly these sets and in no other'], ['n_inclusive', 'in all of these sets, whatever the others say']];
  const combinations = () => { const t = intersectionTable(sets); download(`${name}_combinations.tsv`, figureTable([...filed, ['drawn', `${view.counting}, sorted by ${view.sort}, size >= ${view.minSize}, ${minDegree} to ${maxDegree} sets`]], t.head, t.rows)); };
  const members = () => { const t = membershipTable(sets); download(`${name}_members.tsv`, figureTable([...filed, ['yes', 'member'], ['no', 'judged, not a member'], ['other text', 'why membership is not known']], t.head, t.rows)); };
  const reasons = sets.flatMap((s, k) => { const n = new Map<string, number>(); if (picks.every((x) => x.key[k] !== '1')) entities.forEach((e) => { const u = s.unknown?.get(e); if (u) n.set(UNKNOWN[u], (n.get(UNKNOWN[u]) ?? 0) + 1); }); return [...n].map(([why, c]) => `${s.name}: ${c} ${why}`); });
  const anyUnknown = sets.some((s) => s.unknown?.size);

  if (!exact.length) return <div className="beside overlap"><Figure title={title} name={name} subtitle={subtitle} tools={tools}><Empty text={empty} /></Figure>{aside && <div>{aside}</div>}</div>;
  return (
    <div className="beside overlap">
      <div>
        <Figure title={title} name={name} onCsv={combinations} tools={<>{tools}<Seg value={view.counting} options={[{ value: 'exact', label: 'Exact' }, { value: 'inclusive', label: 'Inclusive' }]} onChange={(counting) => set({ counting })} /></>}
          subtitle={<>{subtitle} Each bar counts the {noun(2)} in {view.counting === 'exact' ? <><b>exactly</b> the sets marked below it, and in no other</> : <><b>at least</b> the sets marked below it, so one {noun(1)} can be in several bars</>}. Click a bar to see them.{' '}
            <Hint label="How to read this chart">Every row is a set and every column is a combination of sets: joined dark dots are the sets a {noun(1)} belongs to. The bar above is how many {noun(2)} have that combination, the bars at the left are the sizes of the whole sets. With many sets this is easier to read than circles that overlap. The dark line inside a bar is the part you have selected. Green bars are in every set.{anyUnknown && ' A dashed ring means that some of them could not be judged in that set; this is not the same as not belonging to it.'}</Hint>
            {beyond > 0 && ` The ${shown.length} ${view.sort === 'size' ? 'largest' : 'first'} of ${shown.length + beyond} combinations are drawn; the table has ${inclusive?.cut ? 'more' : 'all'}.`}{filtered > 0 && ` ${filtered} ${filtered === 1 ? 'combination is' : 'combinations are'} hidden by your limits.`}{inclusive?.cut && ' There are too many combinations to list all of them.'}</>}>
          {shown.length ? <UpSetPlot sets={sets} shown={shown} counting={view.counting} picked={new Set(picks.map((x) => x.key))} marked={ctx.selected} onPick={pick} unit={count} label={`UpSet plot: ${title}`} /> : <Empty text="No combination is within your limits." />}
        </Figure>
        <About title="Sort, filter and order the sets" inline>
          <div className="fields snug">
            <Field label="Sort the bars by"><select value={view.sort} onChange={(e) => set({ sort: e.target.value as SortBy })}><option value="size">Number of {noun(2)}</option><option value="degree">Number of sets</option><option value="sets">Order of the sets</option></select></Field>
            <Field label={`At least this many ${noun(2)}`} size="narrow"><NumberField label={`At least this many ${noun(2)}`} value={view.minSize} min={1} step={1} onCommit={(v) => set({ minSize: Math.round(v) })} /></Field>
            <Field label="From this many sets" size="narrow"><select value={minDegree} onChange={(e) => set({ minDegree: +e.target.value, maxDegree: Math.max(view.maxDegree, +e.target.value) })}>{sets.map((_, k) => <option key={k} value={k + 1}>{k + 1}</option>)}</select></Field>
            <Field label="To this many sets" size="narrow"><select value={maxDegree} onChange={(e) => set({ maxDegree: +e.target.value === sets.length ? 99 : +e.target.value, minDegree: Math.min(view.minDegree, +e.target.value) })}>{sets.map((_, k) => <option key={k} value={k + 1}>{k + 1}</option>)}</select></Field>
            <Field label="Bars to draw" size="narrow"><select value={view.limit} onChange={(e) => set({ limit: +e.target.value })}>{[10, 20, 30, 60, 100].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
            <Field label="Order of the sets"><select value={view.order} onChange={(e) => set(e.target.value === 'own' ? { order: 'own', own: sets.map((s) => s.id) } : { order: e.target.value as View['order'] })}><option value="given">As listed</option><option value="size">Largest first</option><option value="own">My own order</option></select></Field>
          </div>
          {view.order === 'own' && <ol className="set-order">{sets.map((s, i) => <li key={s.id}><span>{s.name}</span>
            <button type="button" className="btn small" aria-label={`Move ${s.name} up`} disabled={!i} onClick={() => moveSet(i, -1)}>↑</button>
            <button type="button" className="btn small" aria-label={`Move ${s.name} down`} disabled={i === sets.length - 1} onClick={() => moveSet(i, 1)}>↓</button></li>)}</ol>}
          <button type="button" className="link-btn" onClick={() => setView((v) => ({ ...START, counting: v.counting }))}>Back to the standard view</button>
        </About>
      </div>
      <div className="overlap-picked">
        <h3>{entities.length ? count(entities.length) : `No bar chosen`}</h3>
        {!entities.length ? <p className="small">Click a bar to see its {noun(2)} here{selects && ' and to select them in every view'}. Hold Shift to add another bar.</p> : <>
          <p className="small">In {trunc(label, 260)}.</p>
          {reasons.length > 0 && <p className="small muted">Not known, so not counted as absent: {reasons.join('; ')}.</p>}
          <div className="taglist">{entities.slice(0, CHIPS).map((t) => plain ? <span key={t} className="pill">{t}</span> : <button key={t} type="button" className={'chip' + (ctx.selected.has(t) ? ' on' : '')} aria-pressed={ctx.selected.has(t)} onClick={() => ctx.toggle(t)}>{t}</button>)}{entities.length > CHIPS && <span className="muted small">and {entities.length - CHIPS} more; the files have all</span>}</div>
          <div className="row">
            {!plain && entities.some((e) => !ctx.selected.has(e)) && <button type="button" className="btn small" onClick={() => ctx.setSelected(new Set(entities))}>Select all</button>}
            {!plain && <button type="button" className="btn small" onClick={() => setSaved(addList(ctx, { name: trunc(label, 60), taxa: entities, source: title.toLowerCase() }))}>Save as a list</button>}
            <CopyButton className="btn small" text={entities.join('\n')} />
            <button type="button" className="btn small" onClick={() => download(`${name}_selected.tsv`, figureTable([...filed, ['chosen', label], ['counting', view.counting]], ['entity'], entities.map((e) => [e])))}>TSV</button>
            <button type="button" className="btn small" onClick={clear}>Clear</button>
          </div>
          {saved && <p className="small" role="status">{saved}.{!onLists && <> <button type="button" className="link-btn" onClick={() => ctx.goto('lists')}>Compare lists</button></>}</p>}
          {children?.(entities, label)}
        </>}
        <label className="check-row small"><input type="checkbox" checked={several} onChange={(e) => setSeveral(e.target.checked)} /><span>Choose several bars</span></label>
        <p className="small"><button type="button" className="link-btn" onClick={members}>Download the whole table</button>: every {noun(1)} of the chart, set by set.</p>
        {aside}
      </div>
    </div>
  );
}
