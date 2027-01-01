// Small form controls shared across the app.
import { useEffect, useId, useState, isValidElement, cloneElement, type KeyboardEvent, type ReactNode } from 'react';

export function Seg<T extends string>(props: { value: T; options: readonly T[] | { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="group">
      {props.options.map((o) => {
        const v = typeof o === 'string' ? o : o.value;
        const l = typeof o === 'string' ? o : o.label;
        return <button key={v} type="button" className={v === props.value ? 'on' : ''} aria-pressed={v === props.value} onClick={() => props.onChange(v)}>{l}</button>;
      })}
    </div>
  );
}

export function Field(props: { label: string; children: ReactNode; hint?: string; size?: 'wide' | 'narrow' }) {
  const id = useId();
  const el = props.children;
  const control = isValidElement<{id?: string}>(el) && (el.type === NumberField || (typeof el.type === 'string' && ['input','select','textarea'].includes(el.type)));
  return (
    <div className={'field' + (props.size ? ' ' + props.size : '')} {...(control ? {} : { role: 'group', 'aria-labelledby': id })}>
      <label id={control ? undefined : id} htmlFor={control ? el.props.id ?? id : undefined} title={props.hint}>{props.label}</label>
      {control ? cloneElement(el, {id: el.props.id ?? id}) : el}
    </div>
  );
}

/** How a method works, what it assumes and whom to cite: closed, so that the controls and the result come first. */
export const About = ({ children, title = 'How this works' }: { children: ReactNode; title?: string }) =>
  <details className="about"><summary>{title}</summary><div>{children}</div></details>;

/** A section without content yet: what is missing in one sentence, and the buttons that add it. */
export const Empty = ({ text, children }: { text: ReactNode; children?: ReactNode }) =>
  <div className="empty"><p>{text}</p>{children && <div className="row">{children}</div>}</div>;

/** "all none" links for a group of checkboxes or chips (extra links, e.g. invert or auto, can be added) */
export function AllNone({ onAll, onNone, extra }: { onAll: () => void; onNone?: () => void; extra?: { label: string; on: () => void; title?: string }[] }) {
  return (
    <span className="all-none">
      <button type="button" className="link-btn" onClick={onAll} title="Select all">all</button>
      {onNone && <> <button type="button" className="link-btn" onClick={onNone} title="Select none">none</button></>}
      {extra?.map((x) => <span key={x.label}> <button type="button" className="link-btn" onClick={x.on} title={x.title}>{x.label}</button></span>)}
    </span>
  );
}

/** Roving keyboard focus for horizontal tab lists with automatic activation. */
export function navigateTabs(e: KeyboardEvent<HTMLElement>) {
  const tabs = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button[role=tab]:enabled'));
  const i = tabs.indexOf(e.target as HTMLButtonElement);
  if (i < 0) return;
  const next = {
    ArrowRight: (i+1)%tabs.length, ArrowLeft: (i+tabs.length-1)%tabs.length,
    Home: 0, End: tabs.length-1
  }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  tabs[next].focus();
  tabs[next].click();
}

/** Number box that applies its value on Enter or when it loses focus, so half-typed numbers never reach the analysis. */
export function NumberField({ value, onCommit, min, max, step, disabled, id, label }: { value: number; onCommit: (v: number) => void; min?: number; max?: number; step?: number; disabled?: boolean; id?: string; label?: string }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]); // restored settings or a new dataset
  const commit = () => {
    const v = Number(draft);
    if (!draft.trim() || !Number.isFinite(v) || (min !== undefined && v < min) || (max !== undefined && v > max)) { setDraft(String(value)); return; }
    if (v !== value) onCommit(v);
  };
  return <input id={id} aria-label={label} type="number" min={min} max={max} step={step} disabled={disabled} value={draft}
    onChange={(e) => setDraft(e.target.value)} onBlur={commit}
    onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setDraft(String(value)); }} />;
}

/** The first cell's text of a clickable table row, as a real button: keyboard and screen-reader users can select the row. */
export function RowButton({ children, pressed, expanded, onClick, title }: { children: ReactNode; pressed?: boolean; expanded?: boolean; onClick: () => void; title?: string }) {
  return <button type="button" className="row-btn" aria-pressed={pressed} aria-expanded={expanded} title={title}
    onClick={(e) => { e.stopPropagation(); onClick(); }}>{children}</button>;
}
