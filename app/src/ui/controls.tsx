// Small form controls shared across the app.
import type { ReactNode } from 'react';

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
  return (
    <div className="field">
      <label title={props.hint}>{props.label}</label>
      {props.children}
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
