// Metadata as predictors: which fields may give the outcome away, how values become numbers, and which samples take part.
// Nothing here trains a model. The looks at the outcome below decide what a person is asked, never what a model is given.
import { completeness, designWith, losses, tally, tallyBy, type Completeness, type Loss, type Tally } from '../core/completeness';
import { kindOf } from '../core/design';
import { isMissing, notRecorded } from '../core/missing';
import { inNumberOrder } from '../core/order';
import { namesStudyOrBatch, ONE, type StudyChoice } from '../core/studyIdentity';
import type { Dataset, Processed, Settings } from '../core/types';
import type { Design } from './types';

export type FlagId = 'outcome' | 'constant' | 'empty' | 'oneclass' | 'unique' | 'id' | 'separates' | 'level' | 'name' | 'study' | 'stands';
export interface Flag { id: FlagId; text: string }
export interface Predictor {
  field: string; kind: 'number' | 'groups'; /** of the samples given */ recorded: number; total: number; levels: number; flags: Flag[];
  /** false: cannot be a predictor at all (the outcome itself, one value, no values, recorded in one group only, one value per sample) */ usable: boolean;
  /** usable, but it must be looked at and ticked on purpose */ suspicious: boolean;
}

const words = (field: string) => field.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const SAMPLE_ID = /(^| )(id|ids|uid|accession|barcode|identifier|sample name|sample id|run accession|biosample|library name|filename|file name)( |$)/;
const PERSON = /^((study|sample|host) )?(subj|subject|patient|participant|individual|donor|person)( (code|number|num|no|nr|name|key))?$/;
const OUTCOME_NAME = /(^| )(diagnos\w*|disease\w*|condition|stage|staging|ajcc|tnm|tumou?r\w*|cancer\w*|carcinoma|adenoma\w*|metasta\w*|histolog\w*|patholog\w*|lesion\w*|polyps?|grade|severity|activity index|remission|relapse|surviv\w*|death|deceased|outcome|case|control|case control|phenotype|symptoms?|biopsy|responder|response)( |$)/;
const CARE_NAME = /(^| )(treat\w*|therap\w*|medicat\w*|medicines?|drugs?|antibiotics?|chemo\w*|radio\w*|surger\w*|surgical|dose|dosage|arm|intervention)( |$)/;
/** balanced accuracy of one field alone from which it is said to separate the groups */
export const SEPARATES = 0.95;
/** a value found in one group only is mentioned when chance would give it less often than this */
const BY_CHANCE = 0.001;

/** Balanced accuracy of the best cut of a number, in either direction. */
function bestSplit(v: number[], y: number[]): number {
  const order = v.map((_, i) => i).sort((a, b) => v[a] - v[b]), P = y.filter((t) => t === 1).length, N = y.length - P;
  let p = 0, q = 0, best = 0.5;
  order.forEach((i, k) => { if (y[i]) p++; else q++; if (k === order.length - 1 || v[order[k + 1]] !== v[i]) best = Math.max(best, (p / P + 1 - q / N) / 2, (q / N + 1 - p / P) / 2); });
  return best;
}

/** All metadata fields for the samples of the comparison, with every reason to be careful in words.
 * `groups`: [reference, compared]; `split`: the field that is known or confirmed to name studies, or centres, batches and countries. A subgroup such as sex is none of these. */
