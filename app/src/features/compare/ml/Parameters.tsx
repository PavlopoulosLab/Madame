// The parameters of the models on the page: which models run, what was changed for each of them, the settings that they share, and what
// the training sets chose. Nothing has to be opened for a good start. Used by every tab that trains one of these models.
import { Fragment, useId, useRef, useState, type ReactNode } from 'react';
import { chosenValues, MOST_SETTINGS, PARAMS, settingsOf, USUAL_SETTINGS } from '../../../lib/ml/params';
import type { EvaluateOptions } from '../../../lib/ml/evaluate';
import type { ModelId, ModelRun, ParamInfo } from '../../../lib/ml/types';
import { median } from '../../../lib/stats/stats';
import { Field, Hint, NumberField, Seg } from '../../../ui';
import { allAutomatic, changedText, LIMITS, readChoice, readParams, shown, startText, withChoice, type Mode, type Shared, type Typed } from './choices';
import { MODELS, modelInfo } from './models';
import { listed, times } from './sentences';

const plain = (v: number) => String(+v.toPrecision(3));

/** The models as checkboxes, each with its parameters below it. */
export function ModelPicker({ picked, typed, onPick, onTyped }: { picked: ModelId[]; typed: Typed; onPick: (ids: ModelId[]) => void; onTyped: (t: Typed) => void }) {
  const [open, setOpen] = useState<ModelId[]>([]), base = useId();
  return (
    <fieldset className="ml-models"><legend>Models</legend>
      {MODELS.map((x) => { const on = picked.includes(x.id), shown = on && open.includes(x.id), panel = `${base}${x.id}`;
        return <Fragment key={x.id}>
          <div><label title={x.what}><input type="checkbox" checked={on} onChange={(e) => onPick(MODELS.map((v) => v.id).filter((id) => (id === x.id ? e.target.checked : picked.includes(id))))} /><span>{x.name}<small>{x.what}</small></span></label>
            {on && <ParamButton id={x.id} typed={typed} open={shown} panel={panel} onClick={() => setOpen((o) => (o.includes(x.id) ? o.filter((v) => v !== x.id) : [...o, x.id]))} />}</div>
          {shown && <ParamPanel id={x.id} typed={typed} onTyped={onTyped} panel={panel} />}
        </Fragment>; })}
    </fieldset>
  );
}

/** One model that is chosen elsewhere: the line and what it opens. `search` false: this page has no inner folds, so a value can only be fixed. */
export function ModelParameters(props: { id: ModelId; typed: Typed; onTyped: (t: Typed) => void; search?: boolean; note?: ReactNode }) {
  const [open, setOpen] = useState(false), panel = useId();
  return <div className="ml-one"><ParamButton id={props.id} typed={props.typed} open={open} panel={panel} onClick={() => setOpen(!open)} />{open && <ParamPanel {...props} panel={panel} />}</div>;
}

function ParamButton({ id, typed, open, panel, onClick }: { id: ModelId; typed: Typed; open: boolean; panel: string; onClick: () => void }) {
  const changed = changedText(typed, id);
  return <button type="button" className="ml-param-btn" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={onClick}>Parameters<span className="sr-only"> of {modelInfo(id)!.name}</span>: {changed ? <span className="tape">{changed}</span> : 'automatic'}</button>;
}

function ParamPanel({ id, typed, onTyped, panel, search = true, note }: { id: ModelId; typed: Typed; onTyped: (t: Typed) => void; panel: string; search?: boolean; note?: ReactNode }) {
  const { params, problem } = readParams(typed, id), k = settingsOf(id, params), { name } = modelInfo(id)!, alone = PARAMS[id].some((p) => readChoice(typed, id, p).problem);
  return (
    <div className="ml-panel" id={panel} role="group" aria-label={`Parameters of ${name}`}>
      <h4>{name}</h4>
      <div className="ml-params">{PARAMS[id].map((p) => <ParamField key={p.id} id={id} p={p} typed={typed} onTyped={onTyped} search={search} />)}</div>
      {problem ? !alone && <p className="note" role="status">{problem}</p>
        : search && <p className="small">{k > 1 ? <>{times(k, 'setting')} will be compared inside every training set.</> : 'Nothing is searched for this model: one setting is used everywhere.'}{k > USUAL_SETTINGS && <> That is more than the usual {USUAL_SETTINGS}. It takes longer, and a model that may try more than the others has an advantage that comes from the trying. The limit is {MOST_SETTINGS}.</>}</p>}
      {note && <p className="small muted">{note}</p>}
      <button type="button" className="btn small" disabled={!changedText(typed, id)} onClick={() => onTyped(allAutomatic(typed, id))}>All back to automatic</button>
    </div>
  );
}

