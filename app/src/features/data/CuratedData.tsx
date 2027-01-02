// curatedMetagenomicData: choose human metagenome studies that were all processed in the same way and open them as one table.
// The list and the metadata come from the repository of the package, the profiles through the server of MADAME, and the titles of
// the publications from Europe PMC. MADAME has no copy of any of them.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { OpenElsewhere } from '../../app/workspace/OpenElsewhere';
import { defaultSettings } from '../../lib/core/defaults';
import type { Dataset, DatasetRef } from '../../lib/core/types';
import { cautions, CONTROL, curatedIndex, importCurated, importCuratedFiles, MAX_SAMPLES, officialFile, papersOf, partOf, publications, RECORDED, recordedIn, summary, UNKNOWN, type CuratedIndex, type CuratedStudy } from '../../lib/io/curated';
import type { Progress } from '../../lib/io/remote';
import { Empty, Explain, Field, FileButton, ProgressBar, trunc } from '../../ui';
import './curated.css';
import { FormatPreview } from './FormatPreview';
import { Recorded } from './Recorded';
import { forgetTabState, useTabState } from './tabState';

const SITES: Record<string, string> = { // the order of the choice; other sites follow under their own name
  stool: 'Gut (stool)', oralcavity: 'Mouth', skin: 'Skin', vagina: 'Vagina', nasalcavity: 'Nose', milk: 'Breast milk',
};
const siteName = (s: string) => SITES[s] ?? s;
/** The short names of the collection that do not explain themselves. */
const CONDITIONS: Record<string, string> = {
  CRC: 'Colorectal cancer', adenoma: 'Colorectal adenoma', carcinoma_surgery_history: 'After surgery for carcinoma', IBD: 'Inflammatory bowel disease', T2D: 'Type 2 diabetes', T1D: 'Type 1 diabetes', IGT: 'Impaired glucose tolerance',
  ACVD: 'Atherosclerotic cardiovascular disease', CAD: 'Coronary artery disease', HF: 'Heart failure', AS: 'Ankylosing spondylitis', BD: 'Behçet’s disease', PD: 'Parkinson’s disease', AD: 'Atopic dermatitis', 'ME/CFS': 'Chronic fatigue syndrome',
  CDI: 'Clostridioides difficile infection', FMT: 'Recipient of a faecal transplant', donor: 'Donor of a faecal transplant', STEC: 'Shiga-toxigenic E. coli', STH: 'Soil-transmitted helminths', MDRB: 'Multidrug-resistant bacteria', SRP: 'Periodontitis after treatment',
  premature_born: 'Born prematurely', fatty_liver: 'Fatty liver disease', acute_diarrhoea: 'Acute diarrhoea', cephalosporins: 'Treated with cephalosporins', respiratoryinf: 'Respiratory infection', skininf: 'Skin infection', suspinf: 'Suspected infection',
  infectiousgastroenteritis: 'Infectious gastroenteritis', pyelonefritis: 'Pyelonephritis', TKI_dependent_diarrhoea: 'Diarrhoea from kinase inhibitors', 'peri-implantitis': 'Peri-implantitis',
};
const conditionName = (c: string) => CONDITIONS[c] ?? (c[0].toUpperCase() + c.slice(1)).replace(/_/g, ' ');
const COUNTRIES: Record<string, string> = {
  AUT: 'Austria', BGD: 'Bangladesh', BRN: 'Brunei', CAN: 'Canada', CHN: 'China', CMR: 'Cameroon', DEU: 'Germany', DNK: 'Denmark', ESP: 'Spain', EST: 'Estonia', ETH: 'Ethiopia', FIN: 'Finland', FJI: 'Fiji', FRA: 'France', GBR: 'United Kingdom', GHA: 'Ghana', HUN: 'Hungary',
  IDN: 'Indonesia', IND: 'India', IRL: 'Ireland', ISL: 'Iceland', ISR: 'Israel', ITA: 'Italy', JPN: 'Japan', KAZ: 'Kazakhstan', KOR: 'South Korea', LBR: 'Liberia', LUX: 'Luxembourg', MDG: 'Madagascar', MNG: 'Mongolia', MYS: 'Malaysia', NLD: 'Netherlands', NOR: 'Norway',
  PER: 'Peru', PHL: 'Philippines', RUS: 'Russia', SGP: 'Singapore', SLV: 'El Salvador', SVK: 'Slovakia', SWE: 'Sweden', TZA: 'Tanzania', USA: 'United States',
};
const country = (c: string) => COUNTRIES[c] ?? c;
const many = (n: number, one: string, more = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;
const countries = (list: string[]) => (list.length > 4 ? `${list.slice(0, 3).map(country).join(', ')} and ${list.length - 3} more countries` : list.map(country).join(', '));
const counts = (list: [string, number][], most = 4) => list.slice(0, most).map(([c, n]) => `${n.toLocaleString('en')} ${c}`).join(', ') + (list.length > most ? ` and ${list.slice(most).reduce((n, [, k]) => n + k, 0).toLocaleString('en')} others` : '');

interface Comparison { field: string; a: string; b: string }
interface Ready { title: string; studies: string[]; site: string; compare: Comparison; text: string; /** what can mislead, always in sight */ care?: string }
/** Sets that were opened, compared and pooled on the date below. */
const CHECKED_ON = '1 January 2027';
const SETS: Ready[] = [
  { title: 'Colorectal cancer', site: 'stool', compare: { field: 'condition', a: CONTROL, b: 'CRC' }, text: 'Every cohort with cancer and controls, in nine countries. Five of them have adenomas as well.',
    studies: ['FengQ_2015', 'GuptaA_2019', 'HanniganGD_2017', 'ThomasAM_2018a', 'ThomasAM_2018b', 'VogtmannE_2016', 'WirbelJ_2018', 'YachidaS_2019', 'YuJ_2015', 'ZellerG_2014'] },
  { title: 'Inflammatory bowel disease', site: 'stool', compare: { field: 'condition', a: CONTROL, b: 'IBD' }, text: 'Cohorts with patients and controls. Crohn’s disease and ulcerative colitis are in the field disease_subtype.', care: 'Many people gave several samples: use subject as the block in the design.',
    studies: ['HallAB_2017', 'HMP_2019_ibdmdb', 'IjazUZ_2017', 'NielsenHB_2014'] },
  { title: 'Type 2 diabetes', site: 'stool', compare: { field: 'condition', a: CONTROL, b: 'T2D' }, text: 'One sample per person. The metabolic syndrome is MS in the field disease.', care: 'Metformin changes the gut, too, and many controls of MetaCardis have metabolic syndrome.',
    studies: ['KarlssonFH_2013', 'MetaCardis_2020_a', 'QinJ_2012', 'SankaranarayananK_2015'] },
  { title: 'Immunotherapy of melanoma', site: 'stool', compare: { field: 'ORR', a: 'no', b: 'yes' }, text: 'Response is the field ORR: the tumour shrank, or not. Pooled over the three cohorts, no genus stands out.',
    studies: ['FrankelAE_2017', 'LeeKA_2022', 'WindTT_2020'] },
  { title: 'Dental implants', site: 'oralcavity', compare: { field: 'condition', a: CONTROL, b: 'peri-implantitis' }, text: 'Plaque below the gum at healthy implants, with mucositis and with peri-implantitis.', care: 'Some people gave several samples.', studies: ['GhensiP_2019'] },
];
const FIRST_SHOWN = 6;
const Out = ({ to, children }: { to: string; children: ReactNode }) => <a href={to} target="_blank" rel="noreferrer">{children}</a>;
/** What failed, where it was asked for, and the studies that the user can download instead. */
interface Failed { id: string; text: string; studies: string[]; site: string }
const NONE: Failed = { id: '', text: '', studies: [], site: '' };

export default function CuratedData({ ctx }: { ctx: Ctx }) {
  const [ix, setIx] = useState<CuratedIndex | null>(null);
  const [err, setErr] = useState('');
  const [failed, setFailed] = useState(NONE);
  const ask = () => { setErr(''); curatedIndex().then(setIx, (e) => setErr((e as Error).message)); };
  useEffect(ask, []);

  /** Opens what `read` brings, with the comparison if the data have both groups. */
  const open = (at: Omit<Failed, 'text'>, read: (tell: Progress, signal: AbortSignal) => Promise<Dataset>, compare?: Comparison, elsewhere?: DatasetRef) => { setFailed(NONE); return ctx.requestWorkspace({
    name: at.studies.length === 1 ? at.studies[0] : at.studies.length ? `${at.studies.length} studies of curatedMetagenomicData` : 'The downloaded studies', tab: 'check', loading: 'Loading the studies…', elsewhere,
    onError: (e) => setFailed({ ...at, text: (e as Error).message }),
    get: async (tell, signal) => {
      const ds = await read(tell, signal);
      signal.throwIfAborted();
      const present = (f: string, v: string) => ds.samples.some((s) => ds.metadata[s][f] === v);
      const fits = compare && present(compare.field, compare.a) && present(compare.field, compare.b);
      // the Meta-analysis page gets the same studies, each on its own; what was added there by hand stays
      const { splitStudies } = await import('../../lib/methods/evidence');
      const st = { ...defaultSettings(ds), ...(fits ? { groupField: compare.field, groupA: compare.a, groupB: compare.b } : {}) };
      const own = splitStudies(ds, st, 'study').map((s) => ({ ...s, split: { field: 'study', kind: 'study' as const } }));
      const others = ctx.studies.filter((s) => !s.id.startsWith('study=')); // the names that splitStudies gives
      return { dataset: ds, settings: st, studies: own.length > 1 ? [...others, ...own] : others };
    },
  }).then((end) => { if (end === 'opened') forgetTabState('curated studies'); return end; }); }; // the next choice starts afresh, the filters stay
  const openFiles = (files: File[], at: Omit<Failed, 'text'>, compare?: Comparison) => open(at, (tell, signal) => importCuratedFiles(files, at.site, tell, signal), compare);

  return (
    <>
      <p className="lede">This page reads the list of studies and the sample metadata from GitHub, and titles from Europe PMC. Nothing of your own data is sent. <Explain title="About curatedMetagenomicData" label="More">
        <p>Metagenomes of people from {ix ? many(ix.studies.length, 'study', 'studies') : 'many studies'}, all processed in the same way, so that several studies can be opened together and compared. The profiles of a study come from ExperimentHub through this MADAME server, which keeps no copy.</p>
        <p>curatedMetagenomicData{ix && ` ${ix.version}`} (Pasolli et al. 2017) holds human shotgun metagenomes. Its authors processed the reads of every study with one pipeline, {ix?.profiler ?? 'MetaPhlAn'}, and wrote the sample metadata in one set of terms. That removes differences in analysis. Differences in sampling, DNA extraction and sequencing remain, so compare within studies and pool, as on the Meta-analysis page, or correct for the study.</p>
        <p>MADAME reads the species with their percentages. The names are those of the collection, unchanged, so some are older than in other tables: Bacteroides vulgatus, for example, is now Phocaeicola vulgatus. Groups without a name keep the one they have there, such as “Firmicutes unclassified”.</p>
        <p>Some fields have plainer names here: condition (study_condition), subject (subject_id), sex (gender) and antibiotics (antibiotics_current_use). An empty value means that the study did not record it. “Control” means without the condition under study, which is not always healthy: see the field disease.</p>
        <p>Fields on genotype, family, population, place of living and travel are not loaded, because together they could point to single people. They are in the package itself. Members of a family are therefore not marked as such.</p>
        <p>A few samples are in two studies, some under other names. MADAME finds them by their sequencing runs and numbers of reads, and when studies are opened together also by their profiles, and uses each once.</p>
        <p>The licence of the package is Artistic-2.0. No statement about the profiles was found. See <a href="#licences">Data sources &amp; licences</a>.</p>
        <p><b>Sets that are known to work.</b> Each was opened and compared on {CHECKED_ON}. It opens with the comparison named on its card, and its studies stand ready on the Meta-analysis page. In a new tab only the data open, and you choose the groups yourself.</p>
      </Explain></p>
      {err && <div className="note" role="alert">The list of studies could not be loaded: {err} <button type="button" className="link-btn" onClick={ask}>Try again</button></div>}
      {!ix && !err && <div className="search-progress" role="status"><span className="small">Loading the list of studies…</span><ProgressBar label="Loading the list of studies" /></div>}
      {ix && <Choice ix={ix} failed={failed} open={open} openFiles={openFiles} />}
      <details className="curated-files" open={!!err || undefined}><summary>Open a file that you downloaded</summary>
        <p className="small">The profile of a study is a file whose name ends in .relative_abundance.rda. Its address is under “Details” of every study. Files of several studies can be chosen together; the sample metadata are added from the collection.</p>
        <RdaButton onFiles={(f) => openFiles(f, { id: 'files', studies: [], site: '' })}>Choose files</RdaButton>
        {failed.id === 'files' && <div className="note" role="alert">{failed.text}</div>}
      </details>
    </>
  );
}

/** The file dialog offers .rda only; importCuratedFiles checks the name and the contents. */
const RdaButton = ({ onFiles, children }: { onFiles: (files: File[]) => void; children: ReactNode }) => <FileButton kind="rda" hint={<FormatPreview place="curated" />} multiple className="btn small" onFiles={onFiles}>{children}</FileButton>;

/** The way round a server that cannot pass a profile on: the official files, and a place to open them. */
function Instead({ ix, failed, openFiles }: { ix: CuratedIndex; failed: Failed; openFiles: (files: File[]) => void }) {
  return (
    <div className="note curated-instead" role="alert">{failed.text}
      <p>You can download {failed.studies.length === 1 ? 'the official file' : `the ${failed.studies.length} official files`} and open {failed.studies.length === 1 ? 'it' : 'them together'} here:</p>
      <ul>{ix.studies.filter((s) => failed.studies.includes(s.study)).map((s) => <li key={s.study}><Out to={officialFile(s.date, s.study)}>{s.study}</Out></li>)}</ul>
      <RdaButton onFiles={openFiles}>Open downloaded files</RdaButton>
    </div>
  );
}

/** what another tab needs to open the same studies */
const refOf = (studies: string[], site: string): DatasetRef => ({ kind: 'curated', studies, site });

interface ChoiceProps {
  ix: CuratedIndex; failed: Failed;
  open: (at: Omit<Failed, 'text'>, read: (tell: Progress, signal: AbortSignal) => Promise<Dataset>, compare?: Comparison, elsewhere?: DatasetRef) => void;
  openFiles: (files: File[], at: Omit<Failed, 'text'>, compare?: Comparison) => void;
}
function Choice({ ix, failed, open: openData, openFiles }: ChoiceProps) {
  const [condition, setCondition] = useTabState('curated condition', '');
  const [site, setSite] = useTabState('curated site', 'stool');
  const [land, setLand] = useTabState('curated country', '');
  const [words, setWords] = useTabState('curated words', '');
  const [controls, setControls] = useTabState('curated controls', false);
  const [all, setAll] = useTabState('curated all', false);
  const [picked, setPicked] = useTabState<string[]>('curated studies', []);
  const [titles, setTitles] = useState({ failed: false }); // a new object each time, so that new titles are drawn
  const list = useRef<HTMLDivElement>(null);
  const toList = () => list.current?.focus({ preventScroll: true }); // the button that was pressed is gone: the keyboard goes on here
  const open = (id: string, studies: string[], where: string, compare?: Comparison) => openData({ id, studies, site: where }, (tell, signal) => importCurated(studies, where, tell, signal), compare, refOf(studies, where));

  const sites = [...new Set([...Object.keys(SITES), ...ix.studies.flatMap((s) => Object.keys(s.sites))])].filter((k) => ix.studies.some((s) => s.sites[k]));
  const here = (s: CuratedStudy) => partOf(s, site).samples > 0;
  const inSite = ix.studies.filter(here);
  const tally = (of: (s: CuratedStudy) => string[]) => { const n = new Map<string, number>(); for (const s of inSite) for (const k of of(s)) n.set(k, (n.get(k) ?? 0) + 1); return n; };
  const conditions = [...tally((s) => Object.keys(partOf(s, site).conditions))].filter(([c]) => c !== CONTROL && c !== UNKNOWN).sort((a, b) => conditionName(a[0]).localeCompare(conditionName(b[0])));
  const lands = [...tally((s) => s.countries)].sort((a, b) => country(a[0]).localeCompare(country(b[0])));
  const text = (s: CuratedStudy) => [s.study, ...s.papers, ...s.countries.flatMap((c) => [c, country(c)]), ...Object.keys(s.sites).map(siteName), ...Object.keys(partOf(s, site).conditions).flatMap((c) => [c, conditionName(c)]), ...s.fields, s.words].join(' ').toLowerCase();
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  const weight = (s: CuratedStudy) => { const p = partOf(s, site); return condition ? p.conditions[condition] : p.people; };
  const found = inSite.filter((s) => {
    const has = partOf(s, site).conditions;
    return (!condition || has[condition]) && (!controls || (has[CONTROL] && Object.keys(has).some((c) => c !== CONTROL && c !== UNKNOWN))) && (!land || s.countries.includes(land)) && wanted.every((w) => text(s).includes(w));
  }).sort((a, b) => weight(b) - weight(a));
  const shown = all ? found : found.slice(0, FIRST_SHOWN);
  // titles of the studies on screen only; a pause, because the choice changes with every letter
  const numbers = shown.flatMap((s) => s.papers).join(' ');
  useEffect(() => {
    if (!numbers) return;
    const t = setTimeout(() => publications(numbers.split(' ')).then(() => setTitles({ failed: false }), () => setTitles({ failed: true })), 300);
    return () => clearTimeout(t);
  }, [numbers]);
  const chosen = picked.filter((id) => inSite.some((s) => s.study === id)); // a study without samples of this body site does not count
  const total = summary(ix, chosen, site), tooMany = total.samples > MAX_SAMPLES, warn = cautions(ix, chosen, site);
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  const change = (act: () => void) => { act(); setAll(false); };
  /** The condition that was searched for, else the most frequent one, is compared with the controls. */
  const compare = (): Comparison | undefined => {
    const names = total.conditions.map(([c]) => c).filter((c) => c !== UNKNOWN);
    const b = names.includes(condition) ? condition : names.find((c) => c !== CONTROL);
    if (names.includes(CONTROL) && b) return { field: 'condition', a: CONTROL, b };
    return names.length === 1 && b === 'melanoma' ? { field: 'ORR', a: 'no', b: 'yes' } : undefined; // the response to treatment, where a study has it
  };
  const allFound = found.length > 0 && found.every((s) => picked.includes(s.study));

  return (
    <>
      <h3 className="checked-head" style={{ marginTop: 0 }}>Sets that are known to work</h3>
      <div className="study-cards checked">
        {SETS.filter((e) => e.studies.every((id) => ix.studies.some((s) => s.study === id && s.sites[e.site]))).map((e) => {
          const { samples } = summary(ix, e.studies, e.site), one = e.studies.length === 1;
          return (
            <div key={e.title} className="result">
              <h4>{e.title}</h4>
              <div className="small muted">{SITES[e.site]}, {one ? e.studies[0] : `${e.studies.length} studies`}, {many(samples, 'sample')}</div>
              <p>{e.compare.field === 'condition' ? `${e.compare.b[0].toUpperCase()}${e.compare.b.slice(1)} and controls` : 'Responders and non-responders'}</p>
              {e.care && <p className="small">{e.care}</p>}
              <details><summary aria-label={`What to know about ${e.title}`}>What to know</summary><p>{e.text}</p></details>
              <div className="row"><button className="btn small" aria-label={`Open ${e.title}`} onClick={() => open(e.title, e.studies, e.site, e.compare)}>{one ? 'Open this study' : 'Open together'}</button>
                <OpenElsewhere data={refOf(e.studies, e.site)} name={e.title} />
                {!one && <button type="button" className="link-btn" aria-label={`Choose among the studies of ${e.title}`} onClick={() => { change(() => { setSite(e.site); setCondition(e.compare.field === 'condition' ? e.compare.b : ''); setLand(''); setWords(e.compare.field === 'condition' ? '' : 'melanoma'); setControls(false); setPicked(e.studies); }); list.current?.scrollIntoView({ block: 'start' }); toList(); }}>Choose among them</button>}</div>
              {failed.id === e.title && <Instead ix={ix} failed={failed} openFiles={(f) => openFiles(f, failed, e.compare)} />}
            </div>
          );
        })}
      </div>

      <div>{/* the bar with the choice stays in sight within this part only */}
      <h3 className="checked-head">Choose studies</h3>
      <div className="fields">
        <Field label="Condition"><select value={condition} onChange={(e) => change(() => setCondition(e.target.value))}><option value="">Any</option>{conditions.map(([c, n]) => <option key={c} value={c}>{conditionName(c)}{CONDITIONS[c] && c.length < 7 ? ` (${c})` : ''}, {many(n, 'study', 'studies')}</option>)}</select></Field>
        <Field label="Body site"><select value={site} onChange={(e) => change(() => { setSite(e.target.value); setCondition(''); })}>{sites.map((id) => <option key={id} value={id}>{siteName(id)}</option>)}<option value="">All sites</option></select></Field>
        <Field label="Country"><select value={land} onChange={(e) => change(() => setLand(e.target.value))}><option value="">Any</option>{lands.map(([c]) => <option key={c} value={c}>{country(c)}</option>)}</select></Field>
        <Field label="Words" size="wide"><input type="text" value={words} placeholder="newborn, Zeller, smoker" onChange={(e) => change(() => setWords(e.target.value))} /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={controls} onChange={(e) => change(() => setControls(e.target.checked))} /> Only studies with both a condition and controls</label>

      <div className="mgnify-results" ref={list} tabIndex={-1} style={{ outline: 'none', scrollMarginTop: 90 }} role="group" aria-label="Studies to choose from">
        <div className="results-head">
          <div role="status"><h3>{many(found.length, 'study', 'studies')}</h3></div>
          {found.length > 1 && <button type="button" className="link-btn small" onClick={() => setPicked(allFound ? picked.filter((id) => !found.some((s) => s.study === id)) : [...new Set([...picked, ...found.map((s) => s.study)])])}>{allFound ? 'Take them all out' : `Choose all ${found.length}`}</button>}
        </div>
        {titles.failed && <p className="small muted">Europe PMC did not answer, so some titles are missing. The studies open without them.</p>}
        {!found.length && <Empty text="No study fits. Choose another condition or country, or fewer words." />}
        {shown.map((s) => <Study key={s.study} s={s} site={site} on={picked.includes(s.study)} toggle={() => toggle(s.study)} />)}
        {found.length > shown.length && <button type="button" className="btn small" onClick={() => { setAll(true); toList(); }}>Show all {found.length} studies</button>}
      </div>

      {chosen.length > 0 && (
        <div className="result chosen-studies" role="group" aria-label="Chosen studies" style={{ position: 'sticky', bottom: 8, zIndex: 2, margin: '14px 0 0', background: 'var(--panel)', borderColor: 'var(--teal)' }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <p role="status" style={{ margin: 0, flex: '1 1 260px' }}><b>{many(chosen.length, 'study', 'studies')}, {many(total.samples, 'sample')}</b>: {counts(total.conditions)}</p>
            <span className="row"><button type="button" className="link-btn small" onClick={() => { setPicked([]); toList(); }}>Clear</button>
              <button className="btn primary" disabled={tooMany} onClick={() => open('choice', chosen, site, compare())}>{chosen.length === 1 ? 'Open this study' : 'Open together'}</button>
              <OpenElsewhere data={refOf(chosen, site)} name={chosen.length === 1 ? chosen[0] : 'the chosen studies'} disabled={tooMany} /></span>
          </div>
          {tooMany && <p className="small" style={{ margin: '6px 0 0' }}>At most {MAX_SAMPLES.toLocaleString('en')} samples can be opened at once. Take out {chosen.length > 1 ? 'a study' : 'this study, or choose one body site'}.</p>}
          {chosen.length > 1 && <p className="small muted" style={{ margin: '4px 0 0' }}>When they are opened, their profiles are compared as well, so the number can become smaller: a sample that is in two studies is used once.</p>}
          <Recorded fields={RECORDED.map(([, name]) => name)} rows={ix.studies.filter((s) => chosen.includes(s.study)).map((s) => ({ name: s.study, samples: partOf(s, site).samples, filled: recordedIn(s, site) }))} />
          {warn.length > 0 && <details className="study-inside" style={{ marginTop: 6 }}><summary>{many(warn.length, 'thing')} to know before you compare</summary><ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18, maxHeight: '26vh', overflow: 'auto' }}>{warn.map((w) => <li key={w}>{w}</li>)}</ul></details>}
          {failed.id === 'choice' && <Instead ix={ix} failed={failed} openFiles={(f) => openFiles(f, failed, compare())} />}
        </div>
      )}
      </div>
    </>
  );
}

