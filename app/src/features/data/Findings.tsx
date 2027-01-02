// What the checks of step 2 found: four values at a glance, then every finding once, the most serious first.
// The checks themselves are in lib/core/checks.ts; here is only how serious each one is shown, and its short text.
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Ctx } from '../../app/context';
import { openPoints, type DataCheck } from '../../lib/core/checks';
import { isMissing } from '../../lib/core/missing';
import { About, Explain } from '../../ui';
import { bringIntoView } from '../../ui/bringIntoView';
import { act, actionOf } from '../compare/Cautions';
import { percent } from './recordedFields';

const ICON = { ok: '✓', info: 'i', warn: '!', stop: '✕' } as const;
const WORD = { ok: 'Fine', info: 'Note', warn: 'Look at this', stop: 'Blocking' } as const;
type From = 'input' | 'design';
type Finding = DataCheck & { from: From; key: string };
type Severity = 'blocking' | 'important' | 'advice' | 'passed';
const TITLE: Record<Severity, string> = { blocking: 'Blocking', important: 'Important warnings', advice: 'Recommendations', passed: 'Passed checks' };

/** the groups themselves differ in depth, which the study design says with numbers */
const betweenGroups = (c: DataCheck) => c.id === 'reads' && / times the reads per sample of /.test(c.detail);
/** points that do not put the result in doubt: they say how to get more out of the data */
const ADVICE = ['taxonomy', 'controls', 'sparse', 'uneven'];
const severity = (c: DataCheck): Severity => c.level === 'stop' ? 'blocking' : c.level === 'ok' ? 'passed'
  : c.level === 'info' || ADVICE.includes(c.kind ?? c.id) || (c.id === 'reads' && !betweenGroups(c)) ? 'advice' : 'important';

/** Why it matters and what to do, in a few words; the full text then opens with "More". Without an entry the full text is short enough. */
function short(c: DataCheck, depthToo: boolean): { why: string; todo?: string } | null {
  if (c.level === 'ok' || c.level === 'stop') return null;
  if (c.id === 'reads') return betweenGroups(c)
    ? depthToo ? { why: 'One group was sequenced more deeply: see the warning on mean read depth.' } : { why: 'Rare taxa are easier to find in the deeper group.', todo: 'Compare richness only on rarefied data.' }
    : { why: 'Deep samples show more rare taxa than shallow ones.', todo: 'Compare richness only on rarefied data.' };
  if (c.id === 'metadata' && /no metadata$/.test(c.title) && c.action === 'Load a corrected file') return { why: 'Samples without metadata are left out of comparisons.', todo: 'Check that the names are spelled the same in both files.' };
  if (c.id === 'repeats') return { why: 'Most tests take every sample as independent.', todo: c.settings === 'compare' ? 'Add the subject as a block, or keep one sample each.' : 'Keep one sample per subject.' };
  if (c.id === 'groups' && c.about === 'names') return { why: 'They are treated as different groups.', todo: 'Give them one name if they mean the same.' };
  const several = c.detail.startsWith('Each') || / Each may explain /.test(c.detail); // fields
  if (c.id === 'confounding') return { why: `If ${several ? 'one of them' : 'it'} is a batch or a centre, its effect cannot be told from that of the groups.`, todo: `Check what ${several ? 'they describe' : 'it describes'}.` };
  switch (c.kind) {
    case 'spread': return { why: 'This may explain part of a difference between the groups.', todo: `Adjust for ${several ? 'a field' : 'it'} if it is a possible cause, not if it is a consequence.` };
    case 'depth': return { why: 'Depth alone can produce false differences, most of all in rare taxa.', todo: 'Repeat the test on a rarefied table.' };
    case 'missing': return { why: 'They belong to no group, so they are left out of the comparison.', todo: c.detail };
    case 'dropped': return { why: 'The model uses only samples with a value for each of its fields.', todo: 'Check that those left still represent the groups.' };
    case 'choose': return { why: 'Without them no group can be compared.' };
  }
  return null;
}

/** Share of the metadata values that are filled in, over the samples the user kept. */
function coverage({ ds, dsAll }: Ctx): string {
  const of = ds.samples.length * dsAll.metaFields.length;
  let n = 0;
  for (const s of ds.samples) for (const f of dsAll.metaFields) if (!isMissing(ds.metadata[s]?.[f])) n++;
  return of ? percent(n, of) : 'none';
}

const count = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : 'Passed');

