// Progress bar for a background computation, with a cancel button. Start and finish are announced by useTask.
import { MovingMark } from './Loading';

export function TaskProgress({ label, progress, onCancel, compact }: { label: string; progress: number; onCancel?: () => void; compact?: boolean }) {
  const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);
  return (
    <div className={'task-progress' + (compact ? ' compact' : '')}>
      {!compact && <MovingMark />}
      <span className="small">{label}… {pct}%</span>
      <div className="progress" style={{ flex: 1, minWidth: 80 }} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: `${pct}%` }} /></div>
      {onCancel && <button className="btn small" onClick={onCancel}>Cancel</button>}
    </div>
  );
}
