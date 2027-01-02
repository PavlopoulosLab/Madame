// What does a field that splits the samples mean? A split is not a study: only independent studies show that a finding travels.
// This module says which fields split the data, what their names suggest, which boundaries are known from the source of the data,
// and which words go with each kind of split. Pages take the words from here, so a result across countries is never called cross-study.
import { fieldTypes, kindOf } from './design';
import { isMissing } from './missing';
import type { Dataset, Settings } from './types';

/** study: independent studies. domain: another centre, country, sequencing run or batch, in the same study or nobody knows. subgroup: a part of the people or samples. */
export type SplitKind = 'study' | 'domain' | 'subgroup';
export const SPLIT_KINDS: SplitKind[] = ['study', 'domain', 'subgroup'];
/** A field and what its values are. */
export interface StudyChoice { field: string; kind: SplitKind }

// ---------- which fields split the data ----------
/** the field that is compared, and whether it is modelled as a number, which leaves no two groups */
export const mainOf = (st: Settings) => (st.design?.enabled && st.design.main) || st.groupField;
export const comparesNumbers = (ds: Dataset, st: Settings) => !!st.design?.enabled && !st.design.mainAsFactor && fieldTypes({ ...ds, metaFields: [mainOf(st)] })[mainOf(st)] === 'numeric';
/** The values of a field among the compared samples: those with at least three samples in each of the two groups, and the others. */
export function splitLevels(ds: Dataset, st: Settings, field: string): { used: string[]; small: string[] } {
  const n = new Map<string, [number, number]>(), main = mainOf(st);
  for (const s of ds.samples) {
    const m = ds.metadata[s] ?? {}, level = m[field], side = m[main] === st.groupA ? 0 : m[main] === st.groupB ? 1 : -1;
    if (isMissing(level) || side === -1) continue;
    const own = n.get(level) ?? [0, 0];
    own[side]++;
    n.set(level, own);
  }
  const all = [...n.keys()].sort(), enough = (l: string) => Math.min(...n.get(l)!) >= 3;
  return { used: all.filter(enough), small: all.filter((l) => !enough(l)) };
}
/** Fields that split the data into at least two parts with both groups. Sex does so too: this says nothing about studies. Those named like a study come first, then domains. */
export function splitFields(ds: Dataset, st: Settings): string[] {
  const main = mainOf(st);
  if (!main || st.groupA === st.groupB || comparesNumbers(ds, st)) return [];
  return ds.metaFields.filter((f) => f !== main && kindOf(ds, f) !== 'number' && new Set(ds.samples.map((s) => ds.metadata[s]?.[f])).size <= 20 && splitLevels(ds, st, f).used.length >= 2)
    .sort((a, b) => SPLIT_KINDS.indexOf(kindByName(a)) - SPLIT_KINDS.indexOf(kindByName(b)));
}

// ---------- what a name suggests ----------
/** "studyID", "Study_ID" and "study.id" are the words "study id". */
export const nameWords = (field: string) => field.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** whole words, also written together with a number or "id": STUDYID, batch2 */
const has = (words: string) => new RegExp(`(^| )(${words})(\\d+|ids?|names?|codes?|nr|no)?( |$)`);
const STUDY = has('study|studies|cohorts?|(bio ?)?projects?|data ?sets?|trials?|publications?|papers?|pmids?|pubmed|dois?|series|gse|prj[a-z]*');
const BATCH = has('batch(es)?|plates?|lanes?|runs?|flow ?cells?|sequencers?|instruments?|platforms?|(library|dna|rna|sample|seq|sequencing) prep|library|libraries|extraction|kits?|cages?|tanks?');
const CENTRE = has('cent(re|er)s?|sites?|hospitals?|clinics?|labs?|laborator(y|ies)|institut(e|es|ion|ions)|facilit(y|ies)|farms?');
const PLACE = has('countr(y|ies)|regions?|provinces?|cit(y|ies)|towns?|villages?|continents?|locations?|geo ?loc|geograph[a-z]*');
/** a part, a time or a property of a study is not the study: study_condition, study_day, days_in_study, age_cohort */
const ABOUT = has('conditions?|groups?|arms?|phases?|types?|designs?|status|stages?|drugs?|treatments?|doses?|sub|birth|sex|gender|diagnos[a-z]*|diseases?|outcomes?|subjects?|patients?|participants?|persons?|individuals?|donors?|samples?|size|counts?|n|start|end|entry|exit|baseline|visits?|in|included|inclusion|excluded|exclusion|eligib[a-z]*|controls?|cases?|populations?');
const MEASURED = has('ages?|dates?|days?|weeks?|months?|years?|hours?|minutes?|time|times|time ?points?|duration|distance|p ?h|temperature|depth|elevation|altitude|latitude|longitude');
/** body_site and birth_country tell something about the person */
const OF_A_PERSON = has('body|anatom[a-z]*|biops[a-z]*|tumou?rs?|lesions?|cancer|metasta[a-z]*|infection|diseases?|pain|birth|skin|gut|oral|nasal|colon[a-z]*|intestin[a-z]*');

