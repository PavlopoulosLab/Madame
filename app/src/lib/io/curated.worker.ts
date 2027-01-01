// Reads the official files of curatedMetagenomicData off the page: the list of studies from the table of sample metadata, and
// the profiles of chosen studies as one table. Started by curated.ts, which ends it after each answer.
import { isMissing, notRecorded } from '../core/missing';
import { bunzip2, NA_INT, readMatrix, readRda, type RList, type RVector } from './rdata';

export type Conditions = Record<string, number>;
export interface CuratedStudy {
  study: string;
  /** date of its newest profile, which is part of the address of the file */
  date: string;
  people: number; papers: string[]; countries: string[]; nonWesternized: number;
  sites: Record<string, { samples: number; people: number; conditions: Conditions }>;
  /** per body site: samples with a value for each field of RECORDED */
  recorded: Record<string, number[]>;
  fields: string[];
  /** values of its text fields, for the search by words */
  words: string;
}
/** the same samples in two studies: pairs of names, in the order of the two studies, and their conditions in each */
export interface Shared { studies: string[]; site: string; conditions: Conditions[]; samples: string[][] }
export interface CuratedIndex {
  version: string; profiler: string; studies: CuratedStudy[];
  /** found by sequencing runs and numbers of reads; equal profiles are found when the studies are read */
  shared: Shared[];
  /** people who gave different samples to two studies */
  people: { studies: string[]; people: number }[];
}
export const UNKNOWN = 'not recorded';
/** fields that studies are often adjusted for or compared by, with the name that they get in MADAME */
export const RECORDED: [field: string, name: string][] = [['age', 'age'], ['gender', 'sex'], ['BMI', 'BMI'], ['country', 'country'], ['disease', 'disease']];
/** how the name of a study looks; it becomes part of an address */
export const STUDY = '[A-Z][A-Za-z-]{1,40}_\\d{4}[a-z]?(?:_[a-z0-9]{1,12})?';

/** The fields that MADAME shows. Left out on purpose: genotypes (HLA, flg), family, role and twins, place of living or travel,
 * population, free text, and book-keeping. A field that the package adds later stays out until it is listed here. */
const FIELDS = `subject_id body_site body_subsite study_condition disease disease_subtype disease_stage disease_location age age_category infant_age gender country non_westernized
  antibiotics_current_use antibiotics_family treatment history_of_therapy subcohort visit_number days_from_first_collection days_after_onset BMI diet lifestyle smoker ever_smoker brinkman_index alcohol alcohol_numeric
  pregnant lactating menopausal_status birth_control_pil born_method c_section_type feeding_practice breastfeeding_duration formula_first_day premature birth_weight gestational_age protein_intake ferm_milk_prod_consumer
  anti_PD_1 RECIST ORR PFS12 change_in_tumor_size performance_status toxicity_above_zero tnm ajcc fobt FMT_role fmt_id remission HBI SCCAI BASDAI BASFI calprotectin bristol_score stool_texture stec_count shigatoxin_2_elisa mumps
  hscrp ESR creatine creatinine albumine ast alt ALT globulin urea_nitrogen hdl ldl cholesterol triglycerides fasting_insulin fasting_glucose glucose insulin_cat c_peptide hba1c bilirubin prothrombin_time inr ctp wbc rbc hemoglobinometry
  dyastolic_p systolic_p eGFR adiponectin glp_1 cd163 il_1 leptin fgf_19 glutamate_decarboxylase_2_antibody autoantibody_positive age_seroconversion age_T1D_diagnosis hitchip_probe_class mgs_richness
  dental_sample_type history_of_periodontitis PPD_M PPD_B PPD_D PPD_L sequencing_platform DNA_extraction_kit number_reads number_bases median_read_length NCBI_accession`.split(/\s+/);
/** in the list these are either shown on their own or describe the sequencing */
const PLAIN = /^(subject_id|study_condition|body_site|country|non_westernized|sequencing_platform|DNA_extraction_kit|number_|median_|NCBI_)/;

/** The table of sample metadata, column by column. An empty text is a missing value. */
function readMetadata(file: Uint8Array) {
  const table = Object.values(readRda(bunzip2(file, 200e6)))[0] as RList;
  const names = (table?.attributes?.names as RVector | undefined)?.values as string[] | undefined;
  if (!Array.isArray(table?.list) || !names) throw new Error('The sample metadata do not have the expected form.');
  const columns = new Map<string, (i: number) => string>();
  names.forEach((name, k) => {
    const { values, attributes } = table.list[k] as RVector, levels = (attributes.levels as RVector | undefined)?.values;
    columns.set(name, levels ? (i) => String(levels[(values[i] as number) - 1] ?? '') : (i) => {
      const v = values[i];
      return typeof v !== 'number' ? v ?? '' : Number.isNaN(v) || v === NA_INT ? '' : String(Math.round(v * 1e4) / 1e4);
    });
  });
  for (const need of ['study_name', 'sample_id', 'subject_id', 'body_site', 'study_condition']) if (!columns.has(need)) throw new Error(`The sample metadata have no column ${need}.`);
  const get = (name: string, i: number) => columns.get(name)?.(i) ?? '';
  const rows = new Map<string, number[]>();
  for (let i = 0, n = (table.list[0] as RVector).values.length; i < n; i++) { const s = get('study_name', i), r = rows.get(s); if (r) r.push(i); else rows.set(s, [i]); }
  return { get, rows, fields: FIELDS.filter((f) => columns.has(f)) };
}
type Metadata = ReturnType<typeof readMetadata>;

