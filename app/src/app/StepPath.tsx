// Navigation. The path across the top is the menu: five numbered steps in the order of an analysis, then the specialist
// topics. The rail on the left lists the pages of the open step and the sections of the open page. Every page ends with
// one way back and one way on.
import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { fold } from './Folds';
import { ICON } from './icons';
import { MORE, STEPS, neighbours, parentOf, viewOf, workspaceOf, type NavGroup, type TabDef, type TabId } from './navigation';
import type { Need } from './needs';
import { useNarrow } from '../ui/useNarrow';
import { spoken, type StepState } from './steps';
import { usePopover } from './usePopover';
import type { Sections } from './useSections';

type Goto = (t: TabId) => void;
/** What a page still needs, or null; see needs.ts. */
export type NeedOf = (t: TabId) => Need | null;
const pages = (g: NavGroup) => g.tabs.filter((t) => !t.parent);
/** the pages of a group in the parts that its small headings make; those without a heading come first */
const parts = (g: NavGroup) => pages(g).reduce<{ under?: string; list: TabDef[] }[]>((all, t) => {
  const last = all[all.length - 1];
  if (last && last.under === t.under) last.list.push(t); else all.push({ under: t.under, list: [t] });
  return all;
}, []);

export function StepPath({ tab, goto, states, need, find }: { tab: TabId; goto: Goto; states: Record<string, StepState>; need: NeedOf; find: () => void }) {
  const group = workspaceOf(tab), inMore = MORE.some((g) => g.id === group?.id);
  return (
    <nav className="path" aria-label="Steps">
      <ol>
        {STEPS.map((g) => {
          const s = states[g.id], on = g.id === group?.id;
          return (
            <li key={g.id}>
              <button className={`path-step${s.visited ? ' visited' : ''}${on ? ' on' : ''}`} aria-current={on ? 'step' : undefined} aria-label={`Step ${g.step}: ${g.label}${spoken(s, on)}`} title={`${g.blurb}${s.note ? `. ${s.note}` : ''}`} onClick={() => goto(g.tabs[0].id)}>
                <span className="path-n" aria-hidden>{g.step}{s.badge && <i className={s.badge}>{s.badge === 'passed' && '✓'}</i>}</span>
                <span className="path-text"><Name long={g.label} short={g.short} /><small>{s.note}</small></span>
              </button>
            </li>
          );
        })}
      </ol>
      <MoreMenu tab={tab} goto={goto} on={inMore} need={need} find={find} />
    </nav>
  );
}

/** The full name, and a shorter one for phones, where all steps stay readable side by side. */
const Name = ({ long, short }: { long: string; short?: string }) => <b>{short ? <><span className="long">{long}</span><span className="short">{short}</span></> : long}</b>;

/** The specialist topics with all their pages, in one panel under the path. */
function MoreMenu({ tab, goto, on, need, find }: { tab: TabId; goto: Goto; on: boolean; need: NeedOf; find: () => void }) {
  const { open, setOpen, box, button } = usePopover(), id = useId();
  useEffect(() => setOpen(false), [tab, setOpen]);
  return (
    <div className="more" ref={box}>
      <button ref={button} className={'path-step path-more' + (on ? ' on' : '')} aria-label="Advanced analyses" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span className="path-text"><Name long="Advanced analyses" short="Advanced" /><small>{on ? workspaceOf(tab)?.label : 'Specialist topics'}</small></span><Chevron />
      </button>
      {open && <div className="more-panel" id={id} data-panel>
        {/* on a phone the pages are folded into their topics: search finds them at once */}
        <button type="button" className="btn more-find" onClick={() => { setOpen(false); button.current?.focus({ preventScroll: true }); find(); }}>{ICON.find}Find a page or an analysis</button>
        <Topics goto={(t) => { setOpen(false); button.current?.focus({ preventScroll: true }); goto(t); }} tab={tab} need={need} /></div>}
    </div>
  );
}

