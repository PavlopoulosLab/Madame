// Public studies of Qiita. The search goes through this server to redbiom (server/relays/redbiom.ts). The tables and the sample
// information are downloaded by the user at Qiita and opened here as files; MADAME fetches none of them.
import { bytesOf, hasInside, type FileKind } from '../core/files';
import { isReference } from '../core/defaults';
import { cellsOf, LARGE_CELLS, reduceLarge } from '../core/large';
import { isMissing } from '../core/missing';
import type { Dataset, Settings } from '../core/types';
import { downloadJson } from './download';
import { recordProvenance, sha256 } from './provenance';
import { termsOf } from './sources';

/** `samples`: how many mention the words, not the size of the study. `title` is empty when redbiom has none. */
export interface QiitaHit { study: string; title: string; samples: number }

/** The American Gut Project: its sample information alone has 728 MB. */
export const TOO_LARGE = '10317';
export const qiitaStudyLink = (study: string) => `https://qiita.ucsd.edu/public/?study_id=${encodeURIComponent(study)}`;
/** the address that the documentation of Qiita gives for the sample information; the page of a study has no button for it */
export const sampleInfoLink = (study: string) => `https://qiita.ucsd.edu/public_download/?data=sample_information&study_id=${encodeURIComponent(study)}`;

export async function searchQiita(words: string, signal?: AbortSignal): Promise<QiitaHit[]> {
  const hits = await downloadJson<QiitaHit[]>(`./relay/qiita?words=${encodeURIComponent(words)}`, { from: 'The search of Qiita', signal, tries: 2, timeout: 65_000 });
  if (!Array.isArray(hits) || hits.some((h) => !/^\d+$/.test(h?.study) || typeof h.title !== 'string' || typeof h.samples !== 'number')) throw new Error('The search of Qiita did not answer as expected; try again later.');
  return hits;
}

/** Which of the two files this is, so that both can be dropped at the same place. */
export async function placeOf(file: File, chosen: 'table' | 'meta'): Promise<'table' | 'meta'> {
  if (/\.zip$/i.test(file.name)) return (await hasInside(file, 'table')) ? 'table' : (await hasInside(file, 'metadata')) ? 'meta' : chosen;
  return /\.biom$/i.test(file.name) ? 'table' : /\.(txt|tsv|csv|tab)$/i.test(file.name) ? 'meta' : chosen;
}

// ---------- fields that can define groups ----------
/** What a study was about comes first, then where a sample was taken, then the rest; who and which country; the laboratory last. */
const KINDS = [
  /^(host_)?(diagnos[ie]s|disease(_?(state|status|stat))?|case_control|(treatment|study|experimental|exp)?_?group|treatment|condition|phenotype|primary_experimental_variable)$/,
  /diagnos|disease|disorder|treat|group|condition|status|case|infect|cancer|diet|drug|antibiotic|exposure|intervention|genotype|timepoint|delivery|feed|obes|bmi_cat/,
  /^(sample_type|type_sample|body_site|host_body_site|biopsy_location|env_material|land_?use|habitat|site)$/,
  /^(empo|env)_|country|geo_loc|scientific_name|common_name|^(host_)?(sex|gender|race|ethnicity)$|latitude|longitude|elevation/,
  /plate|primer|run_|_run|barcode|well|center|instrument|platform|sequencing|extract|collect|storage|units?$|qiita|host_body_(habitat|product)|^orig|robot|_lot|kit|linker|target/,
];
const rankOf = (name: string) => { const k = KINDS.findIndex((re) => re.test(name.toLowerCase())); return k < 0 ? 2.5 : k; };
const PER_GROUP = 3, MOST_GROUPS = 12;
interface FieldValues { name: string; values: [string, number][]; filled: number; groups: boolean }
/** The fields of a study, which can have more than a hundred: those that can define groups first, by what they say. */
function describe(ds: Dataset): FieldValues[] {
  const fields = ds.metaFields.map((name): FieldValues => {
    const n = new Map<string, number>();
    for (const s of ds.samples) { const v = ds.metadata[s]?.[name]; if (!isMissing(v)) n.set(v!, (n.get(v!) ?? 0) + 1); }
    const values = [...n].sort((a, b) => b[1] - a[1]), filled = values.reduce((sum, [, k]) => sum + k, 0);
    return { name, values, filled, groups: values.length > 1 && values.length <= MOST_GROUPS && values[1][1] >= PER_GROUP };
  });
  const place = (f: FieldValues) => (f.groups ? 0 : 100) + rankOf(f.name) + (f.filled < ds.samples.length / 2 ? 10 : 0);
  return fields.sort((a, b) => place(a) - place(b) || b.filled - a.filled || (a.name < b.name ? -1 : 1));
}

const isControl = (v: string) => isReference(v) || /^(false|normal|non[-_ ](?!healthy|controlled).*|.*(untreated|wild.?type).*)$/i.test(v);
/** The comparison that a study opens with: its best field, a control against the most frequent other value. */
export function firstComparison(ds: Dataset): Partial<Settings> {
  const [f] = describe(ds);
  if (!f?.groups) return {};
  const large = f.values.filter(([, n]) => n >= PER_GROUP).map(([v]) => v), a = large.find(isControl) ?? large[0];
  return { groupField: f.name, groupA: a, groupB: large.find((v) => v !== a) };
}

// ---------- import ----------
/** The data of the chosen files as study `study`, with the record of where they come from. `data`: table and metadata, put together. */
export async function openQiita(study: string, title: string, data: Dataset, files: { kind: FileKind; file: File }[]): Promise<Dataset> {
  // Qiita puts the number of the study before every sample name, so files of another study are noticed
  const foreign = data.samples.filter((s) => !s.startsWith(`${study}.`));
  if (foreign.length) throw new Error(`This table does not belong to study ${study}: ${foreign.length === data.samples.length ? 'its' : `${foreign.length.toLocaleString('en')} of its ${data.samples.length.toLocaleString('en')}`} sample names do not start with “${study}.” (for example ${foreign.slice(0, 2).join(', ')}).`);
  const sums: Record<string, string> = {};
  for (const { kind, file } of files) {
    const { name, bytes } = await bytesOf(file, kind), sum = await sha256(bytes);
    if (sum) sums[name] = sum;
  }
  const reference = data.features.filter((f) => /^\d+$/.test(f)).length > data.features.length * 0.9;
  const ds = await recordProvenance({
    ...data, name: `Qiita ${study}${title && ` · ${title}`}`, source: 'Qiita', metaFields: describe(data).map((f) => f.name), ref: { kind: 'upload' },
    notes: [
      `Files of Qiita study ${study}, downloaded from Qiita and opened here. The publication of the study is named on its page, ${qiitaStudyLink(study)}; cite it together with Qiita.`,
      ...(reference ? ['The features are numbered OTUs of a reference (closed reference), so reads without a match in the reference are not counted.'] : []),
      ...data.notes,
    ],
  }, {
    source: 'qiita', repository: 'Qiita', accessions: [`study ${study}`], urls: [qiitaStudyLink(study)], terms: termsOf('qiita'), files: sums,
    settings: Object.fromEntries(files.map(({ kind, file }) => [kind === 'table' ? 'table file' : 'sample information file', file.name])),
  });
  return cellsOf(ds) > LARGE_CELLS ? reduceLarge(ds).ds : ds;
}