/** how often each value occurs, the most frequent first */
const count = (values: string[]) => {
  const n = new Map<string, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  return new Map([...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)));
};
const conditionsOf = (values: string[]): Conditions => Object.fromEntries(count(values));

interface Sample { study: string; id: string; site: string; country: string; condition: string; runs: string[]; reads: string }
const sampleOf = (m: Metadata, i: number): Sample => {
  const reads = m.get('number_reads', i);
  return {
    study: m.get('study_name', i), id: m.get('sample_id', i), site: m.get('body_site', i), country: m.get('country', i), condition: m.get('study_condition', i) || UNKNOWN,
    runs: m.get('NCBI_accession', i).split(/[;,]/).map((r) => r.trim()).filter(Boolean), reads: Number(reads) > 0 ? `${reads} ${m.get('number_bases', i)}` : '',
  };
};
/** Pairs of samples with a sequencing run in common, or with the same numbers of reads and bases. */
function sameReads(samples: Sample[]): [number, number][] {
  const first = new Map<string, number[]>(), out = new Map<string, [number, number]>();
  samples.forEach((s, j) => { for (const k of new Set([...s.runs, ...(s.reads ? [s.reads] : [])])) { const g = first.get(k); if (!g) first.set(k, [j]); else { for (const i of g) out.set(`${i} ${j}`, [i, j]); g.push(j); } } });
  return [...out.values()];
}
function groupShared(samples: Sample[], pairs: [number, number][]): Shared[] {
  const groups = new Map<string, [Sample, Sample][]>();
  for (const p of pairs) {
    const [a, b] = p.map((i) => samples[i]), key = `${a.study} ${b.study} ${a.site}`, g = groups.get(key);
    if (g) g.push([a, b]); else groups.set(key, [[a, b]]);
  }
  return [...groups.values()].map((g) => ({ studies: g[0].map((s) => s.study), site: g[0][0].site, conditions: [0, 1].map((side) => conditionsOf(g.map((p) => p[side].condition))), samples: g.map((p) => p.map((s) => s.id)) }));
}

/** The studies that have metadata and a profile, from the three small files of the package. */
export function readList({ metadata, catalogue, description }: { metadata: Uint8Array; catalogue: string; description: string }): CuratedIndex {
  const dates = new Map<string, string>();
  for (const [, date, study] of catalogue.matchAll(new RegExp(`\\bcuratedMetagenomicData/(20\\d\\d-\\d\\d-\\d\\d)/(${STUDY})/\\1\\.\\2\\.relative_abundance\\.rda\\b`, 'g'))) if (date > (dates.get(study) ?? '')) dates.set(study, date);
  const version = description.match(/^Version:\s*(\S+)/m)?.[1];
  if (!dates.size || !version) throw new Error('The list of files does not have the expected form.');
  const m = readMetadata(metadata), all: Sample[] = [], subjects = new Map<string, Set<string>>();
  const studies = [...dates.keys()].filter((s) => m.rows.has(s)).sort().map((study): CuratedStudy => {
    const rows = m.rows.get(study)!, of = (f: string, r = rows) => r.map((i) => m.get(f, i)), people = (r: number[]) => new Set(of('subject_id', r)).size;
    for (const i of rows) { all.push(sampleOf(m, i)); const p = m.get('subject_id', i), seen = subjects.get(p); if (seen) seen.add(study); else subjects.set(p, new Set([study])); }
    const fields = m.fields.filter((f) => !PLAIN.test(f) && rows.some((i) => m.get(f, i)));
    const filled = (r: number[]) => RECORDED.map(([f]) => of(f, r).filter((v) => !(f === 'age' || f === 'BMI' ? notRecorded : isMissing)(v)).length);
    const words = new Set(fields.flatMap((f) => { const v = [...new Set(of(f))].filter((x) => /[a-z]/i.test(x)); return v.length <= 40 ? v : []; }));
    return {
      study, date: dates.get(study)!, people: people(rows), papers: [...count(of('PMID').filter((p) => /^\d{1,9}$/.test(p))).keys()],
      countries: [...count(of('country').filter(Boolean)).keys()], nonWesternized: of('non_westernized').filter((v) => v === 'yes').length,
      sites: Object.fromEntries([...new Set(of('body_site'))].sort().map((site) => { const r = rows.filter((i) => m.get('body_site', i) === site); return [site, { samples: r.length, people: people(r), conditions: conditionsOf(of('study_condition', r).map((c) => c || UNKNOWN)) }]; })),
      recorded: Object.fromEntries([...new Set(of('body_site'))].map((site) => [site, filled(rows.filter((i) => m.get('body_site', i) === site))])),
      fields, words: [...words].join(' '),
    };
  });
  if (!studies.length) throw new Error('The list of files and the sample metadata do not fit together.');
  const shared = groupShared(all, sameReads(all).filter(([a, b]) => all[a].study !== all[b].study));
  const twice = new Set(shared.flatMap((x) => x.samples.flatMap((pair) => pair.map((id, k) => `${x.studies[k]} ${id}`))));
  for (const [study, rows] of m.rows) for (const i of rows) if (twice.has(`${study} ${m.get('sample_id', i)}`)) subjects.delete(m.get('subject_id', i));
  const both = count([...subjects.values()].filter((s) => s.size > 1).map((s) => [...s].sort().join(' ')));
  return { version, profiler: description.match(/MetaPhlAn ?\d+/)?.[0].replace(/ ?(\d+)$/, ' $1') ?? 'MetaPhlAn', studies, shared, people: [...both].map(([s, people]) => ({ studies: s.split(' '), people })) };
}

