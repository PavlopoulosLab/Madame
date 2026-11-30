import { useEffect, useState } from 'react';
import type { Ctx } from '../../app/context';
import { parseAbundanceTable } from '../../lib/core/parse';
import {
  importMgnify, mgnifyLookup, mgnifyStudyLink, ncbiLink, searchSrascout, srascoutCooldown, srascoutProjectLink, srascoutSearchLink,
  type Filters, type MgnifyStudy, type SrascoutPage,
} from '../../lib/io/remote';
import { Field, trunc } from '../../ui';

const PRESETS: { label: string; f: Filters }[] = [
  { label: 'Human stool 16S', f: { assay_type: 'AMPLICON', tissue: 'feces' } },
  { label: 'IBD stool 16S', f: { assay_type: 'AMPLICON', tissue: 'feces', tag: 'ulcerative colitis' } },
  { label: 'Gut shotgun metagenomes', f: { assay_type: 'WGS', organism: 'human gut metagenome' } },
  { label: 'Oral microbiome', f: { assay_type: 'AMPLICON', organism: 'oral metagenome' } },
  { label: 'Soil 16S', f: { assay_type: 'AMPLICON', organism: 'soil metagenome' } },
];

const EMPTY: Filters = { accession: '', assay_type: 'AMPLICON', tissue: 'feces', organism: '', disease_state: '', tag: '', sample_country: '', min_experiments: '20', has_publications: '', sort: 'release_desc', limit: '20', offset: '0' };

