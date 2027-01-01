// Microbial activity: RNA/DNA ratios from a paired RNA table (metatranscriptome against metagenome, or rRNA against
// rDNA amplicons). Works on whatever table is loaded (functions or taxa); the RNA table must use the same feature and
// sample IDs.
import { useMemo, useRef, useState } from 'react';
import type { Ctx } from '../../app/context';
import { activityRatios, activityTest, matchActivity, type ActivityData } from '../../lib/core/activity';
import { parseAnyAbundance } from '../../lib/core/parseAny';
import { download, toTsv } from '../../lib/io/export';
import { mulberry32 } from '../../lib/stats/stats';
import { PAGE_W, widest } from './chart';
import { fileMessage, readFile } from '../../lib/core/files';
import { About, Figure, esc, fmtP, hideTip, lin, showTip, trunc, PHONE_W, phoneName, useNarrow, FileButton } from '../../ui';
import { FormatPreview } from '../data/FormatPreview';

/** A demonstration RNA table: DNA × log-normal activity, with a few features more active in group B. Labelled as simulated. */
function simulateRna(ctx: Ctx): ActivityData {
  const { dsAll } = ctx;
  const rng = mulberry32(11);
  const gauss = () => Math.sqrt(-2 * Math.log(rng() || 1e-9)) * Math.cos(2 * Math.PI * rng());
  const inB = new Set(ctx.st.groupField ? dsAll.samples.filter((s) => dsAll.metadata[s]?.[ctx.st.groupField!] === ctx.st.groupB) : []);
  const base = dsAll.features.map(() => gauss() * 1.2);
  const shifted = dsAll.features.map((_, i) => i % 9 === 3);
  return {
    source: 'Simulated RNA (demonstration only)', samples: dsAll.samples, features: dsAll.features,
    counts: dsAll.counts.map((r, i) => r.map((v, j) => Math.round(v * 2 ** (base[i] + 0.4 * gauss() + (shifted[i] && inB.has(dsAll.samples[j]) ? 2 : 0))))),
  };
}

export default function Activity({ ctx }: { ctx: Ctx }) {
  const { dsAll } = ctx;
  const [err, setErr] = useState('');
  const demo = useRef<HTMLButtonElement>(null); // takes the focus when Remove RNA disappears
  const upload = async (f: File) => {
    setErr('');
    try {
      const rna = parseAnyAbundance(await readFile(f, 'table'), f.name);
      const m = matchActivity(dsAll, rna);
      if (!m.nSamples) { setErr('No sample name of the RNA table matches the loaded (DNA) table.'); return; }
      if (!m.nFeatures) { setErr('No feature ID of the RNA table matches the loaded (DNA) table.'); return; }
      ctx.patchDataset({ ...dsAll, activity: { source: m.source, samples: m.samples, features: m.features, counts: m.counts, rnaTotals: m.rnaTotals } });
    } catch (e) { setErr(fileMessage(f, e)); }
  };
  return (
    <div className="card">
      <h2>Activity: RNA / DNA</h2>
      <p className="lede">DNA says who <i>could</i> do something; transcripts say who is doing it. Add an RNA table for the same samples to compare the two in {ctx.st.groupA || 'group A'} and {ctx.st.groupB || 'group B'}.</p>
      <div className="row">
        <FileButton kind="table" hint={<FormatPreview place="rna" />} onFiles={([f]) => upload(f)}>Add the RNA table</FileButton>
        <button ref={demo} className="btn" onClick={() => ctx.patchDataset({ ...dsAll, activity: simulateRna(ctx) })} title="Simulated RNA, to see what the view shows">Try with simulated RNA</button>
        {dsAll.activity && <button className="btn" onClick={() => { demo.current?.focus({ preventScroll: true }); ctx.patchDataset({ ...dsAll, activity: undefined }); }}>Remove RNA</button>}
      </div>
      {err && <div className="note" role="alert">{err}</div>}
      {dsAll.activity && <p className="small muted">RNA table: {dsAll.activity.source}, {dsAll.activity.samples.length} samples and {dsAll.activity.features.length.toLocaleString('en')} features matched.</p>}
      {dsAll.activity && <ActivityView ctx={ctx} act={dsAll.activity} />}
      <About>
        <p>The RNA table can be HUMAnN on the metatranscriptome, or an rRNA amplicon table next to the rDNA one. MADAME computes log<sub>2</sub> RNA/DNA per feature and sample, where the feature was detected in the DNA, and compares the ratios between the groups. A high ratio means more transcription per gene copy; it is not a growth rate.</p>
        <p>Ratios use shares normalised within each sample, so they are relative: a ratio above 0 means the feature takes a larger part of the transcripts than of the genes. Features absent from the DNA of a sample get no ratio there.</p>
        <p>Methods: Franzosa et al. 2014 (PNAS), Abu-Ali et al. 2018 (Nat Microbiol); for rRNA/rDNA see Blazewicz et al. 2013 (ISME J).</p>
      </About>
    </div>
  );
}

