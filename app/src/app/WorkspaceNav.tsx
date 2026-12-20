import { PanelSize } from './PanelSize';
import { useEffect, useRef, useState } from 'react';
import type { Ctx, TabId } from './context';
import { WORKSPACE, matchesTool, moduleHasData, parentOf, workflowGroup } from './navigation';
import { SECTION_ICON } from './sectionStyle';

const steps = [
  ['data','Import data'], ['metadata','Check quality'], ['composition','Explore'],
  ['differential','Compare groups'], ['code','Export results'],
] as const;

export default function WorkspaceNav({ tab, ctx, close }: { tab: TabId; ctx: Ctx; close: () => void }) {
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const [guided, setGuided] = useState(() => {
    try { return sessionStorage.getItem('madame.navigation') !== 'all'; } catch { return true; }
  });
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const active = workflowGroup(tab);
  useEffect(() => {
    setExpanded(old=>guided ? {} : {...old, [active]:true});
  },[active,guided,tab]);
  const search = query.trim();
  const mode = (value: boolean) => {
    setGuided(value);
    setExpanded({});
    try { sessionStorage.setItem('madame.navigation', value ? 'guided' : 'all'); } catch { /* optional */ }
  };
  const go = (id: TabId) => {
    setQuery('');
    setExpanded(old => guided ? {} : { ...old, [workflowGroup(id)]: true });
    ctx.goto(id);
    if (window.innerWidth < 1000) close();
  };
  const groups = WORKSPACE.map(g => ({ ...g, tabs: g.tabs.filter(t => search ? matchesTool(t.id, search) : !t.parent) }))
    .filter(g => g.tabs.length);
  const count = groups.reduce((n, g) => n + g.tabs.length, 0);
  return <nav className="work-nav" aria-label="Analysis navigation">
    <PanelSize side="left" />
      <div className="nav-top">
      <div className="work-heading">Workspace</div>
      <input ref={input} type="search" value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Escape') setQuery('');
          if (e.key === 'Enter' && search && count === 1) go(groups[0].tabs[0].id);
        }} placeholder="Find an analysis…" aria-label="Find an analysis" />
      {search ? <div className="search-summary"><span role="status">{count ? count + (count === 1 ? ' result' : ' results') : 'No matches'}</span>
        <button className="link-btn" onClick={() => { setQuery(''); input.current?.focus(); }}>Clear search</button></div> :
        <div className="seg work-mode" aria-label="Navigation style" role="group">
          <button aria-pressed={guided} className={guided ? 'on' : ''} onClick={() => mode(true)}>Guided</button>
          <button aria-pressed={!guided} className={!guided ? 'on' : ''} onClick={() => mode(false)}>All tools</button>
        </div>}
    </div>
    {guided && !search && <details className="work-group">
      <summary className="work-group-label">Guided workflow</summary>
      {steps.map(([id,label],i) => <button key={id} className="work-link guided-step" aria-current={parentOf(tab)===id ? "step" : undefined} onClick={() => go(id)}><span aria-hidden>{i+1}</span>{label}</button>)}
    </details>}
    {groups.map(g => {
      const open = !!search || (expanded[g.id] ?? (!guided || g.id === active));
      const label = <><svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" aria-hidden>{SECTION_ICON[g.icon]}</svg>{g.label}</>;
      if (!search && g.tabs.length === 1) return <div key={g.id} className="work-group">
        <button className="work-group-label work-link" aria-current={active === g.id ? 'page' : undefined}
          title={g.question} onClick={() => go(g.tabs[0].id)}>{label}</button>
      </div>;
      return <div key={g.id} className="work-group" data-current={g.id === active}>
        {search ? <div className="work-group-label">{label}</div> :
          <button className="work-group-label" aria-expanded={open} onClick={() => setExpanded(old => ({ ...old, [g.id]: !open }))}>
            {label}<span aria-hidden>{open ? '−' : '+'}</span>
          </button>}
        {open && g.tabs.map(t => <button key={t.id} className="work-link" title={t.blurb}
          aria-current={(search ? tab : parentOf(tab)) === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
          {t.label}{!moduleHasData(t.id, ctx.dsAll) && <small>Add data or try an example</small>}
        </button>)}
      </div>;
    })}
  </nav>;
}
