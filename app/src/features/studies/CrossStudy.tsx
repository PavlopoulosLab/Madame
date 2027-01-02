// "Which taxa do the studies share?" In which studies a taxon is found, is common, or differs between the groups, as an UpSet
// chart, a heatmap or a table. Every study is judged on its own samples; the pooled result stays where it is, above.
import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import { oneOf, useKept, within } from '../../app/kept';
import { requiredVotes, twoGroupMethods } from '../../lib/methods/da';
import { cautions, crossTaxa, needsTests, resultOf, studySets, verdict, whole, type CrossTaxon, type Membership, type Rule, type StudyTest } from '../../lib/methods/crossStudy';
import { studyEffects, type MetaRow, type Study, type StudyEffects } from '../../lib/methods/meta';
import { levelChoices } from '../../lib/core/process';
import type { Settings } from '../../lib/core/types';
import { UNKNOWN } from '../../lib/core/sets';
import { download } from '../../lib/io/export';
import { figureTable, splitNotes, type Note } from '../../lib/io/figureTable';
import { Empty, Field, Figure, GROUP_COLORS, Hint, Lede, NumberField, RowButton, RunButton, Seg, TaskProgress, fmtPct, trunc, useRowCap } from '../../ui';
import { idOf, useTask } from '../../workers/useTask';
import { Overlap } from '../overlap/Overlap';
import { DETECTION, detectionText } from '../overlap/Prevalence';
import { CrossHeatmap } from './CrossHeatmap';
import { TaxonAcross } from './TaxonAcross';
import { useParts, useWords } from './words';
import './cross.css';

type Show = 'upset' | 'heatmap' | 'table';
interface View { show: Show; membership: Membership; detection: number; prevalence: number; atLeast: number; /** ids of studies left out */ off: string[] }
const isView = (v: View) => oneOf('upset', 'heatmap', 'table')(v.show) && oneOf('detected', 'prevalent', 'significant', 'up', 'down')(v.membership) && [v.detection, v.prevalence].every(within(0, 1)) && v.atLeast >= 1;

export const RESULT: Record<'up' | 'down' | 'ns' | 'filtered' | 'untested', (b: string) => string> = {
  up: (b) => `higher in ${b}`, down: (b) => `lower in ${b}`, ns: () => 'no clear difference', filtered: () => UNKNOWN.filtered, untested: () => UNKNOWN.untested,
};
/** What the figures and the table of this card share. */
export interface Across {
  taxa: CrossTaxon[]; studies: string[]; /** positions of the studies that take part */ on: number[]; eff: StudyEffects[]; tests: StudyTest[] | null; rule: Rule;
  /** the two groups, by name where all studies use the same names */ groups: [string, string];
}
/** One study's numbers and verdict for a taxon, in words. */
export function cellText({ eff, tests, rule, groups }: Across, t: CrossTaxon, s: number): { member: boolean; found: string; result: string } {
  const w = t.in[s], o = whole(t.a[s], t.b[s]), r = tests && resultOf(t, s, eff, tests);
  return {
    member: verdict(t, s, rule, eff, tests) === true, result: r ? RESULT[r](groups[1]) : '',
    found: w === 'absent' || w === 'shared' ? UNKNOWN[w] : o!.of ? `${o!.n} of ${o!.of}${o!.n ? ` (${fmtPct(o!.n / o!.of)})` : w === 'zero' ? ', no reads' : ''}` : 'no samples to compare',
  };
}

