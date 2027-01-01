// The question before another dataset takes the place of an analysis with unsaved work, and the frame that the dialogs of
// this folder share. Nothing here discards anything: the answer goes to the caller.
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import type { Answer, Question } from './types';
import './workspace.css';

const count = (n: number, one: string) => `${n.toLocaleString('en')} ${n === 1 ? one : one + 's'}`;
export const sizeText = (samples: number, features: number) => `${count(samples, 'sample')}, ${count(features, 'feature')}`;

/** A native modal dialog. Escape dismisses it, a click outside does not. The focus goes in, stays in, and returns to where it was. */
export function Modal({ title, className = '', busy, onDismiss, children }: { title: string; className?: string; busy?: boolean; onDismiss: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => {
    const d = box.current!, back = document.activeElement as HTMLElement | null;
    d.showModal();
    (d.querySelector<HTMLElement>('[data-first]') ?? d.querySelector<HTMLElement>('h2'))?.focus();
    return () => { d.close(); if (back?.isConnected) back.focus(); };
  }, []);
  const dismiss = () => { if (!busy) onDismiss(); };
  const onKeyDown = (e: KeyboardEvent<HTMLDialogElement>) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dismiss(); }
    if (e.key !== 'Tab') return;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('button, input, select, summary, a[href]')].filter((x) => x.offsetParent && !(x as HTMLButtonElement).disabled);
    const end = e.shiftKey ? all[0] : all[all.length - 1], from = document.activeElement;
    if (all.length && (from === end || (e.shiftKey && from?.tagName === 'H2'))) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus(); }
  };
  return (
    <dialog ref={box} className={`ws-dialog ${className}`} aria-labelledby={id} aria-busy={busy || undefined} onKeyDown={onKeyDown}
      onCancel={(e) => { if (e.target !== e.currentTarget) return; e.preventDefault(); dismiss(); }}
      // a browser can close a dialog whatever the page says; then the answer is the same, or the dialog comes back
      onClose={() => { if (!box.current || box.current.open) return; if (busy) box.current.showModal(); else onDismiss(); }}>
      <h2 id={id} tabIndex={-1}>{title}</h2>
      {children}
    </dialog>
  );
}

/** "settings, 2 branches and edited report text"; of a long list the first four */
export function listChanges(all: readonly { text: string }[]) {
  const words = all.length > 5 ? [...all.slice(0, 4).map((c) => c.text), `${all.length - 4} more`] : all.map((c) => c.text);
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

export function SwitchDialog({ question: q, onAnswer, busy = false }: { question: Question; onAnswer: (a: Answer) => void; busy?: boolean }) {
  // aria-disabled keeps the focus on the button that was pressed
  const button = (answer: Answer, text: string, more: { className: string; 'data-first'?: boolean }) =>
    <button type="button" {...more} aria-disabled={busy || undefined} onClick={() => { if (!busy) onAnswer(answer); }}>{text}</button>;
  return (
    <Modal title="You have an analysis in progress" className="switch" busy={busy} onDismiss={() => onAnswer('cancel')}>
      <div className="switch-open">
        <b>{q.open.name}</b>
        <span>{sizeText(q.open.samples, q.open.features)}</span>
        {q.changes.length > 0 && <span>Not saved yet: {listChanges(q.changes)}.</span>}
      </div>
      <p><b>{q.incoming}</b> will take its place. Save your analysis first?</p>
      {q.problem && <p className="note" role="alert"><b>The analysis was not saved.</b> {q.problem} It is still open and unchanged, so you can try again.</p>}
      <p className="ws-small">{q.recoverable
        ? 'Without saving, it stays in the memory of this tab until you load something else, or close or reload the tab.'
        : 'These data are too large to be kept in memory. After the switch, only a session file brings this analysis back.'}</p>
      <div className={q.elsewhere ? 'switch-actions' : 'switch-actions three'}>
        {button('save', busy ? 'Saving…' : 'Save and continue', { className: 'btn primary', 'data-first': true })}
        {q.elsewhere && button('elsewhere', 'Open in another tab', { className: 'btn' })}
        {button('discard', 'Continue without saving', { className: 'btn quiet' })}
        {button('cancel', 'Cancel', { className: 'btn quiet' })}
      </div>
      <p className="ws-small">A session file holds all data and metadata, which can include clinical information.{q.changes.some((c) => c.part === 'results') && ' Finished calculations are not in it: their settings are, and you run them again.'}</p>
    </Modal>
  );
}
