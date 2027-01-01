// Step 2, "Are my data fine?": a verdict on the input files, one on the study design (what the chosen comparison can
// show), each with what was found and what to do about it, the samples that were left out and
// why, and the read depth and group sizes behind it.
import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { viewOf, type TabId } from '../../app/navigation';
import { moduleHasData } from '../../app/needs';
import { leftOut, readTotals, openPoints, worst, type DataCheck } from '../../lib/core/checks';
import { levelChoices, levelWord } from '../../lib/core/process';
import { RANKS } from '../../lib/core/types';
import { download, toTsv } from '../../lib/io/export';
import { datasetRef } from '../../lib/io/share';
import { Figure, fmtPct, lin, niceTicks, trunc, PHONE_W, samplesOf, useNarrow } from '../../ui';
import { levelName } from '../explore/names';
import DepthTable from '../compare/DepthByGroup';
import Completeness from './Completeness';
import { OpenData } from './OpenData';
import SampleTable from './SampleTable';
import { useWaitingFiles } from './uploads';
import './data.css';

const Rarefaction = lazy(() => import('./Rarefaction'));
const TaxonomyBrowser = lazy(() => import('./TaxonomyBrowser'));

const ICON = { ok: '✓', info: 'i', warn: '!', stop: '✕' } as const;
const WORD = { ok: 'Fine', info: 'Note', warn: 'Look at this', stop: 'Problem' } as const;
/** checks that depend on how the samples were made */
const OTHER: [TabId, string][] = [
  ['marker', 'You sequenced 16S, 18S or ITS: remove chloroplasts and mitochondria, correct copy numbers'],
  ['qc', 'You have blanks or a mock community: find contaminants'],
  ['batch', 'Samples were processed in several batches, or come from several studies'],
  ['mapping', 'Reads were mapped to genomes or contigs: check coverage'],
  ['absolute', 'You measured the microbial load, or added a spike-in'],
];

export default function CheckData({ ctx }: { ctx: Ctx }) {
  const { dsAll, ds, proc, st } = ctx;
  const { input: checks, design } = ctx.review, level = worst(checks), open = openPoints(ctx.review).filter((p) => p.from === 'input').length;
  const impossible = design.level === 'none' && design.points > 0; // groups or a formula were chosen, but cannot be used
  const out = leftOut(ds, proc, st);
  const waiting = useWaitingFiles(dsAll);
  const example = datasetRef(dsAll).kind === 'example';
  const reads = !ds.isRelative && ds.samples.length > 0;
  return (
    <>
      {waiting.length > 0 && <div className="note" role="status"><b>{waiting.join(', ')}</b> {waiting.length === 1 ? 'is' : 'are'} chosen but not loaded yet. This page still shows {dsAll.name}. <button className="btn small" onClick={() => ctx.goto('data')}>Back to Load data</button></div>}
      <section className={`card verdict ${level}`}>
        <h2>{level === 'ok' ? 'Input quality: no problems found' : level === 'stop' ? 'Input quality: the data cannot be analysed yet' : `Input quality: ${open} ${open === 1 ? 'point' : 'points'} worth a look`}</h2>
        <p className="lede"><b>{ds.name}</b>{example && ' (not your data)'}: {dsAll.samples.length === 1 ? samplesOf(proc.samples.length) : `${proc.samples.length} of ${dsAll.samples.length} samples`} and {proc.taxa.length.toLocaleString('en')} {proc.unranked ? 'features' : `${ds.rankNames ? 'features' : proc.taxa.length === 1 ? 'taxon' : 'taxa'} (${levelWord(ds, proc)} level)`} are analysed. {level === 'warn' && 'You can go on. '}These checks look at the files, not at the study design.</p>
        <Checks ctx={ctx} checks={checks} />
      </section>
      <section className={`card verdict ${impossible ? 'warn' : design.level === 'none' ? 'unassessed' : design.level}`}>
        <h2>{design.level === 'none' && !impossible ? 'Study design: not assessed' : design.level === 'ok' ? 'Study design: no problems found' : `Study design: ${design.points} ${design.points === 1 ? 'point' : 'points'} to read`}</h2>
        <p className="lede">{impossible ? 'The comparison you chose cannot be made, so the rest of the design was not assessed. You can still explore the samples.' : design.level === 'none' ? 'There is no comparison between groups yet, so nothing was checked. You can still explore the samples.' : <>For the comparison {ctx.contrast.title}. The list is made again when you change the groups or the filters. These checks cannot show that there were enough samples, or rule out confounding.</>}</p>
        {design.checks.length > 0 && <Checks ctx={ctx} checks={design.checks} />}
        {design.depth && <DepthTable depth={design.depth} />}
      </section>
      {proc.samples.length > 0 && <Completeness ctx={ctx} />}
      {out.length > 0 && (
        <section className="card">
          <h2>Samples left out</h2>
          <div className="scroll"><table className="data left-out-list">
            <thead><tr><th>Sample</th><th>Reads</th><th>Reason</th></tr></thead>
            <tbody>{out.map((o) => <tr key={o.sample}><td>{o.sample}</td><td>{Math.round(o.reads).toLocaleString('en')}</td><td>{o.reason}</td></tr>)}</tbody>
          </table></div>
        </section>
      )}
      {(reads || st.groupField) && <section className={'card' + (reads && st.groupField ? ' split' : '')}>
        {reads && <Reads ctx={ctx} />}
        {st.groupField && <Sizes ctx={ctx} />}
      </section>}
      {dsAll.samples.length > 0 && <Fold title="What is in the files" what="See, edit and download the abundance table, the metadata and the taxonomy, before any filter."><OpenData ctx={ctx} /></Fold>}
      {dsAll.samples.length > 0 && <SampleTable ctx={ctx} />}
      {!ds.isRelative && proc.samples.length > 0 && <Fold title="Rarefaction curves" what="Was the sequencing deep enough to find most taxa?"><Rarefaction ctx={ctx} /></Fold>}
      {proc.taxa.length > 0 && !proc.unranked && <Fold title="Taxonomy browser" what="Which taxa were found, and how abundant they are in each group."><TaxonomyBrowser ctx={ctx} /><Resolved ctx={ctx} /></Fold>}
      <section className="card">
        <h2>Checks that depend on your experiment</h2>
        <p className="lede">Skip the ones that do not apply.</p>
        <div className="link-rows">{OTHER.filter(([t]) => moduleHasData(t, dsAll)).map(([t, when]) => (
          <button key={t} onClick={() => ctx.goto(t)}><b>{viewOf(t).label}</b><span>{when}</span></button>))}</div>
      </section>
    </>
  );
}

