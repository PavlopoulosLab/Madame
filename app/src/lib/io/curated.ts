// curatedMetagenomicData (Pasolli et al. 2017): human metagenomes that were all profiled with one pipeline, so several studies can
// be opened as one table. Everything is read from the official files when it is asked for: the list of studies and the metadata
// from the repository of the R package, the profiles from ExperimentHub through the server of MADAME, whose file server does not
// answer other websites (server/relays/curated.ts). The files are taken apart in curated.worker.ts.
import { parseLineage } from '../core/taxonomy';
import type { Dataset, Provenance } from '../core/types';
import { RECORDED, UNKNOWN, type Conditions, type CuratedIndex, type CuratedStudy, type JOBS, type ReadStudies, type Shared } from './curated.worker';
import { download, downloadJson } from './download';
import { recordProvenance, sha256 } from './provenance';
import { describeFields, type Progress } from './remote';
import { termsOf } from './sources';
export { RECORDED, UNKNOWN, type CuratedIndex, type CuratedStudy } from './curated.worker';

/** What a browser still handles at a comfortable pace: about 1,500 species in this many samples. */
export const MAX_SAMPLES = 3000;
export const CONTROL = 'control';
const FROM = 'curatedMetagenomicData', PAGE = 'https://bioconductor.org/packages/curatedMetagenomicData/';
const PACKAGE = 'https://raw.githubusercontent.com/waldronlab/curatedMetagenomicData/devel/';
const PARTS = { metadata: 'data/sampleMetadata.rda', catalogue: 'inst/extdata/metadata.csv', description: 'DESCRIPTION' };
/** The file of a study at ExperimentHub. Its present address is the field location_prefix of any record (/ehid/EH5530). */
export const officialFile = (date: string, study: string) => `https://mghp.osn.xsede.org/bir190004-bucket01/ExperimentHub/curatedMetagenomicData/${date}/${study}/${date}.${study}.relative_abundance.rda`;

/** Runs a job of curated.worker.ts in a worker of its own, which gives the memory back at the end. */
async function run<K extends keyof typeof JOBS>(job: K, input: Parameters<(typeof JOBS)[K]>[0], tell: (done: number) => void = () => {}, signal?: AbortSignal): Promise<ReturnType<(typeof JOBS)[K]>> {
  type Result = ReturnType<(typeof JOBS)[K]>;
  signal?.throwIfAborted();
  if (typeof Worker === 'undefined') return (await import('./curated.worker')).JOBS[job](input as never, tell) as Result; // tests
  const w = new Worker(new URL('./curated.worker.ts', import.meta.url), { type: 'module', name: 'madame-curated' });
  let stop: (() => void) | undefined;
  try {
    return await new Promise<Result>((resolve, reject) => {
      stop = () => reject(signal!.reason);
      signal?.addEventListener('abort', stop, { once: true });
      w.onmessage = ({ data }: MessageEvent<{ done?: number; error?: string; result: Result }>) => (data.done !== undefined ? tell(data.done) : data.error !== undefined ? reject(new Error(data.error)) : resolve(data.result));
      w.onerror = (e) => reject(new Error(e.message || 'The files could not be read. Reload the page and try again.'));
      w.postMessage({ job, input });
    });
  } finally { w.terminate(); if (stop) signal?.removeEventListener('abort', stop); }
}

interface List { index: CuratedIndex; metadata: Uint8Array; files: Record<string, string> }
const hashes = async (files: [string, Uint8Array][]) => Object.fromEntries((await Promise.all(files.map(async ([name, bytes]) => [name, await sha256(bytes)]))).filter((x): x is [string, string] => !!x[1]));
async function readList(): Promise<List> {
  const [metadata, catalogue, description] = await Promise.all(Object.values(PARTS).map((p) => download(PACKAGE + p, { from: 'GitHub', maxBytes: 10e6 })));
  const text = (b: Uint8Array) => new TextDecoder().decode(b);
  return { metadata, index: await run('list', { metadata, catalogue: text(catalogue), description: text(description) }), files: await hashes([['sampleMetadata.rda', metadata], ['metadata.csv', catalogue], ['DESCRIPTION', description]]) };
}
let list: Promise<List> | undefined;
/** The list is read once per visit; a failed attempt is not kept. */
const curatedList = () => (list ??= readList().catch((e) => { list = undefined; throw e; }));
export const curatedIndex = async (): Promise<CuratedIndex> => (await curatedList()).index;

