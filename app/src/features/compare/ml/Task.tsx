// What every task of the Prediction page shows before it starts, in one order: the question, what is predicted, how it is tested and on
// which samples, what to be careful about, the folded settings, and one button. Nothing here starts a calculation by itself.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Ctx } from '../../../app/context';
import { Explain, Field, Lede, RunButton, TaskProgress } from '../../../ui';
import type { TaskState } from '../../../workers/useTask';
import { triedText } from './choices';

export type Algorithm = 'lasso' | 'enet' | 'ridge' | 'forest' | 'ratio';
/** What each one does and when it fits, in one sentence. */
export const ALGORITHMS: { id: Algorithm; name: string; what: string }[] = [
  { id: 'lasso', name: 'LASSO', what: 'Logistic regression that keeps few taxa: a good start, and right for a short list.' },
  { id: 'enet', name: 'Elastic net', what: 'Between LASSO and ridge: fits when taxa that rise and fall together should stay together.' },
  { id: 'ridge', name: 'Ridge', what: 'Logistic regression that keeps every taxon with a small weight: fits when many taxa each say a little.' },
  { id: 'forest', name: 'Random forest', what: 'The vote of many decision trees: fits thresholds, combinations of taxa, and more than two groups.' },
  { id: 'ratio', name: 'Log-ratio signature', what: 'One ratio of two sets of taxa: fits when a single score should tell two groups apart or follow a number.' },
];
export const algorithmOf = (id: Algorithm) => ALGORITHMS.find((a) => a.id === id)!;

// Another algorithm, or another question, puts another card in place of the one with the control. The keyboard stays on the control, and
// the settings stay open.
let moved = '';
export function useSteady<T extends HTMLElement>(name: string) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => { if (moved === name) (ref.current?.querySelector<HTMLElement>('[aria-pressed=true]') ?? ref.current)?.focus({ preventScroll: true }); }, []);
  return { ref, hold: () => { moved = name; window.setTimeout(() => { moved = ''; }); } };
}
const Opened = createContext<[boolean, (open: boolean) => void] | null>(null);
export const KeepOpen = ({ children }: { children: ReactNode }) => <Opened.Provider value={useState(false)}>{children}</Opened.Provider>;

/** The one list of algorithms. `only`: those that fit the outcome. Find opens an entry by its name (app/reveal). */
export const AlgorithmField = ({ value, only, onChange }: { value: Algorithm; only?: Algorithm[]; onChange: (id: Algorithm) => void }) => {
  const { ref, hold } = useSteady<HTMLSelectElement>('algorithm');
  return <Field label="Algorithm"><select ref={ref} className="subtab-pick" value={value} onChange={(e) => { hold(); onChange(e.target.value as Algorithm); }}>{ALGORITHMS.filter((a) => !only || only.includes(a.id)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>;
};
/** for the end of the explanation of an algorithm */
export const AllAlgorithms = () => <><p><b>Which algorithm?</b></p><ul>{ALGORITHMS.map((a) => <li key={a.id}><b>{a.name}.</b> {a.what}</li>)}</ul></>;

/** A fact that stands between the choices, under the same kind of label. */
export const Fact = ({ label, children }: { label: string; children: ReactNode }) => <Field label={label}><span className="ml-fact">{children}</span></Field>;
/** The two groups, and the way to change them. */
export const TwoGroups = ({ ctx }: { ctx: Ctx }) => <Fact label="Prediction target"><span>{ctx.contrast.b} vs {ctx.contrast.a} <button type="button" className="link-btn" aria-label="Change the two groups" onClick={() => ctx.openSettings('compare')}>Change</button></span></Fact>;

/** The choices changed since the last result that was seen here. A result that fits them again comes back by itself. */
export function useStale(task: Pick<TaskState<unknown>, 'data' | 'busy'>, key: string): boolean {
  const [ran, setRan] = useState('');
  useEffect(() => { if (task.data) setRan(key); }, [task.data, key]);
  return !!ran && ran !== key && !task.data && !task.busy;
}

/** Warnings of a plan: the fact on the page, what follows from it in one popup. */
export function Warnings({ list, title = 'Before you trust the numbers' }: { list: string[]; title?: string }) {
  if (!list.length) return null;
  const short = list.map((w) => /^.+?[.!?](?= \p{Lu})/u.exec(w)?.[0] ?? w), lines = short.map((w) => <li key={w}>{w}</li>);
  return <div className="note ml-warn" role="status"><ul>{lines}</ul>{short.some((w, i) => w !== list[i]) && <Explain title={title} label="What this means"><ul>{list.map((w) => <li key={w}>{w}</li>)}</ul></Explain>}</div>;
}

/** The settings that few people need. `changed`: what differs from the start, '' when nothing does. */
export const Advanced = ({ changed, children }: { changed: string; children: ReactNode }) => {
  const own = useState(false), [open, setOpen] = useContext(Opened) ?? own;
  return <details className="choices" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}><summary><b>Advanced settings</b> <span className="muted">{changed ? `changed: ${changed}` : 'all at their defaults'}</span></summary>{children}</details>;
};
/** How often these samples were asked already. */
export const Tried = ({ n }: { n: number }) => (triedText(n) ? <p className="small">{triedText(n)}</p> : null);
export const list = (parts: (string | false | undefined)[]) => parts.filter(Boolean).join(', ');

/** The one button, with what it costs beside it, and everything that a run says about itself. */
export function Run({ task, name, again = 'Run again', disabled, cost, busy, failed, stale }: { task: TaskState<unknown>; /** what the button does */ name: string; again?: string; disabled: boolean; cost?: ReactNode; /** label of the progress */ busy: string; failed: string; stale: boolean }) {
  return <>
    <div className="row ml-start"><RunButton task={task} disabled={disabled} className={task.busy || task.data ? 'btn' : 'btn primary'}>{task.data ? again : name}</RunButton>{!task.busy && cost && <span className="small muted">{cost}</span>}</div>
    {task.busy && <TaskProgress label={busy} progress={task.progress} />}
    {task.error && <p className="note" role="alert">{failed}: {task.error}</p>}
    {stale && <p className="small muted" role="status">The choices above changed since the last run. Run it again to see results that fit them.</p>}
  </>;
}

/** The first card of Classification; the algorithms fill it in the same order. */
export function Classify({ algorithm, pick, target, tested, samples, more, notes, changed, settings, run }: {
  algorithm: Algorithm; /** the list of algorithms */ pick: ReactNode; /** the field of the outcome */ target: ReactNode; tested: ReactNode; samples: ReactNode; /** how it works */ more: ReactNode;
  /** what stands in the way, or must be known before a start */ notes?: ReactNode; changed: string; settings: ReactNode; run: ReactNode;
}) {
  const { name, what } = algorithmOf(algorithm);
  return (
    <div className="card">
      <h2>Can the microbiome predict the selected outcome?</h2>
      <div className="fields ml-task">{target}{pick}<Fact label="Validation">{tested}</Fact><Fact label="Samples">{samples}</Fact></div>
      <Lede title={`How it works: ${name}`} more={<>{more}<AllAlgorithms /></>}>{what}</Lede>
      {notes}
      <Advanced changed={changed}><div className="fields snug">{settings}</div></Advanced>
      {run}
    </div>
  );
}
