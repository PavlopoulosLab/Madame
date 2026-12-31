// Public studies: search MGnify's analysed studies by keyword and biome, list each study's taxonomic tables, and
// import one (with MGnify's sample metadata) as the working dataset. Only search words and accessions leave the
// browser. SRAscout, for finding raw-read projects that MGnify has not analysed, is linked, not queried.
import { useId, useRef, useState } from 'react';
import type { Ctx } from '../../app/context';
import { importMgnify, mgnifyLookup, mgnifyStudyLink, ncbiLink, searchMgnify, srascoutSearchLink, type MgnifyHit, type MgnifyPage, type MgnifyStudy } from '../../lib/io/remote';
import { About, Empty, Field, trunc, whileLoading } from '../../ui';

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
const PRESETS = [
  { label: 'Colorectal cancer, gut', search: 'colorectal', lineage: BIOMES[1].id },
  { label: 'IBD, gut', search: 'inflammatory bowel', lineage: BIOMES[1].id },
  { label: 'Infant gut', search: 'infant', lineage: BIOMES[1].id },
  { label: 'Oral microbiome', search: '', lineage: BIOMES[2].id },
  { label: 'Soil', search: '', lineage: BIOMES[7].id },
  { label: 'Ocean', search: 'ocean', lineage: BIOMES[8].id },
];

type StudyState = MgnifyStudy | null | 'loading' | { error: string };

