// Navigation. The path across the top is the menu: five numbered steps in the order of an analysis, then the specialist
// topics. The rail on the left lists the pages of the open step and the sections of the open page. Every page ends with
// one way back and one way on.
import { useEffect, useId, useRef, useState } from 'react';
import type { Dataset } from '../lib/core/types';
import { MORE, STEPS, moduleHasData, neighbours, parentOf, viewOf, workspaceOf, type NavGroup, type TabId } from './navigation';
import type { StepState } from './steps';
import type { Sections } from './useSections';

type Goto = (t: TabId) => void;
const MARK = { seen: '✓', warn: '!' } as const;
const MARK_TEXT = { todo: '', seen: ', opened', warn: ', needs attention' } as const;
const pages = (g: NavGroup) => g.tabs.filter((t) => !t.parent);

export function StepPath({ tab, goto, states }: { tab: TabId; goto: Goto; states: Record<string, StepState> }) {
  const group = workspaceOf(tab), inMore = MORE.some((g) => g.id === group?.id);
  return (
    <nav className="path" aria-label="Steps">
      <ol>
        {STEPS.map((g) => {
          const s = states[g.id], on = g.id === group?.id;
          return (
            <li key={g.id}>
              <button className={`path-step ${s.mark}${on ? ' on' : ''}`} aria-current={on ? 'step' : undefined} aria-label={`Step ${g.step}: ${g.label}${MARK_TEXT[s.mark]}`} title={g.blurb} onClick={() => goto(g.tabs[0].id)}>
                <span className="path-n" aria-hidden>{s.mark === 'todo' ? g.step : MARK[s.mark]}</span>
                <span className="path-text"><b>{g.label}</b><small>{s.note}</small></span>
              </button>
            </li>
          );
        })}
      </ol>
      <MoreMenu tab={tab} goto={goto} on={inMore} />
    </nav>
  );
}

/** The specialist topics with all their pages, in one panel under the path. */
function MoreMenu({ tab, goto, on }: { tab: TabId; goto: Goto; on: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => setOpen(false), [tab]);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>('.more-panel button')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', outside); document.removeEventListener('focusin', outside); };
  }, [open]);
  return (
    <div className="more" ref={box}>
      <button ref={button} className={'path-step path-more' + (on ? ' on' : '')} aria-label="More analyses" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span className="path-text"><b>More<span className="wide"> analyses</span></b><small>{on ? workspaceOf(tab)?.label : 'Networks, genomes, viruses, time'}</small></span><Chevron />
      </button>
      {open && <div className="more-panel" id={id}><Topics goto={goto} tab={tab} /></div>}
    </div>
  );
}

/** Specialist topics and their pages; also used on the home page. */
export function Topics({ goto, tab }: { goto: Goto; tab?: TabId }) {
  return (
    <div className="topics">
      {MORE.map((g) => (
        <section key={g.id} aria-label={g.label}>
          <h3>{g.label}</h3>
          {pages(g).map((t) => <button key={t.id} aria-current={tab && parentOf(tab) === t.id ? 'page' : undefined} onClick={() => goto(t.id)}><b>{t.label}</b><small>{t.blurb}</small></button>)}
        </section>
      ))}
    </div>
  );
}

export const Chevron = () => <svg className="chevron" viewBox="0 0 16 16" width="14" height="14" aria-hidden><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** Whether the open step has more than one page to choose from. */
export const hasRail = (tab: TabId) => { const g = workspaceOf(tab); return !!g && g.id !== 'help' && (MORE.some((m) => m.id === g.id) || pages(g).length > 1); };

export function PageRail({ tab, goto, data, sections }: { tab: TabId; goto: Goto; data: Dataset; sections: Sections }) {
  const group = workspaceOf(tab)!, page = parentOf(tab);
  const groups = group.step ? [group] : MORE;
  // the list of topics is taller than a laptop screen: the open page is brought into its view, without moving the page
  const rail = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = rail.current, on = nav?.querySelector<HTMLElement>('[aria-current=page]');
    if (nav && on) nav.scrollTop += on.getBoundingClientRect().top - nav.getBoundingClientRect().top - nav.clientHeight / 3;
  }, [page]);
  return (
    <nav className="rail" ref={rail} aria-label={group.step ? `Pages of ${group.label}` : 'More analyses'}>
      <label className="rail-select">Page <select value={page} onChange={(e) => goto(e.target.value as TabId)}>
        {groups.length > 1 ? groups.map((g) => <optgroup key={g.id} label={g.label}>{pages(g).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</optgroup>)
          : pages(group).map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select></label>
      {groups.map((g) => (
        <div key={g.id} className="rail-group">
          {groups.length > 1 && <p className="rail-title">{g.label}</p>}
          <ul aria-label={groups.length > 1 ? g.label : undefined}>
            {pages(g).map((t) => (
              <li key={t.id}>
                <button className="rail-page" title={t.blurb} aria-current={page === t.id ? 'page' : undefined} onClick={() => goto(t.id)}>
                  {t.label}{!moduleHasData(t.id, data) && <small>needs its own file</small>}
                </button>
                {page === t.id && sections.items.length > 0 && (
                  <ul className="rail-sections" aria-label="On this page">
                    {sections.items.map((s, i) => <li key={i}><button aria-current={i === sections.current ? 'true' : undefined} onClick={() => sections.jump(i)}><span>{s.label}</span></button></li>)}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function StepFooter({ tab, goto }: { tab: TabId; goto: Goto }) {
  const { back, next } = neighbours(tab);
  if (!back && !next) return null;
  const name = (t: TabId) => { const g = workspaceOf(t); return g?.tabs[0].id === t ? g.label : viewOf(t).label; };
  return (
    <nav className="step-footer" aria-label="Previous and next step">
      {back ? <button className="btn" onClick={() => goto(back)}>Back: {name(back)}</button> : <span />}
      {next && <button className="btn primary next" onClick={() => goto(next)}><b>Next: {name(next)}</b><small>{viewOf(next).blurb}</small></button>}
    </nav>
  );
}