/** One study with a box to choose it. Its publication, its metadata and its file fold out. */
function Study({ s, site, on, toggle }: { s: CuratedStudy; site: string; on: boolean; toggle: () => void }) {
  const { samples, people, conditions } = partOf(s, site), papers = papersOf(s);
  const named = Object.keys(conditions).filter((c) => CONDITIONS[c] && CONDITIONS[c].toLowerCase() !== c);
  const sites = Object.keys(s.sites).filter((k) => !site || k !== site).map((k) => siteName(k).toLowerCase());
  return (
    <div className="result" style={on ? { borderColor: 'var(--teal)' } : undefined}>
      <label className="check-row" style={{ padding: 0 }}><input type="checkbox" checked={on} onChange={toggle} /><span><b>{s.study}</b> {trunc(papers[0]?.paper?.title ?? '', 150)}</span></label>
      <div style={{ marginLeft: 30 }}>
        <p className="small" style={{ margin: '4px 0 0' }}>{many(samples, 'sample')}{people < samples ? ` of ${people.toLocaleString('en')} people` : ''}: {counts(Object.entries(conditions), 6)}. <span className="muted">{countries(s.countries)}{s.nonWesternized > 0 && ', non-westernized'}{sites.length > 0 && `; ${site ? 'also ' : ''}${sites.join(', ')}`}</span></p>
        <details className="study-inside" style={{ marginTop: 4 }}><summary aria-label={`Details of ${s.study}: publication, metadata and file`}>Details</summary>
          {papers.map(({ pmid, paper }) => <p key={pmid} className="small" style={{ margin: '6px 0 0' }}>{paper && <>{paper.author} {paper.year}, {paper.title}, {paper.journal}. {/^10\.\d+\/\S+$/.test(paper.doi) && <><Out to={`https://doi.org/${encodeURI(paper.doi)}`}>{paper.doi}</Out>, </>}</>}<Out to={`https://pubmed.ncbi.nlm.nih.gov/${pmid}/`}>PubMed {pmid}</Out></p>)}
          {named.length > 0 && <p className="small" style={{ margin: '6px 0 0' }}>{named.map((c) => `${c}: ${CONDITIONS[c]}`).join('; ')}.</p>}
          <p className="small" style={{ margin: '6px 0 0' }}>{s.fields.length ? `Metadata: ${s.fields.map((f) => f.replace(/_/g, ' ')).join(', ')}.` : 'No metadata beyond condition and country.'}</p>
          <p className="small" style={{ margin: '6px 0 0' }}><Out to={officialFile(s.date, s.study)}>Official file with the profiles</Out>, of {new Date(s.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}</p>
        </details>
      </div>
    </div>
  );
}