export default function PublicData({ ctx }: { ctx: Ctx }) {
  const [f, setF] = useState<Filters>(EMPTY);
  const [page, setPage] = useState<SrascoutPage | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [cool, setCool] = useState(0);
  const [mg, setMg] = useState<Record<string, MgnifyStudy | null | 'loading' | string>>({});

  useEffect(() => {
    const t = setInterval(() => setCool(srascoutCooldown()), 250);
    return () => clearInterval(t);
  }, []);

  const run = async (filters: Filters) => {
    setBusy(true); setErr('');
    try { setPage(await searchSrascout(filters)); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value, offset: '0' });

  const checkMgnify = async (acc: string) => {
    setMg((m) => ({ ...m, [acc]: 'loading' }));
    try { const r = await mgnifyLookup(acc); setMg((m) => ({ ...m, [acc]: r })); } catch (e) { setMg((m) => ({ ...m, [acc]: (e as Error).message })); }
  };
  const importTable = async (acc: string, study: MgnifyStudy, url: string, label: string) => {
    setMg((m) => ({ ...m, [acc + ':import']: 'loading' }));
    try {
      const ds = await importMgnify(acc, study.accession, study.name, url, `${label}`);
      ctx.loadDataset(ds);
      ctx.goto('data');
    } catch (e) {
      setMg((m) => ({ ...m, [acc + ':import']: (e as Error).message }));
    }
  };

  return (
    <>
      <div className="card">
        <h2>Public data: SRAscout → MGnify</h2>
        <p className="lede">Find studies in SRAscout's index of the Sequence Read Archive, check whether MGnify has already processed them, and load MGnify's taxonomic tables with no upload. SRAscout allows one request every 5 seconds; results are cached for this session.</p>
        <div className="taglist" style={{ marginBottom: 12 }}>
          {PRESETS.map((p) => <button key={p.label} className="chip" onClick={() => { const nf = { ...EMPTY, tissue: '', ...p.f }; setF(nf); run(nf); }}>{p.label}</button>)}
        </div>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <Field label="Accession (PRJ…/SRP…/ERP…)"><input type="text" value={f.accession} onChange={set('accession')} placeholder="PRJEB1220" /></Field>
          <Field label="Assay type"><select value={f.assay_type} onChange={set('assay_type')}><option value="">any</option><option>AMPLICON</option><option>WGS</option><option>RNA-Seq</option></select></Field>
          <Field label="Tissue / body site"><input type="text" value={f.tissue} onChange={set('tissue')} placeholder="feces" /></Field>
          <Field label="Organism (metagenome)"><input type="text" value={f.organism} onChange={set('organism')} placeholder="human gut metagenome" /></Field>
          <Field label="Disease state"><input type="text" value={f.disease_state} onChange={set('disease_state')} placeholder="Crohn's disease" /></Field>
          <Field label="Tag (all must match)"><input type="text" value={f.tag} onChange={set('tag')} placeholder="ulcerative colitis" /></Field>
          <Field label="Sample country"><input type="text" value={f.sample_country} onChange={set('sample_country')} placeholder="Greece" /></Field>
          <Field label="Min. experiments"><input type="number" min={0} value={f.min_experiments} onChange={set('min_experiments')} /></Field>
          <Field label="Sort"><select value={f.sort} onChange={set('sort')}>
            <option value="release_desc">newest first</option><option value="experiments_desc">most experiments</option><option value="publications_desc">most publications</option><option value="release_asc">oldest first</option>
          </select></Field>
        </div>
        <div className="row">
          <button className="btn primary" disabled={busy} onClick={() => run(f)}>{busy ? (cool > 0 ? `Waiting ${Math.ceil(cool / 1000)} s (rate limit)…` : 'Searching…') : 'Search SRAscout'}</button>
          <label className="small"><input type="checkbox" checked={f.has_publications === 'true'} onChange={(e) => setF({ ...f, has_publications: e.target.checked ? 'true' : '' })} /> with publications</label>
          <a className="small" href={srascoutSearchLink(f)} target="_blank" rel="noreferrer">Open this search on SRAscout ↗</a>
        </div>
        {err && <div className="note">SRAscout could not be reached: {err}. You can still <a href={srascoutSearchLink(f)} target="_blank" rel="noreferrer">open the search on SRAscout</a>.</div>}
      </div>

      {page && (
        <div className="card">
          <div className="figure-head">
            <div><h2>{page.total.toLocaleString()} projects</h2><p className="lede" style={{ margin: 0 }}>Showing {page.offset + 1}–{page.offset + page.results.length}. “Check MGnify” looks the project up in MGnify's API.</p></div>
            <div className="figure-tools">
              <button className="btn small" disabled={busy || page.offset === 0} onClick={() => { const nf = { ...f, offset: String(Math.max(0, page.offset - page.limit)) }; setF(nf); run(nf); }}>← Previous</button>
              <button className="btn small" disabled={busy || page.offset + page.limit >= page.total} onClick={() => { const nf = { ...f, offset: String(page.offset + page.limit) }; setF(nf); run(nf); }}>Next →</button>
            </div>
          </div>
          {page.results.map((p) => {
            const st = mg[p.bioproject];
            const imp = mg[p.bioproject + ':import'];
            return (
              <div key={p.bioproject} className="result">
                <h4>{(p.title || p.name || p.bioproject).replace(/\*\*/g, '')}</h4>
                <div className="row small muted" style={{ marginBottom: 4 }}>
                  <b style={{ color: 'var(--ink)' }}>{p.bioproject}</b>{p.sra_study && <span>· {p.sra_study}</span>}
                  <span>· {p.n_experiments} experiments</span>{p.organism_name && <span>· {p.organism_name}</span>}
                  {p.release_date && <span>· {p.release_date}</span>}{p.organization_country && <span>· {p.organization_country}</span>}
                  {p.publication_count > 0 && <span>· {p.publication_count} publication(s)</span>}
                </div>
                {p.description && <div className="small" style={{ marginBottom: 6 }}>{trunc(p.description.replace(/\*\*/g, ''), 260)}</div>}
                {p.tags && p.tags.length > 0 && <div className="taglist" style={{ marginBottom: 6 }}>{p.tags.slice(0, 8).map((t) => <span key={t} className="pill">{t}</span>)}</div>}
                <div className="row small">
                  <button className="btn small" onClick={() => checkMgnify(p.bioproject)} disabled={st === 'loading'}>{st === 'loading' ? 'Checking…' : 'Check MGnify'}</button>
                  <a href={srascoutProjectLink(p.bioproject)} target="_blank" rel="noreferrer">SRAscout ↗</a>
                  <a href={ncbiLink(p.bioproject)} target="_blank" rel="noreferrer">NCBI BioProject ↗</a>
                  {p.pubmed_ids && <a href={`https://pubmed.ncbi.nlm.nih.gov/${p.pubmed_ids.split(/[,; ]/)[0]}`} target="_blank" rel="noreferrer">PubMed ↗</a>}
                </div>
                {st === null && <div className="note">Not (yet) processed by MGnify. MADAME needs processed tables: run QIIME 2 or nf-core/ampliseq yourself and upload the table, or request analysis from MGnify.</div>}
                {typeof st === 'string' && st !== 'loading' && <div className="note">{st}</div>}
                {st && typeof st === 'object' && (
                  <div className="note info">
                    <b>In MGnify:</b> <a href={mgnifyStudyLink(st.accession)} target="_blank" rel="noreferrer">{st.accession}</a> · {st.samples} samples · {st.biome || 'biome n/a'}
                    {st.downloads.length === 0 ? <div>No taxonomic abundance table published for this study yet.</div> : (
                      <div className="row" style={{ marginTop: 6 }}>
                        {st.downloads.slice(0, 6).map((d) => (
                          <button key={d.url} className="btn small" disabled={imp === 'loading'} onClick={() => importTable(p.bioproject, st, d.url, `${d.label}, pipeline ${d.pipeline}`)} title={d.file}>
                            Load {trunc(d.label, 28)} (v{d.pipeline})
                          </button>
                        ))}
                      </div>
                    )}
                    {imp === 'loading' && <div className="small">Downloading table and sample metadata…</div>}
                    {typeof imp === 'string' && imp !== 'loading' && <div className="small" style={{ color: 'var(--coral)' }}>{imp}</div>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="card">
        <h2>Other public sources <span className="pill">coming next</span></h2>
        <p className="lede">Planned importers, each ending in a samples × taxa dataset or a taxon list:</p>
        <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
          <li><b>curatedMetagenomicData</b>: uniformly processed MetaPhlAn profiles with curated metadata.</li>
          <li><b>HMP / HMP2 (IBDMDB)</b>, <b>Qiita / EMP</b>.</li>
          <li><b>Knowledge-based taxon lists</b>: disease → taxa (BugSigDB, Disbiome, GMrepo), metabolite → taxa (MDAD, gutMGene), host locus → taxa (MiBioGen).</li>
          <li><b>Cross-study consensus</b>: load several MGnify studies, harmonise names at one rank, run differential abundance per study and combine.</li>
        </ul>
      </div>
    </>
  );
}
