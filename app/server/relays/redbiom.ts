// Qiita: which public studies mention a word in their sample metadata, asked at redbiom, the search service of Qiita.
// The browser cannot ask it, because it offers no encrypted connection. Only the reading commands that the programs of redbiom
// document are used. redbiom answers with names of samples; the browser gets only how many there are in each study.
import { ApiError } from '../analysis';
import { jsonOf, type Ask, type Reply } from '../relay';

const REDBIOM = 'http://redbiom.ucsd.edu:7329/';
const FROM = 'The search service of Qiita';
const MAX_WORDS = 8, MAX_LETTERS = 40;

export interface QiitaHit {
  study: string;
  /** empty when the samples of the study carry none */
  title: string;
  /** samples that mention the words, not the size of the study */
  samples: number;
}

// ---------- words as redbiom indexes them ----------
/** English words that say nothing about a sample; redbiom does not index them. */
const STOP = new Set((`i me my myself we our ours ourselves you your yours yourself yourselves he him his himself she her hers herself it its itself they them their theirs themselves
what which who whom this that these those am is are was were be been being have has had having do does did doing a an the and but if or because as until while of at by for with about
against between into through during before after above below to from up down in out on off over under again further then once here there when where why how all any both each few more
most other some such no nor not only own same so than too very can will just don should now ain aren couldn didn doesn hadn hasn haven isn ma mightn mustn needn shan shouldn wasn weren won wouldn ll re ve`).split(/\s+/));

const vowel = (w: string, i: number): boolean => 'aeiou'.includes(w[i]) || (w[i] === 'y' && i > 0 && !vowel(w, i - 1));
/** how often a vowel is followed by a consonant: m in Porter's [C](VC)^m[V] */
const measure = (w: string) => { let m = 0; for (let i = 1; i < w.length; i++) if (vowel(w, i - 1) && !vowel(w, i)) m++; return m; };
const hasVowel = (w: string) => [...w].some((_, i) => vowel(w, i));
const twice = (w: string) => w.length > 1 && w.at(-1) === w.at(-2) && !vowel(w, w.length - 1);
const cvc = (w: string) => { const n = w.length; return n > 2 && !vowel(w, n - 3) && vowel(w, n - 2) && !vowel(w, n - 1) && !'wxy'.includes(w[n - 1]); };

// ending and its replacement; the first ending that fits decides, so a longer one stands before a shorter one inside it
const rules = (text: string) => text.split(' ').map((r) => r.split(':') as [string, string]);
const STEP2 = rules('ational:ate tional:tion enci:ence anci:ance izer:ize bli:ble alli:al entli:ent eli:e ousli:ous ization:ize ation:ate ator:ate alism:al iveness:ive fulness:ful ousness:ous aliti:al iviti:ive biliti:ble logi:log');
const STEP3 = rules('icate:ic ative: alize:al iciti:ic ical:ic ful: ness:');
const STEP4 = rules('al: ance: ence: er: ic: able: ible: ant: ement: ment: ent: ion: ou: ism: ate: iti: ous: ive: ize:');
function replaceEnd(w: string, list: [string, string][], fits: (stem: string, end: string) => boolean): string {
  const rule = list.find(([end]) => w.endsWith(end));
  if (!rule) return w;
  const stem = w.slice(0, -rule[0].length);
  return fits(stem, rule[0]) ? stem + rule[1] : w;
}

/**
 * The stem of an English word in lower case: M. F. Porter, An algorithm for suffix stripping, Program 1980;14:130–137, with the
 * three departures of his own later version (words of one or two letters stay, "bli" becomes "ble", "logi" becomes "log"),
 * because redbiom has stemmed its index with them.
 */
export function stem(word: string): string {
  let w = word;
  if (w.length < 3) return w;
  // 1a: plurals
  if (/(ss|i)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  // 1b: -eed, -ed, -ing
  if (w.endsWith('eed')) { if (measure(w.slice(0, -3)) > 0) w = w.slice(0, -1); } else {
    const end = w.match(/(ed|ing)$/)?.[0];
    if (end && hasVowel(w.slice(0, -end.length))) {
      w = w.slice(0, -end.length);
      if (/(at|bl|iz)$/.test(w)) w += 'e';
      else if (twice(w) && !/[lsz]$/.test(w)) w = w.slice(0, -1);
      else if (measure(w) === 1 && cvc(w)) w += 'e';
    }
  }
  // 1c: -y
  if (w.endsWith('y') && hasVowel(w.slice(0, -1))) w = w.slice(0, -1) + 'i';
  w = replaceEnd(w, STEP2, (s) => measure(s) > 0);
  w = replaceEnd(w, STEP3, (s) => measure(s) > 0);
  w = replaceEnd(w, STEP4, (s, end) => measure(s) > 1 && (end !== 'ion' || /[st]$/.test(s)));
  // 5: a last -e, and -ll
  if (w.endsWith('e')) { const s = w.slice(0, -1), m = measure(s); if (m > 1 || (m === 1 && !cvc(s))) w = s; }
  if (w.endsWith('ll') && measure(w.slice(0, -1)) > 1) w = w.slice(0, -1);
  return w;
}

/** The stems to ask for. Only the letters a to z pass, so a word cannot carry a command. */
export const stemsOf = (words: string) => [...new Set((words.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[a-z]+/g) ?? [])
  .filter((w) => w.length > 1 && w.length <= MAX_LETTERS && !STOP.has(w)).map(stem))].slice(0, MAX_WORDS);

// ---------- the search ----------
export async function redbiom(url: URL, ask: Ask): Promise<Reply> {
  const stems = stemsOf((url.searchParams.get('words') ?? '').slice(0, 400));
  if (!stems.length) throw new ApiError(400, 'Type a word of two or more letters that says what to look for, such as crohn or soil.');
  const command = async (name: 'SMEMBERS' | 'SINTER' | 'HMGET', ...args: string[]): Promise<(string | null)[]> => {
    const a = await ask({ url: REDBIOM, from: FROM, method: 'POST', body: [name, ...args.map(encodeURIComponent)].join('/'), maxBytes: 20e6 }).catch((e) => {
      throw e instanceof ApiError && /larger than/.test(e.message) ? new ApiError(400, 'Too many samples mention this. Add another word.') : e;
    });
    const answer = a.status === 200 ? jsonOf(a, FROM)?.[name] : undefined;
    if (!Array.isArray(answer)) throw new ApiError(502, `${FROM} did not answer as expected; try again later.`);
    return answer;
  };

  const found = await command(stems.length > 1 ? 'SINTER' : 'SMEMBERS', ...stems.map((s) => `metadata:text-search:${s}`));
  // the name of a sample starts with the number of its study: 1939.121497
  const studies = new Map<string, { samples: number; one: string }>();
  for (const sample of found) {
    const study = sample?.match(/^(\d{1,7})\./)?.[1];
    if (!study) continue;
    const s = studies.get(study);
    if (s) s.samples++; else studies.set(study, { samples: 1, one: sample! });
  }
  const list = [...studies], titles = list.length ? await command('HMGET', 'metadata:category:title', ...list.map(([, s]) => s.one)) : [];
  const hits: QiitaHit[] = list.map(([study, { samples }], i) => ({ study, title: String(titles[i] ?? '').trim().slice(0, 500), samples }));
  hits.sort((a, b) => b.samples - a.samples || Number(a.study) - Number(b.study));
  return { type: 'application/json; charset=utf-8', body: JSON.stringify(hits) };
}
