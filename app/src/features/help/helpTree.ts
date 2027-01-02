// Where each topic of Help stands, and the search. A topic about a page stands where the menu of the app has that page, so a page
// that moves there moves here too. No React here, so that Node tests can import it.
import { matchesPage, MORE, STEPS, TABS, titleOf, viewOf, workspaceOf, type TabId } from '../../app/navigation';
import { offered } from '../../app/postponed';
import { HELP, type HelpTopic } from './helpContent';

export interface Topic extends HelpTopic { title: string; menu: string; page?: TabId }
/** `under` is a small heading; '' when the topics need none */
export interface Category { id: string; label: string; blurb: string; parts: { under: string; topics: Topic[] }[] }

const pageOf = (t: HelpTopic) => t.open?.split('/')[0] as TabId | undefined;
/** a page before the other topics about it */
const rank = (t: HelpTopic) => (t.open ? TABS.findIndex((p) => p.id === pageOf(t)) + (t.open === t.id ? 0 : 0.5) : 0);
const offeredTopic = (t: HelpTopic) => (!t.feature || offered(t.feature)) && (!t.open || TABS.some((p) => p.id === pageOf(t)));
const named = (t: HelpTopic): Topic => {
  const page = pageOf(t), own = page === t.id, title = own ? titleOf(page) : t.title!;
  return { ...t, page, title, menu: own ? viewOf(page).label : t.menu ?? title };
};
const all = HELP.filter(offeredTopic).map(named).sort((a, b) => rank(a) - rank(b));

const category = (id: string, label: string, blurb: string, topics: Topic[], under: (t: Topic) => string): Category => {
  const parts: Category['parts'] = [];
  for (const t of topics) { const u = under(t), part = parts.find((p) => p.under === u); if (part) part.topics.push(t); else parts.push({ under: u, topics: [t] }); }
  return { id, label, blurb, parts };
};
const by = (cat: HelpTopic['cat']) => all.filter((t) => t.cat === cat), own = (t: Topic) => t.under ?? '';
const about = (groups: readonly string[]) => all.filter((t) => t.page && groups.includes(workspaceOf(t.page)?.id ?? ''));

export const CATEGORIES: Category[] = [
  category('start', 'Getting started', 'The five steps, settings, figures, saving and privacy', by('start'), own),
  category('files', 'Your files', 'Which files you need, and how to get them from your program', by('files'), own),
  category('special', 'Files for special analyses', 'Functions, viruses, strains, resistance genes and genomes', by('special'), own),
  ...STEPS.map((s) => category(s.id, `${s.step} ${s.label}`, s.blurb, about([s.id]), (t) => viewOf(t.page!).under ?? '')),
  category('advanced', 'Advanced analyses', 'When your study needs more', about(MORE.map((g) => g.id)), (t) => workspaceOf(t.page!)!.label),
  category('questions', 'Questions and reference', 'Common questions, glossary, publications and how to cite', by('questions'), own),
];
export const topicsOf = (c: Category) => c.parts.flatMap((p) => p.topics);
export const TOPICS: Topic[] = CATEGORIES.flatMap(topicsOf);
export const categoryOf = (id: string) => CATEGORIES.find((c) => topicsOf(c).some((t) => t.id === id));

/** The topic at an address: its id, one it had before, or a view of a page that has no topic of its own. */
export function topicAt(id: string): Topic | undefined {
  const find = (x: string) => TOPICS.find((t) => t.id === x || t.was?.includes(x));
  const view = TABS.find((t) => t.id === id);
  return find(id) ?? (view?.parent ? find(view.parent) : undefined);
}

/** What people come for, in their words. */
export const TASKS: readonly { want: string; id: string }[] = [
  { want: 'Try MADAME with example data', id: 'examples' },
  { want: 'Know which files I need', id: 'files' },
  { want: 'Load my files', id: 'data' },
  { want: 'Understand a warning', id: 'diagnostics' },
  { want: 'Find taxa that differ between groups', id: 'differential' },
  { want: 'Predict a group from the microbiome', id: 'ml' },
  { want: 'Get figures for a paper', id: 'figures' },
  { want: 'Save my work', id: 'session' },
];

