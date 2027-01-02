// "What identifies the study?": the one control for it, on every page that works across studies. The choice is shared, so the page
// that asks second already knows. Other ways to get studies (those of the Meta-analysis page) stand in the same list.
import type { StudyIdentity } from '../../app/studyIdentity';
import { CAVEAT, KIND_LABEL, NO_STUDIES, SPLIT_KINDS, type SplitKind } from '../../lib/core/studyIdentity';
import { Field, Hint } from '../../ui';
import './studyField.css';

/** `others`: entries of the list that are no fields; `other` is the one in use, '' for none, and `onOther` hears '' when a field is chosen. `kind`: what the studies of such an entry are. */
export function StudyField({ id, others = [], other = '', onOther, kind = 'study' }: { id: StudyIdentity; others?: { value: string; label: string }[]; other?: string; onOther?: (v: string) => void; kind?: SplitKind }) {
  const { fields, now, suggestion, chosen, choose } = id, used = other ? null : now, unit = other ? kind : now?.kind ?? 'study';
  const take = (v: string) => { const own = others.some((o) => o.value === v); onOther?.(own ? v : ''); if (!own) choose(v); };
  return <div className="study-field">
    {!other && chosen && !fields.includes(chosen.field) && <p className="note info" role="status">{chosen.field} does not split the samples of this comparison into two parts with both groups.</p>}
    {!other && !now && suggestion && <div className="note info study-ask" role="status"><span>The field <b>{suggestion}</b> is named like a study. Does each value stand for an independent study?</span>
      <button type="button" className="btn" onClick={() => take(suggestion)}>Yes, use {suggestion}</button></div>}
    {!other && !now && !suggestion && <p className="note" role="status">{NO_STUDIES}</p>}
    {fields.length + others.length > 0 && <div className="fields">
      <Field label="What identifies the study?"><select value={other || (now?.field ?? '')} onChange={(e) => take(e.target.value)}>
        {!other && !now && <option value="">Choose a field</option>}
        {fields.map((f) => <option key={f} value={f}>{f}</option>)}{others.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>
      {used && <Field label="What is it?"><select value={used.kind} onChange={(e) => choose(used.field, e.target.value as SplitKind)}>{SPLIT_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></Field>}
      <Hint label="What counts as a study">Independent studies have their own participants, laboratory work and protocol. Centres, batches and countries can be parts of one study. Sex, age classes and disease subtypes are subgroups. The choice holds for these data on every page, and the results are named after it.</Hint>
    </div>}
    {(used || other) && CAVEAT[unit] && <p className="small study-caveat">{CAVEAT[unit]}</p>}
  </div>;
}
