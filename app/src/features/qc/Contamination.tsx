import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { processDataset } from '../../lib/core/process';
import { decontam, detectControls, featuresForTaxa, mockQC, type DecontamMethod, type DecontamRow } from '../../lib/methods/contamination';
import { ZYMO_D6300 } from '../../data/lowbiomass';
import { download, toTsv } from '../../lib/io/export';
import { Field, Figure, OTHER_COLOR, Seg, TAXON_COLORS, esc, fmtP, fmtPct, hideTip, lin, niceTicks, showTip, trunc, AllNone } from '../../ui';

const TYPE_COLORS: Record<string, string> = { sample: '#0F766E', neg: '#E11D48', mock: '#7C3AED' };

export default function Contamination({ ctx }: { ctx: Ctx }) {
  const { dsAll, st } = ctx;
  const det = useMemo(() => detectControls(dsAll), [dsAll]);
  const [field, setField] = useState(det.field);
  const [negV, setNegV] = useState<string[]>(det.negValues);
  const [mockV, setMockV] = useState<string[]>(det.mockValues);
  const [concField, setConcField] = useState(det.concField);
  const [batchField, setBatchField] = useState(det.batchField);
  const [methodSel, setMethodSel] = useState<'auto' | DecontamMethod>('auto');
  const [threshold, setThreshold] = useState(0.1);
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});

  // QC always looks at the full imported data (controls included, nothing removed), at the current rank
  const proc = useMemo(() => processDataset(dsAll, { ...st, minPrevalence: 0, minRelAbundance: 0, minDepth: 0, minCount:0, varDrop:0, normalisation:"relative" }), [dsAll, st.rank]);
  const typeOf = (s: string) => { const v = dsAll.metadata[s]?.[field] ?? ''; return negV.includes(v) ? 'neg' : mockV.includes(v) ? 'mock' : 'sample'; };
  const types = proc.samples.map(typeOf);
  const nNeg = types.filter((t) => t === 'neg').length, nMock = types.filter((t) => t === 'mock').length;
  const concOk = !!concField && proc.samples.every((s, j) => types[j] === 'neg' || types[j] === 'mock' || Number(dsAll.metadata[s]?.[concField]) > 0);
  const method: DecontamMethod = methodSel !== 'auto' ? methodSel : concOk && nNeg ? 'combined' : concOk ? 'frequency' : 'prevalence';
  const values = field ? [...new Set(dsAll.samples.map((s) => dsAll.metadata[s]?.[field] ?? ''))].sort() : [];

  const result = useMemo(() => {
    if (method !== 'frequency' && !nNeg) return { rows: [] as DecontamRow[], error: 'Mark which sample-type values are negative controls (blanks), or use the frequency method with DNA concentrations.' };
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
  const remove = () => ctx.setSt({ removedFeatures: featuresForTaxa(dsAll, proc.rank, flagged.map((r) => ({ lineage: proc.lineage[r.index] }))) });
  const controlsExcluded = (st.filters ?? []).some((f) => f.field === field);
  const excludeControls = () => {
    const keepVals = values.filter((v) => !negV.includes(v) && !mockV.includes(v));
    ctx.setSt({ filters: [...(st.filters ?? []).filter((f) => f.field !== field), { kind: 'in', field, values: keepVals }] });
  };
  const methodsText = `Contaminant features were identified with the ${method} method of decontam (Davis et al. 2018) as implemented in MADAME (score threshold ${threshold}${batchField ? `, scores computed per ${batchField} and combined by minimum` : ''}), using ${nNeg} negative control${nNeg === 1 ? '' : 's'}${concOk && method !== 'prevalence' ? ` and DNA concentrations (${concField})` : ''}. ${flagged.length} ${proc.rank.toLowerCase()}-level taxa were flagged (${flagged.slice(0, 8).map((r) => r.taxon).join(', ')}${flagged.length > 8 ? ', …' : ''}), accounting for ${fmtPct(share(sampleIdx))} of reads in biological samples and ${fmtPct(share(negIdx))} in negative controls${nMock ? `; ${nMock} mock-community sample${nMock > 1 ? 's were' : ' was'} sequenced as positive control${nMock > 1 ? 's' : ''}` : ''}.`;

  return (
    <>
      <div className="card">
        <h2>Contamination QC</h2>
        <p className="lede">Find reagent and cross-contamination with negative controls (blanks) and DNA concentrations, following decontam (Davis et al. 2018): <b>prevalence</b> = more often present in blanks than in samples; <b>frequency</b> = relative abundance inversely proportional to input DNA. Check positive controls (mock communities) against their expected composition. Reporting the removed taxa and their read share is part of the 2025 low-biomass guidelines (Fierer et al., Nat Microbiol).</p>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
          <Field label="Sample-type field">
            <select value={field} onChange={(e) => { setField(e.target.value); setNegV([]); setMockV([]); }}><option value="">—</option>{dsAll.metaFields.map((f) => <option key={f}>{f}</option>)}</select>
          </Field>
          <Field label="DNA concentration (frequency method)"><select value={concField} onChange={(e) => setConcField(e.target.value)}><option value="">none</option>{dsAll.metaFields.map((f) => <option key={f}>{f}</option>)}</select></Field>
          <Field label="Batch (plate / extraction run)"><select value={batchField} onChange={(e) => setBatchField(e.target.value)}><option value="">none</option>{dsAll.metaFields.map((f) => <option key={f}>{f}</option>)}</select></Field>
          <Field label="Method">
            <select value={methodSel} onChange={(e) => setMethodSel(e.target.value as typeof methodSel)}>
              <option value="auto">auto ({method})</option><option value="prevalence">prevalence</option><option value="frequency">frequency</option><option value="combined">combined (Fisher)</option><option value="either">either</option><option value="both">both</option>
            </select>
          </Field>
          <Field label={`Score threshold: ${threshold}`} hint="decontam default 0.1; 0.5 is a common, more aggressive choice for prevalence (flags taxa more prevalent in blanks than samples)">
            <input type="range" min={0.01} max={0.5} step={0.01} value={threshold} onChange={(e) => setThreshold(+e.target.value)} />
          </Field>
        </div>
        {field && (
          <div className="row small" style={{ marginBottom: 6 }}>
            <span className="lbl">Values of {field}:</span>
            {values.map((v) => {
              const role = negV.includes(v) ? 'neg' : mockV.includes(v) ? 'mock' : 'sample';
              const next = () => { if (role === 'sample') { setNegV([...negV, v]); } else if (role === 'neg') { setNegV(negV.filter((x) => x !== v)); setMockV([...mockV, v]); } else setMockV(mockV.filter((x) => x !== v)); };
              return <span key={v} className="chip" style={{ borderColor: TYPE_COLORS[role], color: TYPE_COLORS[role] }} onClick={next} title="Click to cycle: sample → negative control → mock">{v || '(empty)'}: {role === 'neg' ? 'negative control' : role === 'mock' ? 'mock / positive' : 'sample'}</span>;
            })}
          </div>
        )}
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
          <div className="stat"><b>{sampleIdx.length}</b><span>samples</span></div>
          <div className="stat"><b>{nNeg}</b><span>negative controls</span></div>
          <div className="stat"><b>{nMock}</b><span>mock communities</span></div>
          <div className="stat" style={{ background: flagged.length ? 'var(--coral-soft)' : undefined }}><b>{flagged.length}</b><span>flagged contaminants</span></div>
          <div className="stat"><b>{fmtPct(share(sampleIdx))}</b><span>of sample abundance</span></div>
          <div className="stat"><b>{fmtPct(share(negIdx))}</b><span>of blank abundance</span></div>
        </div>
        {result.error && <div className="note">{result.error}</div>}
        {!field && <div className="note">No sample-type field found. Add a metadata column marking blanks (e.g. <code>sample_type = blank</code>) and mock communities, or try the <a href="#data" onClick={(e) => { e.preventDefault(); ctx.goto('data'); }}>low-biomass QC example</a>.</div>}
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn primary" disabled={!flagged.length} onClick={remove}>Remove {flagged.length} flagged taxa from the analysis</button>
          {removedNow > 0 && <button className="btn" onClick={() => ctx.setSt({ removedFeatures: [] })}>Restore {removedNow} removed feature{removedNow > 1 ? 's' : ''}</button>}
          <button className="btn" disabled={!field || (!nNeg && !nMock) || controlsExcluded} onClick={excludeControls}>{controlsExcluded ? 'Controls excluded' : 'Exclude controls and mocks from the analysis'}</button>
          <span className="small muted">Both act on every other tab (the Data ▾ chip shows what is applied); this QC view always uses the full data.</span>
        </div>
      </div>

      {result.rows.length > 0 && (
        <>
          <div className="grid2">
            {!proc.isRelative && <div className="card"><LibrarySizes ctx={ctx} proc={proc} types={types} /></div>}
            <div className="card"><ScoreHistogram rows={result.rows} threshold={threshold} method={method} /></div>
          </div>
          <div className="grid2">
            {method !== 'frequency' && <div className="card"><PrevalencePlot rows={result.rows} flagged={new Set(flagged.map((r) => r.taxon))} /></div>}
            {concOk && method !== 'prevalence' && <div className="card"><FrequencyPlot ctx={ctx} proc={proc} types={types} concField={concField} rows={result.rows} flagged={flagged} /></div>}
          </div>
          <div className="card"><ContaminantTable rows={result.rows} overrides={overrides} setOverrides={setOverrides} method={method} /></div>
        </>
      )}
      {nMock > 0 && <div className="card"><MockPanel proc={proc} mocks={proc.samples.map((_, j) => j).filter((j) => types[j] === 'mock')} /></div>}
      {result.rows.length > 0 && (
        <div className="card">
          <div className="figure-head"><h2>Methods text</h2><button className="btn small" onClick={() => navigator.clipboard?.writeText(methodsText)}>Copy</button></div>
          <p style={{ margin: 0 }}>{methodsText}</p>
        </div>
      )}
    </>
  );
}

function LibrarySizes({ ctx, proc, types }: { ctx: Ctx; proc: ReturnType<typeof processDataset>; types: string[] }) {
  const depth = proc.samples.map((_, j) => proc.counts.reduce((a, r) => a + r[j], 0));
  const order = proc.samples.map((_, j) => j).sort((a, b) => depth[a] - depth[b]);
  const W = 520, H = 260, m = { l: 56, r: 10, t: 10, b: 30 };
  const x = lin(0, order.length - 1, m.l, W - m.r);
  const y = lin(0, Math.max(...depth) * 1.05, H - m.b, m.t);
  void ctx;
  return (
    <Figure title="Library sizes by sample type" name="library_sizes" subtitle="Reads per sample, ranked. Negative controls should sit at the bottom; blanks with as many reads as samples point to cross-contamination.">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Library sizes">
        {niceTicks(0, Math.max(...depth)).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 4} y={y(t) + 3} textAnchor="end">{t >= 1000 ? `${t / 1000}k` : t}</text></g>)}
        {order.map((j, k) => <circle key={j} cx={x(k)} cy={y(depth[j])} r={4} fill={TYPE_COLORS[types[j]]} onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[j])}</b> (${types[j] === 'neg' ? 'negative control' : types[j]})<br>${depth[j].toLocaleString()} reads`)} onMouseLeave={hideTip} />)}
        <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={11}>samples ranked by read depth</text>
      </svg>
      <div className="legend"><span><i style={{ background: TYPE_COLORS.sample }} />sample</span><span><i style={{ background: TYPE_COLORS.neg }} />negative control</span><span><i style={{ background: TYPE_COLORS.mock }} />mock</span></div>
    </Figure>
  );
}

function ScoreHistogram({ rows, threshold, method }: { rows: DecontamRow[]; threshold: number; method: DecontamMethod }) {
  const scores = rows.map((r) => (method === 'either' || method === 'both' ? Math.min(r.pFreq ?? 1, r.pPrev ?? 1) : r.p)).filter((v): v is number => v !== null);
  const bins = 25, W = 520, H = 260, m = { l: 40, r: 10, t: 10, b: 30 };
  const counts = new Array(bins).fill(0);
  scores.forEach((s) => counts[Math.min(bins - 1, Math.floor(s * bins))]++);
  const x = lin(0, 1, m.l, W - m.r), y = lin(0, Math.max(...counts, 1) * 1.1, H - m.b, m.t);
  return (
    <Figure title="Score distribution" name="decontam_scores" subtitle="decontam scores near 0 = contaminant-like. A clear low-score mode separated from the rest supports the threshold (dashed).">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Score histogram">
        {niceTicks(0, Math.max(...counts, 1)).map((t) => <g key={t} className="axis"><text x={m.l - 4} y={y(t) + 3} textAnchor="end">{t}</text></g>)}
        {counts.map((c, k) => <rect key={k} x={x(k / bins) + 1} width={x(1 / bins) - x(0) - 2} y={y(c)} height={y(0) - y(c)} fill={(k + 0.5) / bins < threshold ? 'var(--coral)' : 'var(--line-strong)'} rx={2} />)}
        <line x1={x(threshold)} x2={x(threshold)} y1={m.t} y2={H - m.b} stroke="var(--ink)" strokeDasharray="4 3" />
        {[0, 0.25, 0.5, 0.75, 1].map((t) => <text key={t} x={x(t)} y={H - m.b + 14} textAnchor="middle" fontSize={10} style={{ fill: 'var(--muted)' }}>{t}</text>)}
        <text x={(m.l + W) / 2} y={H - 4} textAnchor="middle" fontSize={11}>{method} score</text>
      </svg>
    </Figure>
  );
}

function PrevalencePlot({ rows, flagged }: { rows: DecontamRow[]; flagged: Set<string> }) {
  const W = 520, H = 300, m = { l: 48, r: 12, t: 12, b: 40 };
  const x = lin(0, 1, m.l, W - m.r), y = lin(0, 1, H - m.b, m.t);
  const jit = (s: string, k: number) => ((Array.from(s).reduce((a, c) => a + c.charCodeAt(0) * (k + 7), 0) % 100) / 100 - 0.5) * 0.025;
  return (
    <Figure title="Prevalence: blanks vs samples" name="decontam_prevalence" subtitle="Each dot is a taxon. Contaminants sit to the lower right (present in many blanks, few samples); true taxa to the upper left.">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Prevalence plot">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{t * 100}%</text><text x={m.l - 4} y={y(t) + 3} textAnchor="end">{t * 100}%</text></g>)}
        <line x1={x(0)} y1={y(0)} x2={x(1)} y2={y(1)} stroke="var(--muted)" strokeDasharray="3 3" />
        {rows.map((r) => <circle key={r.taxon} cx={x(r.prevNeg + jit(r.taxon, 1))} cy={y(r.prevSamples + jit(r.taxon, 2))} r={4.5} fill={flagged.has(r.taxon) ? 'var(--coral)' : 'var(--teal)'} fillOpacity={0.75} onMouseMove={(e) => showTip(e, `<b>${esc(r.taxon)}</b><br>in ${fmtPct(r.prevNeg)} of blanks, ${fmtPct(r.prevSamples)} of samples<br>prevalence score ${r.pPrev === null ? '–' : fmtP(r.pPrev)}`)} onMouseLeave={hideTip} />)}
        <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={11}>prevalence in negative controls</text>
        <text transform={`translate(12,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11}>prevalence in samples</text>
      </svg>
      <div className="legend"><span><i style={{ background: 'var(--coral)' }} />flagged contaminant</span><span><i style={{ background: 'var(--teal)' }} />kept</span></div>
    </Figure>
  );
}

