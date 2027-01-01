// The small button beside "Load": the same study in a tab of its own, so that the open analysis stays as it is.
import { announce } from '../../lib/announce';
import type { DatasetRef } from '../../lib/core/types';
import type { TabId } from '../navigation';
import { addressOf, openInNewTab } from './elsewhere';

/** Draws nothing for data that another tab cannot open by itself. `name`: of the study, for the accessible name. */
export function OpenElsewhere({ data, tab, name, disabled }: { data: DatasetRef; tab?: TabId; name: string; disabled?: boolean }) {
  if (!addressOf(data, tab)) return null;
  return <button type="button" className="btn small" style={{ whiteSpace: 'nowrap' }} disabled={disabled} aria-label={`Open in another tab: ${name}`} title="Open in another tab. The analysis in this tab stays open."
    onClick={() => { if (!openInNewTab(data, tab)) announce('The browser did not open another tab. Allow pop-up windows for this page and try again.'); }}>New tab ↗</button>;
}
