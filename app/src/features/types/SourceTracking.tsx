// Microbial source tracking with FEAST (Shenhav et al. 2019; port of the FEAST R package): what fraction of each sink
// community comes from each source (or from an unknown source)? E.g. reagent blanks → samples (contamination),
// mother's skin/vagina/stool → infant gut, soil/water → host.
import { useEffect, useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { categoricalFields } from '../../lib/core/process';
import { lowBiomassDataset } from '../../data/lowbiomass';
import { download, toTsv } from '../../lib/io/export';
import { Figure, OTHER_COLOR, TAXON_COLORS, TaskProgress, esc, fmtPct, hideTip, showTip, trunc, AllNone } from '../../ui';
import { idOf, useTask } from '../../workers/useTask';

export default function SourceTracking({ ctx }: { ctx: Ctx }) {
  const { ds, proc } = ctx;
  const cats = categoricalFields(ds);
  const guess = cats.find((f) => /sample_type|source|sink|type|env|body|site/i.test(f)) ?? cats[0] ?? '';
  const [field, setField] = useState(guess);
  // a new dataset brings new fields: fall back to the best guess
  useEffect(() => { if (!cats.includes(field)) setField(guess); }, [cats.join('|'), guess]);
  const levels = useMemo(() => [...new Set(proc.samples.map((s) => ds.metadata[s]?.[field] ?? ''))].filter(Boolean).sort(), [proc, ds, field]);
  const [srcLv, setSrcLv] = useState<string[]>(() => levels.filter((l) => /blank|control|negative|kit|source|mother|soil/i.test(l)).slice(0, 3));
  const [sinkLv, setSinkLv] = useState<string>(() => levels.find((l) => /^sample$|sink|infant|stool|gut/i.test(l)) ?? levels.find((l) => !srcLv.includes(l)) ?? '');
  // when the levels change (new field or new data), choose sources and sinks again
  useEffect(() => {
    const src = levels.filter((l) => /blank|control|negative|kit|source|mother|soil/i.test(l)).slice(0, 3);
    setSrcLv((cur) => (cur.length && cur.every((l) => levels.includes(l)) ? cur : src));
    setSinkLv((cur) => (cur && levels.includes(cur) ? cur : levels.find((l) => /^sample$|sink|infant|stool|gut/i.test(l)) ?? levels.find((l) => !src.includes(l)) ?? ''));
  }, [levels.join('|')]);
  const sources = proc.samples.map((s, j) => j).filter((j) => srcLv.includes(ds.metadata[proc.samples[j]]?.[field] ?? ''));
  const sinks = proc.samples.map((s, j) => j).filter((j) => (ds.metadata[proc.samples[j]]?.[field] ?? '') === sinkLv);
  // FEAST works on raw counts: use the analysed samples' feature-level counts
  const task = useTask('feast', () => {
    if (!sources.length || !sinks.length) return null;
    const idx = proc.samples.map((s) => ds.samples.indexOf(s));
    const counts = ds.counts.map((r) => idx.map((j) => Math.round(r[j])));
    return { counts, sources, sinks, seed: 1 };
  }, JSON.stringify([idOf(ds), idOf(proc), field, srcLv, sinkLv]), { auto: false });
  const res = task.data;
  // aggregate per source level (field value)
  const agg = useMemo(() => {
    if (!res) return null;
    const lvls = srcLv;
    return res.map((row) => {
      const by = lvls.map((l) => sources.reduce((s, j, k) => s + ((ds.metadata[proc.samples[j]]?.[field] ?? '') === l ? row[k] : 0), 0));
      return { by, unknown: row[sources.length] };
    });
  }, [res, srcLv, sources, ds, proc, field]);
  const rowH = 14, ml = 150, W = 640, H = 30 + (agg?.length ?? 0) * rowH;
  return (
    <>
      <div className="card">
        <h2>Source tracking</h2>
        <p className="lede">Estimate how much of each <b>sink</b> community comes from each <b>source</b>, plus an unknown source, with FEAST (Shenhav et al. 2019; port of the R package, which it tracks closely on known mixtures). Typical uses: reagent and extraction blanks → samples (how much of each sample is contamination?), mothers' body sites → infant gut, environment → host. Uses raw counts; sources and sinks are chosen from a metadata field.</p>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <label className="field"><span className="small muted">Metadata field</span><select value={field} onChange={(e) => setField(e.target.value)}>{cats.map((f) => <option key={f}>{f}</option>)}</select></label>
          <div className="field"><span className="small muted">Sources <AllNone onAll={() => setSrcLv(levels.filter((l) => l !== sinkLv))} onNone={() => setSrcLv([])} /></span><div className="row small">{levels.map((l) => <label key={l}><input type="checkbox" checked={srcLv.includes(l)} disabled={l === sinkLv} onChange={(e) => setSrcLv(e.target.checked ? [...srcLv, l] : srcLv.filter((x) => x !== l))} /> {l}</label>)}</div></div>
          <label className="field"><span className="small muted">Sinks</span><select value={sinkLv} onChange={(e) => setSinkLv(e.target.value)}><option value="">choose…</option>{levels.filter((l) => !srcLv.includes(l)).map((l) => <option key={l}>{l}</option>)}</select></label>
        </div>
        <div className="row" style={{ alignItems: 'center', marginTop: 6 }}>
          {task.busy ? <TaskProgress label={`FEAST for ${sinks.length} sinks`} progress={task.progress} onCancel={task.cancel} /> : <button className="btn primary" disabled={!sources.length || !sinks.length} onClick={task.run}>Estimate source contributions ({sources.length} source samples, {sinks.length} sinks)</button>}
          <button className="btn small" onClick={() => ctx.loadDataset(lowBiomassDataset())}>Load the low-biomass example (blanks → samples)</button>
        </div>
        {task.error && <div className="note">{task.error}</div>}
      </div>
      {agg && (
        <div className="card">
          <Figure title="Source contributions per sink" name="feast_contributions"
            subtitle={<>Share of each sink sample attributed to each source group (sum over its source samples) and to an unknown source. Median unknown: {fmtPct([...agg.map((a) => a.unknown)].sort((a, b) => a - b)[agg.length >> 1] ?? 0)}.</>}
            onCsv={() => download('feast_proportions.tsv', toTsv(['sink', ...srcLv, 'Unknown'], sinks.map((j, k) => [proc.samples[j], ...agg[k].by, agg[k].unknown])))}>
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Source contributions" style={{ maxWidth: W }}>
              {agg.map((a, k) => {
                let acc = 0;
                const yy = 10 + k * rowH;
                const seg = (v: number, color: string, label: string) => { const x0 = ml + acc * (W - ml - 10); acc += v; const w = v * (W - ml - 10); return v > 0 ? <rect key={label} x={x0} y={yy} width={w} height={rowH - 2} fill={color} onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[sinks[k]])}</b><br>${esc(label)}: ${fmtPct(v)}`)} onMouseLeave={hideTip} /> : null; };
                return <g key={k}><text x={ml - 6} y={yy + rowH - 4} textAnchor="end" fontSize={10}>{trunc(proc.samples[sinks[k]], 22)}</text>{a.by.map((v, t) => seg(v, TAXON_COLORS[t % TAXON_COLORS.length], srcLv[t]))}{seg(a.unknown, OTHER_COLOR, 'Unknown')}</g>;
              })}
            </svg>
            <div className="legend">{srcLv.map((l, t) => <span key={l}><i style={{ background: TAXON_COLORS[t % TAXON_COLORS.length] }} />{l}</span>)}<span><i style={{ background: OTHER_COLOR }} />Unknown</span></div>
          </Figure>
        </div>
      )}
    </>
  );
}
