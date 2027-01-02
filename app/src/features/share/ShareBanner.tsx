// The message at the top of the page after a shared link or a session was opened
import './share.css';

export interface ShareNotice {
  /** 'ask': the data of the link come from outside, and nothing is asked there before the user agrees. 'changed': they are not those of the sender */
  kind: 'ask' | 'opened' | 'changed' | 'settings-only' | 'error' | 'delete-offer' | 'deleted';
  text: string;
  snapshot?: { id: string; token: string };
  /** what the user can do about it */
  action?: { label: string; /** the label in full, when it is shortened */ title?: string; /** it brings this open analysis back, so it goes when that one is closed */ restores?: number; run: () => void };
}

const WARNING = new Set<ShareNotice['kind']>(['error', 'changed', 'settings-only', 'delete-offer']);

export function ShareBanner({ notice, onClose, onApply, onDelete }: { notice: ShareNotice; onClose: () => void; onApply?: () => void; onDelete?: () => void }) {
  const { action } = notice;
  return (
    <div className="share-banner">
      <div className={WARNING.has(notice.kind) ? 'note' : 'note info'} role="status">
        <span>{notice.text}</span>
        <span className="share-banner-actions">
          {action && <button className={notice.kind === 'ask' ? 'btn small primary' : 'btn small'} aria-label={action.title} title={action.title} onClick={action.run}>{action.label}</button>}
          {notice.kind === 'settings-only' && onApply && <button className="btn small" onClick={onApply}>Apply shared settings to the current data</button>}
          {notice.kind === 'delete-offer' && onDelete && <button className="btn small" onClick={onDelete}>Delete this snapshot</button>}
          <button className="btn small" onClick={onClose}>{notice.kind === 'ask' ? 'Cancel' : 'Dismiss'}</button>
        </span>
      </div>
    </div>
  );
}
