import { useState } from 'react';
import type { Ctx, TabId } from './context';
import { WORKSPACE, moduleHasData, parentOf, workflowGroup, type TabDef } from './navigation';
import { SECTION_ICON } from './sectionStyle';

export default function WorkspaceNav({ tab, ctx, close }: { tab: TabId; ctx: Ctx; close: () => void }) {
  const [query, setQuery] = useState('');
  const [guided, setGuided] = useState(() => { try { return sessionStorage.getItem('madame.navigation') !== 'all'; } catch { return true; } });
  const mode = (value: boolean) => {
    setGuided(value);
    setExpanded({});
    try { sessionStorage.setItem('madame.navigation', value ? 'guided' : 'all'); } catch { /* private browsing */ }
  };
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const active = workflowGroup(tab);
  const search = query.trim().toLowerCase();
  const go = (id: TabId) => {
    setQuery('');
    setExpanded({});
    ctx.goto(id);
    if (window.innerWidth < 1000) close();
  };
  return <nav className="work-nav" aria-label="Analysis navigation">
    <div className="work-heading">Workspace</div>
    <input type="search" value={query} onChange={e => setQuery(e.target.value)}
      placeholder="Find an analysis…" aria-label="Find an analysis" />
    <div className="seg work-mode" aria-label="Navigation style" role="group">
      <button aria-pressed={guided} className={guided ? 'on' : ''} onClick={() => mode(true)}>Guided</button>
      <button aria-pressed={!guided} className={!guided ? 'on' : ''} onClick={() => mode(false)}>All tools</button>
    </div>
    {guided && !search && <details className="work-group">
      <summary className="work-group-label">Choose a question ▾</summary>
      <button className="work-link" onClick={() => go('data')}>Are my inputs valid?</button>
      {ctx.proc.samples.length > 0 && <>
        <button className="work-link" onClick={() => go('composition')}>What is present?</button>
        <button className="work-link" onClick={() => go('diversity')}>How diverse are samples?</button>
        <button className="work-link" onClick={() => go(ctx.ds.metaFields.length ? 'differential' : 'data')}>
          What differs between groups?<small>{ctx.ds.metaFields.length ? 'Review sample independence and the comparison.' : 'Add group metadata first.'}</small>
        </button>
        {ctx.ds.metaFields.some(f => /time|visit|week|day/i.test(f)) && <button className="work-link" onClick={() => go('longitudinal')}>What changes over time?</button>}
      </>}
      <button className="work-link" onClick={() => go('code')}>How do I reproduce this?</button>
    </details>}
    {WORKSPACE.map(section => {
      const tabs = (section.tabs as readonly TabDef[]).filter(t => search
        ? [section.label, section.question, t.label, t.blurb].join(' ').toLowerCase().includes(search)
        : !t.parent);
      if (!tabs.length || section.id === 'start') return null;
      const open = !!search || (expanded[section.id] ?? (!guided || active === section.id));
      return <div key={section.id} className="work-group">
        <button className="work-group-label" aria-expanded={open}
          onClick={() => { setQuery(''); setExpanded({ ...expanded, [section.id]: !open }); }}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" aria-hidden>{SECTION_ICON[section.icon]}</svg>
          {section.label}<span aria-hidden>{open ? '−' : '+'}</span>
        </button>
        {open && <>
          {guided && !search && <p>{section.question}</p>}
          {tabs.map(t => {
            const ready = moduleHasData(t.id, ctx.dsAll);
            return <button key={t.id} className="work-link" aria-current={(search ? tab : parentOf(tab)) === t.id ? 'page' : undefined}
              onClick={() => go(t.id)} title={t.blurb}>
              {t.label}
              {!ready && <small>Add data or try an example</small>}
            </button>;
          })}
        </>}
      </div>;
    })}
    {search && <button className="work-link" onClick={() => setQuery('')}>Clear search</button>}
  </nav>;
}
