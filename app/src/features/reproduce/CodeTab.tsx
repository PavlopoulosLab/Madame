import { useState, useSyncExternalStore } from 'react';
import type { Ctx } from '../../app/context';
import { download } from '../../lib/io/export';
import { rankLabel } from '../../lib/core/process';
import { manuscript } from './manuscript';
import { reportStore } from '../../lib/io/report';
import { analysisScripts, scriptTables } from '../../lib/io/scripts';
import { announce } from '../../lib/announce';
import { downloadDifferential } from '../compare/ResultsTable';
import { Seg } from '../../ui';

export default function CodeTab({ ctx }: { ctx: Ctx }) {
  const { proc, st, ds } = ctx;
  const [lang, setLang] = useState<'R' | 'Python'>('R');
  const tables = scriptTables(ds, proc);
  const save = (name: keyof typeof tables) => download(name, tables[name]());
  const scripts = analysisScripts(ctx), text = scripts[lang];

  const [packing, setPacking] = useState(false);
  const [error, setError] = useState('');
  const [includeFigures, setIncludeFigures] = useState(true);
  const figures = useSyncExternalStore(reportStore.subscribe, reportStore.get);
  const mt = manuscript(ctx, true, figures.map((f) => f.name));
  const methods = mt.text;

  const pack = async () => {
    if (packing) return;
    setPacking(true);
    setError('');
    try {
      const {exportStudy} = await import('./archive');
      await exportStudy(ctx,{
        ...Object.fromEntries(Object.entries(tables).filter(([name]) => !proc.isRelative || name !== 'madame_counts.tsv').map(([name, tsv]) => [name, tsv()])),
        'madame_analysis.R':scripts.R, 'madame_analysis.py':scripts.Python, 'methods.txt':methods, 'methods.md':mt.markdown,
        'references.txt':mt.refs.join('\n'),
      },includeFigures && figures.length > 0);
    } catch (e) { setError(String(e)); }
    finally { setPacking(false); }
  };
  const copy = (words: string) => { navigator.clipboard?.writeText(words); announce('Copied.'); };
  const level = rankLabel(ds, proc);
  return (
    <>
      <section className="card">
        <h2>Methods text</h2>
        <p className="lede">Describes the current settings, with references. {ctx.da ? 'The differential abundance tests are included.' : 'The differential abundance tests are not finished, so they are not described yet.'} Diversity and the analyses of other pages are not described: the <button className="link-btn" onClick={() => ctx.goto('storms')}>reporting checklist</button> has a sentence for diversity.</p>
        <div>{methods.split('\n').filter((line) => line.trim()).map((line, i) => <p key={i}>{line}</p>)}</div>
        <div className="row">
          <button className="btn" disabled={ctx.daStatus.busy} onClick={() => download('madame_methods.md', mt.markdown, 'text/markdown')}>Download methods (.md)</button>
          <button className="btn" disabled={ctx.daStatus.busy} onClick={() => download('madame_methods.txt', methods)}>Download as plain text</button>
          <button className="btn" onClick={() => copy(methods)}>Copy the text</button>
        </div>
        <p className="small muted">Add the study design and laboratory work yourself. <button className="link-btn" onClick={() => ctx.goto('storms')}>See what reviewers look for</button></p>
      </section>
      <section className="card">
        <h2>Everything in one ZIP</h2>
        <p className="lede">The session file, tables, methods text, settings history, checks and scripts, {ctx.da ? 'with' : 'without'} the differential results. Review it before you share it: it holds the metadata of all samples, also of those left out.</p>
        {proc.isRelative && <p className="note info">Your data have no read counts, so the ZIP has no count table. Use the relative abundance table.</p>}
        {figures.length > 0 ? <>
          <label className="check-row"><input type="checkbox" checked={includeFigures} onChange={(e) => setIncludeFigures(e.target.checked)} /><span>Include {figures.length === 1 ? 'the saved figure' : `the ${figures.length} saved figures`}<br /><span className="small muted">{figures.length === 1 ? 'It' : 'They'} may show earlier settings. After extraction, open figures/panels.html for a printable, two-column figure sheet.</span></span></label>
          <div className="scroll"><table className="data" data-nosort><thead><tr><th>Saved figure</th><th>Added</th><th><span className="sr-only">Action</span></th></tr></thead><tbody>
            {figures.map((f) => <tr key={f.id}><td>{f.title}</td><td>{new Date(f.added).toLocaleString('en-GB')}</td><td><button className="btn small" aria-label={`Remove ${f.title}`} onClick={() => reportStore.remove(f.id)}>Remove</button></td></tr>)}
          </tbody></table></div>
        </> : <p className="small muted">To include a figure, choose "Add to ZIP" above it on its page.</p>}
        <div className="fields">
          <button className="btn primary" disabled={ctx.daStatus.busy} aria-disabled={packing} onClick={pack}>{packing ? 'Preparing the archive' : 'Download analysis ZIP'}</button>
          {ctx.daStatus.busy && <span className="small muted">Available when the tests are finished.</span>}
        </div>
        {error && <p className="note" role="alert">{error}</p>}
      </section>
      <section className="card">
        <h2>Single tables</h2>
        <p className="lede">The samples and {level.toLowerCase()} rows left after your filters. <button className="link-btn" onClick={() => ctx.openSettings('features')}>Change the filters</button></p>
        <div className="row">
          {!proc.isRelative && <button className="btn" onClick={() => save('madame_counts.tsv')}>Counts ({level})</button>}
          <button className="btn" onClick={() => save('madame_taxonomy.tsv')}>Taxonomy</button>
          <button className="btn" onClick={() => save('madame_metadata.tsv')}>Metadata</button>
          <button className="btn" onClick={() => save('madame_relative_abundance.tsv')}>Relative abundance</button>
          <button className="btn" onClick={() => save('madame_clr.tsv')}>CLR</button>
          {ctx.da && <button className="btn" onClick={() => downloadDifferential(ctx, ctx.da!)}>Differential results</button>}
        </div>
      </section>
      <section className="card">
        <h2>{lang} script</h2>
        <p className="lede">A starting point that reads the tables of the ZIP. Check group names, model terms and packages before you run it.</p>
        <div className="row">
          <Seg value={lang} options={['R', 'Python'] as const} onChange={setLang} />
          <button className="btn" onClick={() => download(lang === 'R' ? 'madame_analysis.R' : 'madame_analysis.py', text)}>Download the script</button>
          <button className="btn" onClick={() => copy(text)}>Copy the script</button>
        </div>
        {(scripts.warning || st.design?.enabled || proc.isRelative) && <p className="note">{scripts.warning} For designs or data that the examples do not cover, the script only loads the CLR table. Specify the model before testing.</p>}
        <pre className="api-pre">{text}</pre>
      </section>
      <section className="card">
        <h2>Run it from your own pipeline</h2>
        <p className="lede">Every analysis is also available over HTTP, with the same code and the same numbers.</p>
        <button className="btn" onClick={() => ctx.goto('api')}>Open the API page</button>
      </section>
    </>
  );
}
