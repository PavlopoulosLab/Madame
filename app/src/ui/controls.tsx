// Small form controls shared across the app.
import type { ReactNode } from 'react';

export function Seg<T extends string>(props: { value: T; options: readonly T[] | { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {props.options.map((o) => {
        const v = typeof o === 'string' ? o : o.value;
        const l = typeof o === 'string' ? o : o.label;
        return <button key={v} className={v === props.value ? 'on' : ''} onClick={() => props.onChange(v)}>{l}</button>;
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
