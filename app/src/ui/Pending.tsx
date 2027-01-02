// A calculation that starts by itself: its progress, and one button that cancels it or starts it again. It is the same
// button in both states, so keyboard focus stays on it.
import type { TaskState } from '../workers/useTask';
import { MovingMark } from './Loading';
import { TaskProgress } from './TaskProgress';

export function Pending({ task, label, action = 'Start' }: { /** what the button does */ action?: string; task: Pick<TaskState<unknown>, 'busy' | 'progress' | 'error' | 'run' | 'cancel'>; label: string }) {
  return (
    <>
      <div className="row" style={{ alignItems: 'center' }}>
        <button type="button" className="btn small" onClick={task.busy ? task.cancel : task.run}>{task.busy ? 'Cancel' : action}</button>
        {task.busy ? <><MovingMark /><TaskProgress label={label} progress={task.progress} compact /></> : <span className="small muted">{label}</span>}
      </div>
      {task.error && <div className="note" role="alert">{task.error}</div>}
    </>
  );
}