/** What the name says: a study, a batch of laboratory work, a centre, another place, or nothing of that. Only a suggestion for a person. */
export function namedLike(field: string): 'study' | 'batch' | 'centre' | 'place' | '' {
  const w = nameWords(field);
  if (MEASURED.test(w)) return '';
  if (BATCH.test(w)) return 'batch'; // before the study: study_batch is a batch of a study
  if ((CENTRE.test(w) || PLACE.test(w)) && !OF_A_PERSON.test(w)) return CENTRE.test(w) ? 'centre' : 'place';
  return STUDY.test(w) && !ABOUT.test(w) ? 'study' : '';
}
export function kindByName(field: string): SplitKind { const like = namedLike(field); return like === 'study' ? 'study' : like ? 'domain' : 'subgroup'; }
/** Named like a study, a batch or a centre: as a predictor it would teach a model the make-up of each of them. */
export const namesStudyOrBatch = (field: string) => ['study', 'batch', 'centre'].includes(namedLike(field));

// ---------- what the source of the data says ----------
/** Published sets that were joined from several studies, with the values that name them. */
const JOINED: Record<string, { field: string; studies: string[] }> = { crc_multistudy: { field: 'study', studies: ['FengQ_2015', 'HanniganGD_2017', 'VogtmannE_2016', 'YuJ_2015', 'ZellerG_2014'] } };
/** The field that names the studies for certain: the importer joined them and wrote it. '' when the source says nothing, or when the values were changed since. */
export function sourceField(ds: Pick<Dataset, 'ref' | 'provenance' | 'metadata' | 'metaFields' | 'samples'>): string {
  const { ref, provenance: p } = ds, joined = ref?.kind === 'public' ? JOINED[ref.id] : JOINED[p?.source ?? ''];
  const { field, studies } = joined ?? (p?.source === 'curated' ? { field: 'study', studies: p.accessions } : ref?.kind === 'curated' ? { field: 'study', studies: ref.studies } : { field: '', studies: [] as string[] });
  return field && ds.metaFields.includes(field) && ds.samples.every((s) => { const v = ds.metadata[s]?.[field]; return isMissing(v) || studies.includes(v!); }) ? field : '';
}

// ---------- what is in force ----------
export interface Identity {
  /** every field that splits the data, for the list */ fields: string[];
  /** the split that analyses use. null: nothing is known or confirmed, so nothing is computed across studies */ now: (StudyChoice & { by: 'source' | 'user' }) | null;
  /** a field named like a study, which only the user can confirm */ suggestion: string;
  /** what the user chose, also where it does not split the samples of this comparison */ chosen: StudyChoice | null;
}
/** `chosen`: the user's own choice; an empty field takes back an earlier one. */
export function identityOf(ds: Dataset, fields: string[], chosen: StudyChoice | null): Identity {
  const source = sourceField(ds), own = chosen?.field ? chosen : null;
  const now = own && fields.includes(own.field) ? { ...own, by: 'user' as const } : source && fields.includes(source) ? { field: source, kind: 'study' as const, by: 'source' as const } : null;
  return { fields, now, suggestion: now ? '' : fields.find((f) => kindByName(f) === 'study') ?? '', chosen: own };
}

/** What an older MADAME kept as the user's choice of a study field. Only fields that were chosen by hand were kept there; what a page took by itself was not. */
export function olderChoice(kept: Readonly<Record<string, unknown>>, metaFields: string[]): StudyChoice | null {
  const of = (name: string, key?: string) => { const v = kept[name]; return key && v && typeof v === 'object' ? (v as Record<string, unknown>)[key] : key ? '' : v; };
  const field = [of('cross-study models', 'source'), of('compare models', 'study'), of('evidence choices', 'source'), of('view meta split')].find((v): v is string => typeof v === 'string' && metaFields.includes(v));
  return field ? { field, kind: kindByName(field) } : null;
}

