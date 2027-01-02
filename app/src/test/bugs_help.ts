// The manual: every topic has one place, every link leads somewhere, old addresses still open, and the names of buttons in the
// steps are those of the app.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MORE, STEPS, TABS, titleOf, viewOf, workspaceOf } from '../app/navigation';
import { offered } from '../app/postponed';
import { CATEGORIES, categoryOf, linksIn, plain, search, TASKS, textsOf, topicAt, TOPICS, topicsOf } from '../features/help/helpTree';
import { HELP } from '../features/help/helpContent';

const shown = HELP.filter((t) => !t.feature || offered(t.feature));

// ---------- the tree ----------
assert.deepEqual(TOPICS.map((t) => t.id).sort(), shown.map((t) => t.id).sort(), 'every topic has exactly one place');
assert.equal(new Set(HELP.flatMap((t) => [t.id, ...(t.was ?? [])])).size, HELP.flatMap((t) => [t.id, ...(t.was ?? [])]).length, 'an address is used twice');
assert.deepEqual(CATEGORIES.map((c) => c.label), ['Getting started', 'Your files', 'Files for special analyses', ...STEPS.map((s) => `${s.step} ${s.label}`), 'Advanced analyses', 'Questions and reference']);
// pages stand in the category and the order of the menu of the app
for (const t of TOPICS.filter((x) => x.page)) {
  const g = workspaceOf(t.page!)!, c = categoryOf(t.id)!;
  assert.equal(c.id, g.step ? g.id : 'advanced', t.id);
  assert.equal(c.parts.find((p) => p.topics.includes(t))!.under, g.step ? viewOf(t.page!).under ?? '' : g.label, t.id);
}
for (const c of CATEGORIES.filter((x) => STEPS.some((s) => s.id === x.id))) {
  const at = topicsOf(c).map((t) => TABS.findIndex((p) => p.id === t.page));
  assert.deepEqual(at, [...at].sort((a, b) => a - b), c.id);
}
assert.deepEqual(CATEGORIES.find((c) => c.id === 'advanced')!.parts.map((p) => p.under), MORE.map((g) => g.label));
// every page has a topic, its own or that of its parent, and the Help button opens it
for (const t of TABS) if (!['home', 'help', 'about', 'licences'].includes(t.id)) assert.ok(topicAt(t.id)?.page, `no help about ${t.id}`);
for (const t of TOPICS.filter((x) => x.page === x.id)) assert.equal(t.title, titleOf(t.page!));
// the menu stays short enough to be seen at once at 1440 x 900: categories, topics and small headings of one open category
for (const c of CATEGORIES) assert.ok(topicsOf(c).length + c.parts.filter((p) => p.under).length <= 15, `${c.id} is too long`);

// ---------- addresses and links ----------
const BEFORE = ['start', 'around', 'privacy', 'settings', 'figures', 'filters', 'data-files', 'session', 'format-check', 'format-table', 'format-qiime2', 'format-biom', 'format-dada2', 'format-metaphlan', 'format-kraken', 'format-functions', 'format-taxonomy', 'format-metadata', 'format-tree',
  'format-marker', 'format-virome', 'format-strains', 'format-resistome', 'format-mapping', 'format-mags', 'format-omics', 'data', 'check', 'public', 'marker', 'mapping', 'qc', 'absolute', 'batch', 'composition', 'diversity', 'metadata', 'workflow', 'samples', 'taxon', 'robustness', 'diagnostics', 'differential',
  'enrichment', 'ml', 'network', 'types', 'sources', 'longitudinal', 'groups', 'power', 'storms', 'meta', 'functions', 'mags', 'virome', 'strains', 'resistome', 'integration', 'lists', 'code', 'api', 'faq-methods', 'faq-validation', 'faq-zeros', 'faq-size', 'faq-browsers', 'faq-cite', 'references', 'glossary'];
