import { openTutorial } from '../data/tutorials';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Ctx } from '../../app/context';
import { fieldOr, useKept } from '../../app/kept';
import { levelWord, processDataset } from '../../lib/core/process';
import { sampleMatches } from '../../lib/core/subset';
import { decontam, detectControls, featuresForTaxa, mockQC, type DecontamMethod, type DecontamRow } from '../../lib/methods/contamination';
import { isStrArr } from '../../lib/io/sessionParts';
import { idOf } from '../../workers/useTask';
import { ZYMO_D6300 } from '../../data/lowbiomass';
import { download, toTsv } from '../../lib/io/export';
import { CopyButton, Hint, About, AllNone, Empty, Field, Figure, NumberField, OTHER_COLOR, Seg, TAXON_COLORS, esc, fmtP, fmtPct, hideTip, lin, niceTicks, showTip, trunc, PHONE_W, useNarrow, shade } from '../../ui';
import { rowsName, rowsNoun } from '../compare/wording';

type Role = 'sample' | 'neg' | 'mock';
const METHODS = ['auto', 'prevalence', 'frequency', 'combined', 'either', 'both'] as const;
const isValues = (v: string[] | null) => v === null || isStrArr(v);
const TYPE_COLORS: Record<Role, string> = { sample: 'var(--teal)', neg: 'var(--coral)', mock: 'var(--violet)' };
const ROLE_NAME: Record<Role, string> = { sample: 'sample', neg: 'negative control', mock: 'mock community' };
const WIDE = 540; // drawing width of the paired charts

// starts again when other samples are loaded; a choice that the new data do not have gives way to the guess
export default function Contamination({ ctx }: { ctx: Ctx }) { return <ContaminationCheck key={idOf(ctx.dsAll.samples)} ctx={ctx} />; }

