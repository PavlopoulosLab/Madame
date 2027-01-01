import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { isMissing } from '../../lib/core/missing';
import { categoricalFields, levelChoices, levelWord } from '../../lib/core/process';
import { RANKS, type Dataset, type Settings } from '../../lib/core/types';
import { announce } from '../../lib/announce';
import { download, toTsv } from '../../lib/io/export';
import { FileError, readFile } from '../../lib/core/files';
import { About, Empty, Field, NumberField, RowButton, FileButton } from '../../ui';
import { manuscript } from '../reproduce/manuscript';
import { FormatPreview } from '../data/FormatPreview';

// ---------- clean up metadata ----------
const PAGE = 100;
// adding a field makes a new dataset, and the page starts afresh with it: this keeps the field, the message and the focus
let justAdded: { metadata: Dataset['metadata']; field: string; name: string; groups: boolean } | undefined;

export function Metadata({ ctx }: { ctx: Ctx }) {
  const d = ctx.dsAll;
  const [last] = useState(() => (justAdded?.metadata === d.metadata ? justAdded : undefined));
  const addButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { justAdded = undefined; if (last) addButton.current?.focus(); }, [last]);
  const [key, setKey] = useState(last?.field ?? '');
  const [name, setName] = useState('');
  const [lower, setLower] = useState(false);
  const [marker, setMarker] = useState('');
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);
  const field = d.metaFields.includes(key) ? key : d.metaFields[0];
  if (!field) return (
    <section className="card">
      <h2>No sample metadata yet</h2>
      <Empty text="These data came without a table that describes the samples. Add one to clean its fields."><button className="btn primary" onClick={() => ctx.goto('data')}>Add metadata</button></Empty>
    </section>
  );
  // the first free name, so that the next field can be added at once; a long one is cut, to stay within the limit below
  const stem = field.slice(0, 54);
  let free = stem + '_clean';
  for (let i = 2; d.metaFields.includes(free); i++) free = `${stem}_clean_${i}`;
  const dest = name.trim() || free;
  const taken = d.metaFields.includes(dest);
  // any script and spaces are fine; tabs and line breaks would break exported tables, names of object internals the metadata
  const valid = !taken && dest.length <= 63 && !/[\t\r\n]/.test(dest) && !(dest in {});
  const rows = d.samples.map((s) => {
    const raw = d.metadata[s]?.[field] ?? '';
    const v = raw.trim() === marker.trim() ? '' : raw.trim();
    return [s, raw, Object.prototype.hasOwnProperty.call(changes, s) ? changes[s] : lower ? v.toLowerCase() : v];
  });
  const changed = rows.filter(([, a, b]) => a !== b).length;
  const add = () => {
    const metadata = { ...d.metadata };
    for (const [s, , v] of rows) Object.defineProperty(metadata, s, { value: { ...d.metadata[s], [dest]: v }, enumerable: true, configurable: true, writable: true });
    const next = { ...d, metadata, metaFields: [...d.metaFields, dest] };
    justAdded = { metadata, field, name: dest, groups: categoricalFields(next).includes(dest) };
    ctx.patchDataset(next);
    announce(dest + ' was added.');
  };
  return (
    <>
      <section className="card grid2">
        <div>
          <h2>Choose a field to clean</h2>
          <p className="lede">Missing and different values in all {rows.length} samples, also those left out of the analysis.</p>
          <div className="scroll"><table className="data"><thead><tr><th>Field</th><th>Missing</th><th>Different values</th></tr></thead><tbody>{d.metaFields.map((f) => {
            const values = d.samples.map((s) => d.metadata[s]?.[f]?.trim()).filter((v) => !isMissing(v));
            return <tr key={f} className={f === field ? 'sel' : ''}>
              <td><RowButton pressed={field === f} onClick={() => { setKey(f); setChanges({}); setName(''); setPage(0); }}>{f}</RowButton></td>
              <td>{rows.length - values.length}</td><td>{new Set(values).size}</td>
            </tr>;
          })}</tbody></table></div>
          <About title="What counts as missing"><p>An empty cell, NA, N/A, NaN, null, unknown, missing, not applicable, not collected, not provided, not available, not recorded and restricted access.</p></About>
        </div>
        <div>
          <h2>Clean {field}</h2>
          <p className="lede">The cleaned values go into a new field, and {field} stays as it is. Spaces around a value are always removed.</p>
          <div className="fields">
            <Field label="Name of the new field"><input type="text" placeholder={dest} value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Treat this value as missing"><input type="text" value={marker} onChange={(e) => setMarker(e.target.value)} /></Field>
          </div>
          <label className="check-row"><input type="checkbox" checked={lower} onChange={(e) => setLower(e.target.checked)} /><span>Write every value in lower case</span></label>
          <p className="small muted">{changed ? `${changed} of ${rows.length} values will change.` : 'No value changes yet.'} Values you edit in the table below are used as typed. Adding a field clears the settings history and the figures saved for the ZIP.</p>
          <div className="row">
            <button className="btn primary" ref={addButton} disabled={!valid} onClick={add}>Add {dest}</button>
            <button className="btn" onClick={() => download('metadata.tsv', toTsv(['Sample', field, dest], rows))}>Download preview</button>
          </div>
          {!valid && <p className="note" role="alert">{taken ? 'This name is already used. Choose another one.' : 'Enter a name of up to 63 characters.'}</p>}
          {last && <p className="note info">{last.name} was added. {last.groups && <button className="link-btn" onClick={() => ctx.openSettings('compare')}>Compare its groups</button>}</p>}
        </div>
      </section>
      <section className="card">
        <h2>Values of {field}, sample by sample</h2>
        <div className="scroll"><table className="data"><thead><tr><th>Sample</th><th>Original</th><th>New value</th></tr></thead><tbody>{rows.slice(page * PAGE, (page + 1) * PAGE).map(([s, a, b]) =>
          <tr key={s}><td>{s}</td><td>{a}</td><td><input className="input" style={{ maxWidth: 320 }} aria-label={'Value for ' + s} value={b} onChange={(e) => setChanges({ ...changes, [s]: e.target.value })} /></td></tr>)}</tbody></table></div>
        {rows.length > PAGE && <div className="row" role="group" aria-label="Metadata pages" style={{ marginTop: 12 }}>
          <button className="btn small" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
          <span role="status">{page * PAGE + 1} to {Math.min(rows.length, (page + 1) * PAGE)} of {rows.length}</span>
          <button className="btn small" disabled={(page + 1) * PAGE >= rows.length} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </section>
    </>
  );
}