interface Loaded { name: string; field: string; split?: StudyChoice; ds: Pick<Dataset, 'name' | 'samples' | 'metadata' | 'metaFields' | 'features'> }
/** What the studies of the Meta-analysis page are. Tables that were loaded one by one are studies. Parts of one table are what the field is that cut them;
 * with any of them the whole is no longer a set of independent studies. `chosen` holds for the parts of `open`, the table that it was chosen for. */
export function kindOfLoaded(studies: readonly Loaded[], chosen: StudyChoice | null = null, open = ''): SplitKind {
  const kinds = studies.map((s): SplitKind => {
    const rest = s.split ? [] : siblings(s, studies), cut = s.split?.field ?? (rest.length ? cutBy(s, rest) : '');
    return chosen && chosen.field === cut && s.ds.name === open ? chosen.kind : s.split?.kind ?? (cut ? kindByName(cut) : rest.length ? 'subgroup' : 'study');
  });
  return SPLIT_KINDS[Math.max(0, ...kinds.map((k) => SPLIT_KINDS.indexOf(k)))];
}
/** Other samples of the same table: the current data added once with each of two filters, or parts from a file that did not say yet what cut them. */
const siblings = (s: Loaded, all: readonly Loaded[]) => { const own = new Set(s.ds.samples); return all.filter((o) => o !== s && o.ds.name === s.ds.name && o.ds.features.length === s.ds.features.length && o.ds.metaFields.join() === s.ds.metaFields.join() && o.ds.features.every((f, i) => f === s.ds.features[i]) && !o.ds.samples.some((x) => own.has(x))); };
/** The field with one value in this part and not that value in the others, first the one that gave the part its name. '' for a cut by age or by hand. */
function cutBy(s: Loaded, rest: readonly Loaded[]): string {
  const name = s.name.replace(/ \(\d+\)$/, ''), at = (d: Loaded['ds'], f: string) => d.samples.map((x) => d.metadata[x]?.[f]), own = (f: string) => Number(at(s.ds, f)[0] !== name);
  return s.ds.metaFields.filter((f) => { const [v, ...more] = at(s.ds, f); return f !== s.field && !isMissing(v) && more.every((x) => x === v) && !rest.some((o) => at(o.ds, f).includes(v)); })
    .sort((a, b) => own(a) - own(b) || SPLIT_KINDS.indexOf(kindByName(a)) - SPLIT_KINDS.indexOf(kindByName(b)))[0] ?? '';
}

// ---------- words ----------
/** what the user says about a field, in the list of the control */
export const KIND_LABEL: Record<SplitKind, string> = { study: 'Independent studies', domain: 'Centres, batches or countries', subgroup: 'Subgroups' };
export const ONE: Record<SplitKind, string> = { study: 'study', domain: 'domain', subgroup: 'subgroup' };
export const MANY: Record<SplitKind, string> = { study: 'studies', domain: 'domains', subgroup: 'subgroups' };
/** "Cross-study validation", and its names for splits that are no studies. */
export const VALIDATION: Record<SplitKind, string> = { study: 'Cross-study validation', domain: 'Cross-domain validation', subgroup: 'Subgroup validation' };
/** One line for every result across parts that are no studies. */
export const CAVEAT: Record<SplitKind, string> = {
  study: '', domain: 'Domains are centres, batches or countries. They can belong to one study, so they are not independent studies.',
  subgroup: 'Subgroups are parts of the same samples, not independent studies.',
};
export const NO_STUDIES = 'Independent study information is required for cross-study validation. Select a study identifier or load additional studies.';

const reword = (kind: SplitKind, text: string) => (kind === 'study' ? text : text.replace(/Cross-study validation/g, VALIDATION[kind]).replace(/(?<![a-z])(stud)(y|ies)(?![a-z])/gi, (_, s: string, end: string) => { const w = (end.toLowerCase() === 'y' ? ONE : MANY)[kind]; return s[0] === 'S' ? w[0].toUpperCase() + w.slice(1) : w; }));
/** Text written for studies, in the words of the kind: say`Leave one study out of ${name}`. Only the written parts change, never a name that is put in. */
export type Say = (text: string | TemplateStringsArray, ...values: unknown[]) => string;
export const sayer = (kind: SplitKind = 'study'): Say => (text, ...values) => (typeof text === 'string' ? reword(kind, text) : text.map((t, i) => reword(kind, t) + (i < values.length ? String(values[i]) : '')).join(''));