// ---------- text ----------
const LINK = /\[\[([\w-]+)(?:\|([^\]]+))?\]\]/g;
/** help text without its signs; a link becomes the name of its topic */
export const plain = (s: string) => s.replace(LINK, (_, id: string, text?: string) => text ?? topicAt(id)?.title ?? '').replace(/\*\*|`/g, '');
/** the topics that a text links to */
export const linksIn = (s: string) => [...s.matchAll(LINK)].map((m) => m[1]);
export const textsOf = (t: HelpTopic): string[] => [t.lead, ...(t.need ?? []), ...(t.means ?? []), ...(t.steps ?? []), ...(t.read ?? []), ...(t.points ?? []), ...(t.details ?? [])];

// ---------- search ----------
export interface Hit { topic: Topic; /** the sentence that matches, in parts; `on` is a word of the query */ line: { text: string; on: boolean }[]; /** it stands in the folded part */ folded: boolean; /** found by its title or another name, not only in its text */ named: boolean; /** no topic has every word; this one has some of them */ partly: boolean }
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'");
/** words of a question that say nothing about its subject */
const SMALL = new Set('a an the and or of in on at to for from by with as is are be was were do does did can could should will would have has i my me we our it its this that these those there what which how why when where who not no now s'.split(' '));
const typed = (q: string) => fold(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** "uploaded" also finds "upload", "names" also "name" */
const stem = (w: string) => { const s = w.replace(/(?:ed|ing|(?<![sui])s)$/, ''); return s.length >= 4 ? s : w; };
/** What a query is about: people also ask in whole sentences ("What does AUROC 0.7 mean?"). */
function queryWords(q: string): string[] {
  const words = typed(q.replace(/^\s*what (?:does|do|is meant by) (.+?)(?: mean)?\s*\??\s*$/i, '$1')), about = words.filter((w) => !SMALL.has(w) && !/^\d$/.test(w));
  return (about.length ? about : words).map(stem);
}
/** a word of the query begins a word of the text: "AUC" is not in "because"; one letter, as in "p value", is a word of its own */
const pattern = (word: string) => `(?<![\\p{L}\\p{N}])${word}${word.length === 1 ? '(?![\\p{L}\\p{N}_])' : ''}`;
const holds = (text: string, words: string[]) => words.every((w) => new RegExp(pattern(w), 'u').test(text));
const split = (s: string) => s.split(/(?<=[.!?])\s+(?=[\p{Lu}“(])/u);
const sentences = (t: Topic) => [...textsOf(t).flatMap((s) => split(plain(s))), ...(t.commands?.split('\n') ?? [])];
/** the words one after the other, so that "p value" finds the p-value before a text about the value of a plan; a short word may stand between them */
const phrase = (words: string[]) => new RegExp(words.map((w) => pattern(w) + (w.length > 1 ? '[\\p{L}\\p{N}]*' : '')).join('[^\\p{L}\\p{N}]+(?:\\p{L}{1,3}[^\\p{L}\\p{N}]+)?'), 'u');
const index = TOPICS.map((t) => { const lines = sentences(t); return { t, lines, details: new Set((t.details ?? []).flatMap((s) => split(plain(s)))), folded: lines.map(fold), title: fold(`${t.title} ${t.menu}`), words: fold(t.words ?? '') }; });

function mark(line: string, words: string[]): Hit['line'] {
  const found = new RegExp(`(?:${words.map(pattern).join('|')})[\\p{L}\\p{N}]*`, 'gu'), low = fold(line);
  if (low.length !== line.length) return [{ text: line, on: false }]; // a letter that folding made longer or shorter: the places would not agree
  const out: Hit['line'] = [];
  let at = 0;
  for (const m of low.matchAll(found)) { if (m.index > at) out.push({ text: line.slice(at, m.index), on: false }); out.push({ text: line.slice(m.index, m.index + m[0].length), on: true }); at = m.index + m[0].length; }
  if (at < line.length) out.push({ text: line.slice(at), on: false });
  const before = out[0].on || out.length === 1 ? '' : out[0].text;
  if (before.length > 90) out[0].text = `… ${before.slice(before.indexOf(' ', before.length - 70) + 1)}`; // the word itself has to be in sight
  return out;
}

/** Topics for a query, best first: the title, then other names, then one sentence with every word, then words spread over the topic.
    When no topic has every word, those with the most telling words. */
export function search(q: string): Hit[] {
  const words = queryWords(q);
  if (!words.length) return [];
  const together = phrase(words), exact = typed(q).join(' ');
  const hits = index.map(({ t, lines, details, folded, title, words: also }, i) => {
    const begins = folded.findIndex((s) => s.search(together) === 0), near = begins >= 0 ? begins : folded.findIndex((s) => together.test(s)), line = near >= 0 ? near : folded.findIndex((s) => holds(s, words));
    const score = title.startsWith(exact) ? 6 : holds(title, words) || (t.page === t.id && matchesPage(t.page, q)) ? 5
      : also.startsWith(exact) ? 4.5 : together.test(also) ? 4 : near >= 0 ? 3 : holds(also, words) ? 2.5 : line >= 0 ? 2 : holds([title, also, ...folded].join(' '), words) ? 1 : 0;
    const each = line >= 0 ? [] : folded.map((s) => words.filter((w) => holds(s, [w])).length), best = line >= 0 ? line : each.indexOf(Math.max(...each));
    return { hit: { topic: t, line: mark(lines[best], words), folded: details.has(lines[best]), named: score >= 4, partly: false }, score, i };
  }).filter((x) => x.score).sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.hit);
  return hits.length || words.length < 2 ? hits : closest(words);
}

/** Topics with some of the words. A word that few topics have counts more, and so does one in a title or another name. */
function closest(words: string[]): Hit[] {
  const has = words.map((w) => index.map((x) => (holds(`${x.title} ${x.words}`, [w]) ? 2 : x.folded.some((s) => holds(s, [w])) ? 1 : 0)));
  const weight = has.map((h) => Math.log((index.length + 1) / (h.filter(Boolean).length || 1)));
  return index.map((x, i) => {
    const count = (s: string) => words.reduce((sum, w, k) => sum + (holds(s, [w]) ? weight[k] : 0), 0), each = x.folded.map(count), line = x.lines[each.indexOf(Math.max(...each))];
    return { hit: { topic: x.t, line: mark(line, words), folded: false, named: false, partly: true }, score: words.reduce((sum, _, k) => sum + has[k][i] * weight[k], 0), i };
  }).filter((x) => x.score).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, 5).map((x) => x.hit);
}