function Checks({ ctx, checks }: { ctx: Ctx; checks: DataCheck[] }) {
  return (
    <ul className="check-list">
      {[...checks].sort((a, b) => Number(a.level === 'ok') - Number(b.level === 'ok')).map((c) => (
        <li key={`${c.id} ${c.kind ?? ''}`} className={c.level}>
          <span className="check-icon" aria-hidden>{ICON[c.level]}</span>
          <div><b><span className="sr-only">{WORD[c.level]}: </span>{c.title}</b><p>{c.detail}</p></div>
          {c.action && <button className="btn small" onClick={() => (c.settings ? ctx.openSettings(c.settings) : c.goto === 'differential' ? ctx.open({ tab: 'differential', section: 'Study design checks' }) : ctx.goto(c.goto!))}>{c.action}</button>}
        </li>
      ))}
    </ul>
  );
}

/** A section that is worked out only once it is opened, so ticking samples stays quick on large tables. */
function Fold({ title, what, children }: { title: string; what: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="card">
      <details className="fold" onToggle={(e) => { if (e.target === e.currentTarget) setOpen(e.currentTarget.open); }}>
        <summary><h2>{title}</h2><p className="lede">{what}</p></summary>
        {open && <Suspense fallback={<p className="muted">Working…</p>}>{children}</Suspense>}
      </details>
    </section>
  );
}

/** Share of features that have a name at each rank. */
function Resolved({ ctx: { ds } }: { ctx: Ctx }) {
  const share = useMemo(() => RANKS.map((_, i) => ds.features.filter((f) => ds.taxonomy[f]?.[i]).length / Math.max(1, ds.features.length)), [ds.features, ds.taxonomy]);
  return (
    <div className="resolved"><h3>Features with a name at each level</h3>
      <div className="taglist">{(ds.rankNames ? levelChoices(ds, 'Species').map((c) => c.rank) : RANKS).map((r) => <span key={r} className="pill">{ds.rankNames?.[RANKS.indexOf(r)] ?? r} <b>{fmtPct(share[RANKS.indexOf(r)])}</b></span>)}</div></div>
  );
}