export interface Publication { author: string; year: string; journal: string; title: string; doi: string }
const known = new Map<string, Publication>();
/** Title and DOI of publications by their number in PubMed. Only the numbers go to Europe PMC. */
export async function publications(pmids: string[], signal?: AbortSignal): Promise<Map<string, Publication>> {
  const ask = [...new Set(pmids)].filter((p) => !known.has(p));
  if (ask.length) {
    const query = `SRC:MED AND (${ask.map((p) => `EXT_ID:${p}`).join(' OR ')})`;
    const { resultList } = await downloadJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&resultType=lite&format=json&pageSize=${ask.length}`, { from: 'Europe PMC', signal, tries: 2, timeout: 10_000 });
    const plain = (x: unknown) => String(x ?? '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\.$/, '').trim();
    for (const r of Array.isArray(resultList?.result) ? resultList.result : []) {
      const authors = plain(r.authorString).split(', ');
      if (ask.includes(r.pmid) && r.title) known.set(r.pmid, { author: authors[0] + (authors.length > 1 ? ' et al.' : ''), year: plain(r.pubYear), journal: plain(r.journalTitle), title: plain(r.title), doi: plain(r.doi) });
    }
  }
  return known;
}
/** The publications of a study, the one that it is named after first. Titles are there once publications() has asked for them. */
export const papersOf = (s: CuratedStudy) => s.papers.map((pmid) => ({ pmid, paper: known.get(pmid) })).sort((a, b) => Number(!a.paper?.author.startsWith(s.study.slice(0, 3))) - Number(!b.paper?.author.startsWith(s.study.slice(0, 3))));

/** Samples, people and conditions of a study at one body site, or at all of them. */
export function partOf(s: CuratedStudy, site: string) {
  const parts = Object.entries(s.sites).filter(([k]) => !site || k === site).map(([, v]) => v), conditions: Conditions = {};
  for (const p of parts) for (const [c, n] of Object.entries(p.conditions)) conditions[c] = (conditions[c] ?? 0) + n;
  return { samples: parts.reduce((n, p) => n + p.samples, 0), people: site ? s.sites[site]?.people ?? 0 : s.people, conditions };
}
/** Samples of a study with a value for each field of RECORDED, at one body site or at all of them. */
export const recordedIn = (s: CuratedStudy, site: string) => RECORDED.map((_, k) => Object.entries(s.recorded).reduce((n, [at, v]) => (!site || at === site ? n + v[k] : n), 0));
/** Pairs of chosen studies that hold the same samples, and the one (0 or 1) whose copies are left out: the study with fewer
 * conditions, because the other one needs them for its own comparison; then the smaller one; then the first by name. */
export function repeats(ix: CuratedIndex, studies: string[], site: string) {
  const size = (id: string): [number, number] => { const p = partOf(ix.studies.find((s) => s.study === id)!, site); return [Object.keys(p.conditions).filter((c) => c !== UNKNOWN).length, p.samples]; };
  return ix.shared.filter((x) => (!site || x.site === site) && x.studies.every((s) => studies.includes(s))).map((x): Shared & { out: number } => {
    const [a, b] = x.studies.map(size);
    return { ...x, out: (a[0] - b[0] || a[1] - b[1] || (x.studies[0] < x.studies[1] ? -1 : 1)) > 0 ? 1 : 0 };
  });
}
/** What a choice of studies holds, every sample once as far as the list knows: equal profiles are found when the studies are opened. */
export function summary(ix: CuratedIndex, studies: string[], site: string) {
  const conditions: Conditions = {};
  for (const id of studies) for (const [c, n] of Object.entries(partOf(ix.studies.find((s) => s.study === id)!, site).conditions)) conditions[c] = (conditions[c] ?? 0) + n;
  for (const r of repeats(ix, studies, site)) for (const [c, n] of Object.entries(r.conditions[r.out])) conditions[c] -= n;
  const list = Object.entries(conditions).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  return { samples: list.reduce((n, [, k]) => n + k, 0), conditions: list };
}

/** What has to be known before studies are compared. The page shows it beside the choice, the data keep it as notes. */
export function cautions(ix: CuratedIndex, studies: string[], site: string): string[] {
  const chosen = ix.studies.filter((s) => studies.includes(s.study)), out: string[] = [];
  const known = (s: CuratedStudy) => Object.keys(partOf(s, site).conditions).filter((c) => c !== UNKNOWN);
  for (const r of repeats(ix, studies, site)) {
    const gone = r.studies[r.out], kept = r.studies[1 - r.out];
    out.push(r.samples.length === partOf(ix.studies.find((s) => s.study === gone)!, site).samples ? `All ${r.samples.length} samples of ${gone} are also in ${kept}. They are used once, as part of ${kept}.`
      : `${r.samples.length} ${r.samples.length === 1 ? 'sample is' : 'samples are'} in both ${gone} and ${kept}. Each is used once, as part of ${kept}.`);
  }
  for (const p of ix.people) if (p.studies.every((s) => studies.includes(s))) out.push(`${p.people} people gave samples to both ${p.studies.join(' and ')}. They have the same name in the field subject.`);
  const single = chosen.filter((s) => known(s).length === 1);
  if (chosen.length > 1 && single.length && new Set(chosen.flatMap(known)).size > 1) out.push(`${single.map((s) => `${s.study} (only ${known(s)[0]})`).join(', ')}: with one condition in a study, a difference between conditions cannot be told from a difference between studies.`);
  const again = chosen.map((s) => ({ s, ...partOf(s, site) })).filter((x) => x.samples > x.people);
  if (again.length) out.push(`Some people gave several samples: ${again.map((x) => `${x.s.study} (${x.samples.toLocaleString('en')} samples of ${x.people} people)`).join(', ')}. Samples of one person are not independent: use subject as the block in the design, or keep one sample per person.`);
  const sites = [...new Set(chosen.flatMap((s) => Object.keys(s.sites)))];
  if (!site && sites.length > 1) out.push(`The samples come from ${sites.length} body sites (${sites.join(', ')}). Body sites differ more than most conditions, so compare within one site.`);
  const crc = ['FengQ_2015', 'HanniganGD_2017', 'VogtmannE_2016', 'YuJ_2015', 'ZellerG_2014'].filter((s) => studies.includes(s));
  const built = [...crc, ...studies.filter((s) => s === 'HMP_2019_ibdmdb')];
  if (built.length) out.push(`${built.join(', ')}: also among the “Published studies” of MADAME, there with another processing. Do not pool the two versions.`);
  return out;
}

const NAMES: Record<string, string> = { study_condition: 'condition', subject_id: 'subject', gender: 'sex', antibiotics_current_use: 'antibiotics' };
const FIRST = ['condition', 'study', 'disease', 'disease_subtype', 'ORR', 'body_site', 'body_subsite', 'subject', 'age', 'age_category', 'sex', 'BMI', 'country', 'non_westernized', 'antibiotics'];
const LAST = ['sequencing_platform', 'DNA_extraction_kit', 'number_reads', 'number_bases', 'median_read_length', 'NCBI_accession'];
const many = (n: number, one: string, more = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;

/** The data that were read as a dataset with its notes and its record. Without the list there are no metadata. */
async function toDataset(read: ReadStudies, l: List | null, site: string, files: [string, Uint8Array][], downloaded: boolean): Promise<Dataset> {
  const ids = read.files.map((f) => f.study), ix = l && { ...l.index, shared: read.shared }, chosen = ix ? ids.flatMap((id) => ix.studies.find((s) => s.study === id) ?? []) : [];
  const gone = new Set(ix ? repeats(ix, ids, site).flatMap((r) => r.samples.map((pair) => `${r.studies[r.out]} ${pair[r.out]}`)) : []);
  const used = read.samples.map((_, j) => j).filter((j) => !gone.has(`${read.samples[j].study} ${read.samples[j].id}`)), names = new Set<string>();
  if (used.length > MAX_SAMPLES) throw new Error(`These files have ${used.length.toLocaleString('en')} samples together. At most ${MAX_SAMPLES.toLocaleString('en')} can be opened at once: choose fewer.`);
  const samples = used.map((j) => { const { study, id } = read.samples[j], name = names.has(id) ? `${study}:${id}` : id; names.add(name); return name; });

  const filled = Object.entries(read.fields).filter(([, v]) => used.some((j) => v[j]));
  const metadata: Dataset['metadata'] = Object.fromEntries(samples.map((s, k) => [s, { study: read.samples[used[k]].study, ...Object.fromEntries(filled.map(([f, v]) => [NAMES[f] ?? f, v[used[k]]])) }]));
  // the fields that can define groups come first, because the first one becomes the comparison
  const groups = new Set(describeFields(samples.map((s) => metadata[s])).filter((f) => f.groups).map((f) => f.name));
  const place = (f: string) => (LAST.includes(f) ? 2000 : (FIRST.includes(f) ? FIRST.indexOf(f) : 100) + (groups.has(f) ? 0 : 1000) + (f === 'study' && !groups.has('condition') ? 300 : 0));
  const metaFields = Object.keys(metadata[samples[0]]).sort((a, b) => place(a) - place(b));

  const n = read.samples.length, features: string[] = [], counts: number[][] = [];
  read.species.forEach((species, i) => { const row = used.map((j) => read.values[i * n + j]); if (row.some((v) => v > 0)) { features.push(species); counts.push(row); } });
  const papers = chosen.map((s) => ({ s, papers: papersOf(s) })), first = papers[0]?.papers[0]?.paper, profiler = ix?.profiler ?? 'MetaPhlAn';
  const listed = (x: Record<string, number>) => Object.entries(x).map(([s, k]) => `${many(k, 'sample')} of ${s}`).join(', ');
  const alone = (k: 'profiles' | 'rows', one: string, more: string) => Object.entries(read.unmatched).filter(([, u]) => u[k]).map(([s, u]) => `${u[k] === 1 ? `1 ${one}` : `${u[k]} ${more}`} (${s})`);
  const unmatched = [...alone('profiles', 'profile that has no metadata under its name', 'profiles that have no metadata under their names'), ...alone('rows', 'sample that has metadata but no profile', 'samples that have metadata but no profile')];
  const notes = [
    `${ids.length === 1 ? 'Study' : `${ids.length} studies`} from curatedMetagenomicData${ix ? ` ${ix.version}` : ''} (Pasolli et al. 2017), all profiled with ${profiler}: percentages of ${many(features.length, 'species', 'species')} in ${many(samples.length, 'sample')}${site ? ` (${site})` : ''}.${ids.length > 1 ? ' A species that a study does not report counts as 0 there.' : ''}`,
    ...(papers.length ? [`Please cite the ${ids.length === 1 ? 'study' : 'studies'} as well: ${papers.map(({ s, papers: p }) => `${s.study}, ${p.map((x) => `${x.paper ? `${x.paper.author} ${x.paper.year}, ` : ''}PMID ${x.pmid}`).join(' and ')}`).join('; ')}.`] : []),
    ...(ix ? cautions(ix, ids, site) : ['The sample metadata of the collection could not be read, so only the names of the samples are known. Add a metadata table, or open the files again later. Samples that are in two studies were not looked for.']),
    ...(Object.keys(read.copies).length ? [`Left out because they were listed twice: ${listed(read.copies)}.`] : []),
    ...(unmatched.length ? [`Left out: ${unmatched.join(', ')}.`] : []),
    ...(ix ? ['Fields on genotype, family, population, place of living and travel are not loaded, where the collection has them.'] : []),
  ];
  const settings: Provenance['settings'] = {
    'Body site': site || 'all', 'Dates of the profiles': [...new Set(read.files.map((f) => f.date))].sort().join(', '), Values: 'percentages of species (s__)', 'Numbers in the metadata': 'rounded to 4 decimals',
    ...(downloaded ? { 'Profiles opened from': 'files that the user had downloaded' } : {}),
    ...(gone.size ? { 'Samples in two studies, used once': String(gone.size) } : {}), ...(Object.keys(read.copies).length ? { 'Left out, listed twice': listed(read.copies) } : {}),
  };
  return recordProvenance({
    name: ids.length > 1 ? `${ids[0]} and ${ids.length - 1} more from curatedMetagenomicData` : first ? `${ids[0]} · ${first.title}` : `${ids[0]} from curatedMetagenomicData`,
    source: FROM, samples, features, counts, taxonomy: Object.fromEntries(features.map((f) => [f, parseLineage(f)])), metadata, metaFields, isRelative: true, measure: 'proportions', notes,
    ref: downloaded ? { kind: 'upload' } : { kind: 'curated', studies: ids, site },
  }, {
    source: 'curated', repository: FROM, accessions: ids, urls: [PAGE, ...(l ? Object.values(PARTS).map((p) => PACKAGE + p) : []), ...read.files.map((f) => officialFile(f.date, f.study))],
    ...(ix ? { release: ix.version } : {}), pipeline: profiler, settings, terms: termsOf('curated'), files: { ...l?.files, ...await hashes(files) },
    publications: papers.flatMap(({ s, papers: p }) => p.map(({ pmid, paper }) => ({ pmid, text: paper ? `${paper.author} ${paper.title}. ${paper.journal} (${paper.year})` : s.study, ...(paper?.doi ? { doi: paper.doi } : {}) }))),
  });
}

const isBzip2 = (b: Uint8Array) => String.fromCharCode(...b.subarray(0, 3)) === 'BZh';

/** Opens studies as one table: every species that is found in at least one of them, 0 where a study does not have it.
 * `site` is a body site such as stool; '' takes all. */
export async function importCurated(studies: string[], site: string, progress: Progress = () => {}, signal?: AbortSignal): Promise<Dataset> {
  progress('Loading the list of studies');
  const l = await curatedList(), ix = l.index, ids = [...new Set(studies)];
  if (!ids.length) throw new Error('Choose at least one study.');
  const chosen = ids.map((id) => {
    const s = ix.studies.find((x) => x.study === id);
    if (!s) throw new Error(`curatedMetagenomicData has no study named ${id}.`);
    if (site && !s.sites[site]) throw new Error(`${id} has no samples of the body site ${site}.`);
    return s;
  });
  const { samples: total } = summary(ix, ids, site);
  if (total > MAX_SAMPLES) throw new Error(`These studies have ${total.toLocaleString('en')} samples together. At most ${MAX_SAMPLES.toLocaleString('en')} can be opened at once: choose fewer studies.`);

  const titles = publications(chosen.flatMap((s) => s.papers), signal).catch(() => null); // the data open without them
  const files: Uint8Array[] = [], part = ids.map(() => 0), stop = new AbortController(), leave = () => stop.abort(signal!.reason);
  if (signal?.aborted) leave();
  signal?.addEventListener('abort', leave, { once: true });
  const READ = 0.8; // share of the bar for the transfer; the rest is for reading the files
  const tell = () => progress(ids.length === 1 ? `Loading ${ids[0]}` : `Loading ${ids.length} studies, ${files.filter(Boolean).length} ready`, READ * part.reduce((a, b) => a + b, 0) / ids.length);
  let next = 0;
  tell();
  try {
    await Promise.all([1, 2, 3].map(async () => {
      while (next < chosen.length) {
        const k = next++, { study, date } = chosen[k];
        files[k] = await download(`./relay/curated/${date}/${study}.relative_abundance.rda`, { from: FROM, maxBytes: 5e6, signal: stop.signal, progress: (read, all) => { part[k] = all ? read / all : 0; tell(); } })
          .catch((e) => { throw stop.signal.aborted ? e : new Error(`${study} could not be loaded. ${(e as Error).message}`); });
        // a server without the relay may answer with a page
        if (!isBzip2(files[k])) throw new Error(`${study} could not be loaded. This address of MADAME does not pass on files of curatedMetagenomicData.`);
        part[k] = 1;
        tell();
      }
    }));
  } finally { stop.abort(); signal?.removeEventListener('abort', leave); }
  const read = await run('studies', { metadata: l.metadata, site, files: ids.map((study, k) => ({ label: study, study, bytes: files[k] })) }, (done) => progress(ids.length === 1 ? 'Reading the table' : 'Joining the studies', READ + (1 - READ) * done), signal);
  await titles;
  return toDataset(read, l, site, chosen.map((s, k) => [`${s.date}.${s.study}.relative_abundance.rda`, files[k]]), false);
}

/** Opens .relative_abundance.rda files that the user has downloaded. Each says inside which study it holds, whatever its name is. */
export async function importCuratedFiles(chosen: File[], site: string, progress: Progress = () => {}, signal?: AbortSignal): Promise<Dataset> {
  const files: { label: string; bytes: Uint8Array }[] = [];
  for (const f of chosen) {
    if (!/\.rda$/i.test(f.name)) throw new Error(`${f.name} was not opened. Choose the file of a study, whose name ends in .relative_abundance.rda.`);
    if (f.size > 20e6) throw new Error(`${f.name} was not opened, because it is larger than the profile of any study.`);
    const bytes = new Uint8Array(await new Response(f).arrayBuffer());
    if (!isBzip2(bytes)) throw new Error(`${f.name} was not opened: inside it is not a file of curatedMetagenomicData, although its name ends in .rda. Download it again.`);
    files.push({ label: f.name, bytes });
  }
  progress('Loading the sample metadata');
  const l = await curatedList().catch(() => null); // the profiles open without them
  const read = await run('studies', { metadata: l?.metadata ?? null, site: l ? site : '', files }, (done) => progress('Reading the files', done), signal);
  const strange = l && read.files.find((f) => !l.index.studies.some((s) => s.study === f.study));
  if (strange) throw new Error(`${strange.study} has no sample metadata in curatedMetagenomicData.`);
  if (l) await publications(l.index.studies.filter((s) => read.files.some((f) => f.study === s.study)).flatMap((s) => s.papers), signal).catch(() => null);
  return toDataset(read, l, l ? site : '', files.map((f, k) => [`${read.files[k].date}.${read.files[k].study}.relative_abundance.rda`, f.bytes]), true);
}
