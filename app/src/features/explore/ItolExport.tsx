// Export a tree and its annotations to iTOL: open it in iTOL directly (batch upload API: needs your iTOL API key and
// a project, i.e. an iTOL subscription), or download a zip with the Newick tree and the dataset files.
import { useState } from 'react';
import { download } from '../../lib/io/export';
import { zip, type ItolFile } from '../../lib/io/itol';
import { sendTo, TOOL_INFO } from '../../lib/io/sendTo';
import { ToolLogo } from '../../ui';

export default function ItolExport({ name, newick, datasets, note }: { name: string; newick: string; datasets: ItolFile[]; note?: string }) {
  const files: ItolFile[] = [{ name: `${name}.tree`, content: newick }, ...datasets];
  const [form, setForm] = useState(false);
  const [key, setKey] = useState('');
  const [project, setProject] = useState('MADAME');
  const [st, setSt] = useState<{ busy?: boolean; url?: string; error?: string }>({});
  const upload = async () => {
    setSt({ busy: true });
    try { const r = await sendTo('itol', { apiKey: key, projectName: project, treeName: name, files }); setSt({ url: r.url }); }
    catch (e) { setSt({ error: (e as Error).message }); }
  };
  return (
    <div className="lab-exports">
      <div className="row" style={{ alignItems: 'center' }}>
        <button className="btn small primary" onClick={() => download(`${name}_itol.zip`, zip(files))}><ToolLogo src={TOOL_INFO.itol.logo} alt="iTOL" h={14} /> iTOL bundle (.zip)</button>
        <button className="btn small" onClick={() => setForm(!form)} aria-expanded={form}><ToolLogo src={TOOL_INFO.itol.logo} alt="" h={14} /> Open in iTOL…</button>
        <button className="btn small" onClick={() => download(`${name}.tree`, newick)}>Tree (Newick)</button>
        {datasets.map((d) => <button key={d.name} className="btn small" onClick={() => download(d.name, d.content)}>{d.name.replace(/^.*?_itol_/, '').replace(/\.txt$/, '').replace(/_/g, ' ')}</button>)}
      </div>
      {form && (
        <div className="row" style={{ alignItems: 'center', marginTop: 8 }}>
          <input className="input" type="password" autoComplete="off" placeholder="iTOL API key" value={key} onChange={(e) => setKey(e.target.value)} aria-label="iTOL API key" style={{ width: 220 }} />
          <input className="input" placeholder="iTOL project" value={project} onChange={(e) => setProject(e.target.value)} aria-label="iTOL project name" style={{ width: 140 }} />
          <button className="btn small primary" disabled={!key || !project || st.busy} onClick={() => { if (window.confirm(`Upload this tree and its ${datasets.length} annotation files to your iTOL account (project “${project}”)?`)) upload(); }}>{st.busy ? 'Uploading…' : 'Upload to iTOL'}</button>
          {st.url && <a className="btn small primary" href={st.url} target="_blank" rel="noreferrer noopener">Open the tree in iTOL ↗</a>}
          {st.error && <span className="small" style={{ color: 'var(--coral)' }}>{st.error}</span>}
          <span className="small muted">iTOL batch upload needs an iTOL subscription; the API key (from your iTOL account page) is sent once through the MADAME server and not stored.</span>
        </div>
      )}
      <p className="small muted" style={{ margin: '6px 0 0' }}>
        Without a key: in <a href="https://itol.embl.de/upload.cgi" target="_blank" rel="noreferrer">iTOL</a>, upload the <code>.tree</code> file, then drag the annotation files onto the tree. {note}
      </p>
    </div>
  );
}
