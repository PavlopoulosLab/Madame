// "Your files": the abundance table, the metadata, optional extra files, and one button that loads them. Each file card
// says what was read from its file or what is wrong with it.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { makeExample } from '../../data/example';
import { defaultSettings } from '../../lib/core/defaults';
import { LARGE_CELLS, MAX_FEATURES, cellsOf, reduceLarge } from '../../lib/core/large';
import { MEASURES, measured, measureOf, type Dataset, type Measure } from '../../lib/core/types';
import type { Issue } from '../../lib/core/validate';
import { announce } from '../../lib/announce';
import { download } from '../../lib/io/export';
import { Explain, FileInput, Hint, onlyFirst, ToolMarks, whileLoading } from '../../ui';
import { SLOTS, chosenTable, combineFiles, planUploads } from './combineFiles';
import { FormatPreview, type Slot } from './FormatPreview';
import { MAX_MB, unzipFor } from '../../lib/core/files';
import { PreviewWindow } from './OpenData';
import { KIND } from './readUpload';
import './qiita.css';
import { chooseFile, clearUploads, removeFile, useUploads, type ChosenFile } from './uploads';

const SLOT: Record<Slot, { title: string; need: string; what: string; hint: string; tools?: string[] }> = {
  table: { title: '1. Abundance table', need: 'Required', what: 'table', hint: 'TSV, CSV or BIOM', tools: ['qiime2', 'dada2', 'biobakery', 'kraken2', 'mgnify'] },
  meta: { title: '2. Sample metadata', need: 'Needed to compare groups', what: 'metadata', hint: 'TSV or CSV, one row per sample' },
  taxonomy: { title: 'Taxonomy', need: 'When the table has none', what: 'taxonomy', hint: 'QIIME 2 taxonomy.tsv, DADA2, SILVA, GTDB, UNITE (ITS) or PR2 (18S)', tools: ['silva', 'gtdb', 'unite', 'pr2'] },
  tree: { title: 'Phylogenetic tree', need: 'For UniFrac and Faith\'s PD', what: 'tree', hint: 'Newick, with feature names as tips', tools: ['qiime2'] },
  viral: { title: 'Viral annotation', need: 'For vOTU tables', what: 'viral annotation', hint: 'geNomad, CheckV, iPHoP, BACPHLIP / PhaTYP or vConTACT2. You can add several', tools: ['genomad', 'checkv', 'iphop'] },
};
const EXTRA: Slot[] = ['taxonomy', 'tree', 'viral'];
const TAG = { error: 'Problem', warning: 'Check', info: '' } as const;

/** The place of one file. `words`: another name and hint for it; `several`: files for other places may be dropped here, too. */
export function FileSlot({ slot, words, several, chosen, reading, issues, onFiles, onRemove, children }: {
  slot: Slot; words?: { title: string; hint: string }; several?: boolean; chosen?: ChosenFile; reading?: string; issues: Issue[]; onFiles: (files: File[]) => void; onRemove: () => void; children?: ReactNode;
}) {
  const [over, setOver] = useState(false);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const { title, need, hint, tools } = { ...SLOT[slot], ...(words && { ...words, tools: undefined }) };
  const many = several || slot === 'viral';
  const [unpacked, setUnpacked] = useState(''); // why the file chosen inside an archive could not be taken out
  useEffect(() => setUnpacked(''), [chosen]);
  const [left, setLeft] = useState(''); // one file belongs here: what became of the others that were dropped
  const takeOut = (path: string) => unzipFor(chosen!.file, KIND[slot], path).then((f) => onFiles([f]), (e: Error) => setUnpacked(e.message));
  const failed = issues.some((i) => i.severity === 'error');
  const take = (list: Iterable<File>) => { const files = [...list]; if (!files.length) return;
    setLeft(many || files.length < 2 ? '' : onlyFirst(files)); onFiles(files.slice(0, many ? undefined : 1)); };
  return (
    <div className={'file-slot' + (failed ? ' failed' : chosen ? ' filled' : '')}>
      <div className="drop-wrap">
        <label className={'drop' + (over ? ' over' : '')}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}>
          <FileInput inputRef={input} kind={KIND[slot]} className="sr-only" multiple={many} aria-describedby={id} aria-invalid={failed || undefined} onFiles={take} />
          <b>{title}</b>
          {reading ? <span className="muted">Reading {reading}…</span>
            : chosen ? <><span className="file-name">{failed ? '✕' : '✓'} {chosen.label}</span><span className="small muted">{slot === 'viral' ? 'Add more files or drop them here' : 'Choose another file or drop it here'}</span></>
              : <>
                <span className="small muted">{need}</span>
                <span className="drop-act"><span className="btn small">Choose {slot === 'viral' ? 'files' : 'a file'}</span> or drop {slot === 'viral' ? 'them' : 'it'} here</span>
                <span className="small muted">{hint}</span>
                {tools && <ToolMarks ids={tools} h={15} />}
              </>}
        </label>
        <FormatPreview place={slot} />
      </div>
      <div>
        <div id={id} className="file-report">
          {issues.map((i, k) => (
            <p key={k} className={i.severity}>{TAG[i.severity] && <b>{TAG[i.severity]}: </b>}{i.text}{i.help && i.severity !== 'info' && <> <a href={`#help/${i.help}`}>Format help</a></>}</p>
          ))}
          {chosen?.inside && <ul className="inside-list">{chosen.inside.map((path) => <li key={path}><button type="button" className="link-btn" onClick={() => takeOut(path)}>Use {path}</button></li>)}</ul>}
          {left && <p className="warning" role="status"><b>{TAG.warning}: </b>{left}</p>}
          {unpacked && <p className="error"><b>{TAG.error}: </b>{unpacked}</p>}
          {children}
        </div>
        {/* the button goes away with the file, so the focus moves to where the next file is chosen */}
        {(chosen || reading) && <button type="button" className="link-btn" onClick={() => { setLeft(''); onRemove(); input.current?.focus(); }}>Remove {chosen?.file.name ?? reading}</button>}
      </div>
    </div>
  );
}

