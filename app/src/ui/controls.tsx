// Small form controls shared across the app.
import { useId, isValidElement, cloneElement, type KeyboardEvent, type ReactNode } from 'react';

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

export function Field(props: { label: string; children: ReactNode; hint?: string }) {
  const id = useId();
  const el = props.children;
  const control = isValidElement<{id?: string}>(el) && typeof el.type === 'string' && ['input','select','textarea'].includes(el.type);
  return (
    <div className="field">
      <label htmlFor={control ? el.props.id ?? id : undefined} title={props.hint}>{props.label}</label>
      {control ? cloneElement(el, {id: el.props.id ?? id}) : el}
    </div>
  );
}

/** "all · none" links for a group of checkboxes or chips (extra links, e.g. invert or auto, can be added) */
export function AllNone({ onAll, onNone, extra }: { onAll: () => void; onNone?: () => void; extra?: { label: string; on: () => void; title?: string }[] }) {
  return (
    <span className="all-none">
      <button type="button" className="link-btn" onClick={onAll} title="Select all">all</button>
      {onNone && <><span aria-hidden> · </span><button type="button" className="link-btn" onClick={onNone} title="Select none">none</button></>}
      {extra?.map((x) => <span key={x.label}><span aria-hidden> · </span><button type="button" className="link-btn" onClick={x.on} title={x.title}>{x.label}</button></span>)}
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
