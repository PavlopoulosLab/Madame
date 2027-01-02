// The top of a page: its views as tabs (e.g. Composition: bars, Krona, core), and on narrow screens, where the rail of
// pages is folded away, a menu of the sections of a long page.
import { navigateTabs } from '../ui/controls';
import { viewsOf, type TabId } from './navigation';
import type { Sections } from './useSections';

const VIEW_LABEL: Partial<Record<TabId, string>> = {
  composition: 'Bars, heatmap and hierarchy', krona: 'Krona sunburst', core: 'Core microbiome', patterns: 'Pattern search',
  diversity: 'Alpha diversity', beta: 'Beta diversity', drivers: 'Metadata associations',
  differential: 'Results', heattree: 'Heat tree and cladogram', robustness: 'Findings',
};

export function ViewTabs({ tab, goto }: { tab: TabId; goto: (t: TabId) => void }) {
  const views = viewsOf(tab);
  if (views.length < 2 || views[0].id === 'data') return null; // Load has its own source tabs
  return (
    <div className="view-tabs pagenav" role="tablist" aria-label="Views" onKeyDown={navigateTabs}>
      {views.map((v) => <button key={v.id} role="tab" tabIndex={tab === v.id ? 0 : -1} aria-selected={tab === v.id} className={tab === v.id ? 'on' : ''} title={v.blurb} aria-description={v.blurb} onClick={() => goto(v.id)}>{VIEW_LABEL[v.id] ?? v.label}</button>)}
    </div>
  );
}

export function SectionSelect({ sections }: { sections: Sections }) {
  if (!sections.items.length) return null;
  return (
    <label className="section-select pagenav">On this page <select value={sections.current} onChange={(e) => sections.jump(Number(e.target.value))}>
      {sections.items.map((s, i) => <option key={i} value={i}>{s.label}</option>)}
    </select></label>
  );
}
