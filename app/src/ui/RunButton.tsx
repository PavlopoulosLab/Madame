// The button that starts a calculation also cancels it: it stays the same element, so keyboard focus is not lost.
import type { ReactNode } from 'react';

export function RunButton({ task, children, disabled, className = 'btn' }: { task: { busy: boolean; run: () => void; cancel: () => void }; children: ReactNode; disabled?: boolean; className?: string }) {
  return <button type="button" className={className} disabled={disabled && !task.busy} onClick={task.busy ? task.cancel : task.run}>{task.busy ? 'Cancel' : children}</button>;
}