function ParamField({ id, p, typed, onTyped, search }: { id: ModelId; p: ParamInfo; typed: Typed; onTyped: (t: Typed) => void; search: boolean }) {
  const own = useId(), before = useRef<Partial<Record<Mode, string>>>({}), { mode, text, values, problem } = readChoice(typed, id, p), set = (m: Mode, t: string) => { before.current[m] = t; onTyped(withChoice(typed, id, p.id, m, t)); };
  const other = mode === 'auto' && PARAMS[id].find((x) => p.not?.includes(x.id) && readChoice(typed, id, x).mode !== 'auto'), modes: { value: Mode; label: string }[] = [{ value: 'auto', label: 'Automatic' }, ...(search && !p.single ? [{ value: 'search' as const, label: 'Search' }] : []), { value: 'fixed', label: 'Fixed' }];
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  return (
    <div className="ml-param" role="group" aria-labelledby={own}>
      <span className="ml-param-name"><b id={own}>{p.label}</b> <Hint label={`What is ${p.label}?`}>{p.what} From {plain(p.min)} to {p.max.toLocaleString('en')}{p.integer ? ', whole numbers only' : ''}.</Hint></span>
      {other ? <small>Not used while “{other.label}” is set.</small> : <>
        <Seg value={mode} options={modes} onChange={(m) => { if (m !== mode) set(m, m === 'auto' ? '' : before.current[m] ?? startText(p, m)); }} />
        {mode === 'auto' ? <small>{search ? p.auto : p.auto.replace(', no search', '')}</small> : <>
          <input type="text" className="input" autoComplete="off" spellCheck={false} aria-label={mode === 'search' ? `${p.label}: values to search, with commas between them` : `${p.label}: value`} aria-invalid={!!problem} aria-describedby={`${own}says`} value={text} onChange={(e) => set(mode, e.target.value)} />
          <small id={`${own}says`} className={problem ? 'ml-wrong-value' : undefined}>{problem ? problem.replace(`${p.label}: `, '').replace(/^./, (c) => c.toUpperCase()) : sorted.length === 1 ? `Uses ${shown(sorted[0])} everywhere, no search.` : `Searches ${listed(sorted.map(shown))}.`}</small>
        </>}
      </>}
    </div>
  );
}

