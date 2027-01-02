// MGnify under “Search repositories”: search the studies that MGnify has analysed, see which are ready to analyse (a table of taxa and a
// field that can define groups) before anything is imported, and import one with its sample metadata. Only search words and
// accessions leave the browser. SRAscout is a link.
import { useEffect, useId, useRef, useState } from 'react';
import type { Ctx } from '../../app/context';
import { OpenElsewhere } from '../../app/workspace/OpenElsewhere';
import type { DatasetRef } from '../../lib/core/types';
import { DownloadError } from '../../lib/io/download';
import { importMgnify, isStudyAccession, mgnifyLookup, mgnifyStudyLink, ncbiLink, runSelectorLink, searchMgnify, srascoutSearchLink, studyRecord, type MgnifyField, type MgnifyHit, type MgnifyPage, type MgnifyStudy, type MgnifyTable } from '../../lib/io/remote';
import { Empty, Explain, Field, ProgressBar, trunc } from '../../ui';
import { recordedText } from './recordedFields';
import { useTabState } from './tabState';

const BIOMES: { label: string; id: string }[] = [
  { label: 'Any biome', id: '' },
  { label: 'Human gut', id: 'root:Host-associated:Human:Digestive system' },
  { label: 'Human oral', id: 'root:Host-associated:Human:Digestive system:Oral' },
  { label: 'Human skin', id: 'root:Host-associated:Human:Skin' },
  { label: 'Human reproductive system', id: 'root:Host-associated:Human:Reproductive system' },
  { label: 'Other mammals', id: 'root:Host-associated:Mammals' },
  { label: 'Plants', id: 'root:Host-associated:Plants' },
  { label: 'Soil', id: 'root:Environmental:Terrestrial:Soil' },
  { label: 'Marine', id: 'root:Environmental:Aquatic:Marine' },
  { label: 'Freshwater', id: 'root:Environmental:Aquatic:Freshwater' },
  { label: 'Wastewater', id: 'root:Engineered:Wastewater' },
  { label: 'Food production', id: 'root:Engineered:Food production' },
];
const biome = (label: string) => BIOMES.find((b) => b.label === label)!.id;
const TOPICS = [
  { label: 'Human gut', search: '', lineage: biome('Human gut') },
  { label: 'Oral', search: '', lineage: biome('Human oral') },
  { label: 'Skin', search: '', lineage: biome('Human skin') },
  { label: 'Marine', search: '', lineage: biome('Marine') },
  { label: 'Soil', search: '', lineage: biome('Soil') },
  { label: 'Wastewater', search: '', lineage: biome('Wastewater') },
  { label: 'Antibiotics', search: 'antibiotic', lineage: '' },
  { label: 'Cancer', search: 'cancer', lineage: '' },
];
/** Studies that were imported and compared on the date below; each opens with the comparison named here. */
const CHECKED_ON = '1 January 2027';
const CHECKED = [
  { id: 'MGYS00006394', title: 'Response to PD-1 blockade', where: 'Mouse gut, 47 samples', compares: 'responders and non-responders' },
  { id: 'MGYS00006217', title: 'First foods of infants', where: 'Human gut, 428 samples', compares: 'early and standard introduction' },
  { id: 'MGYS00002277', title: 'Recurrent mouth ulcers', where: 'Human oral, 89 samples', compares: 'aphthous stomatitis and healthy controls' },
  { id: 'MGYS00005141', title: 'Two ocean stations', where: 'Marine, 130 metagenomes', compares: 'Sargasso Sea and North Pacific' },
  { id: 'MGYS00006743', title: 'Soil fungi', where: 'Soil, 300 samples', compares: 'forest and grassland' },
  { id: 'MGYS00001110', title: 'Sewage treatment', where: 'Wastewater, 70 metagenomes', compares: 'sewage, sludge, biosolids and surface water' },
];
const PAGE_SIZE = 15;

