// Public studies: search MGnify's analysed studies by keyword and biome, list each study's taxonomic tables, and
// import one (with MGnify's sample metadata) as the working dataset. Only search words and accessions leave the
// browser. SRAscout, for finding raw-read projects that MGnify has not analysed, is linked, not queried.
import { useState } from 'react';
import type { Ctx } from '../../app/context';
import { importMgnify, mgnifyLookup, mgnifyStudyLink, ncbiLink, searchMgnify, srascoutSearchLink, type MgnifyPage, type MgnifyStudy } from '../../lib/io/remote';
import { Field, ToolMark, trunc } from '../../ui';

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
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [studies, setStudies] = useState<Record<string, StudyState>>({});
  const [importing, setImporting] = useState<Record<string, string>>({});

  const run = async (p: { search: string; lineage: string; ordering: string; page?: number }) => {
    setBusy(true); setErr('');
    try { setPage(await searchMgnify(p)); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const go = (n = 1) => run({ search: search.trim(), lineage, ordering, page: n });

  const tables = async (acc: string) => {
    setStudies((m) => ({ ...m, [acc]: 'loading' }));
    try { const r = await mgnifyLookup(acc); setStudies((m) => ({ ...m, [acc]: r })); }
    catch (e) { setStudies((m) => ({ ...m, [acc]: { error: (e as Error).message } })); }
  };
  const load = async (st: MgnifyStudy, url: string, label: string) => {
    setImporting((m) => ({ ...m, [st.accession]: 'loading' }));
    try { ctx.loadDataset(await importMgnify(st.accession, st.accession, st.name, url, label)); ctx.goto('data'); }
    catch (e) { setImporting((m) => ({ ...m, [st.accession]: (e as Error).message })); }
  };

  return (
    <>
      <div className="card">
        <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>Public studies from MGnify</h2>
          <ToolMark id="mgnify" h={22} link />
        </div>
        <p className="lede">Search the studies that MGnify (EMBL-EBI) has already analysed, by keyword and biome, and load a study's taxonomic table with its sample metadata. The study then becomes the working dataset for every view, like your own files. Only your search words go to MGnify.</p>
        <div className="taglist" style={{ marginBottom: 12 }}>
          {PRESETS.map((p) => <button key={p.label} className="chip" onClick={() => { setSearch(p.search); setLineage(p.lineage); run({ search: p.search, lineage: p.lineage, ordering }); }}>{p.label}</button>)}
        </div>
        <div className="grid3" style={{ gridTemplateColumns: 'minmax(220px, 2fr) repeat(auto-fit, minmax(160px, 1fr))' }}>
          <Field label="Keywords (title, abstract, accession)">
            <input type="text" value={search} placeholder="e.g. colorectal, PRJEB6070, antibiotics" onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') go(); }} />
          </Field>
          <Field label="Biome"><select value={lineage} onChange={(e) => setLineage(e.target.value)}>{BIOMES.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></Field>
          <Field label="Sort"><select value={ordering} onChange={(e) => setOrdering(e.target.value)}>
            <option value="-last_update">recently updated</option><option value="-samples_count">most samples</option><option value="samples_count">fewest samples</option>
          </select></Field>
        </div>
        <div className="row" style={{ alignItems: 'center' }}>
          <button className="btn primary" disabled={busy} onClick={() => go()}>{busy ? 'Searching…' : 'Search MGnify'}</button>
          <span className="small muted">Looking for raw-read projects that MGnify has not analysed? <a href={srascoutSearchLink({})} target="_blank" rel="noreferrer">Search SRAscout ↗</a> (then process them yourself and upload the table).</span>
        </div>
        {err && <div className="note">MGnify could not be reached: {err}</div>}
      </div>

      {page && (
        <div className="card">
          <div className="figure-head">
            <div><h2>{page.count.toLocaleString()} studies</h2><p className="lede" style={{ margin: 0 }}>Page {page.page} of {page.pages}. “Show tables” lists the study's taxonomic abundance tables (amplicon studies have SSU/LSU or ITS tables; some assembly studies have none).</p></div>
            <div className="figure-tools">
              <button className="btn small" disabled={busy || page.page <= 1} onClick={() => go(page.page - 1)}>← Previous</button>
              <button className="btn small" disabled={busy || page.page >= page.pages} onClick={() => go(page.page + 1)}>Next →</button>
            </div>
          </div>
          {page.results.length === 0 && <p className="muted">No study matches. Try fewer keywords or another biome.</p>}
          {page.results.map((h) => {
            const st = studies[h.accession];
            const imp = importing[h.accession];
            return (
              <div key={h.accession} className="result">
                <h4>{h.name}</h4>
                <div className="row small muted" style={{ marginBottom: 4 }}>
                  <b style={{ color: 'var(--ink)' }}>{h.accession}</b>
                  {h.bioproject && <span>· {h.bioproject}</span>}
                  <span>· {h.samples.toLocaleString()} samples</span>
                  {h.biomes.length > 0 && <span>· {h.biomes.join('; ')}</span>}
                  {h.centre && <span>· {trunc(h.centre, 40)}</span>}
                  {h.updated && <span>· updated {h.updated}</span>}
                </div>
                {h.abstract && <div className="small" style={{ marginBottom: 6 }}>{trunc(h.abstract, 260)}</div>}
                <div className="row small" style={{ alignItems: 'center' }}>
                  <button className="btn small primary" onClick={() => tables(h.accession)} disabled={st === 'loading'}>{st === 'loading' ? 'Looking up tables…' : 'Show tables'}</button>
                  <a href={mgnifyStudyLink(h.accession)} target="_blank" rel="noreferrer">MGnify ↗</a>
                  {h.bioproject && <a href={ncbiLink(h.bioproject)} target="_blank" rel="noreferrer">NCBI BioProject ↗</a>}
                </div>
                {st && typeof st === 'object' && 'error' in st && <div className="note">{st.error}</div>}
                {st && typeof st === 'object' && 'downloads' in st && (
                  st.downloads.length === 0
                    ? <div className="note">MGnify has not published a taxonomic abundance table for this study (for example, assembly-only analyses).</div>
                    : <div className="row" style={{ marginTop: 8 }}>
                        {st.downloads.slice(0, 8).map((d) => (
                          <button key={d.url} className="btn small" disabled={imp === 'loading'} title={d.file} onClick={() => load(st, d.url, `${d.label}, pipeline ${d.pipeline}`)}>
                            Load {trunc(d.label, 32)} (pipeline {d.pipeline})
                          </button>
                        ))}
                      </div>
                )}
                {imp === 'loading' && <div className="small muted">Downloading the table and sample metadata…</div>}
                {imp && imp !== 'loading' && <div className="small" style={{ color: 'var(--coral)' }}>{imp}</div>}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