export default function Findings({ ctx, intro }: { ctx: Ctx; intro: React.ReactNode }) {
  const { dsAll, proc } = ctx, { input, design } = ctx.review, box = useRef<HTMLElement>(null);
  const open = openPoints(ctx.review), worry = (from: From) => open.filter((p) => p.from === from).length;
  const all: Finding[] = ([['input', input], ['design', design.checks]] as const).flatMap(([from, list]) => list.map((c) => ({ ...c, from, key: `${from} ${c.id} ${c.kind ?? ''}` })));
  const of = (s: Severity) => all.filter((c) => severity(c) === s), depthToo = design.checks.some((c) => c.kind === 'depth');
  const serious = of('blocking').length + of('important').length > 0;
  const impossible = design.level === 'none' && design.points > 0; // groups or a formula were chosen, but cannot be used
  const [advice, setAdvice] = useState<boolean | null>(null), [passed, setPassed] = useState(false);
  const isOpen: Record<Severity, boolean> = { blocking: true, important: true, advice: advice ?? !serious, passed };
  const everything = isOpen.advice && passed;

  /** the first finding of this kind, also when its group is folded */
  const show = (from: From) => {
    const first = (['blocking', 'important', 'advice', 'passed'] as const).find((s) => of(s).some((c) => c.from === from));
    flushSync(() => { if (first === 'advice') setAdvice(true); if (first === 'passed') setPassed(true); });
    const el = box.current?.querySelector<HTMLElement>(first ? `li[data-from=${from}]` : 'h2');
    if (!el) return;
    el.tabIndex = -1; bringIntoView(el); el.focus({ preventScroll: true });
  };
  const section = (name: string) => () => ctx.open({ tab: 'check', section: name });
  const inputLevel = input.some((c) => c.level === 'stop') ? 'stop' : worry('input') ? 'warn' : 'ok';
  const lost = proc.samples.length < dsAll.samples.length, full = coverage(ctx);
  const values: [name: string, value: string, level: DataCheck['level'], go: () => void][] = [
    ['Input quality', count(worry('input'), 'issue'), inputLevel, () => show('input')],
    ['Study design', design.level === 'none' && !impossible ? 'Not assessed' : count(design.points, 'concern'), impossible ? 'warn' : design.level === 'none' ? 'info' : design.level, () => show('design')],
    ['Samples retained', `${proc.samples.length}/${dsAll.samples.length}`, !proc.samples.length ? 'stop' : lost ? 'warn' : 'ok', section('Samples and metadata')],
    ['Metadata coverage', full, full === '100%' ? 'ok' : full === 'none' ? 'warn' : 'info', full === 'none' || !ctx.st.groupField || !proc.samples.length ? () => show('input') : section('How many samples can be analysed')],
  ];

  const list = (s: Severity) => <Checks ctx={ctx} checks={of(s)} text={(c) => short(c, depthToo)} />;
  return (
    <>
      <section className="card">
        <p className="lede">{intro}</p>
        <div className="check-overview" role="group" aria-label="Overview of the checks">{values.map(([name, value, level, go]) => (
          <button key={name} type="button" className={level} onClick={go}><span className="check-icon" aria-hidden>{ICON[level]}</span><span>{name}</span><b>{value}</b></button>))}</div>
      </section>
      <section className="card findings" ref={box}>
        <h2>Findings</h2>
        <p className="lede">{impossible ? 'The comparison you chose cannot be made, so the rest of the design was not assessed.' : design.level === 'none' ? 'No groups are compared yet, so the study design was not assessed.' : <>For the comparison {ctx.contrast.title}.</>}{' '}
          <About title="What these checks cover"><p>The input checks look at the files and the filters, the design checks at what your comparison can show. The list is made again when you change the groups or the filters.</p>
            <p>These checks cannot show that there were enough samples, or rule out confounding.{' '}{design.level === 'none' && 'You can explore the samples without a comparison.'}</p></About></p>
        {(['blocking', 'important'] as const).map((s) => of(s).length > 0 && <div key={s} className="finding-group"><h3>{TITLE[s]} ({of(s).length})</h3>{list(s)}</div>)}
        {!open.length && <p className="all-passed">No issues or concerns found.</p>}
        {(['advice', 'passed'] as const).map((s) => of(s).length > 0 && <details key={s} className="finding-group" open={isOpen[s]} onToggle={(e) => (s === 'advice' ? setAdvice : setPassed)(e.currentTarget.open)}><summary><h3>{TITLE[s]} ({of(s).length})</h3></summary>{list(s)}</details>)}
        {(of('advice').length > 0 || of('passed').length > 0) && <button type="button" className="btn small" aria-expanded={everything} onClick={() => { setAdvice(everything ? null : true); setPassed(!everything); }}>{everything ? 'Show fewer checks' : 'Show all checks'}</button>}
      </section>
    </>
  );
}

function Checks({ ctx, checks, text }: { ctx: Ctx; checks: Finding[]; text: (c: DataCheck) => ReturnType<typeof short> }) {
  return (
    <ul className="check-list">{checks.map((c) => {
      const t = text(c);
      return (
        <li key={c.key} className={c.level} data-from={c.from}>
          <span className="check-icon" aria-hidden>{ICON[c.level]}</span>
          <div><b><span className="sr-only">{WORD[c.level]}: </span>{c.title}</b>
            {t ? <p>{t.why} {t.todo && <span className="todo">{t.todo}</span>}{c.detail && c.detail !== t.todo && <> <Explain title={c.title} label="More"><p>{c.detail}</p></Explain></>}</p> : c.detail && <p>{c.detail}</p>}</div>
          {actionOf(c) && <button className="btn small" onClick={() => act(ctx, c)}>{actionOf(c)}</button>}
        </li>
      );
    })}</ul>
  );
}