function ContaminationCheck({ ctx }: { ctx: Ctx }) {
  const { dsAll, st } = ctx;
  const det = useMemo(() => detectControls(dsAll), [dsAll]);
  // null until the user chooses: what was found in the metadata is a guess of the page and no work of the user
  const [ownField, setField] = useKept<string | null>('contamination field', null);
  const [ownNeg, setNegV] = useKept<string[] | null>('contamination blanks', null, isValues);
  const [ownMock, setMockV] = useKept<string[] | null>('contamination mocks', null, isValues);
  const [ownConc, setConcField] = useKept<string | null>('contamination dna', null);
  const [ownBatch, setBatchField] = useKept<string | null>('contamination batch', null);
  const [methodSel, setMethodSel] = useKept<'auto' | DecontamMethod>('contamination method', 'auto', (v) => METHODS.includes(v));
  const [threshold, setThreshold] = useKept('contamination threshold', 0.1, (v) => v >= 0.01 && v <= 0.5);
  const [overrides, setOverrides] = useKept<Record<string, boolean>>('contamination decisions', {}, (v) => Object.values(v).every((x) => typeof x === 'boolean'));
  const field = fieldOr(ownField, dsAll.metaFields, det.field), concField = fieldOr(ownConc, dsAll.metaFields, det.concField), batchField = fieldOr(ownBatch, dsAll.metaFields, det.batchField);
  const values = field ? [...new Set(dsAll.samples.map((s) => dsAll.metadata[s]?.[field] ?? ''))].sort() : [];
  // the marked values mean nothing without the column that they were marked in
  const marked = (own: string[] | null, guess: string[]) => { const there = ownField === field ? own?.filter((v) => values.includes(v)) : undefined; return there && (there.length || !own!.length) ? there : field === det.field ? guess : []; };
  const negV = marked(ownNeg, det.negValues), mockV = marked(ownMock, det.mockValues);

  // QC always looks at the full imported data (controls included, nothing removed), at the current rank
  const proc = useMemo(() => processDataset(dsAll, { ...st, minPrevalence: 0, minRelAbundance: 0, minDepth: 0, minCount:0, varDrop:0, normalisation:"relative" }), [dsAll, st.rank]);
  const typeOf = (s: string): Role => { const v = dsAll.metadata[s]?.[field] ?? ''; return negV.includes(v) ? 'neg' : mockV.includes(v) ? 'mock' : 'sample'; };
  const types = proc.samples.map(typeOf);
  const nNeg = types.filter((t) => t === 'neg').length, nMock = types.filter((t) => t === 'mock').length;
  const concOk = !!concField && proc.samples.every((s, j) => types[j] === 'neg' || types[j] === 'mock' || Number(dsAll.metadata[s]?.[concField]) > 0);
  const method: DecontamMethod = methodSel !== 'auto' ? methodSel : concOk && nNeg ? 'combined' : concOk ? 'frequency' : 'prevalence';

  const result = useMemo(() => {
    if (method !== 'frequency' && !nNeg) return { rows: [] as DecontamRow[], error: 'No value is marked as a blank yet. Mark one above, or choose the frequency method if you measured DNA concentrations.' };
    const keep = proc.samples.map((_, j) => j).filter((j) => types[j] !== 'mock'); // mocks are not used for contaminant calling
    const sub = { ...proc, samples: keep.map((j) => proc.samples[j]), counts: proc.counts.map((r) => keep.map((j) => r[j])), rel: proc.rel.map((r) => keep.map((j) => r[j])) };
    try {
      const rows = decontam(sub, {
        neg: keep.map((j) => types[j] === 'neg'), method, threshold,
        conc: concField ? keep.map((j) => { const v = Number(dsAll.metadata[proc.samples[j]]?.[concField]); return v > 0 ? v : null; }) : null,
        batch: batchField ? keep.map((j) => dsAll.metadata[proc.samples[j]]?.[batchField] ?? '') : undefined,
      });
      return { rows, error: '' };
    } catch (e) { return { rows: [] as DecontamRow[], error: (e as Error).message }; }
  }, [proc, field, negV.join(), mockV.join(), concField, batchField, method, threshold]);

  const flagged = result.rows.filter((r) => overrides[r.taxon] ?? r.contaminant);
  const sampleIdx = proc.samples.map((_, j) => j).filter((j) => types[j] === 'sample');
  const negIdx = proc.samples.map((_, j) => j).filter((j) => types[j] === 'neg');
  const share = (idx: number[]) => { if (!idx.length) return 0; const tot = idx.reduce((a, j) => a + proc.counts.reduce((s, r) => s + r[j], 0), 0); return flagged.reduce((a, r) => a + idx.reduce((s, j) => s + proc.counts[r.index][j], 0), 0) / (tot || 1); };
  const removedNow = (st.removedFeatures ?? []).length;
  // whatever rule or tick left them out; a rule on this field that keeps them changes nothing
  const kept = new Set(ctx.ds.samples), controlsExcluded = nNeg + nMock > 0 && proc.samples.every((s, j) => types[j] === 'sample' || !kept.has(s));
  // a button of this row goes away when it is used: the keyboard focus moves to one that is left, or to the message
  const actions = useRef<HTMLDivElement>(null), acted = useRef(false);
  useEffect(() => {
    if (!acted.current) return;
    acted.current = false;
    (actions.current?.querySelector('button') ?? actions.current)?.focus();
  }, [st.removedFeatures, controlsExcluded]);
  const excludeControls = () => {
    acted.current = true;
    // a rule on this field that leaves out other samples stays in force
    const keepVals = values.filter((v) => !negV.includes(v) && !mockV.includes(v) && (st.filters ?? []).every((f) => f.field !== field || sampleMatches({ ...dsAll, metadata: { any: { [field]: v } } }, 'any', f)));
    ctx.setSt({ filters: [...(st.filters ?? []).filter((f) => f.field !== field), { kind: 'in', field, values: keepVals }] });
  };
  const methodsText = `Contaminant features were identified with the ${method} method of decontam (Davis et al. 2018) as implemented in MADAME (score threshold ${threshold}${batchField ? `, scores computed per ${batchField} and combined by minimum` : ''}), using ${[method !== 'frequency' && nNeg > 0 && `${nNeg} negative control${nNeg === 1 ? '' : 's'}`, method !== 'prevalence' && `DNA concentrations (${concField})`].filter(Boolean).join(' and ')}. ${flagged.length ? `${flagged.length} ${rowsName(dsAll, proc, flagged.length)} ${flagged.length === 1 ? 'was' : 'were'} flagged (${flagged.slice(0, 8).map((r) => r.taxon).join(', ')}${flagged.length > 8 ? ', …' : ''}), accounting for ${fmtPct(share(sampleIdx))} of reads in biological samples${nNeg ? ` and ${fmtPct(share(negIdx))} in negative controls` : ''}` : `No ${rowsName(dsAll, proc)} were flagged`}${nMock ? `; ${nMock} mock-community sample${nMock > 1 ? 's were' : ' was'} sequenced as positive control${nMock > 1 ? 's' : ''}` : ''}.`;

  const toRemove = featuresForTaxa(dsAll, proc.rank, flagged.map((r) => ({ lineage: proc.lineage[r.index] })));
  const applied = new Set(st.removedFeatures), asTicked = toRemove.length === applied.size && toRemove.every((f) => applied.has(f));
  const setRole = (v: string, role: Role) => {
    setField(field); // kept with the values
    setNegV(role === 'neg' ? [...negV, v] : negV.filter((x) => x !== v));
    setMockV(role === 'mock' ? [...mockV, v] : mockV.filter((x) => x !== v));
  };
  const noun = rowsNoun(dsAll, proc, flagged.length), found = result.rows.length > 0;
  const fieldOptions = dsAll.metaFields.map((f) => <option key={f} value={f}>{f}</option>);
  const example = <button className="btn" onClick={() => void ctx.requestWorkspace(openTutorial('lowbiomass', 'qc'))}>Load the low-biomass example</button>;
  if (!dsAll.metaFields.length) return (
    <section className="card">
      <h2>Mark your blanks</h2>
      <Empty text="This check needs a metadata column that says which samples are blanks or mock communities."><button className="btn primary" onClick={() => ctx.goto('data')}>Add metadata</button>{example}</Empty>
    </section>
  );
  return (
    <>
      <section className="card">
        <h2>{!found ? 'Mark your blanks' : flagged.length ? `${flagged.length} ${noun} look${flagged.length === 1 ? 's' : ''} like contamination` : 'No contaminants found'}</h2>
        <p className="lede">{!found ? 'Choose the column that names the sample type, then say which values are blanks and which are mock communities.'
          : `They make up ${fmtPct(share(sampleIdx))} of the reads in ${sampleIdx.length} samples${nNeg ? ` and ${fmtPct(share(negIdx))} in ${nNeg} blank${nNeg === 1 ? '' : 's'}` : ''}. This page always uses the full data.`}</p>
        <div className="fields">
          <Field label="Sample type"><select value={field} onChange={(e) => { setField(e.target.value); setNegV([]); setMockV([]); }}><option value="">Choose a column</option>{fieldOptions}</select></Field>
          <Field label="DNA concentration"><select value={concField} onChange={(e) => setConcField(e.target.value)}><option value="">Not measured</option>{fieldOptions}</select></Field>
          <Field label="Extraction or plate batch"><select value={batchField} onChange={(e) => setBatchField(e.target.value)}><option value="">None</option>{fieldOptions}</select></Field>
          <Field label="Method">
            <select value={methodSel} onChange={(e) => setMethodSel(e.target.value as typeof methodSel)}>
              <option value="auto">Automatic ({method})</option><option value="prevalence">Prevalence</option><option value="frequency">Frequency</option><option value="combined">Combined (Fisher)</option><option value="either">Either</option><option value="both">Both</option>
            </select>
          </Field>
          <Field label="Score threshold"><NumberField label="Score threshold" min={0.01} max={0.5} step={0.01} value={threshold} onCommit={setThreshold} /></Field>
        </div>
        {field && <div className={values.length > 12 ? 'scroll' : undefined}><div className="fields">{values.map((v) =>
          <Field key={v} label={`${v || '(empty)'} (${dsAll.samples.filter((s) => (dsAll.metadata[s]?.[field] ?? '') === v).length} ${dsAll.samples.filter((s) => (dsAll.metadata[s]?.[field] ?? '') === v).length === 1 ? 'sample' : 'samples'})`}>
            <select value={negV.includes(v) ? 'neg' : mockV.includes(v) ? 'mock' : 'sample'} onChange={(e) => setRole(v, e.target.value as Role)}>
              <option value="sample">Sample</option><option value="neg">Negative control (blank)</option><option value="mock">Mock community</option>
            </select>
          </Field>)}</div></div>}
        {!found && <Empty text={(field || methodSel === 'frequency') && result.error ? result.error : 'No column that marks blanks was found in the metadata. Choose one above, or add one, for example sample_type = blank.'}>{example}</Empty>}
        <div className="row" ref={actions} tabIndex={-1}>
          {flagged.length > 0 && !asTicked && <button className="btn primary" onClick={() => { acted.current = true; ctx.setSt({ removedFeatures: toRemove }); }}>{removedNow ? 'Apply the new choice: remove' : 'Remove'} {flagged.length} flagged {noun} from the analysis</button>}
          {removedNow > 0 && <button className="btn" onClick={() => { acted.current = true; ctx.setSt({ removedFeatures: [] }); }}>Restore {removedNow} removed feature{removedNow > 1 ? 's' : ''}</button>}
          {(nNeg > 0 || nMock > 0) && !controlsExcluded && <button className="btn" onClick={excludeControls}>Leave blanks and mocks out of the analysis</button>}
        </div>
        {(removedNow > 0 || controlsExcluded) && <p className="note info">{[removedNow > 0 && (asTicked ? 'Flagged features are removed' : `${removedNow} ${removedNow === 1 ? 'feature is' : 'features are'} removed, from an earlier choice`), controlsExcluded && 'Blanks and mocks are left out'].filter(Boolean).join('. ')}. This applies to every other page.</p>}
        <About>
          <p>The scores follow decontam (Davis et al. 2018). Prevalence looks for taxa that occur more often in blanks than in samples. Frequency looks for taxa whose relative abundance falls as the DNA concentration rises.</p>
          <p>The default threshold of decontam is 0.1. A threshold of 0.5 is a common, stricter choice for prevalence: it flags every taxon that is more prevalent in blanks than in samples.</p>
          <p>Mock communities are positive controls: they are compared with their expected composition and are not used to call contaminants. The 2025 guidelines for low-biomass studies (Fierer et al., Nat Microbiol) ask you to report the removed taxa and their share of the reads.</p>
        </About>
      </section>

      {found && <>
        <section className="card"><ContaminantTable rows={result.rows} overrides={overrides} setOverrides={setOverrides} method={method} blanks={nNeg > 0} /></section>
        <section className="card grid2">
          {method !== 'frequency' && <PrevalencePlot rows={result.rows} flagged={new Set(flagged.map((r) => r.taxon))} />}
          {concOk && method !== 'prevalence' && <FrequencyPlot ctx={ctx} proc={proc} types={types} concField={concField} rows={result.rows} flagged={flagged} />}
          <ScoreHistogram rows={result.rows} threshold={threshold} method={method} />
          {!proc.isRelative && <LibrarySizes proc={proc} types={types} />}
        </section>
      </>}
      {nMock > 0 && <section className="card"><MockPanel ctx={ctx} proc={proc} mocks={proc.samples.map((_, j) => j).filter((j) => types[j] === 'mock')} /></section>}
      {found && (
        <section className="card">
          <h2>Text for your methods section</h2>
          <p>{methodsText}</p>
          <CopyButton text={methodsText}>Copy the text</CopyButton>
        </section>
      )}
    </>
  );
}

