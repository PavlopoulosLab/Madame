// Mapping & assembly QC: breadth-of-coverage detection filter, length normalisation, mapping rates and QUAST statistics.
import { openTutorial } from '../data/tutorials';
import { useMemo, useState, type ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { featureLengths, isQuast, parseBreadthTable, parseMappingStats, parseQuast, withoutLength } from '../../lib/core/coverage';
import { parseGrid } from '../../lib/core/parse';
import { download, toTsv } from '../../lib/io/export';
import { mannWhitney, quantile } from '../../lib/stats/stats';
import { fileMessage, readFile } from '../../lib/core/files';
import { levelName } from '../explore/names';
import { About, Empty, Field, Figure, esc, fmtP, fmtPct, hideTip, lin, showTip, trunc, PHONE_W, useNarrow, useRowCap, FileButton } from '../../ui';
import { FormatPreview } from '../data/FormatPreview';

const BREADTHS = [0, 0.1, 0.25, 0.5, 0.7, 0.75, 0.9];

/** A file about other samples would be taken and then show nothing. */
function ofSamples<T extends object>(read: T, samples: string[]): T {
  if (samples.some((s) => s in read)) return read;
  throw new Error(`No row or column has the name of a loaded sample (found ${Object.keys(read).slice(0, 3).join(', ') || 'none'}). Check that both tables use the same sample IDs.`);
}

export default function MappingQC({ ctx }: { ctx: Ctx }) {
  const { dsAll, st } = ctx;
  const [err, setErr] = useState('');
  const upload = async (f: File) => {
    setErr('');
    try {
      const g = parseGrid(await readFile(f, 'grid'));
      if (isQuast(g)) ctx.patchDataset({ ...dsAll, assembly: { ...(dsAll.assembly ?? {}), ...ofSamples(parseQuast(g), dsAll.samples) } });
      else if (g.header.slice(1).some((h) => dsAll.samples.includes(h.replace(/ Covered Fraction$/, '').replace(/\.(sorted|bam)$/i, ''))) && g.rows.some((r) => dsAll.features.includes(r[0]))) ctx.patchDataset({ ...dsAll, coverage: parseBreadthTable(g, dsAll) });
      else ctx.patchDataset({ ...dsAll, mapping: { ...(dsAll.mapping ?? {}), ...ofSamples(parseMappingStats(g), dsAll.samples) } });
    } catch (e) { setErr(fileMessage(f, e)); }
  };
  const lengths = useMemo(() => featureLengths(dsAll), [dsAll]);
  const noLength = useMemo(() => withoutLength(dsAll), [dsAll]);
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
  const file = (label: string, primary: boolean) => <FileButton kind="grid" hint={<FormatPreview place="mapping" />} className={'btn' + (primary ? ' primary' : '')} onFiles={([f]) => upload(f)}>{label}</FileButton>;
  const example = <button className="btn" onClick={() => void ctx.requestWorkspace(openTutorial('mags', 'mapping'))}>Load the genome example</button>;
  const any = has.breadth || has.mapping || has.assembly;
  const lengthNorm = <>
    <select aria-label="Length normalisation" value={st.lengthNorm ? 'on' : 'off'} disabled={!lengths} onChange={(e) => ctx.setSt({ lengthNorm: e.target.value === 'on' || undefined })}><option value="off">Not divided by length</option><option value="on">Reads per kb of length</option></select>
    {st.lengthNorm && noLength.length > 0 && <span className="small muted">{noLength.length === 1 ? '1 feature has no known length, so it is left out' : `${noLength.length.toLocaleString('en')} features have no known length, so they are left out`} ({noLength.slice(0, 3).join(', ')}{noLength.length > 3 ? ' …' : ''}).</span>}
  </>;
  const about = <About title="Which files work">
    <p>Coverage: CoverM output with <code>-m count covered_fraction length</code>, or a table of covered fractions. Mapping: the flagstat table or the general statistics of MultiQC, or columns for sample, total and mapped reads. Assembly: QUAST <code>report.tsv</code>.</p>
    <p>A contig, vOTU or genome counts as present only when reads cover enough of its length, because a few reads on a conserved region are not a detection. Common thresholds are 70 to 75% for vOTUs (MIUViG, Roux et al.) and 50% for genomes (inStrain).</p>
    <p>Length normalisation divides the counts by the length of the feature (reads per kb), so that long genomes or contigs do not look more abundant than they are. A feature whose length is unknown is left out while it is on, and values that a tool already divided by length (CoverM mean coverage, RPKM, TPM) are never divided again.</p>
  </About>;
  return (
    <>
      {has.breadth && <BreadthView ctx={ctx} lengthNorm={lengthNorm} />}
      {(has.mapping || has.assembly) && <section className="card grid2">
        {has.mapping && <PerSample ctx={ctx} title="Reads that map to the reference" name="mapping_rate" values={(s) => dsAll.mapping?.[s]?.rate} pct note="At a low rate, the table describes only part of the community." />}
        {has.assembly && <AssemblyView ctx={ctx} />}
      </section>}
      <section className="card">
        <h2>{any ? 'Add or replace files' : 'Add coverage, mapping or assembly tables'}</h2>
        {any ? <p className="lede">{has.mapping || has.assembly ? 'When mapping or assembly differs between the groups, add the metrics to the metadata and use them as covariates.' : 'MADAME recognises coverage, mapping and QUAST tables by their columns.'}</p>
          : <Empty text="The loaded data have no coverage of the reference, so any read counts as a detection.">{file('Add a table', true)}{example}</Empty>}
        {any && <div className="row">{file('Add a table', false)}{(has.mapping || has.assembly) && <button className="btn" onClick={addToMetadata}>Add the metrics to the metadata</button>}{example}</div>}
        {err && <p className="note" role="alert">{err}</p>}
        {!has.breadth && lengths && <div className="fields"><Field label="Length normalisation">{lengthNorm}</Field></div>}
        {about}
      </section>
    </>
  );
}

function BreadthView({ ctx, lengthNorm }: { ctx: Ctx; lengthNorm: ReactNode }) {
  const narrow = useNarrow();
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
      if (Number.isFinite(b)) pts.push({ b, c, f: dsAll.features[i], s: dsAll.samples[j] });
    }));
    const step = Math.ceil(pts.length / 6000); // more dots than that slow the page down: every second, third … is drawn
    return { pts: step > 1 ? pts.filter((_, k) => k % step === 0) : pts, all: pts.length, before, after, readsAll, readsDropped };
  }, [dsAll, B, thr]);
  const W = narrow ? PHONE_W : 640, H = narrow ? 300 : 340, m = { l: 58, r: 14, t: 12, b: 44 };
  const maxC = Math.max(1, ...stats.pts.map((p) => p.c));
  const some = stats.pts.length < stats.all ? ` ${stats.pts.length.toLocaleString('en')} of ${stats.all.toLocaleString('en')} dots are drawn.` : '';
  const { shown, note: more } = useRowCap(dsAll.samples, { first: 200 });
  const x = lin(0, 1, m.l, W - m.r), y = (c: number) => lin(0, Math.log10(maxC + 1), H - m.b, m.t)(Math.log10(c + 1));
  const lost = stats.before.reduce((a, b) => a + b, 0) - stats.after.reduce((a, b) => a + b, 0);
  const detections = stats.before.reduce((a, b) => a + b, 0);
  return (
    <section className="card">
      <Figure title={thr ? `${lost.toLocaleString('en-US')} of ${detections.toLocaleString('en-US')} detections are removed` : 'Every read counts as a detection'} name="breadth_vs_reads"
        subtitle={thr ? `These ${fmtPct(lost / Math.max(1, detections))} cover less than ${Math.round(thr * 100)}% of the sequence and hold ${fmtPct(stats.readsDropped / Math.max(1, stats.readsAll))} of the reads. Each dot is a feature in one sample.${some}` : `Each dot is a feature in one sample.${some} Choose a minimum coverage to remove features whose reads pile up on a small part of the sequence.`}
        tools={<>
          <select aria-label="Minimum breadth of coverage" value={thr} onChange={(e) => ctx.setSt({ minBreadth: +e.target.value || undefined })}>{BREADTHS.map((b) => <option key={b} value={b}>{b ? `At least ${Math.round(b * 100)}% covered` : 'Any coverage'}</option>)}</select>
          {lengthNorm}
        </>}
        onCsv={() => download('detections_per_sample.tsv', toTsv(['sample', 'detected_any_reads', 'detected_after_breadth_filter'], dsAll.samples.map((s, j) => [s, stats.before[j], stats.after[j]])))}>
        <div className="split">
          <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Breadth of coverage vs reads">
            {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{t * 100}%</text></g>)}
            {[1, 10, 100, 1000, 1e4, 1e5, 1e6].filter((t) => t <= maxC * 1.2).map((t) => <g key={t} className="axis"><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t >= 1e6 ? `${t / 1e6}M` : t >= 1000 ? `${t / 1000}k` : t}</text></g>)}
            <text x={(m.l + W) / 2} y={H - 4} textAnchor="middle" fontSize={12}>Breadth of coverage</text>
            <text transform={`translate(12,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>Reads (log scale)</text>
            {stats.pts.map((p, k) => <circle key={k} cx={x(p.b)} cy={y(p.c)} r={2} fill={p.b < thr ? 'var(--coral)' : 'var(--teal)'} fillOpacity={0.45}
              onMouseMove={(e) => showTip(e, `<b>${esc(p.f)}</b> in ${esc(p.s)}<br>${p.c.toLocaleString('en')} reads, ${fmtPct(p.b)} covered`)} onMouseLeave={hideTip} />)}
            {thr > 0 && <line x1={x(thr)} x2={x(thr)} y1={m.t} y2={H - m.b} stroke="var(--coral)" strokeDasharray="4 3" />}
          </svg>
          <div className="scroll">
            <table className="data"><thead><tr><th>Sample</th><th>Features detected</th><th>After the filter</th></tr></thead>
              <tbody>{shown.map((s, j) => <tr key={s}><td>{s}</td><td>{stats.before[j]}</td><td>{stats.after[j]}</td></tr>)}</tbody></table>
            {more}
          </div>
        </div>
      </Figure>
    </section>
  );
}

function PerSample({ ctx, title, name, values, pct, note, tools }: { ctx: Ctx; title: string; name: string; values: (s: string) => number | undefined; pct?: boolean; note: string; tools?: ReactNode }) {
  const narrow = useNarrow();
  const { proc, levels, groups, st } = ctx;
  const v = proc.samples.map((s) => values(s) ?? NaN);
  const ok = v.filter(Number.isFinite);
  if (!ok.length) return null;
  const test = ctx.idxA.length && ctx.idxB.length ? mannWhitney(ctx.idxA.map((j) => v[j]).filter(Number.isFinite), ctx.idxB.map((j) => v[j]).filter(Number.isFinite)) : null;
  const lo = Math.min(...ok), hi = Math.max(...ok);
  const W = narrow ? Math.max(PHONE_W, 74 + levels.length * 66) : Math.max(380, 100 + levels.length * 110), H = 260, m = { l: 64, r: 10, t: 12, b: 36 };
  const y = lin(pct ? Math.max(0, lo - 0.05) : lo - (hi - lo) * 0.08, pct ? Math.min(1, hi + 0.05) : hi + (hi - lo) * 0.08, H - m.b, m.t);
  const bandW = (W - m.l - m.r) / Math.max(1, levels.length);
  const fmt = (x: number) => (pct ? fmtPct(x) : x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1000 ? `${(x / 1000).toFixed(1)}k` : x.toFixed(1));
  return (
      <Figure title={title} name={name} tools={tools} subtitle={note + (test ? ` ${st.groupB} against ${st.groupA}: p = ${fmtP(test.p)} (Wilcoxon).` : '')}
        onCsv={() => download(`${name}.tsv`, toTsv(['sample', 'group', name], proc.samples.map((s, j) => [s, ctx.sampleGroup(j), v[j]])))}>
        <svg viewBox={`0 0 ${W} ${H}`} className={narrow && W <= PHONE_W ? 'fit-plot' : undefined} width={W} role="img" aria-label={title}>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => { const val = (pct ? Math.max(0, lo - 0.05) : lo - (hi - lo) * 0.08) + t * ((pct ? Math.min(1, hi + 0.05) : hi + (hi - lo) * 0.08) - (pct ? Math.max(0, lo - 0.05) : lo - (hi - lo) * 0.08)); return <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(val)} y2={y(val)} /><text x={m.l - 6} y={y(val) + 4} textAnchor="end">{fmt(val)}</text></g>; })}
          {levels.map((l, k) => {
            const idx = (groups.get(l) ?? []).filter((j) => Number.isFinite(v[j]));
            if (!idx.length) return null;
            const vals = idx.map((j) => v[j]);
            const cx = m.l + bandW * (k + 0.5), col = ctx.groupColor(l), med = quantile(vals, 0.5);
            return <g key={l}>
              <line x1={cx - 26} x2={cx + 26} y1={y(med)} y2={y(med)} stroke={col} strokeWidth={2.5} />
              {idx.map((j, t) => <circle key={j} cx={cx + ((t * 37) % 40) - 20} cy={y(v[j])} r={3.2} fill={col} fillOpacity={0.8} onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[j])}</b><br>${fmt(v[j])}`)} onMouseLeave={hideTip} />)}
              <text x={cx} y={H - m.b + 18} textAnchor="middle" fontSize={12}>{trunc(levelName(l), narrow ? Math.floor(bandW / 6.5) : 16)}</text>
            </g>;
          })}
        </svg>
      </Figure>
  );
}

function AssemblyView({ ctx }: { ctx: Ctx }) {
  const A = ctx.dsAll.assembly!;
  const metrics = [...new Set(Object.values(A).flatMap((r) => Object.keys(r)))];
  const [chosen, setMetric] = useKept('view assembly statistic', ''), metric = metrics.includes(chosen) ? chosen : metrics.includes('N50') ? 'N50' : metrics[0];
  const matched = ctx.proc.samples.filter((s) => A[s]).length, total = ctx.proc.samples.length;
  return <PerSample ctx={ctx} title={`Assembly ${metric}`} name={`assembly_${metric}`} values={(s) => A[s]?.[metric]}
    tools={<select aria-label="Assembly statistic" value={metric} onChange={(e) => setMetric(e.target.value)}>{metrics.map((m) => <option key={m} value={m}>{m}</option>)}</select>}
    note={`From QUAST${matched < total ? `, for ${matched} of ${total} samples` : ''}. Assembly quality often follows sequencing depth and community complexity.`} />;
}