// ---------- compare settings ----------
export type { SavedBranch as Snapshot } from '../../lib/io/session';
type Recipe = Pick<Settings, 'rank' | 'minDepth' | 'minPrevalence' | 'minRelAbundance' | 'alpha'>;
const recipeOf = ({ rank, minDepth, minPrevalence, minRelAbundance, alpha }: Recipe): Recipe => ({ rank, minDepth, minPrevalence, minRelAbundance, alpha });
const percent = (share: number) => Number((share * 100).toFixed(6));
/** settings outside the five columns of the table, in words */
const WORDS: Record<Exclude<keyof Settings, keyof Recipe>, string> = {
  groupField: 'grouping field', groupA: 'reference group', groupB: 'compared group', normalisation: 'scale', topN: 'number of taxa shown', filters: 'sample filters',
  excluded: 'unticked samples', removedFeatures: 'removed taxa', design: 'design formula', marker: 'marker-gene options', absolute: 'microbial load',
  minBreadth: 'breadth filter', lengthNorm: 'length normalisation', minCount: 'low-count filter', minCountPrev: 'low-count filter', varFilter: 'low-variance filter', varDrop: 'low-variance filter',
  viralFilter: 'viral quality filter', magQuality: 'genome quality filter', distance: 'distance measure', permutations: 'number of permutations', tree: 'tree of the diversity measures',
};