function LibrarySizes({ proc, types }: { proc: ReturnType<typeof processDataset>; types: Role[] }) {
  const narrow = useNarrow(), W = narrow ? PHONE_W : WIDE;
  const depth = proc.samples.map((_, j) => proc.counts.reduce((a, r) => a + r[j], 0));
  const order = proc.samples.map((_, j) => j).sort((a, b) => depth[a] - depth[b]);
  const H = 260, m = { l: 56, r: 10, t: 10, b: 30 };
  const x = lin(0, order.length - 1, m.l, W - m.r);
  const y = lin(0, Math.max(...depth) * 1.05, H - m.b, m.t);
  return (
    <Figure title="Reads per sample" name="library_sizes" subtitle="Blanks should have the fewest reads. A blank with as many reads as a sample points to cross-contamination.">
      <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Library sizes">
        {niceTicks(0, Math.max(...depth)).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 4} y={y(t) + 3} textAnchor="end">{t >= 1000 ? `${t / 1000}k` : t}</text></g>)}
        {order.map((j, k) => <circle key={j} cx={x(k)} cy={y(depth[j])} r={4} fill={TYPE_COLORS[types[j]]} onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[j])}</b> (${ROLE_NAME[types[j]]})<br>${depth[j].toLocaleString('en')} reads`)} onMouseLeave={hideTip} />)}
        <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={12}>Samples, fewest reads first</text>
      </svg>
      <div className="legend">{(Object.keys(ROLE_NAME) as Role[]).filter((r) => types.includes(r)).map((r) => <span key={r}><i style={{ background: TYPE_COLORS[r] }} />{ROLE_NAME[r]}</span>)}</div>
    </Figure>
  );
}

function ScoreHistogram({ rows, threshold, method }: { rows: DecontamRow[]; threshold: number; method: DecontamMethod }) {
  const narrow = useNarrow(), W = narrow ? PHONE_W : WIDE;
  const scores = rows.map((r) => (method === 'either' ? Math.min(r.pFreq ?? 1, r.pPrev ?? 1) : method === 'both' ? Math.max(r.pFreq ?? 1, r.pPrev ?? 1) : r.p)).filter((v): v is number => v !== null);
  const bins = 25, H = 260, m = { l: 40, r: 10, t: 10, b: 48 };
  const counts = new Array(bins).fill(0);
  scores.forEach((s) => counts[Math.min(bins - 1, Math.floor(s * bins))]++);
  const x = lin(0, 1, m.l, W - m.r), y = lin(0, Math.max(...counts, 1) * 1.1, H - m.b, m.t);
  return (
    <Figure title="Where the threshold cuts" name="decontam_scores" subtitle="Scores near 0 look like contamination. A separate peak of low scores supports the threshold (dashed line).">
      <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Score histogram">
        {niceTicks(0, Math.max(...counts, 1)).map((t) => <g key={t} className="axis"><text x={m.l - 4} y={y(t) + 3} textAnchor="end">{t}</text></g>)}
        {counts.map((c, k) => <rect key={k} x={x(k / bins) + 1} width={x(1 / bins) - x(0) - 2} y={y(c)} height={y(0) - y(c)} fill={(k + 0.5) / bins < threshold ? 'var(--coral)' : 'var(--line-strong)'} rx={2} />)}
        <line x1={x(threshold)} x2={x(threshold)} y1={m.t} y2={H - m.b} stroke="var(--ink)" strokeDasharray="4 3" />
        {[0, 0.25, 0.5, 0.75, 1].map((t) => <text key={t} x={x(t)} y={H - m.b + 14} textAnchor="middle" fontSize={12}>{t}</text>)}
        <text x={(m.l + W) / 2} y={H - 4} textAnchor="middle" fontSize={12}>Score ({method})</text>
      </svg>
    </Figure>
  );
}

function PrevalencePlot({ rows, flagged }: { rows: DecontamRow[]; flagged: Set<string> }) {
  const narrow = useNarrow(), W = narrow ? PHONE_W : WIDE;
  const H = 300, m = { l: 56, r: 20, t: 12, b: 48 };
  const x = lin(-0.03, 1.03, m.l, W - m.r), y = lin(-0.03, 1.03, H - m.b, m.t);
  const jit = (s: string, k: number) => ((Array.from(s).reduce((a, c) => a + c.charCodeAt(0) * (k + 7), 0) % 100) / 100 - 0.5) * 0.025;
  return (
    <Figure title="In blanks and in samples" name="decontam_prevalence" subtitle="Each dot is a taxon. Contaminants occur in many blanks and few samples (lower right), true taxa in many samples and few blanks (upper left).">
      <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Prevalence plot">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={x(t)} y={H - m.b + 16} textAnchor="middle">{t * 100}%</text><text x={m.l - 6} y={y(t) + 3} textAnchor="end">{t * 100}%</text></g>)}
        <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} stroke="var(--muted)" strokeDasharray="3 3" />
        {rows.map((r) => <circle key={r.taxon} cx={x(r.prevNeg + jit(r.taxon, 1))} cy={y(r.prevSamples + jit(r.taxon, 2))} r={4.5} fill={flagged.has(r.taxon) ? 'var(--coral)' : 'var(--teal)'} fillOpacity={0.75} onMouseMove={(e) => showTip(e, `<b>${esc(r.taxon)}</b><br>in ${fmtPct(r.prevNeg)} of blanks, ${fmtPct(r.prevSamples)} of samples<br>prevalence score ${r.pPrev === null ? 'none' : fmtP(r.pPrev)}`)} onMouseLeave={hideTip} />)}
        <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={12}>Share of blanks with the taxon</text>
        <text transform={`translate(12,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>Share of samples with the taxon</text>
      </svg>
      <div className="legend"><span><i style={{ background: 'var(--coral)' }} />flagged contaminant</span><span><i style={{ background: 'var(--teal)' }} />kept</span></div>
    </Figure>
  );
}

