// Mapping & assembly QC: breadth-of-coverage detection filter, length normalisation, mapping rates and QUAST statistics.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { featureLengths, isQuast, parseBreadthTable, parseMappingStats, parseQuast } from '../../lib/core/coverage';
import { parseGrid } from '../../lib/core/parse';
import { magsExample } from '../../data/mags';
import { download, toTsv } from '../../lib/io/export';
import { mannWhitney, quantile } from '../../lib/stats/stats';
import { Field, Figure, Seg, esc, fmtP, fmtPct, hideTip, lin, showTip, trunc } from '../../ui';

const BREADTHS = [0, 0.1, 0.25, 0.5, 0.7, 0.75, 0.9];

export default function MappingQC({ ctx }: { ctx: Ctx }) {
  const { dsAll, st } = ctx;
  const [err, setErr] = useState('');
  const upload = async (f: File) => {
    setErr('');
    try {
      const g = parseGrid(await f.text());
      if (isQuast(g)) ctx.patchDataset({ ...dsAll, assembly: { ...(dsAll.assembly ?? {}), ...parseQuast(g) } });
      else if (g.header.slice(1).some((h) => dsAll.samples.includes(h.replace(/ Covered Fraction$/, '').replace(/\.(sorted|bam)$/i, ''))) && g.rows.some((r) => dsAll.features.includes(r[0]))) ctx.patchDataset({ ...dsAll, coverage: parseBreadthTable(g, dsAll) });
      else ctx.patchDataset({ ...dsAll, mapping: { ...(dsAll.mapping ?? {}), ...parseMappingStats(g) } });
    } catch (e) { setErr((e as Error).message); }
  };
  const lengths = useMemo(() => featureLengths(dsAll), [dsAll]);
  const has = { breadth: !!dsAll.coverage?.breadth, mapping: !!dsAll.mapping && Object.keys(dsAll.mapping).length > 0, assembly: !!dsAll.assembly && Object.keys(dsAll.assembly).length > 0 };
  const addToMetadata = () => {
    const md = { ...dsAll.metadata };
    const fields = new Set(dsAll.metaFields);
    for (const s of dsAll.samples) {
      const row = { ...(md[s] ?? {}) };
      const m = dsAll.mapping?.[s];
      if (m?.rate !== undefined) { row.qc_mapping_rate = m.rate.toFixed(4); fields.add('qc_mapping_rate'); }
      if (m?.total !== undefined) { row.qc_reads_total = String(m.total); fields.add('qc_reads_total'); }
      for (const [k, v] of Object.entries(dsAll.assembly?.[s] ?? {})) { row[`qc_assembly_${k}`] = String(v); fields.add(`qc_assembly_${k}`); }
      md[s] = row;
    }
    ctx.patchDataset({ ...dsAll, metadata: md, metaFields: [...fields] });
  };
  return (
    <>
      <div className="card">
        <h2>Mapping &amp; assembly QC</h2>
        <p className="lede">Read-mapping and assembly information for metagenomes: a <b>breadth-of-coverage</b> detection filter (a contig, vOTU or genome only counts as present when reads cover enough of its length; a few reads on a conserved region are not a detection), length normalisation, mapping rates and assembly statistics. Add files here or on the Data › Load page: CoverM output with <code>-m count covered_fraction length</code> (or a covered-fraction table), a mapping-rate table (samtools flagstat summary, MultiQC general stats, or sample/total/mapped columns) and QUAST <code>report.tsv</code>.</p>
        <div className="row" style={{ alignItems: 'center' }}>
          <label className="btn small"><input type="file" accept=".tsv,.csv,.txt" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />Add breadth / mapping / QUAST table…</label>
          <button className="btn small" onClick={() => ctx.loadDataset(magsExample())}>Load the MAG example (with coverage, mapping and QUAST)</button>
          {(has.mapping || has.assembly) && <button className="btn small" onClick={addToMetadata} title="Adds qc_* fields so they can be used as covariates in design formulas">Add QC metrics to the metadata</button>}
        </div>
        {err && <div className="note">{err}</div>}
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', marginTop: 8 }}>
          <Field label="Detection: minimum breadth of coverage" hint="Common thresholds: ≥ 0.7–0.75 for vOTUs (MIUViG / Roux et al.), ≥ 0.5 for genomes (inStrain). Needs breadth information.">
            <select value={st.minBreadth ?? 0} disabled={!has.breadth} onChange={(e) => ctx.setSt({ minBreadth: +e.target.value || undefined })}>{BREADTHS.map((b) => <option key={b} value={b}>{b ? `${Math.round(b * 100)}% of the length` : 'off'}</option>)}</select>
          </Field>
          <Field label="Length normalisation" hint="Divide counts by feature length (reads per kb), so long genomes or contigs do not look more abundant than they are">
            <select value={st.lengthNorm ? 'on' : 'off'} disabled={!lengths} onChange={(e) => ctx.setSt({ lengthNorm: e.target.value === 'on' || undefined })}><option value="off">off (read counts)</option><option value="on">reads per kb of feature length</option></select>
          </Field>
        </div>
        {!has.breadth && <p className="small muted">No breadth of coverage in this table: the detection filter is unavailable, so any read counts as a detection.</p>}
      </div>
      {has.breadth && <BreadthView ctx={ctx} />}
      {has.mapping && <PerSample ctx={ctx} title="Mapping rate" name="mapping_rate" values={(s) => dsAll.mapping?.[s]?.rate} pct note="Share of each sample's reads that mapped to the reference (contigs, MAGs or vOTUs). Low rates mean the table describes only part of the community; differences between groups can bias comparisons." />}
      {has.assembly && <AssemblyView ctx={ctx} />}
    </>
  );
}

