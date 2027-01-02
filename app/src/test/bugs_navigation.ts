// The tree of the menu: every page has one place, every address of before still opens, and Find knows the names of now and of before.
import { strict as assert } from 'node:assert';
import { existsSync } from 'node:fs';
import { TOPICS } from '../app/findTopics';
import { MORE, STEPS, TABS, WORKSPACE, matchesPage, matchesTool, neighbours, parentOf, tabFromHash, titleOf, viewOf, viewsOf, workspaceOf, type TabId } from '../app/navigation';
import { needOf, type NeedFacts } from '../app/needs';
import { offered } from '../app/postponed';
import { toolsOf } from '../app/viewTools';
import { exampleDataset } from '../data/example';
import { defaultSettings } from '../lib/core/defaults';
import { TOOL_LOGOS, TOOL_NAMES } from '../ui/ToolMark';

// the tree: pages, [views inside a page], (small heading), ~related pages
const tree = Object.fromEntries(WORKSPACE.map((g) => [g.label, [...g.tabs.map((t) => (t.parent ? `[${t.label}]` : t.under ? `(${t.under}) ${t.label}` : t.label)), ...g.related.map((t) => `~${viewOf(t).label}`)]]));
assert.deepEqual(tree, {
  'Load data': ['Load data', '[Search repositories]'],
  'Check data': ['Overview', 'Clean up metadata', ...['Marker genes', 'Read mapping', 'Contamination', 'Batch correction', 'Absolute abundance'].map((p) => `(Data preparation) ${p}`)],
  Explore: ['Composition', '[Krona]', '[Core microbiome]', 'Diversity', '[Beta diversity]', '[Metadata associations]', 'Community types', 'Sample explorer', 'Taxon explorer', '~Networks'],
  'Compare groups': ['Differential abundance', '[Heat tree]', 'Multiple groups', 'Robustness', '[Compare settings]', 'Prediction', 'Taxon-set enrichment', 'Taxon lists', '~Meta-analysis'],
  'Report & export': ['Report', 'Reporting checklist', '(Developer resources) REST API'],
  'Community ecology': ['Networks', '[Pattern search]', 'Source tracking'],
  'Study design': ['Longitudinal analysis', 'Power and sample size'],
  'Data integration': ['Meta-analysis', 'Multi-omics'],
  'Specialised profiles': ['Functional profiles', 'Resistome', 'MAGs', 'Strain sharing', 'Virome', ...(offered('crispr') ? ['CRISPR & proviruses'] : [])],
  Help: ['Help', 'About MADAME', 'Data sources & licences'],
});
assert.equal(STEPS.length + MORE.length + 1, WORKSPACE.length);

// every page once, and a view stands behind its page, in the same group
const ids = WORKSPACE.flatMap((g) => g.tabs.map((t) => t.id));
assert.deepEqual(ids.filter((t, i) => ids.indexOf(t) !== i), []);
for (const g of WORKSPACE) {
  for (const t of g.tabs) {
    assert.equal(workspaceOf(t.id), g);
    if (t.parent) { assert.ok(g.tabs.findIndex((x) => x.id === t.parent) < g.tabs.indexOf(t), t.id); assert.ok(!viewOf(t.parent).parent && viewsOf(t.id)[0].id === t.parent, t.id); }
  }
  assert.ok(!g.tabs[0].parent && !g.tabs[0].under, `${g.label} opens with a page of its own`);
  // a small heading stands once: its pages follow each other
  const under = g.tabs.filter((t) => !t.parent).map((t) => t.under ?? '');
  assert.equal(new Set(under).size, under.filter((u, i) => u !== under[i - 1]).length, g.label);
  // a related page exists, and lives somewhere else
  for (const r of g.related) { assert.ok(ids.includes(r), r); assert.notEqual(workspaceOf(r), g, r); }
}

