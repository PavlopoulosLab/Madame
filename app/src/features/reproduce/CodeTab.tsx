import { useState, useSyncExternalStore } from 'react';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { download } from '../../lib/io/export';
import { levelWord, rankLabel } from '../../lib/core/process';
import { canTest } from '../compare/RunTests';
import { twoGroups } from '../compare/wording';
import { openPoints } from '../../lib/core/checks';
import { viewOf } from '../../app/navigation';
import { manuscript } from './manuscript';
import { reportStore } from '../../lib/io/report';
import { analysisScripts, scriptTables } from '../../lib/io/scripts';
import { downloadDifferential } from '../compare/ResultsTable';
import { CopyButton, Seg } from '../../ui';

export default function CodeTab({ ctx }: { ctx: Ctx }) {
  const { proc, st, ds } = ctx;
  const [lang, setLang] = useKept<'R' | 'Python'>('view code language', 'R', (v) => v === 'R' || v === 'Python');
  const tables = scriptTables(ds, proc);
  const save = (name: keyof typeof tables) => download(name, tables[name]());
  const scripts = analysisScripts(ctx), text = scripts[lang];

  const [packing, setPacking] = useState(false);
  const [error, setError] = useState('');
  const [includeFigures, setIncludeFigures] = useKept('view code figures', true);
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
        ...Object.fromEntries(files.map((name) => [name, tables[name]()])),
        'madame_analysis.R':scripts.R, 'madame_analysis.py':scripts.Python, 'methods.txt':methods, 'methods.md':mt.markdown,
        'references.txt':mt.refs.join('\n'),
      },includeFigures && figures.length > 0);
    } catch (e) { setError(String(e)); }
    finally { setPacking(false); }
  };
  const level = rankLabel(ds, proc);
  // the tables of the ZIP, with the differential results once the tests are finished
  const files = (Object.keys(tables) as (keyof typeof tables)[]).filter((name) => !proc.isRelative || name !== 'madame_counts.tsv');
  const untested = canTest(ctx) ? 'the tests are not finished' : st.design?.enabled || twoGroups(ctx) ? 'the tests cannot run with these settings' : 'no groups are compared';
  const nTables = files.length + Number(!!ctx.da);
  const now = JSON.stringify(st), old = figures.filter((f) => f.settings && JSON.stringify(f.settings) !== now).length;
  // one list for the number and for the text below it, the same as on the Data check page
  const { design } = ctx.review, points = openPoints(ctx.review);
  const warnings = [
    ...points.map((p) => ({ key: p.key, from: p.from === 'input' ? 'Input quality' : 'Study design', text: p.title })),
    ...(old > 0 ? [{ key: 'figures', from: 'Saved figures', text: old === 1 ? 'One was made with other settings than the current ones' : `${old} were made with other settings than the current ones` }] : []),
  ];
  const sources = [...new Set(warnings.map((w) => w.from))];
  return (
    <>
      <section className="card report-summary">
        <h2>Your report so far</h2>
        <p className="lede"><b>{ctx.dsAll.name}</b>{ctx.contrast.title && design.level !== 'none' && <>, {ctx.contrast.title}</>}. Nothing has been downloaded for you: choose what to keep.</p>
        <div className="stats" role="group" aria-label="Contents">
          <div className="stat"><b>{figures.length}</b><span>{figures.length === 1 ? 'saved figure' : 'saved figures'}</span></div>
          <div className="stat"><b>{nTables}</b><span>tables{ctx.da ? ', with the differential results' : ctx.daStatus.busy ? ', the tests are still running' : ''}</span></div>
          <div className="stat"><b>{warnings.length || 'None'}</b><span>{warnings.length === 1 ? 'warning' : 'warnings'} outstanding</span></div>
        </div>
        {sources.length > 0 && <div className="report-warnings">{sources.map((from) => <div key={from}><h3>{from}</h3><ul aria-label={from}>{warnings.filter((w) => w.from === from).map((w) => <li key={w.key}>{w.text}</li>)}</ul></div>)}</div>}
        {design.level === 'none' && design.points === 0 && <p className="muted">Study design: not assessed, because no groups are compared. A descriptive report does not need a comparison.</p>}
        {(points.length > 0 || design.level === 'none') && <p><button className="link-btn" onClick={() => ctx.goto('check')}>Open the data check</button></p>}
        <div className="row report-actions">
          <button className="btn primary" disabled={ctx.daStatus.busy} aria-disabled={packing} onClick={pack}>{packing ? 'Preparing the archive' : 'Download analysis ZIP'}</button>
          <CopyButton text={methods}>Copy the methods text</CopyButton>
          <button className="btn" onClick={ctx.saveSession}>Save the session</button>
          {ctx.daStatus.busy && <span className="small muted">The ZIP is available when the tests are finished.</span>}
        </div>
        {error && <p className="note" role="alert">{error}</p>}
        {figures.length > 0 ? <>
          <label className="check-row"><input type="checkbox" checked={includeFigures} onChange={(e) => setIncludeFigures(e.target.checked)} /><span>Include {figures.length === 1 ? 'the saved figure' : `the ${figures.length} saved figures`} in the ZIP<br /><span className="small muted">After extraction, open figures/panels.html for a printable, two-column figure sheet.</span></span></label>
          <div className="scroll"><table className="data" data-nosort><thead><tr><th>Saved figure</th><th>Added</th><th><span className="sr-only">Action</span></th></tr></thead><tbody>
            {figures.map((f) => <tr key={f.id}><td>{f.title}{f.settings && JSON.stringify(f.settings) !== now && <span className="small muted"> (earlier settings)</span>}</td><td>{new Date(f.added).toLocaleString('en-GB')}</td><td><button className="btn small" aria-label={`Remove ${f.title}`} onClick={() => reportStore.remove(f.id)}>Remove</button></td></tr>)}
          </tbody></table></div>
        </> : <p>No figure is saved yet. On any page, choose “Add to ZIP” above a figure and it appears here.</p>}
        <details className="report-contents">
          <summary>What the ZIP holds, and what it leaves out</summary>
          <p><b>In it:</b> the session file, the tables, {ctx.dsAll.provenance && 'the record of their source, '}the distances between the samples (up to 500 samples), the methods text with references, the settings and their history, the checks, the R and Python scripts{ctx.da ? ', the differential results' : ''}{figures.length > 0 && includeFigures ? ' and the saved figures' : ''}.</p>
          <p><b>Not in it:</b> {[!ctx.da && `the differential results, because ${untested}`, proc.isRelative && 'a count table, because your data have no read counts', 'figures you did not add', 'results of the other pages, such as networks or predictions, unless you add their figures', 'the studies of a meta-analysis'].filter(Boolean).join('; ')}. Saved figures belong to the open data: loading other data clears them.</p>
          <p>Review it before you share it. It holds the metadata of all samples, also of those left out.{ctx.dsAll.provenance && ` The data come from ${ctx.dsAll.provenance.repository}: its terms and those of the study apply if you pass the ZIP on. README.txt says what to cite.`}</p>
        </details>
      </section>
      <section className="card">
        <h2>Methods text</h2>
        <p className="lede">Describes the current settings, with references. {ctx.da ? 'The differential abundance tests are included.' : `Differential abundance is not described: ${untested}.`} The tests of alpha and beta diversity are described once their pages have shown a result for the current settings: open <button className="link-btn" onClick={() => ctx.goto('diversity')}>{viewOf('diversity').label}</button> and <button className="link-btn" onClick={() => ctx.goto('beta')}>{viewOf('beta').label}</button> first. The analyses of other pages are not described.</p>
        <div>{methods.split('\n').filter((line) => line.trim()).map((line, i) => <p key={i}>{line}</p>)}</div>
        <div className="row">
          <button className="btn" disabled={ctx.daStatus.busy} onClick={() => download('madame_methods.md', mt.markdown, 'text/markdown')}>Download methods (.md)</button>
          <button className="btn" disabled={ctx.daStatus.busy} onClick={() => download('madame_methods.txt', methods)}>Download as plain text</button>
          <CopyButton text={methods}>Copy the text</CopyButton>
        </div>
        <p className="small muted">Add the study design and laboratory work yourself. <button className="link-btn" onClick={() => ctx.goto('storms')}>See what reviewers look for</button></p>
      </section>
      <section className="card">
        <h2>Single tables</h2>
        <p className="lede">The samples and {levelWord(ds, proc)}{proc.unranked && !ds.rankNames ? '' : '-level'} rows left after your filters. <button className="link-btn" onClick={() => ctx.openSettings('features')}>Change the filters</button></p>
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
          <CopyButton text={text}>Copy the script</CopyButton>
        </div>
        {(scripts.warning || st.design?.enabled || proc.isRelative) && <p className="note">{scripts.warning} For designs or data that the examples do not cover, the script only loads the CLR table. Specify the model before testing.</p>}
        <pre className="api-pre">{text}</pre>
      </section>
      <section className="card" data-closed>
        <h2>Run it from your own pipeline</h2>
        <p className="lede">The main analyses are also available over HTTP, with the same code and the same numbers.</p>
        <button className="btn" onClick={() => ctx.goto('api')}>Open the API page</button>
      </section>
    </>
  );
}
