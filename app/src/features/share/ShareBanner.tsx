// The message at the top of the page after a shared link or a session was opened
import './share.css';

export interface ShareNotice {
  kind: 'loading' | 'opened' | 'settings-only' | 'error' | 'delete-offer' | 'deleted';
  text: string;
  snapshot?: { id: string; token: string };
}

export function ShareBanner({ notice, onClose, onApply, onDelete }: { notice: ShareNotice; onClose: () => void; onApply?: () => void; onDelete?: () => void }) {
  const cls = notice.kind === 'error' || notice.kind === 'settings-only' || notice.kind === 'delete-offer' ? 'note' : 'note info';
  return (
    <div className="share-banner">
      <div className={cls} role="status">
        <span>{notice.text}</span>
        <span className="share-banner-actions">
          {notice.kind === 'settings-only' && onApply && <button className="btn small" onClick={onApply}>Apply shared settings to the current data</button>}
          {notice.kind === 'delete-offer' && onDelete && <button className="btn small" onClick={onDelete}>Delete this snapshot</button>}
          {notice.kind !== 'loading' && <button className="btn small" onClick={onClose}>Dismiss</button>}
        </span>
      </div>
    </div>
  );
}
