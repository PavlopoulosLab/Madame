// Which methods find the same taxa, in the same direction or not (UpSet), and in how many samples of both groups those taxa are.
import { useMemo, type ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { oneOf, useKept, within } from '../../app/kept';
import { comparedSamples, occurrence } from '../../lib/core/occurrence';
import { hitDirection, hitName, voteText, type DARow } from '../../lib/methods/da';
import { GROUP_COLORS, Seg, trunc } from '../../ui';
import type { Row } from '../overlap/Dumbbell';
import { agreement, methodSets, type MethodView } from '../overlap/methodSets';
import { tableNotes } from '../overlap/notes';
import { Overlap } from '../overlap/Overlap';
import { PrevalenceFigure } from '../overlap/Prevalence';
import { checkTaxon } from './Evidence';
import { hitSide, hitWord, rowsNoun, sides } from './wording';

export function MethodOverlap({ ctx, da, aside, onCompare, onTable }: {
  ctx: Ctx; da: DARow[]; aside: ReactNode;
  /** shows these taxa in the prevalence chart; missing where no two groups are compared */ onCompare?: (taxa: string[]) => void;
  /** shows only these taxa in the results table */ onTable: (taxa: string[]) => void;
}) {
  const { methods, st } = ctx, [view, setView] = useKept<MethodView>('view differential methods', 'all', oneOf('all', 'up', 'down', 'conflict'));
  const side = sides(ctx), words = ctx.contrast.numeric ? { up: 'increases', down: 'decreases' } : { up: 'higher', down: 'lower' };
  const noun = (n: number) => rowsNoun(ctx.ds, ctx.proc, n), cut = `FDR below ${st.alpha}`;
  const totals = useMemo(() => agreement(da, methods, st.alpha), [da, methods, st.alpha]);
  const sets = useMemo(() => methodSets(da, methods, st.alpha, view, words), [da, methods, st.alpha, view, words.up]);
  const hits = useMemo(() => new Set(da.filter((r) => hitDirection(r, methods, st.alpha) !== 'ns').map((r) => r.taxon)), [da, methods, st.alpha]);
  /** "lower in CRC", as on the button, where other pages say "higher in control" */
  const goes = (way: 'up' | 'down') => (ctx.contrast.numeric ? hitSide(way, ctx) : `${words[way]} in ${ctx.contrast.b}`);
  const that = (way: 'up' | 'down') => (ctx.contrast.numeric ? `and that ${goes(way)}` : goes(way));
  const meaning: Record<MethodView, ReactNode> = {
    all: <>Every {noun(1)} that a method finds on its own ({cut}), whatever the direction.</>,
    up: <>Every {noun(1)} that a method finds {that('up')} ({cut}).</>, down: <>Every {noun(1)} that a method finds {that('down')} ({cut}).</>,
    conflict: <>At least one method finds a significant change in each direction: ↑ {goes('up')}, ↓ {goes('down')}. Each method has a row per direction.</>,
  };
  const stat = (n: number, text: string) => <div className="stat"><b>{n.toLocaleString('en')}</b><span>{text}</span></div>;
  const go = (taxa: string[], then: () => void) => () => { ctx.setSelected(new Set(taxa)); then(); };
  return (
    <>
      <div className="stats">
        {stat(totals.significant, 'found by at least one method')}
        {stat(totals.consensus, 'meet the agreement rule')}
        {stat(totals.single, 'found by only one method')}
        {stat(totals.conflicting, 'found in opposite directions')}
      </div>
      <Overlap ctx={ctx} name="upset" title="Agreement between methods" sets={sets} noun={noun} aside={aside}
        subtitle={<>{meaning[view]}{view === 'all' && totals.conflicting > 0 && ` For ${totals.conflicting} of them the methods point in opposite directions.`}{totals.untested > 0 && ` For ${totals.untested} ${noun(totals.untested)} at least one method has no estimate; that is not counted as “not found”.`}</>}
        tools={<Seg value={view} onChange={setView} options={[{ value: 'all', label: 'All significant' }, { value: 'up', label: trunc(side.up, 24) }, { value: 'down', label: trunc(side.down, 24) }, { value: 'conflict', label: 'Conflicting' }]} />}
        empty={view === 'conflict' ? `No ${noun(1)} is found in opposite directions: where several methods find one, they agree on its direction.` : view === 'all' ? `No method finds a significant ${noun(1)} at ${cut}.` : `No method finds a ${noun(1)} ${that(view)} at ${cut}.`}
        notes={[...tableNotes(ctx), ['comparison', ctx.contrast.title], ...(ctx.design ? [['model', ctx.design.d.formula] as [string, string]] : []), ['methods', methods.map((m) => `${m.short}: ${m.name}`).join('; ')], ['significant', `${cut} in the method itself`],
          ['member', view === 'all' ? 'significant, in either direction' : view === 'conflict' ? 'significant in the direction named after the method; only rows with a significant result in each direction' : `significant and ${goes(view)}`],
          ['direction', 'of the test of each method'], ['totals', `${totals.significant} found by any method, ${totals.consensus} by the agreement rule, ${totals.single} by one method only, ${totals.conflicting} in opposite directions`]]}>
        {(taxa) => {
          const found = taxa.filter((t) => hits.has(t)), these = `${taxa.length === 1 ? 'this' : 'these'} ${noun(taxa.length)}`;
          return <>
            <h4>Look closer</h4>
            <ul className="next-steps">
              <li><button type="button" className="link-btn" onClick={() => onTable(taxa)}>Show only {these} in the results table</button></li>
              {onCompare && <li><button type="button" className="link-btn" onClick={() => onCompare(taxa)}>Compare prevalence and abundance</button></li>}
              {!ctx.contrast.numeric && <li><button type="button" className="link-btn" onClick={go(taxa, () => ctx.goto('meta'))}>See {these} across studies</button></li>}
              <li><button type="button" className="link-btn" onClick={go(taxa, () => checkTaxon(ctx, found[0] ?? taxa[0]))}>Check how robust {taxa.length === 1 ? 'it is' : 'they are'}</button></li>
            </ul>
            <p className="small muted">{found.length} of {taxa.length} {taxa.length === 1 ? 'meets' : 'meet'} the agreement rule. Only those have a row on the robustness page.</p>
          </>;
        }}
      </Overlap>
    </>
  );
}

export type Shown = 'hits' | 'any' | 'selected' | 'all';
/** Both groups side by side, taxon by taxon. With a design formula only the samples of the model are counted. */
export function GroupOccurrence({ ctx, da, only, setOnly }: { ctx: Ctx; da: DARow[]; only: Shown; setOnly: (s: Shown) => void }) {
  const { st, proc, methods, contrast, selected } = ctx, [detection, setDetection] = useKept('view prevalence detection', 0, within(0, 1));
  const [a, b] = useMemo(() => comparedSamples(ctx.idxA, ctx.idxB, ctx.design), [ctx.idxA, ctx.idxB, ctx.design]);
  const noun = (n: number) => rowsNoun(ctx.ds, proc, n), hit = hitWord(methods);
  const counted = useMemo(() => [...da].sort((x, y) => x.rra - y.rra).map((r) => {
    const call = hitDirection(r, methods, st.alpha);
    const row: Row = { id: r.taxon, label: r.taxon, a: occurrence(proc.rel[r.index], a, detection), b: occurrence(proc.rel[r.index], b, detection), strong: call !== 'ns',
      tip: call === 'ns' ? `not a ${hit} hit${methods.length > 1 ? `, ${voteText(r, methods.length)} methods` : ''}` : `${hitSide(call, ctx)}${methods.length > 1 ? `, ${voteText(r, methods.length)} methods` : ''}` };
    return { r, row };
  }), [da, methods, st.alpha, proc, a, b, detection, contrast.title]);
  const rows = useMemo(() => counted.filter(({ r, row }) => (only === 'all' ? true : only === 'hits' ? row.strong : only === 'any' ? methods.some((m) => r.methods[m.id]?.q < st.alpha) : selected.has(r.taxon))).map((x) => x.row), [counted, only, methods, st.alpha, only === 'selected' ? selected : null]);
  const own: [string, string] = [ctx.groupColor(st.groupA), ctx.groupColor(st.groupB)];
  const which: Record<Shown, string> = { hits: `${hitName(methods)} hits`, any: 'Found by any method', selected: `Selected (${selected.size})`, all: `All ${noun(2)}` };
  return (
    <PrevalenceFigure ctx={ctx} name="group_prevalence" title="Compare prevalence and abundance" rows={rows} names={[contrast.a, contrast.b]}
      // the compared field of a model can be another one than the field that gives the groups their colours
      colors={own[0] === own[1] ? [GROUP_COLORS[0], GROUP_COLORS[1]] : own}
      what={noun(2)} rowWord={noun(1).replace(/^./, (c) => c.toUpperCase())} detection={detection} setDetection={setDetection}
      lead={<>In how many samples is each {noun(1)}, and how much of it is there? {a.length} samples of {contrast.a}, {b.length} of {contrast.b}{ctx.design && ', those in the model'}.</>}
      tools={<select className="input" aria-label="Taxa shown" value={only} onChange={(e) => setOnly(e.target.value as Shown)}>{(['hits', 'any', 'selected', 'all'] as const).filter((v) => v !== 'any' || methods.length > 1).map((v) => <option key={v} value={v}>{which[v]}</option>)}</select>}
      empty={only === 'selected' ? `No ${noun(1)} is selected. Click a bar above, a point of the volcano plot or a name in a table.` : `No ${only === 'hits' ? `${hit} hit` : `significant ${noun(1)}`} at FDR below ${st.alpha}. Show all ${noun(2)} instead.`}
      notes={[...tableNotes(ctx), ['comparison', contrast.title], ['samples', `${contrast.a} ${a.length}; ${contrast.b} ${b.length}`], ...(ctx.design ? [['model', ctx.design.d.formula] as [string, string]] : []), ['rows', `${which[only]}${only === 'hits' || only === 'any' ? `, FDR below ${st.alpha}` : ''}`]]} />
  );
}