export function Workflow({ ctx }: { ctx: Ctx }) {
  const [name, setName] = useState(''), [error, setError] = useState('');
  const s = ctx.st, recipe = recipeOf(s), depthless = ctx.proc.isRelative;
  const levelName = (rank: Settings['rank']) => ctx.ds.rankNames?.[RANKS.indexOf(rank)] ?? rank;
  const summary = ctx.proc.samples.length + ' retained samples, ' + ctx.proc.taxa.length + (ctx.proc.taxa.length === 1 ? ' feature (' : ' features (') + levelWord(ctx.ds, ctx.proc) + ' level). ' + (s.design?.enabled ? (ctx.design ? ctx.design.label + ' (model n = ' + ctx.design.d.samples.length + ')' : 'Design unavailable') : (s.groupField && s.groupA !== s.groupB ? ctx.contrast.title + ' (group sizes ' + ctx.idxB.length + ' and ' + ctx.idxA.length + ')' : 'No group contrast')) + '.';
  const draft = manuscript(ctx).markdown + '\n## Analysis scope\n\n' + summary;
  // without the key of the analysis, which is another one each time these data are opened
  const setup = JSON.stringify([s, ctx.dsAll.name, ctx.proc.samples.length, ctx.proc.taxa.length, ctx.dsAll.edits?.length ?? 0]), version = setup + !!ctx.da;
  const kept = ctx.draft; // the draft with the user's edits; App keeps it with the analysis
  const [source, stamp] = useState(kept?.source ?? version);
  const [saved, setText] = useState(kept?.text ?? draft);
  // without edits, the draft takes up test results as they arrive; other changes wait for Refresh
  const follows = !kept && source.startsWith(setup);
  // while the cursor is in the draft the text stands still; results that arrive meanwhile would move the cursor to its end
  const [held, hold] = useState<{ text: string; version: string } | null>(null);
  const text = follows ? held?.text ?? draft : saved, outdated = !follows && version !== source;
  const edit = (next: string) => { const from = follows ? held?.version ?? version : source; setText(next); stamp(from); ctx.setDraft({ text: next, source: from }); };
  const refresh = () => { ctx.setDraft(undefined); setText(draft); stamp(version); };
  const loadRecipe = async (f: File) => {
    try {
      const r = recipeOf(JSON.parse(await readFile(f, 'recipe')));
      if (!RANKS.includes(r.rank) || !Number.isInteger(r.minDepth) || r.minDepth < 0 || r.minDepth > 1e9 || ![r.alpha, r.minPrevalence, r.minRelAbundance].every((x) => Number.isFinite(x) && x >= 0 && x <= 1) || r.alpha < 0.000001 || r.alpha >= 1) throw Error();
      ctx.setSt(r);
      setError('');
    } catch (e) { setError(e instanceof FileError ? `${f.name}: ${e.message} Nothing was changed.` : 'This file is not a valid recipe. Nothing was changed.'); }
  };
  // the button is off again after saving, so the focus goes to the emptied name
  const nameField = useRef<HTMLInputElement>(null);
  const save = () => { ctx.saveSnapshot({ name: name.trim(), settings: s, summary }); setName(''); nameField.current?.focus(); };
  const used = ctx.snapshots.some((x) => x.name === name.trim());
  const history = ctx.history().slice().reverse();
  // one row per set of settings; what differs from the current ones is bold
  const row = (x: Settings, key: string | number, first: string, result: string, restore?: string) => {
    const differs = (k: keyof Settings) => JSON.stringify(s[k]) !== JSON.stringify(x[k]);
    const cell = (k: keyof Settings, value: string) => <td>{differs(k) ? <b>{value}</b> : value}</td>;
    const others = [...new Set((Object.keys({ ...s, ...x }) as (keyof Settings)[]).filter((k) => !(k in recipe) && differs(k)).map((k) => WORDS[k as keyof typeof WORDS]))];
    return <tr key={key}>
      <td><b>{first}</b></td>
      {cell('rank', levelName(x.rank))}{cell('minDepth', depthless ? 'not used' : x.minDepth.toLocaleString('en-US'))}{cell('minPrevalence', percent(x.minPrevalence) + '%')}{cell('minRelAbundance', percent(x.minRelAbundance) + '%')}{cell('alpha', String(x.alpha))}
      <td>{result}{others.length > 0 && <> Also differs in: <b>{others.join(', ')}</b>.</>}</td>
      <td>{restore && <button className="btn small" aria-label={'Restore ' + restore} onClick={() => ctx.restore(x)}>Restore</button>}</td>
    </tr>;
  };
  const table = (rows: ReactNode, last: string) => (
    <div className="scroll"><table className="data storms" data-nosort>
      <thead><tr><th>Settings</th><th>Level</th><th>Min. reads</th><th>Present in</th><th>Detection</th><th>FDR</th><th style={{ minWidth: 240 }}>{last}</th><th><span className="sr-only">Restore</span></th></tr></thead>
      <tbody>{rows}</tbody>
    </table></div>
  );
  return (
    <>
      <section className="card">
        <h2>Current and saved settings</h2>
        <p className="lede">Save the current settings under a name, change them, and compare. {ctx.snapshots.length > 0 && 'Bold values differ from the current settings.'}</p>
        <div className="fields">
          <Field label="Name for these settings"><input ref={nameField} type="text" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim() && !used) save(); }} /></Field>
          <button className="btn primary" disabled={!name.trim() || used} onClick={save}>Save settings</button>
          <button className="btn" onClick={() => ctx.goto('robustness')}>Check robustness</button>
        </div>
        {used && <p className="small">This name is already used. Choose another one.</p>}
        {table(<>{row(s, 'now', 'Current', summary)}{ctx.snapshots.map((x) => row(x.settings, 'saved ' + x.name, x.name, x.summary, x.name))}</>, 'Result')}
        <p className="small muted">Restoring settings runs the analysis again. The latest 20 saved settings of this dataset are part of a saved session.</p>
        {history.length > 0 && <details><summary>Settings history</summary>
          {table(history.map(({ at, settings }, i) => { const when = new Date(at).toLocaleString('en-GB'); return row(settings, i, when, '', when); }), 'Other settings')}
        </details>}
      </section>
      <section className="card">
        <h2>Change the main settings</h2>
        <p className="lede">A recipe file holds these five settings, so that you can use them for another dataset.</p>
        <div className="fields">
          <Field label={ctx.ds.rankNames ? 'Level' : 'Taxonomic level'}><select value={s.rank} onChange={(e) => { ctx.setSt({ rank: e.target.value as Settings['rank'] }); ctx.setSelected(new Set()); }}>{levelChoices(ctx.ds, s.rank).map((c) => <option key={c.rank} value={c.rank}>{c.name}</option>)}</select></Field>
          <Field label="Minimum reads per sample"><NumberField label="Minimum reads per sample" disabled={depthless} step={1} min={0} max={1e9} value={s.minDepth} onCommit={(v) => { if (Number.isInteger(v)) ctx.setSt({ minDepth: v }); }} /></Field>
          <Field label="Present in (% of samples)"><NumberField label="Present in (% of samples)" step={1} min={0} max={100} value={percent(s.minPrevalence)} onCommit={(v) => ctx.setSt({ minPrevalence: v / 100 })} /></Field>
          <Field label="Detected above (% of a sample)"><NumberField label="Detected above (% of a sample)" step={0.01} min={0} max={100} value={percent(s.minRelAbundance)} onCommit={(v) => ctx.setSt({ minRelAbundance: v / 100 })} /></Field>
          <Field label="FDR below"><NumberField label="FDR below" step={0.01} min={0.000001} max={0.999999} value={s.alpha} onCommit={(v) => ctx.setSt({ alpha: v })} /></Field>
        </div>
        {depthless && <p className="small muted">These data hold proportions, so the minimum number of reads is not used.</p>}
        <div className="row">
          <button className="btn" onClick={() => download('recipe.json', JSON.stringify(recipe))}>Save recipe</button>
          <FileButton kind="recipe" hint={<FormatPreview place="recipe" />} onFiles={([f]) => loadRecipe(f)}>Load recipe</FileButton>
          <button className="link-btn" onClick={() => ctx.openSettings('features')}>Change other filters</button>
        </div>
        {error && <p className="note" role="alert">{error}</p>}
      </section>
      <section className="card">
        <h2>Manuscript draft</h2>
        <p className="lede">Written from the current settings and results. Check the methods, covariates and citations before you publish it.</p>
        {outdated && <p className="note" role="alert">This draft belongs to earlier analysis settings. Copy any edits you want to keep, then refresh before exporting.</p>}
        <textarea className="input" aria-label="Manuscript draft" rows={14} value={text} onFocus={() => { if (follows) hold({ text, version }); }} onBlur={() => hold(null)} onChange={(e) => edit(e.target.value)} />
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn" disabled={outdated} onClick={() => download('draft.md', text)}>Download Markdown</button>
          <button className="btn" onClick={refresh}>Refresh from results</button>
        </div>
        <p className="small muted">Refreshing replaces your edits. They belong to this analysis, and go into its session file.</p>
      </section>
    </>
  );
}