export function screenPredictors(ds: Dataset, samples: string[], y: number[], o: { outcome: string; groups: [string, string]; subject?: string; split?: StudyChoice | null }): Predictor[] {
  const split = o.split && o.split.kind !== 'subgroup' ? o.split : null, part = (s: string) => ds.metadata[s]?.[split!.field] ?? '';
  return ds.metaFields.map((field): Predictor => {
    const own = kindOf(ds, field), kind = own === 'number' ? 'number' : 'groups', none = own === 'groups' ? isMissing : notRecorded;
    const values = samples.map((s) => ds.metadata[s]?.[field]), at = values.flatMap((v, i) => (none(v) ? [] : [i])), v = at.map((i) => values[i]!.trim()), t = at.map((i) => y[i]);
    const levels = new Map<string, [number, number]>();
    v.forEach((x, k) => { const own = levels.get(x) ?? [0, 0]; own[t[k]]++; levels.set(x, own); });
    const flags: Flag[] = [], add = (id: FlagId, text: string) => { flags.push({ id, text }); }, name = words(field), n1 = t.filter((x) => x === 1).length, n0 = t.length - n1;
    const unique = kind === 'groups' && at.length > 2 && levels.size > at.length / 2, [a, b] = o.groups;
    if (field === o.outcome) add('outcome', 'This is the field that is predicted.');
    if (!at.length) add('empty', 'No value is recorded for these samples.');
    else if (levels.size === 1) add('constant', `All samples have the same value (${v[0]}).`);
    else if (!n0 || !n1) add('oneclass', `Recorded in ${n1 ? b : a} only. Whether it was recorded gives the group away, and no sample of ${n1 ? a : b} would be left.`);
    if (unique) add('unique', `Nearly every sample has its own value (${levels.size} values in ${at.length} samples), so there is nothing to learn from it.`);
    if (field === o.subject || PERSON.test(name)) add('id', 'It names the subject. A model would recognise people, not the condition.');
    else if (SAMPLE_ID.test(name)) add('id', 'It looks like an identifier. Numbers given in the order of recruitment can give the group away.');
    if (field === split?.field) add('study', `It names the ${split.kind === 'study' ? 'study' : 'centre, batch or country'}. A model would learn how many samples of each group each one has, which says nothing about a new one.`);
    else if (field !== o.outcome && namesStudyOrBatch(field)) add('study', 'It names the study or the batch. A model would learn how many samples of each group a study has, which says nothing about a new one.');
    else if (split && field !== o.outcome && levels.size > 1) {
      // a country with one value in every study stands for the study, whatever its name
      const own = new Map<string, string>(), stands = samples.every((s) => { const v = ds.metadata[s]?.[field] ?? '', had = own.get(part(s)); own.set(part(s), v); return had === undefined || had === v; });
      if (stands) add('stands', `It has one value in every ${ONE[split.kind]}, so it can stand for ${split.field}. A model could learn how many samples of each group a ${ONE[split.kind]} has.`);
    }
    if (field !== o.outcome && n0 && n1 && levels.size > 1) {
      // for groups: each value goes to the class it is more common in. With few samples per value this fits by itself, so values need to repeat.
      const alone = kind === 'number' ? bestSplit(v.map(Number), t) : unique ? 0 : [...levels.values()].reduce((s, [q, p]) => s + Math.max(p / n1, q / n0), 0) / 2;
      if (alone >= SEPARATES) add('separates', `It separates ${b} from ${a} almost perfectly by itself. It may be another name for the group, or be known only because of it.`);
      else if (kind === 'groups' && !unique) {
        const telling = [...levels].filter(([, [q, p]]) => (!q && (n1 / t.length) ** p < BY_CHANCE) || (!p && (n0 / t.length) ** q < BY_CHANCE)).map(([l, [q]]) => `${l} (${q ? `${q} of ${a}` : `${levels.get(l)![1]} of ${b}`})`);
        if (telling.length) add('level', `Some values occur in one group only: ${telling.slice(0, 3).join(', ')}${telling.length > 3 ? ` and ${telling.length - 3} more` : ''}.`);
      }
    }
    if (field !== o.outcome && OUTCOME_NAME.test(name)) add('name', 'The name suggests something that is known because of the diagnosis.');
    else if (CARE_NAME.test(name)) add('name', 'The name suggests a treatment. It may have been given because of the condition.');
    const usable = !flags.some((f) => ['outcome', 'empty', 'constant', 'oneclass', 'unique'].includes(f.id));
    return { field, kind, recorded: at.length, total: samples.length, levels: levels.size, flags, usable, suspicious: usable && flags.length > 0 };
  });
}

