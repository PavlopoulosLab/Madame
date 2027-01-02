import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import './modal.css';

/** A native modal dialog. Escape dismisses it, a click outside only with `onOutside`. The focus goes in, stays in, and returns to where it was. */
export function Modal({ title, className = '', busy, onDismiss, onOutside, close, children }: { title: string; className?: string; busy?: boolean; onDismiss: () => void; /** a click beside it, where nothing can be lost */ onOutside?: () => void; /** text of a button beside the title */ close?: string; children: ReactNode }) {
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
      onPointerDown={(e) => { if (!onOutside || e.target !== e.currentTarget) return; const r = e.currentTarget.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onOutside(); }}
      onCancel={(e) => { if (e.target !== e.currentTarget) return; e.preventDefault(); dismiss(); }}
      // a browser can close a dialog whatever the page says; then the answer is the same, or the dialog comes back
      onClose={() => { if (!box.current || box.current.open) return; if (busy) box.current.showModal(); else onDismiss(); }}>
      {close ? <div className="explain-head"><h2 id={id} tabIndex={-1}>{title}</h2><button type="button" className="btn small" onClick={dismiss}>{close}</button></div> : <h2 id={id} tabIndex={-1}>{title}</h2>}
      {children}
    </dialog>
  );
}