/** Specialist topics and their pages, in columns; on a phone one topic is open at a time. `brief`, for the home page: the names alone. */
export function Topics({ goto, tab, need, brief }: { goto: Goto; tab?: TabId; need: NeedOf; brief?: boolean }) {
  const narrow = useNarrow(), id = useId();
  const [shown, setShown] = useState<string | null>(() => (MORE.find((g) => g.tabs.some((t) => t.id === tab)) ?? MORE[0]).id);
  return (
    <div className="topics">
      {MORE.map((g) => { const open = !narrow || shown === g.id; return (
        <section key={g.id} aria-label={g.label}>
          <h3>{narrow ? <button type="button" aria-expanded={open} aria-controls={id + g.id} onClick={() => setShown(open ? null : g.id)}>{g.label}<Chevron /></button> : g.label}</h3>
          <div id={id + g.id} hidden={!open}>
            {g.tabs.map((t) => { const n = need(t.id); return (
              <button key={t.id} type="button" aria-current={tab === t.id ? 'page' : undefined} title={brief ? t.blurb : undefined} onClick={() => goto(t.id)}><b>{t.label}</b>{!brief && <small>{t.blurb}</small>}{!brief && n && <small className="need">{n.text}</small>}</button>
            ); })}
          </div>
        </section>
      ); })}
      {!brief && <p className="topics-note">Every page opens, says what to add, and has an example to try.</p>}
    </div>
  );
}

export const Chevron = () => <svg className="chevron" viewBox="0 0 16 16" width="14" height="14" aria-hidden><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;

/** Whether the open step has more than one page to choose from. */
export const hasRail = (tab: TabId) => { const g = workspaceOf(tab); return !!g && g.id !== 'help' && (MORE.some((m) => m.id === g.id) || pages(g).length > 1); };

export function PageRail({ tab, goto, need, sections }: { tab: TabId; goto: Goto; need: NeedOf; sections: Sections }) {
  const group = workspaceOf(tab)!, page = parentOf(tab);
  const groups = group.step ? [group] : MORE;
  // the list of topics is taller than a laptop screen: the open page is brought into its view, without moving the page
  const rail = useRef<HTMLElement>(null);
  const { open, setOpen, box, button } = usePopover(), id = useId();
  useEffect(() => setOpen(false), [tab, setOpen]);
  useEffect(() => {
    const nav = rail.current, on = nav?.querySelector<HTMLElement>('[aria-current=page]');
    if (nav && on) nav.scrollTop += on.getBoundingClientRect().top - nav.getBoundingClientRect().top - nav.clientHeight / 3;
  }, [page]);
  return (
    <nav className="rail" ref={rail} aria-label={group.step ? `Pages of ${group.label}` : 'Advanced analyses'}>
     <div className={'rail-menu' + (open ? ' open' : '')} ref={box}>
      {/* on narrow screens the list below folds into this button */}
      <button ref={button} type="button" className="rail-toggle" aria-expanded={open} aria-controls={id} aria-label={`Pages and sections, now ${viewOf(page).label}`} onClick={() => setOpen(!open)}>
        <span><b>{viewOf(page).label}</b>{sections.items.length > 0 && <small>{sections.items[sections.current]?.label}</small>}</span><Chevron />
      </button>
      <div className="rail-list" id={id} data-panel>
      {groups.map((g) => (
        <div key={g.id} className="rail-group">
          {groups.length > 1 && <p className="rail-title">{g.label}</p>}
          {parts(g).map(({ under, list }) => <Fragment key={under ?? ''}>
          {under && <p className="rail-title">{under}</p>}
          <ul aria-label={under ?? (groups.length > 1 ? g.label : undefined)}>
            {list.map((t) => (
              <li key={t.id}>
                <button className="rail-page" title={[t.blurb, need(t.id)?.text].filter(Boolean).join(' ')} aria-current={page === t.id ? 'page' : undefined} onClick={() => { setOpen(false); goto(t.id); }}>
                  {t.label}
                </button>
                {page === t.id && sections.items.length > 0 && (<div className="rail-here">
                  <p aria-hidden>On this page</p>
                  <ul className="rail-sections" aria-label="On this page">
                    {sections.items.map((s, i) => <li key={i}><button aria-current={i === sections.current ? 'true' : undefined} onClick={() => { flushSync(() => setOpen(false)); sections.jump(i); }}><span>{s.label}</span></button></li>)}
                    <li className="fold-all"><button onClick={() => sections.cards.forEach((c) => fold(c.el, false))}>Expand all</button><button onClick={() => sections.cards.forEach((c) => fold(c.el, true))}>Collapse all</button></li>
                  </ul></div>
                )}
              </li>
            ))}
          </ul></Fragment>)}
          {g.related.length > 0 && <>
            <p className="rail-title">Related</p>
            <ul aria-label="Related">{g.related.map(viewOf).map((t) => <li key={t.id}><button className="rail-page link" title={t.blurb} onClick={() => { setOpen(false); goto(t.id); }}>{t.label}<small>in {workspaceOf(t.id)?.label}</small></button></li>)}</ul>
          </>}
        </div>
      ))}
      </div>
     </div>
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