/** `study` is the one that was asked for; without it the file says itself which study it holds. `label` names the file in messages. */
export interface ReadStudiesInput { files: { label: string; study?: string; bytes: Uint8Array }[]; metadata: Uint8Array | null; site: string }
/** Samples in the order of the studies, without the ones that are listed twice within a study. */
export interface ReadStudies {
  files: { study: string; date: string }[];
  samples: { study: string; id: string }[]; species: string[]; values: Float64Array;
  /** text of each field per sample */
  fields: Record<string, string[]>;
  shared: Shared[];
  copies: Record<string, number>;
  /** profiles without metadata under the same name, and metadata without a profile, where a study has any */
  unmatched: Record<string, { profiles: number; rows: number }>;
}

const overlapOf = (a: Float64Array, b: Float64Array) => { let s = 0; for (let k = 0; k < a.length; k++) s += Math.min(a[k], b[k]); return s / 100; };
/** Stool samples of one country whose profiles overlap by at least 95%: [i, j, overlap]. Profiles of few species look alike by chance. */
function alike(samples: Sample[], P: Float64Array[]): [number, number, number][] {
  const out: [number, number, number][] = [];
  const top = P.map((p) => { const own = [...p.keys()].filter((k) => p[k] > 0); return own.length >= 25 ? own.sort((a, b) => p[b] - p[a]).slice(0, 3) : null; });
  for (let j = 1; j < samples.length; j++) for (let i = 0; i < j; i++) {
    const t = top[j], a = samples[i], b = samples[j];
    // profiles that overlap by 95% differ by at most 5 percentage points in any species
    if (!t || a.site !== 'stool' || b.site !== 'stool' || a.country !== b.country || t.some((k) => Math.abs(P[i][k] - P[j][k]) > 5)) continue;
    const v = overlapOf(P[i], P[j]);
    if (v >= 0.95) out.push([i, j, v]);
  }
  return out;
}

const PROFILE = new RegExp(`^(20\\d\\d-\\d\\d-\\d\\d)\\.(${STUDY})\\.relative_abundance$`);
/** One file, if it is the profile of a study as the package writes it: lineages in rows, samples in columns, percentages. */
function readProfile({ study, bytes }: ReadStudiesInput['files'][number]) {
  const { name, rows, columns, values } = readMatrix(bytes), n = rows.length, [, date, own] = name.match(PROFILE) ?? [];
  if (!own || (study && own !== study)) throw new Error(`This file holds “${name}”, not ${study ? 'the' : 'a'} table relative_abundance${study ? '' : ' of curatedMetagenomicData'}.`);
  const species = rows.flatMap((r, i): [string, number][] => (/\|s__[^|]+$/.test(r ?? '') ? [[r, i]] : []));
  if (!species.length || species.some(([r]) => r.split('|').length !== 7)) throw new Error('The rows are not the species of a MetaPhlAn profile.');
  columns.forEach((sample, j) => {
    const sum = species.reduce((t, [, i]) => t + values[j * n + i], 0);
    if (!(Math.abs(sum - 100) <= 0.01)) throw new Error(`The species of the sample ${sample} do not add up to 100%.`);
  });
  return { study: own, date, rows, columns, values, species };
}