function FrequencyPlot({ proc, types, concField, rows, flagged, ctx }: { ctx: Ctx; proc: ReturnType<typeof processDataset>; types: string[]; concField: string; rows: DecontamRow[]; flagged: DecontamRow[] }) {
  const narrow = useNarrow(), W = narrow ? PHONE_W : WIDE;
  const ranked = [...rows].sort((a, b) => (a.pFreq ?? 1) - (b.pFreq ?? 1));
  const [guess] = useState((flagged[0] ?? ranked[0])?.taxon); // stays while taxa are ticked and unticked
  const [taxon, setTaxon] = useKept('view contamination taxon', '');
  const r = rows.find((x) => x.taxon === taxon) ?? rows.find((x) => x.taxon === guess) ?? ranked[0];
  const idx = proc.samples.map((_, j) => j).filter((j) => types[j] === 'sample');
  const tot = proc.samples.map((_, j) => proc.counts.reduce((a, row) => a + row[j], 0));
  const pts = idx.map((j) => ({ c: Number(ctx.dsAll.metadata[proc.samples[j]]?.[concField]), f: proc.counts[r.index][j] / (tot[j] || 1), s: proc.samples[j] })).filter((p) => p.c > 0 && p.f > 0);
  const H = 300, m = { l: 56, r: 20, t: 12, b: 48 };
  const lc = pts.map((p) => Math.log10(p.c)), lf = pts.map((p) => Math.log10(p.f));
  const [cx0, cx1] = [Math.min(...lc), Math.max(...lc)], [fy0, fy1] = [Math.min(...lf), Math.max(...lf)];
  const x = lin(cx0 - 0.1, cx1 + 0.1, m.l, W - m.r), y = lin(fy0 - 0.3, fy1 + 0.3, H - m.b, m.t);
  // fitted lines (log10 scale): contaminant model log f = a − log c ; non-contaminant log f = b
  const a = lf.reduce((s, v, i) => s + v + lc[i], 0) / Math.max(1, lf.length), b = lf.reduce((s, v) => s + v, 0) / Math.max(1, lf.length);
  return (
    <Figure title="Share against DNA concentration" name="decontam_frequency"
      subtitle={`A contaminant follows the sloping line (its share falls as DNA rises), a true taxon the dashed flat line. Score of ${r?.taxon}: ${r?.pFreq === null ? 'none' : fmtP(r?.pFreq ?? 1)}.`}
      tools={<select aria-label="Taxon shown" value={r.taxon} onChange={(e) => setTaxon(e.target.value)}>{ranked.map((x2) => <option key={x2.taxon} value={x2.taxon}>{trunc(x2.taxon, 28)} ({x2.pFreq === null ? 'no score' : x2.pFreq.toFixed(3)})</option>)}</select>}>
      {pts.length < 2 ? <p className="muted">Too few samples with this taxon.</p> : (
        <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Frequency plot">
          {niceTicks(cx0 - 0.1, cx1 + 0.1, 4).map((t) => <g key={'x' + t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 16} textAnchor="middle">{(10 ** t).toPrecision(2)}</text></g>)}
          {niceTicks(fy0 - 0.3, fy1 + 0.3, 4).map((t) => <g key={'y' + t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 4} y={y(t) + 3} textAnchor="end">{(10 ** t).toExponential(0)}</text></g>)}
          <line x1={x(cx0 - 0.1)} y1={y(a - (cx0 - 0.1))} x2={x(cx1 + 0.1)} y2={y(a - (cx1 + 0.1))} stroke="var(--coral)" strokeWidth={2} />
          <line x1={x(cx0 - 0.1)} y1={y(b)} x2={x(cx1 + 0.1)} y2={y(b)} stroke="var(--muted)" strokeWidth={2} strokeDasharray="5 4" />
          {pts.map((p) => <circle key={p.s} cx={x(Math.log10(p.c))} cy={y(Math.log10(p.f))} r={4} fill="var(--teal)" fillOpacity={0.8} onMouseMove={(e) => showTip(e, `<b>${esc(p.s)}</b><br>DNA ${p.c}, share ${fmtPct(p.f)}`)} onMouseLeave={hideTip} />)}
          <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={12}>DNA concentration ({concField}, log scale)</text>
          <text transform={`translate(12,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>Relative abundance (log scale)</text>
        </svg>
      )}
    </Figure>
  );
}

function ContaminantTable({ rows, overrides, setOverrides, method, blanks }: { rows: DecontamRow[]; overrides: Record<string, boolean>; setOverrides: (o: Record<string, boolean>) => void; method: DecontamMethod; blanks: boolean }) {
  const sorted = [...rows].sort((a, b) => (a.p ?? Math.min(a.pFreq ?? 1, a.pPrev ?? 1)) - (b.p ?? Math.min(b.pFreq ?? 1, b.pPrev ?? 1)));
  return (
    <>
      <h2>Decide taxon by taxon</h2>
      <p className="lede">Tick or untick a taxon to overrule the call, for example to keep a known resident that also occurs in blanks. <Hint label="What the columns mean">“Share” is the part of the reads in one sample{blanks && ' or blank'}, averaged over all of them. “Found” is the part of the samples{blanks && ' or blanks'} that have the taxon.</Hint></p>
      <div className="fields"><button className="btn" onClick={() => download('decontam_scores.tsv', toTsv(['taxon', 'mean_share_samples', 'mean_share_blanks', 'prev_n', 'prev_blanks', 'prev_samples', 'p_freq', 'p_prev', 'p', 'contaminant', 'flagged_after_overrides'], rows.map((r) => [r.taxon, r.freqSamples, blanks ? r.freqNeg : 'NA', r.prev, blanks ? r.prevNeg : 'NA', r.prevSamples, r.pFreq ?? 'NA', r.pPrev ?? 'NA', r.p ?? 'NA', String(r.contaminant), String(overrides[r.taxon] ?? r.contaminant)])))}>Download the scores (TSV)</button></div>
      <div className="scroll">
        <table className="data">
          <thead><tr><th data-nosort>Flag <AllNone onAll={() => setOverrides(Object.fromEntries(rows.map((r) => [r.taxon, true])))} onNone={() => setOverrides(Object.fromEntries(rows.map((r) => [r.taxon, false])))} extra={[{ label: 'auto', on: () => setOverrides({}), title: 'Back to the automatic calls' }]} /></th><th>Taxon</th><th>Score ({method})</th><th>Share in samples</th>{blanks && <th>Share in blanks</th>}<th>Found in samples</th>{blanks && <th>Found in blanks</th>}<th>Frequency score</th><th>Prevalence score</th></tr></thead>
          <tbody>{sorted.map((r) => {
            const on = overrides[r.taxon] ?? r.contaminant;
            return (
              <tr key={r.taxon} className={on ? 'sel' : ''}>
                <td><input type="checkbox" checked={on} onChange={(e) => setOverrides({ ...overrides, [r.taxon]: e.target.checked })} aria-label={`Flag ${r.taxon}`} />{overrides[r.taxon] !== undefined && <span className="small muted"> by hand</span>}</td>
                <td>{r.taxon}</td><td>{on ? <b>{r.p === null ? 'none' : r.p.toFixed(3)}</b> : r.p === null ? 'none' : r.p.toFixed(3)}</td><td>{fmtPct(r.freqSamples)}</td>{blanks && <td>{fmtPct(r.freqNeg)}</td>}<td>{fmtPct(r.prevSamples)}</td>{blanks && <td>{fmtPct(r.prevNeg)}</td>}
                <td>{r.pFreq === null ? 'none' : r.pFreq.toFixed(3)}</td><td>{r.pPrev === null ? 'none' : r.pPrev.toFixed(3)}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </>
  );
}

function MockPanel({ ctx, proc, mocks }: { ctx: Ctx; proc: ReturnType<typeof processDataset>; mocks: number[] }) {
  const narrow = useNarrow();
  const [preset, setPreset] = useKept<'zymo' | 'custom'>('contamination mock', 'zymo', (v) => v === 'zymo' || v === 'custom');
  const [custom, setCustom] = useKept('contamination mock shares', 'Bacillus=0.174\nEnterococcus=0.099\nEscherichia-Shigella=0.101\nLactobacillus=0.184\nListeria=0.141\nPseudomonas=0.042\nSalmonella=0.104\nStaphylococcus=0.155');
  const expected = preset === 'zymo' ? ZYMO_D6300 : Object.fromEntries(custom.split(/\n|,/).map((l) => l.split(/[=:\t]/)).filter((p) => p.length === 2 && !isNaN(Number(p[1]))).map(([k, v]) => [k.trim(), Number(v)]));
  const res = mockQC(proc, mocks, expected);
  const keys = Object.keys(expected);
  const bw = 46, gap = narrow ? 8 : 18, m = { l: 48, t: 10, b: 66 };
  const H = 300;
  const y = lin(0, 1, H - m.b, m.t);
  const cols = [{ label: 'Expected', comp: Object.fromEntries(keys.map((k) => [k, (res[0]?.expected[k] ?? 0)])), other: 0 }, ...res.map((r) => ({ label: r.sample, comp: r.observed, other: r.unexpectedShare }))];
  const width = m.l + cols.length * (bw + gap) + 20;
  return (
    <Figure title="Do the mock communities look as expected?" name="mock_qc"
      subtitle={`${preset === 'zymo' ? 'Expected: ZymoBIOMICS Microbial Community Standard D6300, theoretical 16S composition of 8 bacteria' : 'Expected: your own list'}, at ${levelWord(ctx.dsAll, proc)} level. Grey is abundance of taxa that are not in the mock (contamination or cross-talk).`}
      tools={<Seg value={preset} options={[{ value: 'zymo', label: 'ZymoBIOMICS D6300' }, { value: 'custom', label: 'Own list' }]} onChange={setPreset} />}
      onCsv={() => download('mock_qc.tsv', toTsv(['sample', 'detected', 'expected_taxa', 'unexpected_share', 'bray_curtis_to_expected'], res.map((r) => [r.sample, r.detected, keys.length, r.unexpectedShare, r.bc])))}>
      {preset === 'custom' && <Field label="Expected shares, one taxon per line (Bacillus=0.174)"><textarea rows={8} value={custom} onChange={(e) => setCustom(e.target.value)} /></Field>}
      {preset === 'zymo' && !proc.unranked && proc.rank !== 'Genus' && res.every((r) => !r.detected) ? <Empty text="The composition of this mock community is known per genus. Choose the genus level above to compare it, or enter your own list." /> : <><div className="split">
        <svg viewBox={`0 0 ${width} ${H}`} className={narrow && width <= PHONE_W ? 'fit-plot' : undefined} width={width} role="img" aria-label="Mock community composition">
          {[0, 0.5, 1].map((t) => <g key={t} className="axis"><text x={m.l - 4} y={y(t) + 3} textAnchor="end">{t * 100}%</text><line className="gridline" x1={m.l} x2={m.l + cols.length * (bw + gap)} y1={y(t)} y2={y(t)} /></g>)}
          {cols.map((c, k) => {
            let acc = 0;
            const x0 = m.l + 8 + k * (bw + gap);
            return (
              <g key={c.label}>
                {keys.map((t, i) => { const v = c.comp[t] ?? Object.entries(c.comp).find(([kk]) => kk.toLowerCase() === t.toLowerCase())?.[1] ?? 0; const a0 = acc; acc += v; return <rect key={t} x={x0} width={bw} y={y(acc)} height={y(a0) - y(acc)} fill={shade(TAXON_COLORS, i)} onMouseMove={(e) => showTip(e, `<b>${esc(t)}</b><br>${esc(c.label)}: ${fmtPct(v)}`)} onMouseLeave={hideTip} />; })}
                <rect x={x0} width={bw} y={y(acc + c.other)} height={y(acc) - y(acc + c.other)} fill={OTHER_COLOR} onMouseMove={(e) => showTip(e, `<b>unexpected taxa</b><br>${esc(c.label)}: ${fmtPct(c.other)}`)} onMouseLeave={hideTip} />
                <text transform={`translate(${x0 + bw / 2},${H - m.b + 12}) rotate(-35)`} textAnchor="end" fontSize={12} fontWeight={k === 0 ? 700 : 400}>{trunc(c.label, 14)}</text>
              </g>
            );
          })}
        </svg>
        <table className="data">
          <thead><tr><th>Mock</th><th>Detected</th><th>Unexpected</th><th>Bray–Curtis to expected</th></tr></thead>
          <tbody>{res.map((r) => <tr key={r.sample}><td>{r.sample}</td><td>{r.detected} of {keys.length}</td><td>{r.unexpectedShare > 0.01 ? <b>{fmtPct(r.unexpectedShare)}</b> : fmtPct(r.unexpectedShare)}</td><td>{r.bc.toFixed(3)}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="legend">{keys.map((k, i) => <span key={k}><i style={{ background: shade(TAXON_COLORS, i) }} />{k}</span>)}<span><i style={{ background: OTHER_COLOR }} />not in the mock</span></div></>}
    </Figure>
  );
}