function BreadthView({ ctx }: { ctx: Ctx }) {
  const { dsAll, st } = ctx;
  const B = dsAll.coverage!.breadth!;
  const thr = st.minBreadth ?? 0;
  const stats = useMemo(() => {
    const pts: { b: number; c: number; f: string; s: string }[] = [];
    const before = dsAll.samples.map(() => 0), after = dsAll.samples.map(() => 0);
    let readsAll = 0, readsDropped = 0;
    dsAll.counts.forEach((row, i) => row.forEach((c, j) => {
      if (c <= 0) return;
      const b = B[i]?.[j];
      before[j]++;
      readsAll += c;
      if (!Number.isFinite(b) || b >= thr) after[j]++; else readsDropped += c;
      if (Number.isFinite(b) && pts.length < 6000) pts.push({ b, c, f: dsAll.features[i], s: dsAll.samples[j] });
    }));
    return { pts, before, after, readsAll, readsDropped };
  }, [dsAll, B, thr]);
  const W = 560, H = 300, m = { l: 54, r: 14, t: 12, b: 40 };
  const maxC = Math.max(1, ...stats.pts.map((p) => p.c));
  const x = lin(0, 1, m.l, W - m.r), y = (c: number) => lin(0, Math.log10(maxC + 1), H - m.b, m.t)(Math.log10(c + 1));
  const lost = stats.before.reduce((a, b) => a + b, 0) - stats.after.reduce((a, b) => a + b, 0);
  return (
    <div className="card">
      <Figure title="Breadth of coverage vs read count" name="breadth_vs_reads"
        subtitle={<>Each dot is a feature with reads in a sample. Spurious detections sit on the left: reads piled on a small part of the sequence. {thr ? <>With the {Math.round(thr * 100)}% threshold, <b>{lost.toLocaleString()}</b> of {stats.before.reduce((a, b) => a + b, 0).toLocaleString()} detections ({fmtPct(lost / Math.max(1, stats.before.reduce((a, b) => a + b, 0)))}) and {fmtPct(stats.readsDropped / Math.max(1, stats.readsAll))} of the reads are set to zero.</> : 'No threshold set: every read counts as a detection.'}</>}
        onCsv={() => download('detections_per_sample.tsv', toTsv(['sample', 'detected_any_reads', 'detected_after_breadth_filter'], dsAll.samples.map((s, j) => [s, stats.before[j], stats.after[j]])))}>
        <div className="split">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Breadth of coverage vs reads">
            {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{t * 100}%</text></g>)}
            {[1, 10, 100, 1000, 1e4, 1e5, 1e6].filter((t) => t <= maxC * 1.2).map((t) => <g key={t} className="axis"><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t >= 1000 ? `${t / 1000}k` : t}</text></g>)}
            <text x={(m.l + W) / 2} y={H - 4} textAnchor="middle" fontSize={11}>breadth of coverage</text>
            <text transform={`translate(12,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11}>reads (log)</text>
            {stats.pts.map((p, k) => <circle key={k} cx={x(p.b)} cy={y(p.c)} r={2} fill={p.b < thr ? '#E11D48' : '#0F766E'} fillOpacity={0.45}
              onMouseMove={(e) => showTip(e, `<b>${esc(p.f)}</b> in ${esc(p.s)}<br>${p.c.toLocaleString()} reads · ${fmtPct(p.b)} covered`)} onMouseLeave={hideTip} />)}
            {thr > 0 && <line x1={x(thr)} x2={x(thr)} y1={m.t} y2={H - m.b} stroke="#E11D48" strokeDasharray="4 3" />}
          </svg>
          <div className="small">
            <table className="data"><thead><tr><th>Sample</th><th>detected</th><th>after filter</th></tr></thead>
              <tbody>{dsAll.samples.slice(0, 60).map((s, j) => <tr key={s}><td>{trunc(s, 18)}</td><td>{stats.before[j]}</td><td style={{ color: stats.after[j] < stats.before[j] ? 'var(--coral)' : undefined }}>{stats.after[j]}</td></tr>)}</tbody></table>
          </div>
        </div>
      </Figure>
    </div>
  );
}

function PerSample({ ctx, title, name, values, pct, note }: { ctx: Ctx; title: string; name: string; values: (s: string) => number | undefined; pct?: boolean; note: string }) {
  const { proc, levels, groups, st } = ctx;
  const v = proc.samples.map((s) => values(s) ?? NaN);
  const ok = v.filter(Number.isFinite);
  if (!ok.length) return null;
  const test = ctx.idxA.length && ctx.idxB.length ? mannWhitney(ctx.idxA.map((j) => v[j]).filter(Number.isFinite), ctx.idxB.map((j) => v[j]).filter(Number.isFinite)) : null;
  const lo = Math.min(...ok), hi = Math.max(...ok);
  const W = Math.max(380, 100 + levels.length * 110), H = 260, m = { l: 64, r: 10, t: 12, b: 36 };
  const y = lin(pct ? Math.max(0, lo - 0.05) : lo - (hi - lo) * 0.08, pct ? Math.min(1, hi + 0.05) : hi + (hi - lo) * 0.08, H - m.b, m.t);
  const bandW = (W - m.l - m.r) / Math.max(1, levels.length);
  const fmt = (x: number) => (pct ? fmtPct(x) : x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1000 ? `${(x / 1000).toFixed(1)}k` : x.toFixed(1));
  return (
    <div className="card">
      <Figure title={title} name={name} subtitle={<>{note} Wilcoxon {st.groupB} vs {st.groupA}: p = {fmtP(test?.p ?? NaN)}.</>}
        onCsv={() => download(`${name}.tsv`, toTsv(['sample', 'group', name], proc.samples.map((s, j) => [s, ctx.sampleGroup(j), v[j]])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} style={{ maxWidth: W }}>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => { const val = (pct ? Math.max(0, lo - 0.05) : lo - (hi - lo) * 0.08) + t * ((pct ? Math.min(1, hi + 0.05) : hi + (hi - lo) * 0.08) - (pct ? Math.max(0, lo - 0.05) : lo - (hi - lo) * 0.08)); return <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(val)} y2={y(val)} /><text x={m.l - 6} y={y(val) + 4} textAnchor="end">{fmt(val)}</text></g>; })}
          {levels.map((l, k) => {
            const idx = (groups.get(l) ?? []).filter((j) => Number.isFinite(v[j]));
            if (!idx.length) return null;
            const vals = idx.map((j) => v[j]);
            const cx = m.l + bandW * (k + 0.5), col = ctx.groupColor(l), med = quantile(vals, 0.5);
            return <g key={l}>
              <line x1={cx - 26} x2={cx + 26} y1={y(med)} y2={y(med)} stroke={col} strokeWidth={2.5} />
              {idx.map((j, t) => <circle key={j} cx={cx + ((t * 37) % 40) - 20} cy={y(v[j])} r={3.2} fill={col} fillOpacity={0.8} onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[j])}</b><br>${fmt(v[j])}`)} onMouseLeave={hideTip} />)}
              <text x={cx} y={H - m.b + 18} textAnchor="middle" fontSize={12}>{trunc(l, 16)}</text>
            </g>;
          })}
        </svg>
      </Figure>
    </div>
  );
}

function AssemblyView({ ctx }: { ctx: Ctx }) {
  const A = ctx.dsAll.assembly!;
  const metrics = [...new Set(Object.values(A).flatMap((r) => Object.keys(r)))];
  const [metric, setMetric] = useState(metrics.includes('N50') ? 'N50' : metrics[0]);
  const matched = ctx.proc.samples.filter((s) => A[s]).length;
  return (
    <>
      <div className="card" style={{ paddingBottom: 6 }}>
        <div className="row" style={{ alignItems: 'center' }}><b>Assembly statistics (QUAST)</b><span className="small muted">{matched} of {ctx.proc.samples.length} samples matched</span><Seg value={metric} options={metrics.slice(0, 8)} onChange={setMetric} /></div>
      </div>
      <PerSample ctx={ctx} title={`Assembly ${metric}`} name={`assembly_${metric}`} values={(s) => A[s]?.[metric]}
        note="Per-sample assembly statistic. Assembly quality often tracks sequencing depth and community complexity; when it differs between groups, add it as a covariate (button above) before comparing groups." />
    </>
  );
}