/** The profiles of several studies as one table: every species that one of them has, 0 where a study does not have it. */
export function readStudies({ files, metadata, site }: ReadStudiesInput, tell: (done: number) => void = () => {}): ReadStudies {
  const m = metadata && readMetadata(metadata), unmatched: ReadStudies['unmatched'] = {};
  const samples: Sample[] = [], rowOf: number[] = [], parts: { at: number[]; rows: [string, number][]; values: Float64Array; n: number }[] = [], names = new Set<string>();
  const read = files.map((file, k) => {
    tell(k / (files.length + 1));
    try { return readProfile(file); } catch (e) { throw new Error(`${file.label}: ${(e as Error).message}`); }
  });
  const again = read.find((f, k) => read.findIndex((x) => x.study === f.study) < k);
  if (again) throw new Error(`There are two files of ${again.study}. Choose one of them.`);
  read.forEach(({ study, rows, columns, values, species }) => {
    const n = rows.length;
    const column = new Map(columns.map((c, j) => [c, j])), at: number[] = [], rest = new Set(columns);
    const add = (s: Sample, row: number) => { at.push(column.get(s.id)!); samples.push(s); rowOf.push(row); };
    let missing = 0;
    if (m) for (const i of m.rows.get(study) ?? []) { const s = sampleOf(m, i); if (!column.has(s.id)) missing++; else if (rest.delete(s.id) && (!site || s.site === site)) add(s, i); }
    // without metadata every profile is taken, and nothing is compared
    else for (const id of columns) add({ study, id, site: '', country: '', condition: UNKNOWN, runs: [], reads: '' }, -1);
    if (m && (missing || rest.size)) unmatched[study] = { profiles: rest.size, rows: missing };
    for (const [r] of species) names.add(r);
    parts.push({ at, rows: species, values, n });
  });
  if (!samples.length) throw new Error('No sample of these files has metadata in curatedMetagenomicData for this body site.');

  const all = [...names].sort(), place = new Map(all.map((s, k) => [s, k]));
  const P = parts.flatMap((p) => { const to = p.rows.map(([r]) => place.get(r)!); return p.at.map((c) => { const v = new Float64Array(all.length); p.rows.forEach(([, i], k) => { v[to[k]] = p.values[c * p.n + i]; }); return v; }); });
  tell(files.length / (files.length + 1));

  const near = alike(samples, P), reads = sameReads(samples), together = (i: number, j: number) => samples[i].study === samples[j].study;
  // within a study the later one is left out, but only if the profiles are also the same
  const out = new Set([...reads.filter(([i, j]) => together(i, j) && overlapOf(P[i], P[j]) > 0.999), ...near.filter(([i, j, v]) => together(i, j) && v > 0.9995)].map(([, j]) => j));
  // between studies a sample that resembles several others is no copy of one of them
  const across = near.filter(([i, j]) => !together(i, j)), seen = new Map<number, number>();
  for (const k of across.flatMap(([i, j]) => [i, j])) seen.set(k, (seen.get(k) ?? 0) + 1);
  const pairs = new Map([...reads.filter(([i, j]) => !together(i, j)), ...across.filter(([i, j]) => seen.get(i) === 1 && seen.get(j) === 1)].filter(([i, j]) => !out.has(i) && !out.has(j)).map(([i, j]) => [`${i} ${j}`, [i, j] as [number, number]]));
  const copies: Record<string, number> = {};
  for (const j of out) copies[samples[j].study] = (copies[samples[j].study] ?? 0) + 1;

  const keep = samples.map((_, j) => j).filter((j) => !out.has(j)), found = all.map((_, k) => k).filter((k) => keep.some((j) => P[j][k] > 0));
  const values = new Float64Array(found.length * keep.length);
  found.forEach((k, r) => keep.forEach((j, c) => { values[r * keep.length + c] = P[j][k]; }));
  const fields = m ? Object.fromEntries(m.fields.map((f) => [f, keep.map((j) => m.get(f, rowOf[j]))]).filter(([, v]) => (v as string[]).some(Boolean))) : {};
  return {
    files: read.map(({ study, date }) => ({ study, date })), samples: keep.map((j) => ({ study: samples[j].study, id: samples[j].id })), species: found.map((k) => all[k]), values, fields, shared: groupShared(samples, [...pairs.values()]), copies, unmatched,
  };
}

export const JOBS = { list: readList, studies: readStudies };
if (typeof document === 'undefined' && typeof self !== 'undefined' && typeof postMessage === 'function') {
  const reply = (message: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(message, transfer);
  self.onmessage = (e: MessageEvent<{ job: keyof typeof JOBS; input: never }>) => {
    try {
      const result = JOBS[e.data.job](e.data.input, (done) => reply({ done }));
      reply({ result }, 'values' in result ? [result.values.buffer as ArrayBuffer] : []);
    } catch (err) { reply({ error: err instanceof Error ? err.message : String(err) }); }
  };
}