/** `file`: the address of a table that could not be read */
interface Failure { text: string; again: () => void; file?: string }
type StudyState = MgnifyStudy | null | 'loading' | { error: string };
const known = (s: StudyState | undefined): s is MgnifyStudy => !!s && typeof s === 'object' && 'downloads' in s;
const groupsOf = (s: MgnifyStudy) => s.fields.filter((f) => f.groups);
const isReady = (s: StudyState | undefined) => known(s) && s.downloads.length > 0 && groupsOf(s).length > 0;
const words = (field: string) => field.replace(/_/g, ' ');
const tableName = (d: MgnifyTable) => d.marker + (d.pipeline && `, pipeline ${d.pipeline}`);
/** What another tab, or a link, needs to open the same table. */
const labelOf = (d: MgnifyTable) => `${d.label}${d.pipeline && `, pipeline ${d.pipeline}`}`;
const refOf = (id: string, name: string, d: MgnifyTable): DatasetRef => ({ kind: 'mgnify', accession: id, mgys: id, studyName: name, tableUrl: d.url, label: labelOf(d) });
/** The table that a study is loaded with, once MGnify has said what there is. */
const bestOf = (s: StudyState | undefined) => (known(s) ? s.downloads.find((d) => d.url === s.best) : undefined);
const many = (n: number, one: string, more = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;

export default function PublicData({ ctx }: { ctx: Ctx }) {
  const [search, setSearch] = useTabState('mgnify words', '');
  const [lineage, setLineage] = useTabState('mgnify biome', biome('Human gut'));
  const [sequencing, setSequencing] = useTabState('mgnify sequencing', '');
  const [least, setLeast] = useTabState('mgnify least', 0);
  const [onlyReady, setOnlyReady] = useTabState('mgnify ready', false);
  const [page, setPage] = useTabState<MgnifyPage | null>('mgnify page', null);
  const [asked, setAsked] = useTabState('mgnify asked', { search: '', lineage, sequencing }); // the search the results belong to, whatever is typed since
  const [busy, setBusy] = useState(false);
  const found = useRef<HTMLHeadingElement>(null);
  const [err, setErr] = useState<Failure | null>(null);
  const [studies, setStudies] = useTabState<Record<string, StudyState>>('mgnify studies', {});
  const [failed, setFailed] = useState<Record<string, Failure | null>>({});
  const latest = useRef(0);
  useEffect(() => {
    // back at a list: go on with the studies that were not looked at yet
    if (page) { latest.current = 1; void lookInto(page.results.filter((h) => !known(studies[h.accession]) && studies[h.accession] !== null), 1); }
    return () => { latest.current = -1; }; // nothing more is asked once the page is left
  }, []);

  const look = async (acc: string) => {
    setStudies((m) => ({ ...m, [acc]: 'loading' }));
    const r: StudyState = await mgnifyLookup(acc).catch((e) => ({ error: (e as Error).message }));
    setStudies((m) => ({ ...m, [acc]: r }));
  };
  /** Looks into every study of the page, three at a time, until another search is made. */
  const lookInto = async (results: MgnifyHit[], turn: number) => {
    const left = results.map((h) => h.accession);
    await Promise.all([1, 2, 3].map(async () => { for (let acc = left.shift(); acc && latest.current === turn; acc = left.shift()) await look(acc); }));
  };
  const run = async (p: { search: string; lineage: string; sequencing: string; page?: number }) => {
    if (latest.current < 0) latest.current = 0; // StrictMode runs the clean-up once at the start
    const turn = ++latest.current;
    setBusy(true); setErr(null);
    try {
      const r = await searchMgnify({ ...p, pageSize: PAGE_SIZE });
      if (latest.current !== turn) return;
      setPage(r); setAsked({ search: p.search, lineage: p.lineage, sequencing: p.sequencing });
      void lookInto(r.results, turn);
    } catch (e) { if (latest.current === turn) setErr({ text: (e as Error).message, again: () => run(p) }); }
    setBusy(false);
    // the button that was pressed is switched off while it works, which drops the focus: go on at the results
    requestAnimationFrame(() => { if (document.activeElement === document.body) found.current?.focus(); });
  };
  const turnTo = (n: number) => run({ ...asked, page: n });

  const load = async (id: string, name: string, table?: MgnifyTable): Promise<void> => {
    setFailed((m) => ({ ...m, [id]: null }));
    const first = table ?? bestOf(studies[id]);
    await ctx.requestWorkspace({ name: name || id, tab: 'check', loading: `Asking MGnify for ${id}…`,
      elsewhere: first && refOf(id, name, first),
      get: async (tell, signal) => {
      let d = table;
      if (!d) { const s = await studyRecord(id, signal); d = s?.downloads.find((x) => x.url === s.best); }
      if (!d) throw new Error('MGnify has no table of taxa for this study.');
      return { dataset: await importMgnify(id, id, name, d.url, labelOf(d), tell, signal) };
      },
      onError: (e) => setFailed((m) => ({ ...m, [id]: { text: (e as Error).message, again: () => load(id, name, table), file: e instanceof DownloadError && e.url.startsWith('https://ftp.') ? e.url : undefined } })) });
  };

  const wordsId = useId();
  const results = page?.results ?? [];
  const read = results.filter((h) => studies[h.accession] !== undefined && studies[h.accession] !== 'loading').length;
  const fits = (h: MgnifyHit) => {
    const s = studies[h.accession];
    if (!known(s)) return !(onlyReady || least) || s === undefined || s === 'loading'; // stays until it has been looked at
    return (!onlyReady || isReady(s)) && s.samples >= least;
  };
  const shown = results.filter(fits);
  return (
    <>
      <p className="lede">Search words go to MGnify through the server of MADAME. Data come straight from EMBL-EBI, which then sees your internet address. <Explain title="About the studies of MGnify" label="More">
        <p>MGnify (EMBL-EBI) has analysed public studies of all biomes. See the tables and the sample metadata of a study before you open it.</p>
        <p><b>Where the data come from.</b> Tables are read from the file server of EMBL-EBI, sample metadata from the European Nucleotide Archive. If the archive does not answer, MADAME passes the metadata of MGnify on without keeping them.</p>
        <p><b>Ready to analyse</b> means that MGnify has a table of taxa for the study and that its sample metadata have a field with 2 to 12 values, at least two of them with three or more samples. MADAME reads the first 100 samples for this. Whether that field answers your question, and whether the groups differ in something else, is for you to judge; the data check helps.</p>
        <p>Many studies do not give the diagnosis to the archives. You can load their table and add your own metadata table, with the run accessions as sample names.</p>
        <p><b>Studies that are known to work.</b> Each was imported and compared on {CHECKED_ON}. It opens with the comparison named on its card.</p>
        <p><b>Raw reads.</b> MADAME does not analyse them. <a href={srascoutSearchLink({})} target="_blank" rel="noreferrer">SRAscout</a> is another website that helps to find them.</p>
      </Explain></p>
      <form onSubmit={(e) => {
        e.preventDefault();
        const typed = search.trim(), one = isStudyAccession(typed); // names one study, so the other choices could only hide it
        if (one) { setLineage(''); setSequencing(''); }
        run(one ? { search: typed.toUpperCase(), lineage: '', sequencing: '', page: 1 } : { search: typed, lineage, sequencing, page: 1 });
      }}>
        <div className="fields">
          <div className="field wide"><label htmlFor={wordsId}>Keywords or accession</label>
            <input id={wordsId} type="text" maxLength={200} value={search} placeholder="colorectal, PRJEB6070, antibiotic" onChange={(e) => setSearch(e.target.value)} /></div>
          <Field label="Biome"><select value={lineage} onChange={(e) => setLineage(e.target.value)}>{BIOMES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></Field>
          <Field label="Sequencing"><select value={sequencing} onChange={(e) => setSequencing(e.target.value)}>
            <option value="">Any</option><option value="AMPLI">Amplicon (16S, 18S, ITS)</option><option value="METAG">Shotgun metagenome</option><option value="METAT">Metatranscriptome</option><option value="ASSEM">Assembly</option>
          </select></Field>
        </div>
        <div className="row"><button className="btn primary" disabled={busy}>{busy ? 'Searching…' : 'Search MGnify'}</button></div>
      </form>
      <div className="taglist try-row" role="group" aria-label="Topics"><span>Or choose a topic</span>
        {TOPICS.map((p) => <button key={p.label} type="button" className="chip" disabled={busy} onClick={() => { setSearch(p.search); setLineage(p.lineage); run({ search: p.search, lineage: p.lineage, sequencing }); }}>{p.label}</button>)}
      </div>
      {busy && <div className="search-progress" role="status"><span className="small">Searching MGnify…</span><ProgressBar label="Searching MGnify" /></div>}
      {err && <Failed {...err} text={`MGnify could not be searched: ${err.text}`} />}

      {page && (
        <div className="mgnify-results">
          <div className="results-head" role="status">
            <h3 ref={found} tabIndex={-1}>{many(page.count, 'study', 'studies')}</h3>
            {page.pages > 1 && <span className="row"><span className="muted">Page {page.page} of {page.pages}</span>
              <button className="btn small" disabled={busy || page.page <= 1} onClick={() => turnTo(page.page - 1)}>Previous</button>
              <button className="btn small" disabled={busy || page.page >= page.pages} onClick={() => turnTo(page.page + 1)}>Next</button></span>}
          </div>
          {results.length === 0 ? <Empty text="No study matches. Try fewer keywords, another biome or any sequencing." /> : <>
            {read < results.length
              ? <div className="search-progress"><span className="small">Looking for tables and metadata, {read} of {results.length} studies</span><ProgressBar label="Looking for tables and metadata" done={read / results.length} /></div>
              : <p className="small muted">Ready to analyse: {results.filter((h) => isReady(studies[h.accession])).length} of {many(results.length, 'study', 'studies')} on this page</p>}
            <div className="row result-filters">
              <label className="check"><input type="checkbox" checked={onlyReady} onChange={(e) => setOnlyReady(e.target.checked)} /> Only studies ready to analyse</label>
              <label className="check">Samples <select value={least} onChange={(e) => setLeast(Number(e.target.value))}><option value={0}>any number</option>{[20, 50, 100, 200].map((n) => <option key={n} value={n}>at least {n}</option>)}</select></label>
            </div>
            {shown.length === 0 && <Empty text={`No study on this page fits${page.page < page.pages ? '; go to the next page or' : ';'} remove a filter.`} />}
            {shown.map((h) => <Study key={h.accession} h={h} s={studies[h.accession]} failed={failed[h.accession]} retry={() => look(h.accession)} load={(d) => load(h.accession, h.name, d)} />)}
          </>}
        </div>
      )}

      <h3 className="checked-head">Studies that are known to work</h3>
      <div className="study-cards checked">
        {CHECKED.map((e) => { const best = bestOf(studies[e.id]); return (
          <div key={e.id} className="result">
            <h4>{e.title}</h4>
            <div className="small muted">{e.where}</div>
            <p>{e.compares[0].toUpperCase() + e.compares.slice(1)}</p>
            <div className="row"><button className="btn small" aria-label={`Load this study: ${e.title}`} onClick={() => load(e.id, e.title)}>Load this study</button>
              {best && <OpenElsewhere data={refOf(e.id, e.title, best)} name={e.title} />}
              <a className="small" href={mgnifyStudyLink(e.id)} target="_blank" rel="noreferrer">{e.id}</a></div>
            {failed[e.id] && <Failed {...failed[e.id]!} />}
          </div>
        ); })}
      </div>
    </>
  );
}

/** What went wrong, and a button that does the same once more. */
const Failed = ({ text, again, file }: Failure) => (
  <div className="note" role="alert">{text} <button type="button" className="link-btn" onClick={again}>Try again</button>{file && <> or <a href={file} target="_blank" rel="noreferrer">open the file at EMBL-EBI</a></>}</div>
);

/** What is known of a study before it is imported, in one line. */
function Status({ s, retry }: { s: StudyState | undefined; retry: () => void }) {
  if (s === undefined || s === 'loading') return <p className="small muted ready-line">Looking for tables and metadata…</p>;
  if (s === null) return <p className="small muted ready-line">MGnify no longer has this study.</p>;
  if (!known(s)) return <p className="small ready-line" role="alert">Not checked: {s.error} <button type="button" className="link-btn" onClick={retry}>Try again</button></p>;
  const fields = groupsOf(s), samples = many(s.samples, 'sample');
  if (!s.downloads.length) return <p className="small ready-line"><b className="ready no">No table of taxa</b> {samples}</p>;
  if (!fields.length) return <p className="small ready-line"><b className="ready part">Table only</b> {samples}, no field that can define groups</p>;
  return <p className="small ready-line"><b className="ready yes">Ready to analyse</b> {samples}, groups by {fields.slice(0, 3).map((f) => words(f.name)).join(', ')}{fields.length > 3 && ` and ${fields.length - 3} more`}</p>;
}

/** One study that was found. Its tables and metadata fold out. */
function Study({ h, s, failed, retry, load }: { h: MgnifyHit; s: StudyState | undefined; failed?: Failure | null; retry: () => void; load: (d: MgnifyTable) => void }) {
  const facts = [h.biome, h.sequencing.join(' and ').toLowerCase(), h.bioproject || h.secondary, h.centre && trunc(h.centre, 40)].filter(Boolean).join(', ');
  const best = bestOf(s);
  return (
    <div className="result">
      <h4>{h.name}</h4>
      <p className="small muted"><b>{h.accession}</b>, {facts}</p>
      <Status s={s} retry={retry} />
      <div className="row small">
        {best && <button className="btn small tinted" aria-label={`Load ${h.accession}: ${h.name}`} onClick={() => load(best)}>Load this study</button>}
        {best && <OpenElsewhere data={refOf(h.accession, h.name, best)} name={h.name} />}
        <a href={mgnifyStudyLink(h.accession)} target="_blank" rel="noreferrer">Study on MGnify</a>
        {h.bioproject && <a href={ncbiLink(h.bioproject)} target="_blank" rel="noreferrer">NCBI BioProject</a>}
      </div>
      {failed && <Failed {...failed} />}
      {(h.abstract || (known(s) && best)) && <details className="study-inside"><summary>{known(s) && best ? `${h.abstract ? 'Summary, sample' : 'Sample'} metadata and ${many(s.downloads.length, 'table')}` : 'Summary'}</summary>
        {h.abstract && <p className="small">{trunc(h.abstract, 260)}</p>}
        {known(s) && best && <><Metadata s={s} h={h} />
        <h5>Tables of taxa</h5>
        <p className="small">“Load this study” takes {tableName(best)}: {/ITS/.test(best.marker) ? 'the title says that fungi were sequenced' : 'the newest pipeline'}{/16S/.test(best.marker) ? ', and the usual marker for bacteria and archaea' : ''}.</p>
        <ul className="study-tables">{s.downloads.map((d) => <li key={d.url}><button type="button" className="link-btn" style={{ textAlign: 'left' }} title={d.file} onClick={() => load(d)}>Load {tableName(d)}</button>{d === best && <span className="small muted"> recommended</span>}</li>)}</ul></>}
      </details>}
    </div>
  );
}

const FIELDS = 8;
function Metadata({ s, h }: { s: MgnifyStudy; h: MgnifyHit }) {
  const [all, setAll] = useState(false);
  const fields = all ? s.fields : s.fields.slice(0, FIELDS);
  const from = s.read < s.samples ? `the first ${s.read} of ${s.samples.toLocaleString('en')} samples` : `all ${many(s.samples, 'sample')}`;
  const values = (f: MgnifyField) => f.values.length > 12 ? `${f.values.length} different values, such as ${f.values.slice(0, 2).map(([v]) => trunc(v, 40)).join(', ')}` : f.values.slice(0, 6).map(([v, n]) => `${trunc(v, 50)} (${n})`).join(', ') + (f.values.length > 6 ? ', …' : '');
  return <>
    <h5>Sample metadata, {from}</h5>
    {s.fields.length > 0 && <p className="small">{recordedText(s.fields, s.read)}</p>}
    {!groupsOf(s).length && <p className="small">No field here can define groups. Load the table, then add a metadata table with the run accessions as sample names{h.bioproject && <>; <a href={runSelectorLink(h.bioproject)} target="_blank" rel="noreferrer">NCBI’s Run Selector</a> may list more about the samples</>}.</p>}
    {fields.length > 0 && <div className="scroll"><table className="data study-fields"><thead><tr><th>Field</th><th>Values (samples)</th><th>Can define groups</th></tr></thead>
      <tbody>{fields.map((f) => <tr key={f.name}><td>{words(f.name)}</td><td>{values(f)}</td><td>{f.groups ? 'yes' : ''}</td></tr>)}</tbody></table></div>}
    {s.fields.length > FIELDS && <button type="button" className="link-btn small" onClick={() => setAll(!all)}>{all ? 'Show fewer fields' : `Show all ${s.fields.length} fields`}</button>}
  </>;
}
