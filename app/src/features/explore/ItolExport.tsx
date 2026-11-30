// Export a tree and its annotations to iTOL: a zip with the Newick tree and dataset files, or the files one by one.
import { download } from '../../lib/io/export';
import { zip, type ItolFile } from '../../lib/io/itol';

export default function ItolExport({ name, newick, datasets, note }: { name: string; newick: string; datasets: ItolFile[]; note?: string }) {
  const files: ItolFile[] = [{ name: `${name}.tree`, content: newick }, ...datasets];
  return (
    <div className="lab-exports">
      <div className="row">
        <button className="btn small primary" onClick={() => download(`${name}_itol.zip`, zip(files))}>iTOL bundle (.zip)</button>
        <button className="btn small" onClick={() => download(`${name}.tree`, newick)}>Tree (Newick)</button>
        {datasets.map((d) => <button key={d.name} className="btn small" onClick={() => download(d.name, d.content)}>{d.name.replace(/^.*?_itol_/, '').replace(/\.txt$/, '').replace(/_/g, ' ')}</button>)}
      </div>
      <p className="small muted" style={{ margin: '6px 0 0' }}>
        In <a href="https://itol.embl.de/upload.cgi" target="_blank" rel="noreferrer">iTOL</a>: upload the <code>.tree</code> file, then drag the annotation files onto the tree (or use iTOL batch upload with the zip). {note}
      </p>
    </div>
  );
}
