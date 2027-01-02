// Qiita: search the public studies by a word of their sample metadata, then open one in three steps: its page at Qiita, two
// downloads there, and the two files dropped here. MADAME fetches no data of Qiita itself.
import { defaultSettings } from '../../lib/core/defaults';
import { useEffect, useId, useRef, useState } from 'react';
import type { Ctx } from '../../app/context';
import { openQiita, firstComparison, placeOf, qiitaStudyLink, sampleInfoLink, searchQiita, TOO_LARGE, type QiitaHit } from '../../lib/io/qiita';
import { sourceById } from '../../lib/io/sources';
import { linkOf, reference, shortRef, type RefKey } from '../../lib/references';
import { About, Empty, Explain, Hint, ProgressBar } from '../../ui';
import { chosenTable, combineFiles, planUploads } from './combineFiles';
import { unpackCounts, type Packed } from './packCounts';
import { KIND, type ReadResult } from './readUpload';
import { FileSlot } from './UploadCard';
import { useTabState } from './tabState';
import type { Uploads } from './uploads';
import './qiita.css';

const TOPICS = ['crohn', 'obesity', 'antibiotics', 'infant', 'saliva', 'skin', 'mouse', 'soil', 'ocean'];
const PAGE_SIZE = 15;
const many = (n: number, one: string, more = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;
const Out = ({ to, className, children }: { to: string; className?: string; children: React.ReactNode }) => <a href={to} className={className} target="_blank" rel="noreferrer">{children}</a>;

/** What was asked, and what came. A number is shown as that study without a question to anybody. */
interface Search { words: string; hits?: QiitaHit[]; error?: string }

export default function QiitaData({ ctx }: { ctx: Ctx }) {
  const [typed, setTyped] = useTabState('qiita words', '');
  const [search, setSearch] = useTabState<Search | null>('qiita search', null);
  const [page, setPage] = useTabState('qiita page', 1);
  const running = useRef<AbortController | null>(null), head = useRef<HTMLHeadingElement>(null);
  const wordsId = useId(), hintId = useId();
  useEffect(() => {
    if (search && !search.hits && !search.error) ask(search.words); // the page was left before the answer came
    return () => running.current?.abort();
  }, []);

  const ask = (text: string) => {
    const words = text.trim();
    setTyped(text); setPage(1);
    running.current?.abort();
    if (!words) { setSearch(null); return; }
    if (/^0*[1-9]\d{0,6}$/.test(words)) { setSearch({ words, hits: [{ study: String(Number(words)), title: '', samples: 0 }] }); return; }
    if (!/[a-z]{2}/i.test(words.normalize('NFKD'))) { setSearch({ words, error: 'Type an English word, such as crohn or soil, or the number of a study.' }); return; }
    const mine = running.current = new AbortController();
    setSearch({ words });
    searchQiita(words, mine.signal).then((hits) => setSearch({ words, hits }), (e: Error) => { if (!mine.signal.aborted) setSearch({ words, error: e.message }); });
  };
  const hits = search?.hits, byNumber = !!hits && hits.length === 1 && !hits[0].samples;
  const pages = Math.max(1, Math.ceil((hits?.length ?? 0) / PAGE_SIZE));
  const turnTo = (n: number) => { setPage(n); requestAnimationFrame(() => { head.current?.scrollIntoView({ block: 'center' }); head.current?.focus({ preventScroll: true }); }); };

  return (
    <>
      <p className="lede">Find a study, download two files at Qiita, and open them here. <Explain title="What is in Qiita, and which table to take" label="More">
        <p>Qiita (University of California San Diego) holds studies that their authors have made public and processes their reads in the same ways. The search looks at the metadata of single samples, not at abstracts, so a study can appear because one word stands in a field of no interest. It does not show whether the study has a 16S table; the page of the study does.</p>
        <p>Take a table made by closed-reference picking: its features are OTUs of the Greengenes 13_8 reference at 97% identity, and their lineages are in the file. Reads that resemble no reference are missing, more of them in soil, water and sediment than in the human gut. Deblur tables have sequences as features and no lineages, so they need a taxonomy file as well; open them under “Your files”.</p>
        <p>Studies from different laboratories differ in primers, reads and sample handling, also here.</p>
      </Explain></p>
      <form onSubmit={(e) => { e.preventDefault(); ask(typed); }}>
        <div className="fields">
          <div className="field wide"><span><label htmlFor={wordsId}>Words in the sample metadata, or a study number</label> <Hint label="How several words are searched">Several words find samples that mention all of them.</Hint></span>
            <input id={wordsId} type="text" value={typed} maxLength={200} placeholder="crohn biopsy" aria-describedby={hintId} onChange={(e) => setTyped(e.target.value)} /></div>
        </div>
        <p id={hintId} className="small muted">Search words go through this server to redbiom, the search service of Qiita, without encryption, so do not type anything confidential.</p>
        <div className="row"><button className="btn primary">Search Qiita</button></div>
      </form>
      <div className="taglist try-row" role="group" aria-label="Topics"><span>Or try</span>
        {TOPICS.map((t) => <button key={t} type="button" className="chip" onClick={() => ask(t)}>{t}</button>)}
      </div>

      {search && !hits && !search.error && <div className="search-progress" role="status"><span className="small">Asking Qiita for “{search.words}”…</span><ProgressBar label="Searching Qiita" /></div>}
      {search?.error && <div className="note" role="alert">{search.error} <button type="button" className="link-btn" onClick={() => ask(search.words)}>Try again</button></div>}
      {search && hits && (
        <div className="mgnify-results">
          <div className="results-head" role="status">
            <h3 ref={head} tabIndex={-1}>{byNumber ? `Study ${hits[0].study}` : `${many(hits.length, 'study', 'studies')} for “${search.words}”`}</h3>
            {pages > 1 && <span className="row"><span className="muted">Page {page} of {pages}</span>
              <button className="btn small" disabled={page <= 1} onClick={() => turnTo(page - 1)}>Previous</button>
              <button className="btn small" disabled={page >= pages} onClick={() => turnTo(page + 1)}>Next</button></span>}
          </div>
          {!hits.length && <Empty text="No sample mentions this. Try one word only, or another word for the same thing, such as stool for faeces." />}
          {hits.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((s) => <Study key={s.study} s={s} ctx={ctx} />)}
        </div>
      )}

      <Terms />
    </>
  );
}

function Terms() {
  const s = sourceById('qiita')!;
  return (
    <section className="qiita-terms">
      <h3>Terms</h3>
      <p><b>For research, not for clinical use.</b> {s.dataLicence.text} <Out to={s.dataLicence.url}>FAQ of Qiita</Out>, <Out to={s.terms!.url}>{s.terms!.text}</Out>.</p>
      <About title="Citation and copies" inline><p>The files come from Qiita; MADAME holds no copy and passes none on. What you open stays in this browser.</p>
      <p>{s.attribution} {s.refs.map((k, i) => <span key={k}>{i > 0 && '; '}<Out to={linkOf(reference(k as RefKey))}>{shortRef(k as RefKey)}</Out></span>)}.</p></About>
    </section>
  );
}

function Study({ s, ctx }: { s: QiitaHit; ctx: Ctx }) {
  const name = s.title || `Study ${s.study}`;
  const [opened, setOpened] = useState(false); // once opened, the chosen files stay
  return (
    <div className="result">
      <h4>{name}</h4>
      <p className="small muted"><b>Qiita {s.study}</b>{s.samples ? `, ${many(s.samples, 'sample mentions', 'samples mention')} this (the study can have more)` : ''}</p>
      {s.study === TOO_LARGE ? <p className="small">The American Gut Project is too large to open here: its sample information alone has more than 700 MB.</p> : null}
      <div className="row small"><Out to={qiitaStudyLink(s.study)}>Open in Qiita</Out></div>
      {s.study !== TOO_LARGE && <details className="study-inside" onToggle={() => setOpened(true)}><summary>Download and open this study</summary>{opened && <Import study={s.study} title={s.title} known={s.samples > 0} ctx={ctx} />}</details>}
    </div>
  );
}

// off the page, so that a large table does not freeze it
function readAway(slot: 'table' | 'meta', file: File): Promise<ReadResult> {
  return new Promise((done) => {
    const w = new Worker(new URL('./read.worker.ts', import.meta.url), { type: 'module', name: 'madame-read' });
    const end = (r: ReadResult) => { w.terminate(); done(r); };
    w.onmessage = (e: MessageEvent<Packed>) => end(unpackCounts(e.data));
    w.onerror = () => end({ read: null, label: file.name, issues: [{ severity: 'error', file: file.name, text: 'Could not read this file: the browser ran out of memory.' }] });
    w.postMessage({ slot, file, orientation: 'auto' });
  });
}

const SLOTS = [
  { slot: 'table', words: { title: 'Table', hint: 'The ZIP that Qiita gives for the table, or the .biom file inside' } },
  { slot: 'meta', words: { title: 'Sample information', hint: 'The ZIP that Qiita gives, or the .txt file inside' } },
] as const;

/** What to download, and the place for the two files. `known`: the search has shown that the study is public. */
function Import({ study, title, known, ctx }: { study: string; title: string; known: boolean; ctx: Ctx }) {
  const [u, setU] = useState<Uploads>({ base: null, files: {}, reading: {} });
  const [failed, setFailed] = useState('');
  const turn = useRef({ table: 0, meta: 0 }); // a file that was replaced or removed while it was read is dropped
  const set = (slot: 'table' | 'meta', file: Uploads['files']['table'], reading?: string) => setU((x) => ({ ...x, files: { ...x.files, [slot]: file }, reading: Object.fromEntries(Object.entries({ ...x.reading, [slot]: reading }).filter(([, v]) => v)) }));
  const choose = async (file: File, at: 'table' | 'meta') => {
    setFailed('');
    const slot = await placeOf(file, at), mine = ++turn.current[slot];
    set(slot, undefined, file.name);
    const result = await readAway(slot, file);
    if (turn.current[slot] === mine) set(slot, { ...result, file, orientation: 'auto', batch: 0 });
  };
  const plan = planUploads(u, ctx.dsAll), table = chosenTable(u), ready = plan.action === 'load' && !!table;
  const unnamed = table && !table.features.some((f) => table.taxonomy[f]?.some(Boolean));
  const open = () => { setFailed(''); void ctx.requestWorkspace({
    name: title || `Qiita study ${study}`, tab: 'check', loading: `Opening study ${study}…`, onError: (e) => setFailed((e as Error).message),
    get: async () => {
      const ds = await openQiita(study, title, combineFiles(table!, u), SLOTS.flatMap(({ slot }) => (u.files[slot] ? [{ kind: KIND[slot], file: u.files[slot]!.file }] : [])));
      return { dataset: ds, settings: { ...defaultSettings(ds), ...firstComparison(ds) } };
    },
  }); };
  return (
    <>
      <ol className="qiita-steps">
        <li><b>Table.</b> <Out to={qiitaStudyLink(study)}>Open the page of the study</Out>. Under Artifacts, find a row with the data type 16S whose algorithm starts with “Pick closed-reference OTUs”, and press the download sign beside its number. If there are several, take the longest trimming length, or one without trimming. The ZIP can be large, up to 1 GB, because it holds more than the table; MADAME reads only the table.</li>
        <li><b>Sample information.</b> {known ? '' : 'If the page of the study opens, the study is public. Then '}<Out to={sampleInfoLink(study)}>{known ? 'Download the sample information' : 'download the sample information'}</Out> from Qiita, a small ZIP.</li>
        <li><b>Drop both files here.</b> There is no need to unpack them. They stay in this browser.</li>
      </ol>
      <div className="file-slots main-files">
        {SLOTS.map(({ slot, words }) => <FileSlot key={slot} slot={slot} words={words} several chosen={u.files[slot]} reading={u.reading[slot]} issues={plan.issues[slot]}
          onFiles={(files) => files.forEach((f) => choose(f, slot))} onRemove={() => { turn.current[slot]++; set(slot, undefined); setFailed(''); }} />)}
      </div>
      {unnamed && <p className="small">A table without lineages is probably not a closed-reference table. Choose a row that starts with “Pick closed-reference OTUs”, or open this one under “Your files” with a taxonomy file.</p>}
      {failed && <div className="note" role="alert">{failed}</div>}
      <div className="row"><button type="button" className="btn primary" disabled={!ready} aria-label={`Open study ${study}`} onClick={open}>Open this study</button>
        {ready && !u.files.meta && <span className="small muted">Without the sample information there are no groups to compare.</span>}</div>
    </>
  );
}