export default function UploadCard({ ctx, onLoaded }: { ctx: Ctx; onLoaded: () => void }) {
  const { dsAll } = ctx;
  const uploads = useUploads(dsAll);
  const plan = useMemo(() => planUploads(uploads, dsAll), [uploads, dsAll]);
  const table = chosenTable(uploads);
  const tableFile = uploads.files.table;
  // also when the table cannot be read the chosen way round, so that a wrong tick can be undone
  const canTurn = table ? table.source === 'table' || table.samplesInRows : tableFile?.mayTurn;
  const large = !!table && (cellsOf(table) > LARGE_CELLS || table.features.length > MAX_FEATURES * 2);
  const [reduce, setReduce] = useState(true);
  const [stated, setStated] = useState<Measure | null>(null);
  useEffect(() => { setStated(null); }, [table]);
  const [loading, setLoading] = useState(false);
  const extras = EXTRA.filter((s) => uploads.files[s] || uploads.reading[s]).length;
  const [more, setMore] = useState(false);
  useEffect(() => { if (extras) setMore(true); }, [extras]);
  const why = useId();

  const [preview, setPreview] = useState<Dataset | null>(null);
  /** the data that the chosen files give */
  const made = (): Dataset => {
    if (plan.action === 'add' || !table) return combineFiles(dsAll, uploads);
    const d: Dataset = large && reduce ? reduceLarge(table).ds : table;
    return combineFiles(stated ? measured(d, stated) : d, uploads);
  };
  const done = () => { clearUploads(); announce('Data loaded'); onLoaded(); };
  const add = (d: Dataset) => {
    ctx.patchDataset(d); // keeps the settings, unlike loading a new table
    if (uploads.files.tree) ctx.setSt({ tree: 'phylogeny' });
    if (uploads.files.meta && !ctx.st.groupField) {
      const { groupField, groupA, groupB } = defaultSettings(d);
      ctx.setSt({ groupField, groupA, groupB });
    }
    done();
  };
  const work = (text: string, run: () => void) => { setLoading(true); whileLoading(text, run).finally(() => setLoading(false)); };
  const start = async (d?: Dataset) => {
    if (plan.action === 'add') { setPreview(null); return work('Loading your data…', () => add(d ?? made())); }
    setLoading(true);
    const end = await ctx.requestWorkspace({ name: uploads.files.table?.file.name ?? 'Your files', tab: 'data', loading: 'Loading your data…', get: () => ({ dataset: d ?? made() }) });
    setLoading(false);
    if (end !== 'cancelled') setPreview(null); // after a cancel the changes made in the preview are still there
    if (end === 'opened') done();
  };
  const action = plan.action === 'add' ? 'Add to the current data' : 'Load data';

  const adding = SLOTS.filter((s) => uploads.files[s]).map((s) => SLOT[s].what);
  const failed = SLOTS.filter((s) => plan.issues[s].some((i) => i.severity === 'error'));
  const reason = Object.keys(uploads.reading).length ? 'Reading the file…'
    : failed.length ? `First solve the problem marked in red (${failed.map((s) => SLOT[s].what).join(', ')}).`
      : plan.action === 'wait' ? (adding.length ? 'Now choose the abundance table these files belong to.' : 'Choose an abundance table to start.') : '';
  const slot = (s: Slot, children?: ReactNode) => (
    <FileSlot key={s} slot={s} chosen={uploads.files[s]} reading={uploads.reading[s]} issues={plan.issues[s]}
      onFiles={(files) => files.forEach((f) => chooseFile(s, f, dsAll))} onRemove={() => removeFile(s)}>{children}</FileSlot>
  );
  const example = (name: 'table' | 'metadata' | 'taxonomy', file: string) => <button type="button" className="link-btn" onClick={() => download(file, makeExample()[name])}>{name}</button>;

  return (
    <>
      <p className="lede">Processed tables, not raw reads, up to {MAX_MB} MB per file. They stay in this browser. <Explain title="File formats and examples">
        <p><b>Abundance table:</b> TSV, CSV or BIOM from QIIME 2, Qiita, DADA2, MetaPhlAn, Kraken/Bracken, MGnify, HUMAnN or PICRUSt2.</p>
        <p><b>Sample metadata:</b> TSV or CSV with one row per sample and the sample names in the first column. The .zip file of Qiita is read as well.</p>
        <p>Genome, coverage and multi-omics files are added on their own pages: <a href="#mags">MAGs</a>, <a href="#mapping">Read mapping</a> and <a href="#integration">Multi-omics</a>.</p>
        <p>Download an example {example('table', 'example_feature-table.tsv')}, {example('metadata', 'example_metadata.tsv')} or {example('taxonomy', 'example_taxonomy.tsv')}, or see all <a href="#help/format-table">accepted formats</a>.</p>
      </Explain></p>
      <div className="file-slots main-files">
        {slot('table', canTurn && <label className="check-row"><input type="checkbox" checked={table ? !!table.samplesInRows : tableFile!.orientation === 'rows'}
          onChange={(e) => chooseFile('table', tableFile!.file, dsAll, e.target.checked ? 'rows' : 'columns')} /><span><b>Samples are in rows</b>{table && <span className="small muted"> (read as samples: {table.samples.slice(0, 3).join(', ')}{table.samples.length > 3 && '…'})</span>}</span></label>)}
        {slot('meta')}
      </div>
      <details className="more-files" open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
        <summary>More files (optional) <span className="small muted">taxonomy, phylogenetic tree, viral annotation</span></summary>
        <div className="file-slots">{EXTRA.map((s) => slot(s))}</div>
      </details>
      {table && <label className="measure-row"><b>The values are</b>
        <select className="input" aria-label="What the values are" value={stated ?? measureOf(table)} onChange={(e) => setStated(e.target.value as Measure)}>
          {(Object.keys(MEASURES) as Measure[]).map((m) => <option key={m} value={m} disabled={m === 'counts' && table.isRelative}>{MEASURES[m].label}</option>)}
        </select>
        <span className="small muted">{MEASURES[stated ?? measureOf(table)].what}. {(stated ?? measureOf(table)) === 'counts' ? 'Change this if the whole numbers are not reads.' : 'Tests that need read counts are switched off.'}</span></label>}
      {large && <label className="check-row"><input type="checkbox" checked={reduce} onChange={(e) => setReduce(e.target.checked)} /><span><b>Reduce</b> this large table <span className="small muted">(recommended)</span> <Hint>Leaves out features seen in one sample, and those beyond the {MAX_FEATURES.toLocaleString('en')} most abundant. Their reads are left out too.</Hint></span></label>}
      <div className="load-row">
        <button className="btn big primary" disabled={plan.action === 'wait' || loading} aria-describedby={why} onClick={() => start()}>
          {loading ? 'Loading…' : plan.action === 'add' ? `Add the ${adding.join(' and ')} to the current data` : 'Load data'}</button>
        {plan.action !== 'wait' && <button type="button" className="btn big" disabled={loading} onClick={() => work('Reading your data…', () => setPreview(made()))}>Preview</button>}
        <span id={why} className="small muted">{plan.action === 'add' ? `They will be added to ${dsAll.name}; your settings stay as they are.` : reason}</span>
      </div>
      {preview && <PreviewWindow ds={preview} action={action} onLoad={start} onClose={() => setPreview(null)} />}
    </>
  );
}