// ---------- values as numbers ----------
/** A level in fewer samples than this is named in the notes. */
export const RARE = 5;
export interface Coded { names: string[]; /** samples × columns */ rows: number[][]; /** what was done, in words */ notes: string[] }
/** Numbers stay as they are. A field with groups gives one 0/1 column per level beside the first in the order of their names and numbers. No value depends on other samples,
 * except which levels exist; a level without samples in a training set has a column without variation there, which the preparation drops. */
export function codeMetadata(ds: Dataset, samples: string[], fields: string[]): Coded {
  const names: string[] = [], columns: number[][] = [], notes: string[] = [];
  for (const f of fields) {
    const v = samples.map((s) => (ds.metadata[s]?.[f] ?? '').trim());
    if (kindOf(ds, f) === 'number') { names.push(f); columns.push(v.map(Number)); continue; }
    const levels = inNumberOrder([...new Set(v)]), rare = levels.filter((l) => v.filter((x) => x === l).length < RARE);
    for (const l of levels.slice(1)) { names.push(`${f}: ${l}`); columns.push(v.map((x) => Number(x === l))); }
    notes.push(`${f}: ${levels.slice(1).join(', ')} against ${levels[0]}.${rare.length ? ` ${rare.join(', ')} ${rare.length === 1 ? 'has' : 'have'} fewer than ${RARE} samples. Where a training set has no such sample, the model cannot know the value and takes it for ${levels[0]}.` : ''}`);
  }
  return { names, rows: samples.map((_, i) => columns.map((c) => c[i])), notes };
}

// ---------- the samples of the question ----------
export interface MetadataQuestion {
  design: Design; y: number[]; samples: string[]; blocks?: string[]; notes: string[];
  /** every sample of the file with its fate; chosen before any split */ completeness: Completeness; all: Tally; /** by study, when a field is given */ byStudy: Tally[]; loss: Loss;
}
/** The complete cases for the chosen fields, the same for all three models. `proc` must not be filtered by feature (the models do that inside the folds).
 * `block` and `study` must have a value too, when they are used. */
export function metadataQuestion(all: Dataset, ds: Dataset, proc: Pick<Processed, 'samples' | 'taxa' | 'rel'>, st: Settings, fields: string[], o: { block?: string; study?: string } = {}): MetadataQuestion {
  const plain = { ...st, design: undefined }, c = completeness(all, ds, proc, plain, designWith(plain, [...new Set([...fields, ...(o.study ? [o.study] : [])])], o.block));
  // the design compares all levels of the field; only the two groups can take part here
  c.samples = c.samples.map((s) => (s.fate === 'used' || s.fate === 'missing') && !isMissing(s.group) && s.group !== st.groupA && s.group !== st.groupB ? { ...s, fate: 'other' } : s);
  const used = new Set(c.samples.filter((s) => s.fate === 'used').map((s) => s.sample)), group = (j: number) => ds.metadata[proc.samples[j]][st.groupField];
  const places = [st.groupA, st.groupB].flatMap((g) => proc.samples.flatMap((s, j) => (used.has(s) && group(j) === g ? [j] : []))), samples = places.map((j) => proc.samples[j]);
  const coded = codeMetadata(ds, samples, fields), whole = tally(c, st, 'all samples'), byStudy = o.study ? tallyBy(c, all, st, o.study) : [];
  return {
    design: { rows: places.map((j, i) => Float64Array.from([...proc.rel.map((r) => r[j]), ...coded.rows[i]])), names: [...proc.taxa, ...coded.names], taxa: proc.taxa.length },
    y: places.map((j) => Number(group(j) === st.groupB)), samples, blocks: o.block ? samples.map((s) => ds.metadata[s][o.block!].trim()) : undefined,
    notes: coded.notes, completeness: c, all: whole, byStudy, loss: losses(c, byStudy, whole, ds, proc, o.block ?? ''),
  };
}
