// Export a tree and its annotations to iTOL: open it in iTOL directly (batch upload API: needs your iTOL API key and
// a project, i.e. an iTOL subscription), or download a zip with the Newick tree and the dataset files.
import { useState } from 'react';
import { download } from '../../lib/io/export';
import { zip, type ItolFile } from '../../lib/io/itol';
import { sendToItol, TOOL_INFO } from '../../lib/io/sendTo';
import { Field, ToolLogo } from '../../ui';

/** madame_taxonomy_itol_mean_abundance_bars.txt → Mean abundance bars */
const fileLabel = (file: string) => { const t = file.replace(/^.*?_itol_/, '').replace(/\.txt$/, '').replace(/_/g, ' '); return t[0].toUpperCase() + t.slice(1); };

export default function ItolExport({ name, newick, datasets, note }: { name: string; newick: string; datasets: ItolFile[]; note?: string }) {
  const files: ItolFile[] = [{ name: `${name}.tree`, content: newick }, ...datasets];
  const [form, setForm] = useState(false);
  const [key, setKey] = useState('');
  const [project, setProject] = useState('MADAME');
  const [st, setSt] = useState<{ busy?: boolean; url?: string; error?: string }>({});
  const upload = async () => {
    setSt({ busy: true });
    try { const r = await sendToItol({ apiKey: key, projectName: project, treeName: name, files }); setSt({ url: r.url }); }
    catch (e) { setSt({ error: (e as Error).message }); }
  };
  return (
    <div className="lab-exports">
      <div className="row">
        <button className="btn primary" onClick={() => download(`${name}_itol.zip`, zip(files))}>Download the iTOL bundle (.zip)</button>
        <button className="btn" onClick={() => setForm(!form)} aria-expanded={form}><ToolLogo src={TOOL_INFO.itol.logo} alt="" h={14} /> Open in iTOL</button>
      </div>
      {form && <>
        <div className="fields" style={{ marginTop: 14 }}>
          <Field label="iTOL API key"><input className="input" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></Field>
          <Field label="iTOL project"><input className="input" value={project} onChange={(e) => setProject(e.target.value)} /></Field>
        </div>
        <div className="row">
          <button className="btn" disabled={!key || !project || st.busy} onClick={() => { if (window.confirm(`Send this tree and its ${datasets.length} annotation files to your iTOL account (project “${project}”)? Names and values leave your browser, pass through the server of MADAME, which keeps nothing, and are stored by iTOL.`)) upload(); }}>{st.busy ? 'Uploading…' : 'Upload to iTOL'}</button>
          {st.url && <a className="btn" href={st.url} target="_blank" rel="noreferrer noopener">Open the tree in iTOL</a>}
        </div>
        {st.error && <div className="note" role="alert">{st.error}</div>}
        <p className="small muted">This needs an iTOL subscription; the key is on your iTOL account page. Key and tree pass through the server of MADAME once, because iTOL does not accept them from other websites, and are not stored there.</p>
      </>}
      <p className="small" style={{ marginTop: 12 }}>Without a key: in <a href="https://itol.embl.de/upload.cgi" target="_blank" rel="noreferrer">iTOL</a>, upload the <code>.tree</code> file, then drag the annotation files onto the tree. {note}</p>
      <div className="row">
        <span className="small muted">Single files:</span>
        <button className="btn small" onClick={() => download(`${name}.tree`, newick)}>Tree (Newick)</button>
        {datasets.map((d) => <button key={d.name} className="btn small" onClick={() => download(d.name, d.content)}>{fileLabel(d.name)}</button>)}
      </div>
    </div>
  );
}