// ---------- settings that all models share ----------
const percent = (v: number) => +(100 * v).toFixed(6);
/** `prevalence` false: another rule chooses the taxa. `rule`: a field of the tab about the taxa; `tests`: its fields about the splits. */
export function SharedFields({ s, change, rule, tests, prevalence = true, shuffled }: { s: Shared; change: (p: Partial<Shared>) => void; rule?: ReactNode; tests: ReactNode; prevalence?: boolean; /** what the shuffles are for */ shuffled: string }) {
  const number = (k: keyof typeof LIMITS, label: string, { scale = 1, step = 1 }: { scale?: number; step?: number } = {}) => <Field label={label}><NumberField label={label} value={+(s[k] * scale).toFixed(6)} min={LIMITS[k][0] * scale} max={LIMITS[k][1] * scale} step={step} onCommit={(v) => change({ [k]: step === 1 && scale === 1 ? Math.round(v) : +(v / scale).toPrecision(10) })} /></Field>;
  return <div className="ml-shared">
    <section><h4>Taxa <Hint>Chosen again in every training set, never on all samples. “At most” keeps the taxa that separate the training groups best by a Wilcoxon test; 0 keeps all.</Hint></h4><div className="fields snug">
      {rule}{number('minMax', 'Reach at least (% in a sample)', { scale: 100, step: 0.05 })}
      {prevalence && number('minPrevalence', 'Found in at least (% of samples)', { scale: 100, step: 5 })}
      {number('top', 'At most (0: all taxa)')}
      <Field label="Abundances"><select value={s.norm} onChange={(e) => change({ norm: e.target.value as Shared['norm'] })}><option value="log.std">Log, standardised</option><option value="clr.std">CLR, standardised</option></select></Field>
    </div></section>
    <section><h4>Splits</h4><div className="fields snug">{tests}{number('seed', 'Random seed')}</div></section>
    <section><h4>Search for the parameters <Hint>Every training set is split again into inner folds. They choose among the settings of a model, and their scores also fit the calibration and the cut. Average precision suits a rare compared group.</Hint></h4><div className="fields snug">
      {number('innerFolds', 'Inner folds')}
      <Field label="Best means"><select value={s.tuneBy} onChange={(e) => change({ tuneBy: e.target.value as Shared['tuneBy'] })}><option value="auroc">Highest AUROC</option><option value="ap">Highest average precision</option></select></Field>
      <Field label="Class weights"><select value={s.classWeight} onChange={(e) => change({ classWeight: e.target.value as Shared['classWeight'] })}><option value="none">None</option><option value="balanced">Balanced</option></select></Field>
    </div></section>
    <section><h4>Probabilities and importance <Hint>Distances of an SVM are no probabilities, and votes of a forest are often too timid. Platt scaling turns them into probabilities with scores of left-out training samples. {shuffled}</Hint></h4><div className="fields snug">
      <Field label="Platt scaling"><select value={s.calibration} onChange={(e) => change({ calibration: e.target.value as EvaluateOptions['calibration'] })}><option value="auto">Where it is needed</option><option value="platt">For all models</option><option value="own">Only for SVMs</option></select></Field>
      <Field label="Positive from a probability of"><select value={s.threshold} onChange={(e) => change({ threshold: e.target.value as Shared['threshold'] })}><option value="half">0.5</option><option value="balanced">The best cut in training</option><option value="own">My own choice</option></select></Field>
      {s.threshold === 'own' && number('cut', 'Probability', { step: 0.05 })}
      {number('shuffles', 'Shuffles for importance')}
      {number('draws', 'Draws for the intervals', { step: 100 })}
    </div></section>
  </div>;
}
/** The closed line of these settings: what differs from the start, else the two that matter most. */
export const sharedText = (s: Shared, prevalence = true) => [s.minMax !== 0.001 && `taxa that reach ${percent(s.minMax)}%`, prevalence && `taxa in at least ${percent(s.minPrevalence)}% of the training samples`, s.top && `at most ${s.top} taxa`, s.norm === 'clr.std' && 'CLR abundances', s.classWeight === 'none' ? 'no class weights' : 'balanced class weights', s.innerFolds !== 5 && `${s.innerFolds} inner folds`,
  s.tuneBy === 'ap' && 'searched by average precision', s.calibration === 'platt' ? 'Platt scaling for all' : s.calibration === 'own' && 'Platt scaling only for SVMs', s.threshold === 'balanced' ? 'best cut in training' : s.threshold === 'own' && `cut at ${s.cut}`, `seed ${s.seed}`].filter(Boolean).join(', ');

// ---------- what the training sets chose ----------
/** Values and in how many training sets each was chosen. A penalty of the automatic path is another number in every training set, so only its range says something. */
export function ChosenTable({ runs, params = {} }: { runs: (Pick<ModelRun, 'id' | 'folds'> & { /** other than that of the model */ label?: string })[]; params?: EvaluateOptions['params'] }) {
  const called = (r: (typeof runs)[number]) => r.label ?? modelInfo(r.id)!.name, rows = runs.flatMap((r) => chosenValues(r, params[r.id]).map((c) => ({ ...c, model: called(r), sets: r.folds.length }))), several = runs.length > 1, hints = rows.filter((c) => c.hint);
  return <>
    <div className="scroll"><table className="data ml-chosen-values" data-nosort><thead><tr>{several && <th>Model</th>}<th>Parameter</th><th>Chosen in training</th></tr></thead>
      <tbody>{rows.map((c, i) => { const wide = c.values.length > 6 || (c.values.length > 2 && c.values.every((v) => v.folds === 1)), all = c.values.flatMap((v) => new Array<number>(v.folds).fill(v.value));
        return <tr key={`${c.model} ${c.id}`}>{several && <td>{c.model !== rows[i - 1]?.model && <b>{c.model}</b>}</td>}<td>{c.label}</td>
          <td>{!c.searched && c.values.length === 1 ? <>{plain(c.values[0].value)} <small>not searched</small></> : wide ? <>{plain(median(all))} <small>median; {plain(c.values[0].value)} to {plain(c.values[c.values.length - 1].value)} in {c.sets} training sets</small></>
            : c.values.map((v) => <span key={v.value} className="ml-value">{plain(v.value)} <small>in {v.folds} of {c.sets}</small> </span>)}</td></tr>; })}</tbody></table></div>
    {hints.length > 0 && <ul className="ml-reasons small">{hints.map((c) => <li key={`${c.model} ${c.id}`}>{several && <b>{c.model}. </b>}{c.label}: {c.hint}</li>)}</ul>}
  </>;
}