function FrequencyPlot({ proc, types, concField, rows, flagged, ctx }: { ctx: Ctx; proc: ReturnType<typeof processDataset>; types: string[]; concField: string; rows: DecontamRow[]; flagged: DecontamRow[] }) {
  const ranked = [...rows].sort((a, b) => (a.pFreq ?? 1) - (b.pFreq ?? 1));
  const [taxon, setTaxon] = useState((flagged[0] ?? ranked[0])?.taxon ?? '');
  const r = rows.find((x) => x.taxon === taxon) ?? ranked[0];
  const idx = proc.samples.map((_, j) => j).filter((j) => types[j] === 'sample');
  const tot = proc.samples.map((_, j) => proc.counts.reduce((a, row) => a + row[j], 0));
  const pts = idx.map((j) => ({ c: Number(ctx.dsAll.metadata[proc.samples[j]]?.[concField]), f: proc.counts[r.index][j] / (tot[j] || 1), s: proc.samples[j] })).filter((p) => p.c > 0 && p.f > 0);
  const W = 520, H = 300, m = { l: 52, r: 12, t: 12, b: 40 };
  const lc = pts.map((p) => Math.log10(p.c)), lf = pts.map((p) => Math.log10(p.f));
  const [cx0, cx1] = [Math.min(...lc), Math.max(...lc)], [fy0, fy1] = [Math.min(...lf), Math.max(...lf)];
  const x = lin(cx0 - 0.1, cx1 + 0.1, m.l, W - m.r), y = lin(fy0 - 0.3, fy1 + 0.3, H - m.b, m.t);
  // fitted lines (log10 scale): contaminant model log f = a − log c ; non-contaminant log f = b
  const a = lf.reduce((s, v, i) => s + v + lc[i], 0) / Math.max(1, lf.length), b = lf.reduce((s, v) => s + v, 0) / Math.max(1, lf.length);
  return (
    <Figure title="Frequency vs DNA concentration" name="decontam_frequency"
      subtitle={<>Contaminants follow the red line (frequency ∝ 1 / DNA concentration); true taxa the flat grey line. Score {r?.pFreq === null ? '–' : fmtP(r?.pFreq ?? 1)}.</>}
      tools={<select className="input" style={{ width: 'auto', maxWidth: 220 }} value={taxon} onChange={(e) => setTaxon(e.target.value)}>{ranked.map((x2) => <option key={x2.taxon} value={x2.taxon}>{trunc(x2.taxon, 28)} ({x2.pFreq === null ? '–' : x2.pFreq.toFixed(3)})</option>)}</select>}>
      {pts.length < 2 ? <p className="muted">Too few samples with this taxon.</p> : (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Frequency plot">
          {niceTicks(cx0 - 0.1, cx1 + 0.1, 4).map((t) => <g key={'x' + t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{(10 ** t).toPrecision(2)}</text></g>)}
          {niceTicks(fy0 - 0.3, fy1 + 0.3, 4).map((t) => <g key={'y' + t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 4} y={y(t) + 3} textAnchor="end">{(10 ** t).toExponential(0)}</text></g>)}
          <line x1={x(cx0 - 0.1)} y1={y(a - (cx0 - 0.1))} x2={x(cx1 + 0.1)} y2={y(a - (cx1 + 0.1))} stroke="var(--coral)" strokeWidth={2} />
          <line x1={x(cx0 - 0.1)} y1={y(b)} x2={x(cx1 + 0.1)} y2={y(b)} stroke="var(--muted)" strokeWidth={2} strokeDasharray="5 4" />
          {pts.map((p) => <circle key={p.s} cx={x(Math.log10(p.c))} cy={y(Math.log10(p.f))} r={4} fill="var(--teal)" fillOpacity={0.8} onMouseMove={(e) => showTip(e, `<b>${esc(p.s)}</b><br>DNA ${p.c} · ${fmtPct(p.f)}`)} onMouseLeave={hideTip} />)}
          <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={11}>DNA concentration ({concField}, log scale)</text>
          <text transform={`translate(12,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11}>relative abundance (log)</text>
        </svg>
      )}
    </Figure>
  );
}

function ContaminantTable({ rows, overrides, setOverrides, method }: { rows: DecontamRow[]; overrides: Record<string, boolean>; setOverrides: (o: Record<string, boolean>) => void; method: DecontamMethod }) {
  const sorted = [...rows].sort((a, b) => (a.p ?? Math.min(a.pFreq ?? 1, a.pPrev ?? 1)) - (b.p ?? Math.min(b.pFreq ?? 1, b.pPrev ?? 1)));
  return (
    <>
      <div className="figure-head">
        <div><h2>Taxa and contaminant scores</h2><p className="lede" style={{ margin: 0 }}>Tick or untick to override a call (e.g. keep a known resident that happens to be in blanks). Method: {method}.</p></div>
        <button className="btn small" onClick={() => download('decontam_scores.tsv', toTsv(['taxon', 'mean_freq', 'prev_n', 'prev_blanks', 'prev_samples', 'p_freq', 'p_prev', 'p', 'contaminant', 'flagged_after_overrides'], rows.map((r) => [r.taxon, r.freq, r.prev, r.prevNeg, r.prevSamples, r.pFreq ?? 'NA', r.pPrev ?? 'NA', r.p ?? 'NA', String(r.contaminant), String(overrides[r.taxon] ?? r.contaminant)])))}>TSV</button>
      </div>
      <div className="scroll" style={{ maxHeight: 420 }}>
        <table className="data">
          <thead><tr><th data-nosort>flag <AllNone onAll={() => setOverrides(Object.fromEntries(rows.map((r) => [r.taxon, true])))} onNone={() => setOverrides(Object.fromEntries(rows.map((r) => [r.taxon, false])))} extra={[{ label: 'auto', on: () => setOverrides({}), title: 'Back to the automatic calls' }]} /></th><th>Taxon</th><th>mean rel.</th><th>in blanks</th><th>in samples</th><th>freq. score</th><th>prev. score</th><th>score</th></tr></thead>
          <tbody>{sorted.map((r) => {
            const on = overrides[r.taxon] ?? r.contaminant;
            return (
              <tr key={r.taxon} className={on ? 'sel' : ''}>
                <td><input type="checkbox" checked={on} onChange={(e) => setOverrides({ ...overrides, [r.taxon]: e.target.checked })} aria-label={`Flag ${r.taxon}`} />{overrides[r.taxon] !== undefined && <span className="small muted"> manual</span>}</td>
                <td><b>{trunc(r.taxon, 34)}</b></td><td>{fmtPct(r.freq)}</td><td>{fmtPct(r.prevNeg)}</td><td>{fmtPct(r.prevSamples)}</td>
                <td>{r.pFreq === null ? '–' : r.pFreq.toFixed(3)}</td><td>{r.pPrev === null ? '–' : r.pPrev.toFixed(3)}</td><td style={{ fontWeight: on ? 700 : 400 }}>{r.p === null ? '–' : r.p.toFixed(3)}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </>
  );
}

function MockPanel({ proc, mocks }: { proc: ReturnType<typeof processDataset>; mocks: number[] }) {
  const [preset, setPreset] = useState<'zymo' | 'custom'>('zymo');
  const [custom, setCustom] = useState('Bacillus=0.174\nEnterococcus=0.099\nEscherichia-Shigella=0.101\nLactobacillus=0.184\nListeria=0.141\nPseudomonas=0.042\nSalmonella=0.104\nStaphylococcus=0.155');
  const expected = preset === 'zymo' ? ZYMO_D6300 : Object.fromEntries(custom.split(/\n|,/).map((l) => l.split(/[=:\t]/)).filter((p) => p.length === 2 && !isNaN(Number(p[1]))).map(([k, v]) => [k.trim(), Number(v)]));
  const res = mockQC(proc, mocks, expected);
  const keys = Object.keys(expected);
  const W = 640, bw = 46, gap = 18, m = { l: 40, t: 10, b: 60 };
  const H = 300;
  const y = lin(0, 1, H - m.b, m.t);
  const cols = [{ label: 'expected', comp: Object.fromEntries(keys.map((k) => [k, (res[0]?.expected[k] ?? 0)])), other: 0 }, ...res.map((r) => ({ label: r.sample, comp: r.observed, other: r.unexpectedShare }))];
  return (
    <Figure title="Mock communities (positive controls)" name="mock_qc"
      subtitle={<>Observed composition of each mock vs its expected composition at {proc.rank.toLowerCase()} level. Grey = abundance from taxa not in the mock (contamination or cross-talk). {preset === 'zymo' ? 'Expected: ZymoBIOMICS Microbial Community Standard D6300, theoretical 16S composition (8 bacteria).' : 'Expected: your list.'}</>}
      tools={<Seg value={preset} options={[{ value: 'zymo', label: 'ZymoBIOMICS D6300' }, { value: 'custom', label: 'Custom' }]} onChange={setPreset} />}
      onCsv={() => download('mock_qc.tsv', toTsv(['sample', 'detected', 'expected_taxa', 'unexpected_share', 'bray_curtis_to_expected'], res.map((r) => [r.sample, r.detected, keys.length, r.unexpectedShare, r.bc])))}>
      {preset === 'custom' && <textarea className="input" rows={4} value={custom} onChange={(e) => setCustom(e.target.value)} style={{ marginBottom: 8 }} />}
      <div className="split">
        <svg viewBox={`0 0 ${Math.max(W, m.l + cols.length * (bw + gap) + 20)} ${H}`} role="img" aria-label="Mock community composition">
          {[0, 0.5, 1].map((t) => <g key={t} className="axis"><text x={m.l - 4} y={y(t) + 3} textAnchor="end">{t * 100}%</text><line className="gridline" x1={m.l} x2={m.l + cols.length * (bw + gap)} y1={y(t)} y2={y(t)} /></g>)}
          {cols.map((c, k) => {
            let acc = 0;
            const x0 = m.l + 8 + k * (bw + gap);
            return (
              <g key={c.label}>
                {keys.map((t, i) => { const v = c.comp[t] ?? Object.entries(c.comp).find(([kk]) => kk.toLowerCase() === t.toLowerCase())?.[1] ?? 0; const a0 = acc; acc += v; return <rect key={t} x={x0} width={bw} y={y(acc)} height={y(a0) - y(acc)} fill={TAXON_COLORS[i % TAXON_COLORS.length]} onMouseMove={(e) => showTip(e, `<b>${esc(t)}</b><br>${esc(c.label)}: ${fmtPct(v)}`)} onMouseLeave={hideTip} />; })}
                <rect x={x0} width={bw} y={y(acc + c.other)} height={y(acc) - y(acc + c.other)} fill={OTHER_COLOR} onMouseMove={(e) => showTip(e, `<b>unexpected taxa</b><br>${esc(c.label)}: ${fmtPct(c.other)}`)} onMouseLeave={hideTip} />
                <text transform={`translate(${x0 + bw / 2},${H - m.b + 12}) rotate(-35)`} textAnchor="end" fontSize={10} fontWeight={k === 0 ? 700 : 400}>{trunc(c.label, 14)}</text>
              </g>
            );
          })}
        </svg>
        <table className="data">
          <thead><tr><th>Mock</th><th>detected</th><th>unexpected share</th><th>BC to expected</th></tr></thead>
          <tbody>{res.map((r) => <tr key={r.sample}><td><b>{r.sample}</b></td><td>{r.detected}/{keys.length}</td><td style={{ color: r.unexpectedShare > 0.01 ? 'var(--coral)' : undefined }}>{fmtPct(r.unexpectedShare)}</td><td>{r.bc.toFixed(3)}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="legend">{keys.map((k, i) => <span key={k}><i style={{ background: TAXON_COLORS[i % TAXON_COLORS.length] }} />{k}</span>)}<span><i style={{ background: OTHER_COLOR }} />unexpected</span></div>
    </Figure>
  );
}