function ActivityView({ ctx, act }: { ctx: Ctx; act: ActivityData }) {
  const narrow = useNarrow();
  const { proc, ds, st } = ctx;
  // the processed table may be collapsed to a rank: compute on the raw features kept by the filters
  const features = useMemo(() => { const has = new Set(act.features); return ds.features.filter((f) => has.has(f)); }, [ds, act]);
  const ratios = useMemo(() => activityRatios(ctx.dsAll, act, proc.samples, features), [ctx.dsAll, act, proc.samples, features]);
  const tests = useMemo(() => activityTest(ratios, ctx.idxA, ctx.idxB), [ratios, ctx.idxA, ctx.idxB]);
  const label = (f: string) => { const t = ds.taxonomy[f] ?? []; const n = [...t].reverse().find(Boolean); return n && n !== f ? `${n}` : f; };
  const rows = features.map((f, i) => ({ f, ...tests[i] })).filter((r) => r.n >= 3);
  // tested rows (finite p) first by p, then the untested ones by |median ratio|; one order, so the sort is consistent
  const mag = (v: number) => (Number.isFinite(v) ? Math.abs(v) : -1);
  const ranked = [...rows].sort((a, b) => { const fa = Number.isFinite(a.p), fb = Number.isFinite(b.p); return fa !== fb ? (fa ? -1 : 1) : fa && a.p !== b.p ? a.p - b.p : mag(b.medAll) - mag(a.medAll); });
  const sig = rows.filter((r) => r.q < st.alpha).length;
  const top = ranked.slice(0, 24);
  const W = narrow ? PHONE_W : PAGE_W, rowH = 24, names = top.map((r) => narrow ? phoneName(label(r.f)) : trunc(label(r.f), 50)), ml = narrow ? 118 : 14 + widest(names, 12.5), H = top.length * rowH + 54;
  const ext = Math.max(2, ...top.flatMap((r) => [r.medA, r.medB, r.medAll].filter(Number.isFinite).map(Math.abs)));
  const x = lin(-ext, ext, ml, W - 20);
  const hasGroups = ctx.idxA.length > 1 && ctx.idxB.length > 1;
  return (
    <>
      <div className="grid3" style={{ margin: '16px 0 24px' }}>
        <div className="stat"><b>{rows.length.toLocaleString('en')}</b><span>features with a ratio in at least 3 samples</span></div>
        <div className="stat"><b>{rows.filter((r) => r.medAll > 1).length}</b><span>over-transcribed (median log<sub>2</sub> &gt; 1)</span></div>
        <div className="stat"><b>{rows.filter((r) => r.medAll < -1).length}</b><span>under-transcribed (median log<sub>2</sub> &lt; −1)</span></div>
        {hasGroups && <div className="stat"><b>{sig}</b><span>differ between groups (q &lt; {st.alpha})</span></div>}
      </div>
      <Figure title="RNA / DNA ratio" name="activity_ratio"
        subtitle={hasGroups ? <>Median log<sub>2</sub> RNA/DNA in <b style={{ color: 'var(--teal)' }}>{st.groupA}</b> and <b style={{ color: 'var(--coral)' }}>{st.groupB}</b>, the {top.length} features that differ most (Wilcoxon, BH).</> : <>Median log<sub>2</sub> RNA/DNA across samples; set a group field to compare.</>}
        onCsv={() => download('rna_dna_ratios.tsv', toTsv(['feature', 'label', 'median_log2_ratio', `median_${st.groupA}`, `median_${st.groupB}`, 'n', 'p', 'q', ...proc.samples], features.map((f, i) => [f, label(f), tests[i].medAll, tests[i].medA, tests[i].medB, tests[i].n, tests[i].p, tests[i].q, ...ratios[i]])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Median RNA to DNA ratios per feature" className={narrow ? 'fit-plot' : undefined} width={W}>
          {[-ext, -ext / 2, 0, ext / 2, ext].map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={10} y2={H - 40} /><text x={x(t)} y={H - 25} textAnchor="middle">{+t.toPrecision(2)}</text></g>)}
          <line x1={x(0)} x2={x(0)} y1={10} y2={H - 40} stroke="var(--line-strong)" />
          {top.map((r, i) => {
            const y = 18 + i * rowH;
            const a = hasGroups ? r.medA : r.medAll, b = hasGroups ? r.medB : NaN;
            return (
              <g key={r.f} onMouseMove={(e) => showTip(e, `<b>${esc(label(r.f))}</b>${label(r.f) !== r.f ? `<br>${esc(r.f)}` : ''}<br>median log2 RNA/DNA ${r.medAll.toFixed(2)}${hasGroups ? `<br>${esc(st.groupA ?? '')} ${r.medA.toFixed(2)}, ${esc(st.groupB ?? '')} ${r.medB.toFixed(2)}<br>q = ${fmtP(r.q)}` : ''}`)} onMouseLeave={hideTip}>
                <text x={ml - 8} y={y + 4} textAnchor="end" fontSize={12} fontWeight={r.q < st.alpha ? 700 : 400}>{names[i]}</text>
                {Number.isFinite(a) && Number.isFinite(b) && <line x1={x(a)} x2={x(b)} y1={y} y2={y} stroke="var(--line-strong)" strokeWidth={2} />}
                {Number.isFinite(a) && <circle cx={x(a)} cy={y} r={5} fill={hasGroups ? 'var(--teal)' : 'var(--ink)'} />}
                {Number.isFinite(b) && <circle cx={x(b)} cy={y} r={5} fill="var(--coral)" />}
              </g>
            );
          })}
          <text x={(ml + W) / 2} y={H - 6} textAnchor="middle" fontSize={12}>log₂ RNA / DNA</text>
        </svg>
      </Figure>
    </>
  );
}
