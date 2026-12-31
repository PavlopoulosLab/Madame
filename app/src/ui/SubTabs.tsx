// Tabs inside a page, for sections that are alternatives: another method or another question on the same data.
// A panel is built when it is first opened and then kept, so that a finished calculation is still there on the way back.
import { Fragment, useId, useState, type ReactNode } from 'react';
import { navigateTabs } from './controls';

export interface SubTab { id: string; label: string; content: ReactNode }
/** the last choice on each page, until the page is reloaded */
const chosen = new Map<string, string>();

export function SubTabs({ name, label, tabs }: { name: string; label: string; tabs: (SubTab | false | null | undefined)[] }) {
  const list = tabs.filter((t): t is SubTab => !!t), id = useId();
  const [pick, setPick] = useState(() => chosen.get(name) ?? '');
  const open = (list.find((t) => t.id === pick) ?? list[0])?.id;
  const [seen, setSeen] = useState<string[]>([]);
  if (open && !seen.includes(open)) setSeen([...seen, open]);
  if (list.length < 2) return <Fragment>{list[0]?.content}</Fragment>;
  return (
    <div className="subtabs">
      <div className="subtab-list" role="tablist" aria-label={label} onKeyDown={navigateTabs}>
        {list.map((t) => <button key={t.id} type="button" role="tab" id={`${id}${t.id}`} aria-controls={`${id}${t.id}-panel`} aria-selected={t.id === open} tabIndex={t.id === open ? 0 : -1}
          onClick={() => { chosen.set(name, t.id); setPick(t.id); }}>{t.label}</button>)}
      </div>
      {list.map((t) => (t.id === open || seen.includes(t.id)) && <div key={t.id} className="subtab" role="tabpanel" id={`${id}${t.id}-panel`} aria-labelledby={`${id}${t.id}`} hidden={t.id !== open}>{t.content}</div>)}
    </div>
  );
}