for (const id of BEFORE) assert.ok(topicAt(id), `#help/${id} opens nothing`);
assert.deepEqual(['filters', 'format-biom', 'krona', 'patterns'].map((id) => topicAt(id)!.id), ['settings', 'format-qiime2', 'composition', 'network']);
assert.equal(topicAt('nothing'), undefined);
for (const t of TOPICS) {
  assert.ok(t.see.length >= 2 && t.see.length <= 3 && !t.see.includes(t.id), `see also of ${t.id}`);
  for (const id of [...t.see, ...textsOf(t).flatMap(linksIn)]) assert.equal(topicAt(id)?.id, id, `${t.id} links to ${id}`);
  for (const s of textsOf(t)) assert.ok(!/[*`[\]]{2}|[—→]/.test(plain(s)) && !plain(s).includes('  '), `${t.id}: ${s.slice(0, 60)}`);
  assert.ok(t.menu.length <= 30 && t.lead.length <= 260, `${t.id} is too long for its place`);
}
assert.ok(TASKS.length >= 6 && TASKS.length <= 8 && TASKS.every((t) => topicAt(t.id)?.id === t.id));
const files = (dir: string): string[] => readdirSync(dir, { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f) && !f.startsWith('test/') && !f.startsWith('features/help/help')).map((f) => readFileSync(join(dir, f), 'utf8'));
const app = files('src').join('\n');
const wanted = [...app.matchAll(/#help\/([\w-]+)|help: '([\w-]+)'|goto\('help', ?'([\w-]+)'/g)].map((m) => m[1] ?? m[2] ?? m[3]);
assert.ok(wanted.length > 15);
for (const id of wanted) assert.ok(topicAt(id) || HELP.some((t) => t.id === id && t.feature && !offered(t.feature)), `the app links to #help/${id}`);

// ---------- names on the screen ----------
// bold in a step is the name of a button, a field, a tab or a heading, as the app writes it
const tidy = (s: string) => s.replace(/&amp;/g, '&').replace(/\\'/g, "'").replace(/\s+/g, ' ');
const screen = tidy(app);
for (const t of TOPICS) for (const s of t.steps ?? []) for (const [, name] of s.matchAll(/\*\*([^*]+)\*\*/g))
  assert.ok(screen.includes(name), `${t.id} names “${name}”, which is not in the app`);

// ---------- search ----------
const first = (q: string) => search(q)[0]?.topic.id, top = (q: string, n = 3) => search(q).slice(0, n).map((h) => h.topic.id);
assert.equal(first('glossary'), 'glossary');
assert.equal(first('differential'), 'differential');
for (const [q, id] of [['machine learning', 'ml'], ['robustness analysis', 'robustness'], ['data check', 'check'], ['methods & exports', 'code'], ['FDR', 'differential'], ['upload', 'data'], ['CSV', 'format-table'], ['Excel', 'format-table'], ['p value', 'glossary'], ['covariate', 'complete-samples'], ['batch', 'batch'],
  ['AUC', 'ml'], ['published studies', 'public'], ['save', 'session'], ['confounder', 'diagnostics'], ['biom', 'format-qiime2'], ['PERMANOVA', 'beta'], ['sample size', 'power'], ['hartung-knapp', 'meta']] as const)
  assert.ok(top(q, 4).includes(id), `${q}: ${top(q, 5)}`);
assert.deepEqual([search(''), search('+'), search('xyzzy')], [[], [], []]);
// people also type whole questions; the topic with the answer stands first or second
for (const [q, id] of [['Which files do I need and in what form?', 'files'], ['My upload says the sample names do not match, what now?', 'format-metadata'], ['sample names do not match', 'format-metadata'], ['my upload says the sample names do not match', 'format-metadata'], ['What does consensus of the methods mean?', 'differential'], ['consensus', 'differential'],
  ['How do I compare two groups adjusted for age?', 'adjust'], ['adjust for age', 'adjust'], ['My samples come from several hospitals, is that several studies?', 'faq-studies'], ['hospital', 'faq-studies'], ['How do I get a figure as PDF?', 'figures'],
  ['How do I continue tomorrow?', 'session'], ['Is my patient data uploaded?', 'privacy'], ['What does AUROC 0.7 mean?', 'ml'], ['AUROC 0.7', 'ml']] as const)
  assert.ok(top(q, 2).includes(id), `${q}: ${top(q, 5)}`);
// a question is not its small words, and with no topic that has every word the closest come, marked as such
assert.deepEqual(top('the PERMANOVA', 9), top('PERMANOVA', 9));
assert.ok(search('unifrac xyzzy').length && search('unifrac xyzzy').every((h) => h.partly && !h.named) && !search('unifrac').some((h) => h.partly));
assert.deepEqual(search('what is xyzzy'), []);
assert.match(search('my upload says the sample names do not match')[0].line.map((p) => p.text).join(''), /sample names do not match/); // the sentence with most of the words
assert.ok(search('triplot rooted').every((h) => h.partly)); // no topic has both words
{
  const [hit] = search('silhouette'), on = hit.line.filter((p) => p.on).map((p) => p.text);
  assert.equal(hit.topic.id, 'longitudinal'); assert.deepEqual(on, ['silhouette']); assert.ok(hit.folded);
  for (const q of ['UniFrac', 'café', 'faith’s', "faith's", 'p value']) for (const h of search(q)) assert.ok(h.line.length); // marks never break a sentence
}
console.log(`help: ${TOPICS.length} topics in ${CATEGORIES.length} categories, every link and name checked`);