export default function PublicData({ ctx }: { ctx: Ctx }) {
  const [search, setSearch] = useState('');
  const [lineage, setLineage] = useState(BIOMES[1].id);
  const [ordering, setOrdering] = useState('-last_update');
  const [page, setPage] = useState<MgnifyPage | null>(null);
  const [asked, setAsked] = useState({ search: '', lineage, ordering }); // the search the results belong to, whatever is typed since
  const [busy, setBusy] = useState(false);
  const found = useRef<HTMLHeadingElement>(null);
  const [err, setErr] = useState('');
  const [studies, setStudies] = useState<Record<string, StudyState>>({});
  const [importing, setImporting] = useState<Record<string, string>>({});

  const run = async (p: { search: string; lineage: string; ordering: string; page?: number }) => {
    setBusy(true); setErr('');
    try { setPage(await searchMgnify(p)); setAsked({ search: p.search, lineage: p.lineage, ordering: p.ordering }); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
    // the button that was pressed is switched off while it works, which drops the focus: go on at the results
    requestAnimationFrame(() => { if (document.activeElement === document.body) found.current?.focus(); });
  };
  const go = () => run({ search: search.trim(), lineage, ordering, page: 1 });
  const turn = (n: number) => run({ ...asked, page: n });

  const tables = async (acc: string) => {
    setStudies((m) => ({ ...m, [acc]: 'loading' }));
    try { const r = await mgnifyLookup(acc); setStudies((m) => ({ ...m, [acc]: r })); }
    catch (e) { setStudies((m) => ({ ...m, [acc]: { error: (e as Error).message } })); }
  };
  const load = async (st: MgnifyStudy, url: string, label: string) => {
    setImporting((m) => ({ ...m, [st.accession]: 'loading' }));
    try { await whileLoading(`Downloading ${st.accession} from MGnify…`, async () => { ctx.loadDataset(await importMgnify(st.accession, st.accession, st.name, url, label)); ctx.goto('check'); }); }
    catch (e) { setImporting((m) => ({ ...m, [st.accession]: (e as Error).message })); }
  };

  const words = useId();
  return (
    <>
      <p className="lede">Load the taxonomic table and the sample metadata of a study that MGnify (EMBL-EBI) has analysed. Only your search words go to MGnify.</p>
      <form onSubmit={(e) => { e.preventDefault(); go(); }}>
        <div className="fields">
          <div className="field wide"><label htmlFor={words}>Keywords or accession</label>
            <input id={words} type="text" value={search} placeholder="colorectal, PRJEB6070, antibiotics" onChange={(e) => setSearch(e.target.value)} /></div>
          <Field label="Biome"><select value={lineage} onChange={(e) => setLineage(e.target.value)}>{BIOMES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></Field>
          <Field label="Sort by"><select value={ordering} onChange={(e) => setOrdering(e.target.value)}>
            <option value="-last_update">Recently updated</option><option value="-samples_count">Most samples</option><option value="samples_count">Fewest samples</option>
          </select></Field>
        </div>
        <div className="row"><button className="btn primary" disabled={busy}>{busy ? 'Searching…' : 'Search MGnify'}</button></div>
      </form>
      <div className="taglist try-row" role="group" aria-label="Example searches"><span>Or try</span>
        {PRESETS.map((p) => <button key={p.label} type="button" className="chip" disabled={busy} onClick={() => { setSearch(p.search); setLineage(p.lineage); run({ search: p.search, lineage: p.lineage, ordering }); }}>{p.label}</button>)}
      </div>
      {err && <div className="note" role="alert">MGnify could not be reached: {err}</div>}

      {page && (
        <div className="mgnify-results">
          <div className="results-head" role="status">
            <h3 ref={found} tabIndex={-1}>{page.count.toLocaleString('en')} {page.count === 1 ? 'study' : 'studies'}</h3>
            {page.pages > 1 && <span className="row"><span className="muted">Page {page.page} of {page.pages}</span>
              <button className="btn small" disabled={busy || page.page <= 1} onClick={() => turn(page.page - 1)}>Previous</button>
              <button className="btn small" disabled={busy || page.page >= page.pages} onClick={() => turn(page.page + 1)}>Next</button></span>}
          </div>
          {page.results.length === 0 && <Empty text="No study matches. Try fewer keywords or another biome." />}
          {page.results.map((h) => <Study key={h.accession} h={h} tables={studies[h.accession]} importing={importing[h.accession]} show={() => tables(h.accession)} load={load} />)}
        </div>
      )}
      <About title="Which studies have tables, and what about raw reads?">
        <p>Amplicon studies have SSU/LSU or ITS tables; some assembly studies have none. The study you load opens on the data check, like your own files.</p>
        <p>To find raw-read projects that MGnify has not analysed, <a href={srascoutSearchLink({})} target="_blank" rel="noreferrer">search SRAscout</a>, process the reads yourself and load the table under “Your files”.</p>
      </About>
    </>
  );
}

/** One study that was found: what it is, and its tables once they are asked for. */
function Study({ h, tables: st, importing, show, load }: { h: MgnifyHit; tables: StudyState | undefined; importing?: string; show: () => void; load: (st: MgnifyStudy, url: string, label: string) => void }) {
  const facts = [h.bioproject, `${h.samples.toLocaleString('en')} ${h.samples === 1 ? 'sample' : 'samples'}`, h.biomes.join('; '), h.centre && trunc(h.centre, 40), h.updated && `updated ${h.updated}`].filter(Boolean).join(', ');
  return (
    <div className="result">
      <h4>{h.name}</h4>
      <p className="small muted"><b>{h.accession}</b>, {facts}</p>
      {h.abstract && <p className="small">{trunc(h.abstract, 260)}</p>}
      <div className="row small">
        <button className="btn small" onClick={() => { if (st !== 'loading') show(); }} aria-busy={st === 'loading'}>{st === 'loading' ? 'Looking up tables…' : 'Show tables'}</button>
        <a href={mgnifyStudyLink(h.accession)} target="_blank" rel="noreferrer">Study on MGnify</a>
        {h.bioproject && <a href={ncbiLink(h.bioproject)} target="_blank" rel="noreferrer">NCBI BioProject</a>}
      </div>
      {st && typeof st === 'object' && 'error' in st && <div className="note" role="alert">{st.error}</div>}
      {st && typeof st === 'object' && 'downloads' in st && (st.downloads.length === 0
        ? <div className="note info">MGnify has not published a taxonomic abundance table for this study (for example, assembly-only analyses).</div>
        : <div className="row study-tables">{st.downloads.slice(0, 8).map((d) => (
            <button key={d.url} className="btn small tinted" disabled={importing === 'loading'} title={d.file} onClick={() => load(st, d.url, `${d.label}, pipeline ${d.pipeline}`)}>
              Load {trunc(d.label, 60)} (pipeline {d.pipeline})
            </button>))}</div>)}
      {importing === 'loading' && <p className="small muted" role="status">Downloading the table and sample metadata…</p>}
      {importing && importing !== 'loading' && <div className="note" role="alert">{importing}</div>}
    </div>
  );
}