export function CrossStudy({ ctx, studies, eff: given, rows, level, taxon, pick, minPrev }: {
  ctx: Ctx; /** with the same names as in `eff` */ studies: Study[]; eff: StudyEffects[]; rows: MetaRow[]; level: string; taxon: string | null; pick: (t: string) => void; /** of the pooled result */ minPrev: number;
}) {
  const { st } = ctx, say = useWords(), kind = useParts();
  const [view, setView] = useKept<View>('view cross study', () => ({ show: 'upset', membership: 'prevalent', detection: st.minRelAbundance, prevalence: st.minPrevalence || 0.1, atLeast: 1, off: [] }), isView);
  const set = (p: Partial<View>) => setView((v) => ({ ...v, ...p }));
  // a taxon that a filter of the page removed is not absent from the study, so the tables are read without those filters
  const eff = useMemo(() => (st.minCount || st.varDrop ? studies.map((s) => studyEffects(s, { ...st, minPrevalence: 0, minRelAbundance: 0, minCount: 0, varDrop: 0 }, 'clr')) : given), [given, studies, st]);
  const { taxa, unnamed } = useMemo(() => crossTaxa(eff, studies, st.rank, view.detection), [eff, studies, st.rank, view.detection]);
  const used: Partial<Settings> = { rank: st.rank, alpha: st.alpha, minPrevalence: st.minPrevalence, minRelAbundance: st.minRelAbundance, minDepth: st.minDepth, minCount: st.minCount, minCountPrev: st.minCountPrev, varFilter: st.varFilter, varDrop: st.varDrop };
  const task = useTask('crossStudyTests', () => ({ studies, settings: st }), JSON.stringify([studies.map((s) => [idOf(s.ds), s.field, s.a, s.b]), used]), { auto: false, cache: true });
  const tests = task.data, rule: Rule = { membership: view.membership, prevalence: view.prevalence };
  const on = studies.flatMap((s, k) => (view.off.includes(s.id) ? [] : [k])), names = studies.map((s) => s.name), atLeast = Math.max(1, Math.min(view.atLeast, on.length));
  const key = on.join();
  const all = useMemo(() => studySets(taxa, eff, rule, tests, GROUP_COLORS), [taxa, eff, tests, view.membership, view.prevalence]);
  const { kept, sets, everywhere, single } = useMemo(() => {
    const chosen = on.map((k) => all[k]), n = new Map(taxa.map((t) => [t.taxon, chosen.filter((s) => s.members.has(t.taxon)).length]));
    const share = (t: CrossTaxon) => on.reduce((sum, k) => { const o = whole(t.a[k], t.b[k]); return sum + (o?.of ? o.n / o.of : 0); }, 0);
    const kept = taxa.filter((t) => n.get(t.taxon)! >= atLeast).sort((a, b) => n.get(b.taxon)! - n.get(a.taxon)! || share(b) - share(a)), listed = new Set(kept.map((t) => t.taxon));
    const sets = atLeast < 2 ? chosen : chosen.map((s) => ({ ...s, members: new Set([...s.members].filter((t) => listed.has(t))), unknown: new Map([...(s.unknown ?? [])].filter(([t]) => listed.has(t))) }));
    return { kept, sets, everywhere: taxa.filter((t) => n.get(t.taxon) === on.length).length, single: taxa.filter((t) => n.get(t.taxon) === 1).length };
  }, [all, taxa, key, atLeast]);
  const warnings = useMemo(() => cautions(on.map((k) => studies[k]), on.map((k) => eff[k]), taxa.map((t) => ({ ...t, in: on.map((k) => t.in[k]) })).filter((t) => t.in.some((w) => w !== 'absent')), say), [studies, eff, taxa, key, say]);

  const same = (g: 'a' | 'b') => studies.every((s) => s[g] === studies[0][g]);
  const groups: [string, string] = [same('a') ? studies[0].a : 'the reference group', same('b') ? studies[0].b : 'the compared group'];
  const noun = (n: number) => (level === 'feature' ? (n === 1 ? 'feature' : 'features') : n === 1 ? 'taxon' : 'taxa');
  const asked = needsTests(view.membership), ready = on.length > 1 && (!asked || !!tests);
  const percent = `${+(100 * view.prevalence).toFixed(4)}%`;
  const meaning: Record<Membership, string> = {
    detected: 'found in at least one of its samples', prevalent: `found in at least ${percent} of its samples`, significant: 'significantly different between its two groups',
    up: RESULT.up(groups[1]), down: RESULT.down(groups[1]),
  };
  const filters = say`in at least ${+(100 * st.minPrevalence).toFixed(4)}% of a study's samples${st.minRelAbundance ? ` above ${+(100 * st.minRelAbundance).toPrecision(3)}%` : ''}${st.minCount ? `, at least ${st.minCount} reads in ${Math.round(100 * (st.minCountPrev ?? 0.2))}% of its samples` : ''}${st.varFilter && st.varDrop ? `, without the ${+(100 * st.varDrop).toFixed(4)}% least variable (${st.varFilter.toUpperCase()})` : ''}`;
  const across: Across = { taxa, studies: names, on, eff, tests, rule, groups };
  const notes: Note[] = [...splitNotes(kind),
    [say('studies'), on.map((k) => `${names[k]} (${studies[k].a} n = ${eff[k].nA}, ${studies[k].b} n = ${eff[k].nB})`).join('; ')],
    ...(on.length < studies.length ? [[say('studies left out'), studies.filter((_, k) => !on.includes(k)).map((s) => s.name).join('; ')] as Note] : []),
    ['level', level], ['names', say`matched across the studies as in the meta-analysis; ${unnamed} unclassified groups left out`],
    [say('member of a study'), `the ${noun(1)} is ${meaning[view.membership]}`], ['samples', say('those of the two compared groups of each study; nothing is pooled')], ['found in a sample', detectionText(view.detection)],
    ['shown', `${noun(2)} that are members of at least ${atLeast} ${atLeast === 1 ? say('study') : say('studies')}`],
    ...(tests ? [[say('test within a study'), say`${[...new Set(eff.map((e) => e.proc.isRelative))].map((r) => { const m = twoGroupMethods(r); return `${m.map((x) => x.short).join(', ')}: at least ${requiredVotes(m.length)} of ${m.length} agree in direction`; }).join(' (read counts or proportions); ')}; FDR < ${st.alpha} within each study`] as Note, ['filters before the test', filters] as Note] : []),
    ['not a replication', say('being found in several studies says nothing about a difference between the groups, and significance in several studies does not replace the pooled estimate')],
  ];
  const save = (name: string) => () => download(`${name}.tsv`, figureTable([['figure', say('Every taxon, study by study')], ...notes, ['member', 'yes, no, or why it cannot be judged']],
    [noun(1), 'names matched', 'member of', 'shown', ...on.flatMap((k) => [`${names[k]}: member`, `${names[k]}: found in`, `${names[k]}: samples`, `${names[k]}: found in ${studies[k].a}`, `${names[k]}: samples ${studies[k].a}`, `${names[k]}: found in ${studies[k].b}`, `${names[k]}: samples ${studies[k].b}`, ...(tests ? [`${names[k]}: test`] : [])])],
    taxa.map((t): (string | number)[] => [t.taxon, t.labels.join(';'), on.filter((k) => all[k].members.has(t.taxon)).length, kept.includes(t) ? 'yes' : 'no', ...on.flatMap((k): (string | number)[] => {
      const v = verdict(t, k, rule, eff, tests), a = t.a[k], b = t.b[k], o = whole(a, b), r = tests && resultOf(t, k, eff, tests);
      return [v === true ? 'yes' : v === false ? 'no' : UNKNOWN[v], ...[o, a, b].flatMap((x): (string | number)[] => (x ? [x.n, x.of] : ['NA', 'NA'])), ...(tests ? [r ? RESULT[r](studies[k].b) : 'NA'] : [])];
    })])));
  const filteredOut = tests && on.flatMap((k) => { const n = taxa.filter((t) => resultOf(t, k, eff, tests) === 'filtered').length, all = taxa.filter((t) => t.in[k] !== 'absent' && t.in[k] !== 'shared').length; return tests[k].error ? [`${names[k]}: ${tests[k].error}`] : n ? [`${names[k]} ${n} of ${all}`] : []; });
  // the findings that were selected on another page
  const [only, setOnly] = useKept('view cross study selected', false), own = kept.filter((t) => ctx.selected.has(t.taxon)), listed = only && own.length ? own : kept;
  const showSeg = <><Seg value={view.show} options={[{ value: 'upset', label: 'UpSet' }, { value: 'heatmap', label: 'Heatmap' }, { value: 'table', label: 'Table' }]} onChange={(show) => set({ show })} />
    {view.show !== 'upset' && own.length > 0 && <label className="small"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Selected only ({own.length})</label>}</>;
  const title = say('Shared and study-specific taxa');
  const lead = say`A ${noun(1)} belongs to a study when it is ${meaning[view.membership]}.`;

  return <>
    <div className="card cross">
      <h2>{title}</h2>
      <Lede title={title} more={<>
        <p>{say('Every study is judged on its own samples. To see which ')}{noun(2)}{say(' differ within each study, press Test each study. It makes the two-group comparison of the Differential abundance page, without covariates, once per study.')}</p>
        <p>{say('Names are matched across the studies as in the meta-analysis. A ')}{noun(1)} can have four kinds of “no”, and they are kept apart: it is <b>not in the table</b>{say(' of a study, so nothing is known there; it is in the table with ')}<b>no reads</b>; it was <b>removed by a filter</b> before the test; or it was tested and has <b>no estimate</b>.</p>
        <p>{say('In a file that holds several studies, a zero can also mean that the study never had that row in its own table: whoever joined the tables filled the gap. MADAME cannot tell the two apart.')}</p>
        <p>Samples are those of the two compared groups. {minPrev !== view.prevalence && say`The pooled result above uses its own limit, ${Math.round(100 * minPrev)}% of a study's samples. `}Nothing you choose here changes the pooled result{level !== 'feature' && ', except the level'}.</p>
      </>}>Which {noun(2)}{say(' do the studies have in common, and which stand in one study only?')}</Lede>
      <div className="fields">
        <Field label={say`A ${noun(1)} belongs to a study when it is`}><select value={view.membership} onChange={(e) => set({ membership: e.target.value as Membership })}>
          <option value="detected">found in at least one sample</option><option value="prevalent">found in enough samples</option>
          <option value="significant" disabled={!tests}>significant in its test</option><option value="up" disabled={!tests}>higher in {groups[1]}</option><option value="down" disabled={!tests}>lower in {groups[1]}</option>
        </select></Field>
        {view.membership === 'prevalent' && <Field label="At least this % of samples" size="narrow"><NumberField value={+(100 * view.prevalence).toFixed(4)} min={0} max={100} step={5} onCommit={(v) => set({ prevalence: v / 100 })} /></Field>}
        <Field label="A sample has it when there is"><select value={view.detection} onChange={(e) => set({ detection: +e.target.value })}>{[...new Set([...DETECTION, view.detection])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{detectionText(d)}</option>)}</select></Field>
        <Field label="In at least" size="narrow"><select value={atLeast} onChange={(e) => set({ atLeast: +e.target.value })}>{on.map((_, k) => <option key={k} value={k + 1}>{k ? say`${k + 1} studies` : say('1 study')}</option>)}</select></Field>
        {level !== 'feature' && <Field label="Level (all pages)" size="narrow"><select value={st.rank} onChange={(e) => { ctx.setSt({ rank: e.target.value as Settings['rank'] }); ctx.setSelected(new Set()); }}>{levelChoices(studies[0].ds, st.rank).map((c) => <option key={c.rank} value={c.rank}>{c.name}</option>)}</select></Field>}
        {(asked || tests) && <Field label="FDR (all pages)" size="narrow"><select value={st.alpha} onChange={(e) => ctx.setSt({ alpha: +e.target.value })}>{[...new Set([0.01, 0.05, 0.1, 0.2, st.alpha])].sort((a, b) => a - b).map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>}
        {!tests && <RunButton task={task}>{say('Test each study')}</RunButton>}
      </div>
      <div className="taglist" role="group" aria-label={say('Studies to compare')}>{studies.map((s, k) => <button key={s.id} type="button" className="chip cross-study" aria-pressed={on.includes(k)} onClick={() => set({ off: on.includes(k) ? [...view.off, s.id] : view.off.filter((x) => x !== s.id) })}><i style={{ background: on.includes(k) ? GROUP_COLORS[k % GROUP_COLORS.length] : undefined }} />{trunc(s.name, 32)} <span className="muted">{eff[k].nA + eff[k].nB}</span></button>)}</div>
      {task.busy && <TaskProgress label={say('Testing each study')} progress={task.progress} />}
      {task.error && <div className="note" role="alert">{task.error}</div>}

      {ready && <p>
        <b>{everywhere}</b> of {taxa.length} {noun(taxa.length)} {everywhere === 1 ? 'is' : 'are'} {meaning[view.membership].replace('its samples', 'the samples').replace('its two groups', 'the groups')} in {on.length === 2 ? 'both' : `all ${on.length}`}{say(' studies, ')}<b>{single}</b> in one only.
        {unnamed > 0 && <> {unnamed} unclassified {unnamed === 1 ? 'group is' : 'groups are'} left out. <Hint label="About unclassified groups">{say`They can hold other ${noun(2)} in each study.`}</Hint></>}{' '}
        {asked ? <>{say('Significant in several studies does not replace the pooled result above. ')}<Hint label={say('About tests within studies')}>{say('A small study misses real differences, so “no clear difference” is not “no difference”. Each study is tested with the methods, filters and agreement rule of the Differential abundance page, and corrected for its own number of taxa. Counting significant studies throws the sizes of the effects away. The meta-analysis keeps them, and it also weighs the studies by their precision.')}</Hint></>
          : <>{say('Being found in several studies is not a replication. ')}<Hint label={say('About finding a taxon in several studies')}>It says that the {noun(1)} is there, not that it differs between the groups. {say('A study with more samples, or with more reads per sample, finds more rare taxa. With a share of the samples instead of “at least one sample”, large and small studies are easier to compare; the number of reads still matters. Zero reads means that it was not seen, not that it is not there.')}</Hint></>}
      </p>}
      {filteredOut && filteredOut.length > 0 && <p className="small">{asked ? 'Not judged' : 'Not tested'}, because the filters removed them before the test: {filteredOut.join(', ')}. They are never counted as “no difference”. <button type="button" className="link-btn" onClick={() => ctx.openSettings('features')}>Change the filters</button></p>}
      {warnings.length > 0 && <details className="note"><summary>Before you compare, check {warnings.length === 1 ? 'one point' : `${warnings.length} points`}</summary><ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul></details>}

      <div className="cross-view">
        {on.length < 2 ? <Empty text={say('Choose at least two studies.')} />
          : !ready ? <Empty text={say('This needs the comparison inside each study, with the present settings.')}><RunButton task={task} className="btn primary">{say('Test each study')}</RunButton></Empty>
          : view.show === 'upset' ? <Overlap ctx={ctx} name="cross_study_overlap" title={say('In which studies is each taxon?')} subtitle={lead} sets={sets} noun={noun} notes={notes} tools={showSeg} empty={`No ${noun(1)} is ${meaning[view.membership]}${atLeast > 1 ? say` in at least ${atLeast} studies` : say(' in any study')}.`}>
              {(entities) => <Field label={say('Look at one of them in every study')}><select value={taxon && entities.includes(taxon) ? taxon : ''} onChange={(e) => pick(e.target.value)}><option value="" disabled>choose…</option>{entities.map((t) => <option key={t} value={t}>{t}</option>)}</select></Field>}
            </Overlap>
          : view.show === 'heatmap' ? <CrossHeatmap ctx={ctx} across={across} taxa={listed} lead={lead} tools={showSeg} noun={noun} picked={taxon} pick={pick} onCsv={save('cross_study_heatmap')} />
          : <CrossTable ctx={ctx} across={across} taxa={listed} lead={lead} tools={showSeg} noun={noun} picked={taxon} pick={pick} onCsv={save('cross_study_table')} />}
      </div>
    </div>
    <TaxonAcross ctx={ctx} across={across} row={rows.find((r) => r.taxon === taxon)} taxon={taxon} notes={notes} detection={view.detection} setDetection={(detection) => set({ detection })} pick={pick} minPrev={minPrev} />
  </>;
}

function CrossTable({ ctx, across, taxa, lead, tools, noun, picked, pick, onCsv }: {
  ctx: Ctx; across: Across; taxa: CrossTaxon[]; lead: string; tools: React.ReactNode; noun: (n: number) => string; picked: string | null; pick: (t: string) => void; onCsv: () => void;
}) {
  const say = useWords(), [filter, setFilter] = useKept('view cross study search', ''), word = filter.trim().toLowerCase();
  const found = word ? taxa.filter((t) => t.labels.some((l) => l.toLowerCase().includes(word))) : taxa, table = useRowCap(found, { keep: (t) => t.taxon === picked });
  const own = taxa.filter((t) => ctx.selected.has(t.taxon)).length;
  return (
    <Figure title={say('Every taxon, study by study')} name="cross_study_table" onCsv={onCsv} subtitle={<>{lead}{say(' A filled dot marks the studies it belongs to. Click a row to see it in every study.')}</>}
      tools={<>{tools}<input className="input" type="search" placeholder={`Find a ${noun(1)}`} aria-label={`Find a ${noun(1)}`} value={filter} onChange={(e) => setFilter(e.target.value)} />
        <button type="button" className="btn small" disabled={!found.length} onClick={() => ctx.setSelected(new Set(found.map((t) => t.taxon)))}>Select these {found.length}</button>{own > 0 && <button type="button" className="btn small" onClick={() => ctx.setSelected(new Set())}>Clear the selection</button>}</>}>
      {!found.length ? <Empty text={word ? `No ${noun(1)} of this list has “${filter.trim()}” in its name.` : `No ${noun(1)} fits these choices.`} /> : <>
        <div className="scroll"><table className="data cross-table" {...table.nosort}>
          <thead><tr><th>{noun(1) === 'taxon' ? 'Taxon' : 'Feature'}</th><th>{say('Studies')}</th>{across.on.map((k) => <th key={k}>{trunc(across.studies[k], 24)}</th>)}</tr></thead>
          <tbody>{table.shown.map((t) => { const cells = across.on.map((k) => cellText(across, t, k)); return (
            <tr key={t.taxon} className={t.taxon === picked ? 'sel' : ''} onClick={() => pick(t.taxon)}>
              <td title={t.labels.join(', ')}><RowButton pressed={t.taxon === picked} onClick={() => pick(t.taxon)}>{t.taxon}</RowButton>{ctx.selected.has(t.taxon) && <span className="pill">selected</span>}</td>
              <td>{cells.filter((c) => c.member).length} of {cells.length}</td>
              {cells.map((c, k) => <td key={k}><span className={c.member ? 'dot in' : 'dot'} aria-hidden /><span className="sr-only">{c.member ? 'belongs to it: ' : 'does not belong to it, or not known: '}</span>{c.found}{c.result && <small>{c.result}</small>}</td>)}
            </tr>); })}</tbody>
        </table></div>{table.note}
      </>}
    </Figure>
  );
}