/** Reads of every sample, lowest first, with the cut-off. One path per colour keeps large studies light. */
function Reads({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { ds, proc, st } = ctx;
  const kept = new Set(proc.samples), total = readTotals(ds);
  const rows = ds.samples.map((s, j) => ({ s, reads: total[j], kept: kept.has(s) })).sort((a, b) => a.reads - b.reads);
  const W = narrow ? PHONE_W : 660, H = 240, R = 8, T = 14, B = 28, max = rows[rows.length - 1].reads || 1;
  const ticks = niceTicks(0, max, 4), L = Math.max(56, 14 + 7 * Math.max(...ticks.map((t) => t.toLocaleString('en').length))); // room for the longest number
  const y = lin(0, max, H - B, T), bw = (W - L - R) / rows.length, w = Math.min(48, Math.max(0.4, bw * 0.86));
  const bars = (keep: boolean) => rows.map((r, i) => (r.kept === keep ? `M${(L + i * bw + (bw - w) / 2).toFixed(2)},${H - B}V${y(r.reads).toFixed(2)}h${w.toFixed(2)}V${H - B}Z` : '')).join('');
  const lost = rows.filter((r) => !r.kept).length;
  return (
    <div className="chart-660">
      <Figure title="Reads per sample" name="reads_per_sample" subtitle={`Each bar is a sample, lowest first.${lost ? ` ${lost} in amber ${lost === 1 ? 'was' : 'were'} left out.` : ''}${st.minDepth > 0 ? ` The dashed line is the minimum of ${st.minDepth.toLocaleString('en')} reads.` : ''}`}
        tools={<button className="link-btn" onClick={() => ctx.openSettings('features')}>Change the minimum number of reads</button>}
        onCsv={() => download('reads_per_sample.tsv', toTsv(['sample', 'reads', 'analysed'], rows.map((r) => [r.s, r.reads, r.kept ? 'yes' : 'no'])))}>
        <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} role="img" aria-label={`Reads per sample for ${samplesOf(rows.length)}, from ${Math.round(rows[0].reads).toLocaleString('en')} to ${Math.round(max).toLocaleString('en')}; ${lost} left out`}>
          {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--grid)" /><text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="12">{t.toLocaleString('en')}</text></g>)}
          <path d={bars(true)} fill="var(--teal)" /><path d={bars(false)} fill="var(--amber)" />
          {st.minDepth > 0 && <line x1={L} x2={W - R} y1={y(Math.min(max, st.minDepth))} y2={y(Math.min(max, st.minDepth))} stroke="var(--ink)" strokeDasharray="5 4" />}
          <line x1={L} x2={W - R} y1={H - B} y2={H - B} stroke="var(--line-strong)" />
          <text x={(L + W - R) / 2} y={H - 6} textAnchor="middle" fontSize="12">{samplesOf(rows.length)}</text>
        </svg>
      </Figure>
    </div>
  );
}

function Sizes({ ctx }: { ctx: Ctx }) {
  const { st, groups } = ctx;
  const rows = [...groups].map(([l, idx]) => ({ l: levelName(l), n: idx.length, used: l === st.groupA || l === st.groupB, key: l })).sort((a, b) => Number(b.used) - Number(a.used) || b.n - a.n);
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div data-section>
      <h2>Samples per group</h2>
      <p className="lede">By <b>{st.groupField}</b>. {st.groupA && st.groupB ? <>The comparison uses {st.groupB} and {st.groupA}.</> : 'No groups are chosen for the comparison.'} <button className="link-btn" onClick={() => ctx.openSettings('compare')}>Change the comparison</button></p>
      <table className="data sizes" data-nosort><thead className="sr-only"><tr><th>Group</th><th>Samples</th><th>Share</th></tr></thead>
        <tbody>{rows.slice(0, 20).map((r) => <tr key={r.key}><td title={r.l}>{trunc(r.l, 40)}{r.used && <> <span className="pill">compared</span></>}</td><td>{r.n}</td>
          <td><span className="size-bar" style={{ width: `${(100 * r.n) / max}%`, background: r.used ? ctx.groupColor(r.key) : 'var(--line-strong)' }} /></td></tr>)}</tbody></table>
    </div>
  );
}
