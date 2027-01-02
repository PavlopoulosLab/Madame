// What is in a dataset, row by row: the abundance table, the metadata and the taxonomy, before any filter. The same for own files,
// featured studies, guided examples and studies from a repository. Every cell can be changed; changes wait until they are applied.
import { useMemo, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { describeEdits, EDIT_HEAD, editRows, fieldError, readText, readValue, undoEdits, withEdit, type CellEdit, type Edit } from '../../lib/core/edits';
import { MEASURES, measureOf, RANKS, type Dataset } from '../../lib/core/types';
import { announce } from '../../lib/announce';
import { abundanceGrid, lineage, metadataGrid } from '../../lib/io/dataFiles';
import { download, toTsv } from '../../lib/io/export';
import { Field, Hint, Seg, useNarrow, useRowCap } from '../../ui';
import './datafiles.css';

type Part = 'table' | 'metadata' | 'taxonomy';
const KIND: Record<Part, CellEdit['kind']> = { table: 'value', metadata: 'metadata', taxonomy: 'taxonomy' };
/** short on screen, whole in the title and in the file */
const short = (v: number) => (Number.isInteger(v) ? v.toLocaleString('en') : String(Number(v.toPrecision(3))));
const keyOf = (kind: string, row: string, column: string) => JSON.stringify([kind, row, column]);

interface Props {
  ds: Dataset;
  /** changes that are not applied yet; they belong to the parent, so that they survive closing this view */ edits: Edit[]; setEdits: (e: Edit[]) => void;
  /** missing in a preview: there the changes are used when the data are loaded */ onApply?: (edits: Edit[]) => void;
  /** the parent is a window with buttons of its own */ children?: ReactNode;
}

export default function DataFiles({ ds, edits, setEdits, onApply: apply, children }: Props) {
  const narrow = useNarrow();
  const [part, setPart] = useState<Part>('table'), [find, setFind] = useState(''), [editing, setEditing] = useState(edits.length > 0), [problem, setProblem] = useState(''), [outside, setOutside] = useState(''), [name, setName] = useState('');
  const onApply = apply && ((e: Edit[]) => { setEditing(false); setProblem(''); setOutside(''); apply(e); });
  const named = useMemo(() => ds.features.some((f) => lineage(ds, f)), [ds]);
  const now: Part = part === 'taxonomy' && !named && !editing ? 'table' : part, word = find.trim().toLowerCase();
  const metaFields = [...ds.metaFields, ...edits.flatMap((e) => (e.kind === 'field' ? [e.column] : []))];
  const changed = useMemo(() => new Map(edits.flatMap((e) => (e.kind === 'field' ? [] : [[keyOf(e.kind, e.row, e.column), e.to] as const]))), [edits]);

  const places = useMemo(() => {
    const has = (...texts: string[]) => !word || texts.some((t) => t.toLowerCase().includes(word));
    return now === 'metadata' ? [...ds.samples.keys()].filter((j) => has(ds.samples[j], ...ds.metaFields.map((f) => ds.metadata[ds.samples[j]]?.[f] ?? '')))
      : [...ds.features.keys()].filter((i) => has(ds.features[i], lineage(ds, ds.features[i])));
  }, [ds, now, word]);
  const { shown, note, nosort } = useRowCap(places, { first: 50, rest: 'The file has all of them.' });

  // a window of samples, because a browser cannot draw hundreds of columns quickly
  const step = narrow ? 3 : 10, n = ds.samples.length, [at, setAt] = useState(0), from = Math.min(at, Math.max(0, n - 1)), to = Math.min(n, from + step);
  const columns: string[] = now === 'table' ? ds.samples.slice(from, to) : now === 'metadata' ? metaFields : [...RANKS];
  const rowName = (i: number) => (now === 'metadata' ? ds.samples[i] : ds.features[i]);
  const loaded = (i: number, k: number): string | number => now === 'table' ? ds.counts[i][from + k] : now === 'metadata' ? ds.metadata[ds.samples[i]]?.[columns[k]] ?? '' : ds.taxonomy[ds.features[i]]?.[k] ?? '';
  const heading = (c: string, k: number) => (now === 'taxonomy' ? ds.rankNames?.[k] ?? c : c);

  /** Writes a block of typed or pasted cells, first cell at row `r` and column `k` of what is shown; it may go on in rows and samples
   *  that are not on screen. Nothing is written if one is wrong. */
  const write = (r: number, k: number, block: string[][]) => {
    let next = edits, done = 0, lost = 0;
    for (const [dr, line] of block.entries()) for (const [dk, text] of line.entries()) {
      const i = places[r + dr], column = now === 'table' ? ds.samples[from + k + dk] : columns[k + dk];
      if (i === undefined || column === undefined) { lost++; continue; }
      const old = loaded(i, k + dk), v = now === 'table' ? readValue(ds, text) : { value: readText(text) };
      if ('error' in v) { setProblem(`${rowName(i)}, ${heading(column, k + dk)}: ${v.error}`); return false; }
      next = withEdit(next, { kind: KIND[now], row: rowName(i), column, from: old, to: v.value } as CellEdit); done++;
    }
    setProblem(''); setEdits(next);
    setOutside(lost ? `${lost} of the ${lost + done} pasted cells ${lost === 1 ? 'lies' : 'lie'} outside the table and ${lost === 1 ? 'was' : 'were'} left out.` : '');
    if (done > 1) announce(`${done} cells were filled.`);
    return true;
  };
  const paste = (e: ClipboardEvent<HTMLInputElement>, r: number, k: number) => {
    const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    if (!/[\t\n]/.test(text)) return;
    e.preventDefault(); write(r, k, text.split('\n').map((l) => l.split('\t')));
  };
  const move = (e: KeyboardEvent<HTMLInputElement>, r: number, k: number) => {
    // the first Escape gives up what was typed into the cell; the next one is for the window around it
    if (e.key === 'Escape' && e.currentTarget.value !== e.currentTarget.defaultValue) { e.preventDefault(); e.stopPropagation(); e.currentTarget.value = e.currentTarget.defaultValue; return; }
    const down = e.key === 'Enter' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!down) return;
    e.preventDefault();
    const input = e.currentTarget.closest('table')?.querySelector<HTMLInputElement>(`[data-cell="${r + down} ${k}"]`);
    if (input) { input.focus(); input.select(); } else e.currentTarget.blur();
  };
  const addField = () => {
    const wrong = fieldError(ds, edits, name);
    setProblem(wrong);
    if (!wrong) { setEdits([...edits, { kind: 'field', column: readText(name) }]); setName(''); announce(`The field ${readText(name)} was added. Fill it in the table.`); }
  };
  const base = ds.name.replace(/[^\w-]+/g, '_').slice(0, 60);
  const save = () => { const g = now === 'metadata' ? metadataGrid(ds) : abundanceGrid(ds); download(`${base}_${now === 'metadata' ? 'metadata' : 'table'}.tsv`, toTsv(g.head, g.rows)); };
  const applied = ds.edits?.length ?? 0;

  return (
    <div className="data-files">
      <div className="row"><Seg value={now} onChange={(v) => { setPart(v); setFind(''); setProblem(''); setOutside(''); }} options={[{ value: 'table', label: 'Abundance table' }, { value: 'metadata', label: 'Sample metadata' }, ...(named || editing ? [{ value: 'taxonomy' as const, label: 'Taxonomy' }] : [])]} /></div>
      <div className="fields snug">
        <Field label={now === 'metadata' ? 'Find a sample or value' : 'Find a feature or taxon'}><input type="search" value={find} onChange={(e) => setFind(e.target.value)} /></Field>
        <button type="button" className={'btn' + (editing ? ' on' : '')} aria-pressed={editing} onClick={() => { setEditing(!editing); setProblem(''); setOutside(''); }}>{editing ? 'Stop editing' : 'Edit the values'}</button>
        <button type="button" className="btn" onClick={save}>{now === 'metadata' ? 'Download the metadata (TSV)' : 'Download the table (TSV)'}</button>
      </div>
      {editing && <p className="small">Click a cell and type. {onApply ? 'The analyses change when you apply the changes.' : 'Your changes are used when you load the data.'} <Hint label="How to edit the cells">Enter goes to the next row. You can paste a block of cells from a spreadsheet. To leave a whole sample out, untick it under Samples and metadata.</Hint></p>}
      {editing && now === 'metadata' && <div className="fields snug"><Field label="Name of a new field"><input type="text" value={name} placeholder="for example: group" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addField(); }} /></Field><button type="button" className="btn" onClick={addField}>Add field</button></div>}
      {problem && <p className="note" role="alert">{problem} The cell keeps its old value.</p>}
      {outside && <p className="note" role="status">{outside}</p>}
      {now === 'table' && <div className="row small">
        <span>Samples {from + 1} to {to} of {n}. Values are {MEASURES[measureOf(ds)].plural}.</span>
        {n > step && <><button type="button" className="btn small" disabled={!from} onClick={() => setAt(Math.max(0, from - step))}>Previous samples</button>
          <button type="button" className="btn small" disabled={to === n} onClick={() => setAt(from + step)}>Next samples</button></>}
      </div>}
      {!places.length ? <p className="muted" role="status">Nothing matches “{find.trim()}”.</p>
        : !columns.length ? <p className="muted">These data have no sample metadata. {editing ? 'Add a field above and fill it in.' : 'Choose “Edit the values” to type them in.'}</p>
          : <div className="scroll"><table className="data" {...(editing ? { 'data-nosort': true } : nosort)}>
            <thead><tr><th>{now === 'metadata' ? 'Sample' : 'Feature'}</th>{columns.map((c, k) => <th key={c}>{heading(c, k)}</th>)}</tr></thead>
            <tbody>{shown.map((i, r) => <tr key={i}><td title={now === 'table' ? lineage(ds, ds.features[i]) : undefined}><b>{rowName(i)}</b></td>{columns.map((c, k) => {
              const own = changed.get(keyOf(KIND[now], rowName(i), c)), v = own ?? loaded(i, k), mark = own === undefined ? undefined : 'edited';
              return <td key={c} className={mark ?? (v === 0 ? 'muted' : undefined)} title={own === undefined ? typeof v === 'number' ? String(v) : undefined : `Was ${loaded(i, k) === '' ? 'empty' : loaded(i, k)}`}>
                {editing ? <input key={String(v)} data-cell={`${r} ${k}`} defaultValue={String(v)} inputMode={now === 'table' ? 'decimal' : undefined} aria-label={`${heading(c, k)} of ${rowName(i)}`}
                  onPaste={(e) => paste(e, r, k)} onKeyDown={(e) => move(e, r, k)} onBlur={(e) => { if (e.target.value !== String(v) && !write(r, k, [[e.target.value]])) e.target.value = String(v); }} /> : typeof v === 'number' ? short(v) : v}
              </td>;
            })}</tr>)}</tbody>
          </table></div>}
      {places.length > 0 && note}
      {edits.length > 0 && <div className="edit-bar" role="status">
        <p><b>{onApply ? 'Not applied yet: ' : 'Changed: '}{describeEdits(edits)}.</b></p>
        <div className="row">
          {onApply && <button type="button" className="btn primary" onClick={() => onApply(edits)}>Apply the changes</button>}
          <button type="button" className="btn" onClick={() => setEdits(edits.slice(0, -1).filter((e, _, all) => e.kind !== 'metadata' || ds.metaFields.includes(e.column) || all.some((x) => x.kind === 'field' && x.column === e.column)))}>Undo the last one</button>
          <button type="button" className="btn" onClick={() => { setEdits([]); setProblem(''); setOutside(''); }}>Discard all</button>
        </div>
      </div>}
      {!edits.length && applied > 0 && <div className="edit-bar">
        <p>These data were changed by hand: {describeEdits(ds.edits!)}. The methods text says so.</p>
        <div className="row"><button type="button" className="btn small" onClick={() => download(`${base}_changes.tsv`, toTsv(EDIT_HEAD, editRows(ds.edits!)))}>Download the list of changes</button>
          {onApply && undoEdits(ds).length > 0 && <button type="button" className="btn small" onClick={() => onApply(undoEdits(ds))}>Put the original values back</button>}</div>
      </div>}
      {children}
    </div>
  );
}
