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
import { About, CopyButton, Explain, Hint, Lede, Seg } from '../../ui';
import './report.css';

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
  const now = JSON.stringify(st), old = figures.filter((f) => f.dataChanged || (f.settings && JSON.stringify(f.settings) !== now)).length;
  // one list for the number and for the text below it, the same as on the Data check page
  const { design } = ctx.review, points = openPoints(ctx.review);
  const warnings = [
    ...points.map((p) => ({ key: p.key, from: p.from === 'input' ? 'Input quality' : 'Study design', text: p.title })),
    ...(old > 0 ? [{ key: 'figures', from: 'Saved figures', text: old === 1 ? 'One was made with other settings or data than the current ones' : `${old} were made with other settings or data than the current ones` }] : []),
  ];
  const sources = [...new Set(warnings.map((w) => w.from))];
  const source = ctx.dsAll.provenance?.repository;
  return (
    <>
      <section className="card report-summary">
        <h2>Report overview</h2>
        <p className="lede"><b>{ctx.dsAll.name}</b>{ctx.contrast.title && design.level !== 'none' && <>, {ctx.contrast.title}</>}</p>
        <div className="stats" role="group" aria-label="Contents">
          <div className="stat"><b>{figures.length}</b><span>{figures.length === 1 ? 'saved figure' : 'saved figures'}</span></div>
          <div className="stat"><b>{nTables}</b><span>tables{ctx.da ? ', with the differential results' : ctx.daStatus.busy ? ', the tests are still running' : ''}</span></div>
          <div className="stat"><b>{warnings.length || 'None'}</b><span>{warnings.length === 1 ? 'warning' : 'warnings'} outstanding</span></div>
        </div>
        {sources.length > 0 && <div className="report-warnings">{sources.map((from) => <div key={from}><h3>{from}</h3><ul aria-label={from}>{warnings.filter((w) => w.from === from).map((w) => <li key={w.key}>{w.text}</li>)}</ul></div>)}</div>}
        {design.level === 'none' && design.points === 0 && <p className="muted">Study design: not assessed, because no groups are compared.</p>}
        <div className="row report-links">
          {(points.length > 0 || design.level === 'none') && <button className="link-btn" onClick={() => ctx.goto('check')}>{points.length ? 'Review the warnings' : 'Open the data check'}</button>}
          <button className="link-btn" onClick={() => ctx.goto('workflow')}>{viewOf('workflow').label}</button>
        </div>
        <ul className="report-ways">
          <li>
            <button className="btn primary" disabled={ctx.daStatus.busy} aria-disabled={packing} onClick={pack}>{packing ? 'Preparing the archive' : 'Download analysis ZIP'}</button>
            <p>Obtain results, figures, settings and reproducibility information.</p>
            <p className="small muted">{ctx.daStatus.busy ? 'The ZIP is available when the tests are finished.' : 'A file on your computer. It holds the metadata of all samples.'}</p>
          </li>
          <li>
            <button className="btn" onClick={ctx.saveSession}>Save session</button>
            <p>Continue working on this analysis later.</p>
            <p className="small muted">A file on your computer, with the data and settings.</p>
          </li>
          <li>
            <button className="btn" onClick={ctx.share}>Share analysis</button>
            <p>Allow another researcher to access the analysis.</p>
            <p className="small muted">{ctx.dsAll.edited ? 'The session file, because you changed the data.' : 'A link with your settings, without the data.'}{!source && ' A full copy goes to the MADAME server only if you agree.'}</p>
          </li>
        </ul>
        {error && <p className="note" role="alert">{error}</p>}
        {source && <p className="small">The data come from {source}: its terms and those of the study apply if you pass them on.</p>}
        <Explain title="What the ZIP holds, and what it leaves out" label="What the ZIP holds">
          <p><b>In it:</b> the session file, the tables, {source && 'the record of their source, '}the distances between the samples (up to 500 samples), the methods text with references, the settings and their history, the checks, the R and Python scripts{ctx.da ? ', the differential results' : ''}{figures.length > 0 && includeFigures ? ' and the saved figures' : ''}.</p>
          <p><b>Not in it:</b> {[!ctx.da && `the differential results, because ${untested}`, proc.isRelative && 'a count table, because your data have no read counts', 'figures you did not add', 'results of the other pages, such as networks or predictions, unless you add their figures', 'the studies of a meta-analysis'].filter(Boolean).join('; ')}.</p>
          <p>Review it before you share it: the metadata are those of all samples, also of those left out.{source && ' README.txt says what to cite.'}</p>
        </Explain>
      </section>
      <section className="card">
        <h2>Figures and tables</h2>
        <h3>Saved figures</h3>
        {figures.length > 0 ? <>
          <div className="row"><label><input type="checkbox" checked={includeFigures} onChange={(e) => setIncludeFigures(e.target.checked)} /> Include {figures.length === 1 ? 'the saved figure' : `the ${figures.length} saved figures`} in the ZIP</label>
            <Hint label="About saved figures">After extraction, open figures/panels.html for a printable, two-column figure sheet. They stay with this analysis until you close it or reload the page, and a session file does not hold them.</Hint></div>
          <div className="scroll"><table className="data" data-nosort><thead><tr><th>Saved figure</th><th>Added</th><th><span className="sr-only">Action</span></th></tr></thead><tbody>
            {figures.map((f) => <tr key={f.id}><td>{f.title}{f.dataChanged ? <span className="small muted"> (before you changed the data)</span> : f.settings && JSON.stringify(f.settings) !== now && <span className="small muted"> (earlier settings)</span>}</td><td>{new Date(f.added).toLocaleString('en-GB')}</td><td><button className="btn small" aria-label={`Remove ${f.title}`} onClick={() => reportStore.remove(f.id)}>Remove</button></td></tr>)}
          </tbody></table></div>
        </> : <p>No figures selected yet. Use <b>Add to ZIP</b> above any figure to include it in your report.</p>}
        <h3>Single tables</h3>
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
        <h2>Methods and code</h2>
        <h3>Methods text</h3>
        <Lede title="What the methods text describes" more={<>
          <p>The tests of alpha and beta diversity are described once their pages have shown a result for the current settings: open <button className="link-btn" onClick={() => ctx.goto('diversity')}>{viewOf('diversity').label}</button> and <button className="link-btn" onClick={() => ctx.goto('beta')}>{viewOf('beta').label}</button> first. The analyses of other pages are not described.</p>
          <p>Add the study design and laboratory work yourself. The <button className="link-btn" onClick={() => ctx.goto('storms')}>{viewOf('storms').label}</button> shows what reviewers look for.</p>
        </>}>{ctx.da ? 'The differential abundance tests are included.' : `Differential abundance is not described: ${untested}.`}</Lede>
        <div className="row">
          <CopyButton text={methods}>Copy the methods text</CopyButton>
          <button className="btn" disabled={ctx.daStatus.busy} onClick={() => download('madame_methods.md', mt.markdown, 'text/markdown')}>Download methods (.md)</button>
          <button className="btn" disabled={ctx.daStatus.busy} onClick={() => download('madame_methods.txt', methods)}>Download as plain text</button>
        </div>
        <About title="Show the methods text" inline>{methods.split('\n').filter((line) => line.trim()).map((line, i) => <p key={i}>{line}</p>)}</About>
        <h3>{lang} script</h3>
        <p className="lede">A starting point that reads the tables of the ZIP. Check groups, model and packages before you run it.</p>
        {(scripts.warning || st.design?.enabled || proc.isRelative) && <p className="note">{scripts.warning} For designs or data that the examples do not cover, the script only loads the CLR table. Specify the model before testing.</p>}
        <div className="row">
          <Seg value={lang} options={['R', 'Python'] as const} onChange={setLang} />
          <button className="btn" onClick={() => download(lang === 'R' ? 'madame_analysis.R' : 'madame_analysis.py', text)}>Download the script</button>
          <CopyButton text={text}>Copy the script</CopyButton>
        </div>
        <About title={`Show the ${lang} script`} inline><pre className="api-pre" tabIndex={0} aria-label={`${lang} script`}>{text}</pre></About>
        <p className="small muted">To run the main analyses from your own pipeline, use the <button className="link-btn" onClick={() => ctx.goto('api')}>{viewOf('api').label}</button>.</p>
      </section>
    </>
  );
}