// every address that links, sessions and the paper use, with and without a topic
const OLD = ['data', 'public', 'check', 'metadata', 'marker', 'mapping', 'qc', 'batch', 'absolute', 'composition', 'krona', 'core', 'diversity', 'beta', 'drivers', 'types', 'samples', 'taxon', 'differential', 'heattree', 'groups',
  'enrichment', 'robustness', 'lists', 'code', 'storms', 'workflow', 'api', 'network', 'patterns', 'sources', 'ml', 'longitudinal', 'power', 'meta', 'integration', 'functions', 'resistome', 'mags', 'strains', 'virome', 'help', 'about', 'licences'];
for (const id of OLD) for (const hash of [`#${id}`, `#${id}/topic`]) assert.equal(tabFromHash(hash), id);
assert.deepEqual([...OLD].sort(), TABS.map((t) => t.id).filter((t) => t !== 'home' && t !== 'crispr').sort());
assert.deepEqual([tabFromHash('#crispr'), tabFromHash('#nothing'), tabFromHash('')], [offered('crispr') ? 'crispr' : 'virome', 'home', 'home']);
assert.deepEqual([parentOf('workflow'), titleOf('check'), titleOf('ml')], ['robustness', 'Check data', 'Prediction']);

// previous and next
assert.deepEqual(neighbours('ml'), { back: 'differential', next: 'code' });
assert.deepEqual(neighbours('workflow'), { back: 'differential', next: 'code' });
assert.deepEqual(neighbours('batch'), { back: 'check', next: 'composition' });
assert.deepEqual([neighbours('meta'), neighbours('code'), neighbours('help')], [{ next: 'code' }, { back: 'differential', next: undefined }, {}]);

// Find: the name of now and the names of before
const NAMES: [string, TabId][] = [['Machine learning', 'ml'], ['Prediction', 'ml'], ['Robustness analysis', 'robustness'], ['Robustness', 'robustness'], ['Compare settings', 'workflow'], ['API', 'api'], ['REST API', 'api'],
  ['Public repositories', 'public'], ['Search repositories', 'public'], ['Methods & exports', 'code'], ['Report', 'code'], ['Data check', 'check'], ['Check data', 'check'], ['Overview', 'check']];
for (const [name, id] of NAMES) assert.ok(matchesPage(id, name) && matchesTool(id, name), name);
for (const word of ['Classification', 'ML', 'Biomarkers', 'statistical modelling']) assert.ok(matchesTool('ml', word), word);
for (const old of ['Published studies', 'Example studies', 'Tutorials']) assert.ok(matchesTool('data', old), old);
for (const t of TABS) assert.ok(matchesTool(t.id, t.label) && matchesPage(t.id, titleOf(t.id)), t.id);
for (const t of TOPICS) assert.equal(tabFromHash(`#${t.tab}${t.topic ? `/${t.topic}` : ''}`), t.tab, t.label);
assert.equal(new Set(TOPICS.map((t) => t.label)).size, TOPICS.length);

// every tool named beside a page title has a logo or a name, and every logo is a file
for (const t of TABS) for (const id of toolsOf(t.id)) assert.ok(id in TOOL_LOGOS || id in TOOL_NAMES, `${t.id}: ${id}`);
for (const l of Object.values(TOOL_LOGOS)) for (const src of [l.src, l.srcDark]) if (src) assert.ok(existsSync(`public/${src}`), src);

// what a page requires is one short line without a full stop
const ds = exampleDataset(), facts: NeedFacts = { dsAll: ds, ds, st: defaultSettings(ds), twoGroups: true, studies: 0 };
for (const t of TABS) { const text = needOf(t.id, facts)?.text; if (text) assert.match(text, /^Requires [^.]{5,45}$/, t.id); }
assert.deepEqual([needOf('virome', facts)?.text, needOf('longitudinal', facts)?.text, needOf('meta', facts)?.text, needOf('integration', facts)?.text, needOf('ml', facts)],
  ['Requires viral annotations', 'Requires repeated samples', 'Requires multiple studies', 'Requires metabolomics or another second table', null]);
console.log('Menu, addresses and names of the pages checked');
