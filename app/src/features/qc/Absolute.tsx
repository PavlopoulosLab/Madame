// Absolute abundance: set up the microbial load (measured, or from a spike-in), see how it differs between groups,
// and compare differences in relative and in absolute abundance (compositional effects: a taxon can look "up" in
// proportion only because others went down).
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { exampleDataset } from '../../data/example';
import { absoluteExample, absoluteMatrix, computeLoad, numericFields, suggestSpikes, type AbsoluteSettings } from '../../lib/core/absolute';
import { download, toTsv } from '../../lib/io/export';
import { bh, mannWhitney } from '../../lib/stats/stats';
import { Field, Figure, Seg, esc, fmtP, hideTip, lin, niceTicks, showTip, trunc } from '../../ui';

const sci = (v: number) => (Number.isFinite(v) ? v.toExponential(2).replace('e+', ' × 10^') : '—');

// the set-up form starts again (with suggestions for the new metadata) whenever another dataset is loaded
export default function Absolute({ ctx }: { ctx: Ctx }) { return <AbsoluteSetup key={ctx.dsAll.name} ctx={ctx} />; }

function AbsoluteSetup({ ctx }: { ctx: Ctx }) {
  const { dsAll, st, setSt } = ctx;
  const nums = numericFields(dsAll);
  const spikes = useMemo(() => suggestSpikes(dsAll), [dsAll]);
  const [draft, setDraft] = useState<AbsoluteSettings>(() => st.absolute ?? (spikes.length && !nums.some((f) => /cell|load|copies|qpcr|count/i.test(f))
    ? { method: 'spike', spike: spikes, spikeField: nums.find((f) => /spike/i.test(f)), spikeAmount: 1e9, massField: nums.find((f) => /mass|weight/i.test(f)), unit: 'cells/g' }
    : { method: 'load', loadField: nums.find((f) => /cell|load|copies|qpcr/i.test(f)) ?? nums[0], unit: 'cells/g' }));
  const [search, setSearch] = useState('');
  const preview = useMemo(() => computeLoad(dsAll, draft), [dsAll, draft]);
  const okN = preview.filter((v) => Number.isFinite(v) && v > 0).length;
  const apply = () => setSt({ absolute: draft, normalisation: 'absolute' });
  const clear = () => setSt({ absolute: undefined, normalisation: st.normalisation === 'absolute' ? 'relative' : st.normalisation });
  const up = (p: Partial<AbsoluteSettings>) => setDraft({ ...draft, ...p });
  const matches = search.length > 1 ? dsAll.features.filter((f) => (f + ' ' + (dsAll.taxonomy[f] ?? []).join(' ')).toLowerCase().includes(search.toLowerCase())).slice(0, 12) : [];

  return (
    <>
      <div className="card">
        <h2>From proportions to amounts</h2>
        <p className="lede">Sequencing measures proportions, so a taxon can look more abundant only because the others decreased. With the total microbial load of each sample, from flow cytometry or qPCR, or from a spike-in of known amount, MADAME turns relative into absolute abundances (load × proportion). Optionally it first rarefies every sample to the same number of reads per unit of load (quantitative microbiome profiling, Vandeputte et al. 2017).</p>
        <div className="row" style={{ alignItems: 'center', marginBottom: 10 }}>
          <Seg value={draft.method} options={[{ value: 'load', label: 'Measured load (flow cytometry, qPCR)' }, { value: 'spike', label: 'Spike-in' }]} onChange={(m) => up(m === 'spike' ? { method: m, spike: draft.spike?.length ? draft.spike : spikes, spikeField: draft.spikeField ?? nums.find((f) => /spike/i.test(f)), massField: draft.massField ?? nums.find((f) => /mass|weight/i.test(f)) } : { method: m, loadField: draft.loadField ?? nums.find((f) => /cell|load|copies|qpcr/i.test(f)) ?? nums[0] })} />
          <button className="btn small" onClick={() => { ctx.loadDataset(absoluteExample(exampleDataset())); ctx.goto('absolute'); }}>Load the simulated example</button>
        </div>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          {draft.method === 'load' ? (
            <Field label="Load column (per sample)" hint="Cells or 16S copies, per gram or mL, or per sample if you give the mass below">
              <select value={draft.loadField ?? ''} onChange={(e) => up({ loadField: e.target.value })}>{nums.length === 0 && <option value="">(no numeric metadata)</option>}{nums.map((f) => <option key={f}>{f}</option>)}</select>
            </Field>
          ) : (
            <>
              <Field label="Spike-in feature(s)" hint="Removed from all views once applied">
                <div>
                  <div className="taglist" style={{ marginBottom: 4 }}>{(draft.spike ?? []).map((f) => <span key={f} className="chip on" onClick={() => up({ spike: (draft.spike ?? []).filter((x) => x !== f) })}>{trunc(f, 30)} ×</span>)}{!(draft.spike ?? []).length && <span className="small muted">none selected</span>}</div>
                  <input type="text" placeholder="search, e.g. Salinibacter" value={search} onChange={(e) => setSearch(e.target.value)} />
                  {matches.length > 0 && <div className="taglist" style={{ marginTop: 4 }}>{matches.map((f) => <button key={f} className="chip" onClick={() => { up({ spike: [...new Set([...(draft.spike ?? []), f])] }); setSearch(''); }}>{trunc(f, 28)}</button>)}</div>}
                </div>
              </Field>
              <Field label="Spike amount added (cells or copies)">
                <div className="row">
                  <select value={draft.spikeField ?? ''} onChange={(e) => up({ spikeField: e.target.value || undefined })}><option value="">same for all samples →</option>{nums.map((f) => <option key={f}>{f}</option>)}</select>
                  {!draft.spikeField && <input type="number" value={draft.spikeAmount ?? ''} onChange={(e) => up({ spikeAmount: +e.target.value })} style={{ width: 120 }} />}
                </div>
              </Field>
            </>
          )}
          <Field label="Divide by sample mass or volume (optional)">
            <select value={draft.massField ?? ''} onChange={(e) => up({ massField: e.target.value || undefined })}><option value="">no</option>{nums.map((f) => <option key={f}>{f}</option>)}</select>
          </Field>
          <Field label="Unit (for labels)"><input type="text" value={draft.unit ?? ''} onChange={(e) => up({ unit: e.target.value })} placeholder="cells/g" /></Field>
        </div>
        <label className="check-row" style={{ borderTop: 0 }}><input type="checkbox" checked={!!draft.qmp} disabled={dsAll.isRelative} onChange={(e) => up({ qmp: e.target.checked })} />
          <span><b>Rarefy to even sampling depth first (QMP)</b><br /><span className="small muted">Every sample keeps reads in proportion to its load, so low-load samples are not over-represented. Needs read counts.</span></span></label>
        <div className="row" style={{ alignItems: 'center', marginTop: 8 }}>
          <button className="btn primary" disabled={okN < 2} onClick={apply}>Use absolute abundances</button>
          {st.absolute && <button className="btn" onClick={clear}>Back to relative</button>}
          <span className="small muted">{okN} of {dsAll.samples.length} samples have a load{okN < dsAll.samples.length ? ' (the others are shown as 0 in absolute views)' : ''}. Median {sci([...preview].filter(Number.isFinite).sort((a, b) => a - b)[Math.floor(okN / 2)])} {draft.unit}.</span>
        </div>
        {st.absolute && <div className="note info">Absolute abundances are on: composition and heatmaps (Features ▾ normalisation “absolute”) and the comparisons below use them. Compositional statistics (CLR, ALDEx2, LinDA) are unchanged by the load, by design.</div>}
      </div>
      {st.absolute && ctx.ds.sampleLoad && <LoadByGroup ctx={ctx} />}
      {st.absolute && ctx.ds.sampleLoad && <RelVsAbs ctx={ctx} />}
    </>
  );
}

function LoadByGroup({ ctx }: { ctx: Ctx }) {
  const { ds, st } = ctx;
  const load = ds.samples.map((s) => ds.sampleLoad![s]);
  const lv = ctx.levels.filter((l) => ds.samples.some((s) => (ds.metadata[s]?.[st.groupField] ?? '') === l));
  const groups = lv.map((l) => ds.samples.map((s, j) => (ds.metadata[s]?.[st.groupField] === l && Number.isFinite(load[j]) ? load[j] : NaN)).filter(Number.isFinite));
  const a = groups[lv.indexOf(st.groupA)] ?? [], b = groups[lv.indexOf(st.groupB)] ?? [];
  const p = a.length > 1 && b.length > 1 ? mannWhitney(a, b).p : NaN;
  const vals = groups.flat().filter((v) => v > 0);
  if (!vals.length) return null;
  const lo = Math.log10(Math.min(...vals)), hi = Math.log10(Math.max(...vals)), pad = (hi - lo) * 0.1 || 0.2;
  const W = 520, H = 260, m = { l: 66, r: 10, t: 10, b: 34 };
  const y = lin(lo - pad, hi + pad, H - m.b, m.t), bw = (W - m.l - m.r) / Math.max(1, lv.length);
  const unit = st.absolute?.unit || '';
  return (
    <div className="card">
      <Figure title="Microbial load by group" name="microbial_load" subtitle={`Total load per sample (${unit}, log scale). ${Number.isFinite(p) ? `Wilcoxon ${st.groupB} vs ${st.groupA}: p = ${fmtP(p)}.` : ''} A lower load means fewer microbes overall, which relative abundances cannot show.`}
        onCsv={() => download('microbial_load.tsv', toTsv(['sample', 'group', `load_${unit}`], ds.samples.map((s, j) => [s, ds.metadata[s]?.[st.groupField] ?? '', load[j]])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Microbial load by group" style={{ maxWidth: W }}>
          {niceTicks(lo - pad, hi + pad).filter((t) => Math.abs(t - Math.round(t * 2) / 2) < 1e-9).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{`10^${t}`}</text></g>)}
          {groups.map((g, k) => {
            const cx = m.l + (k + 0.5) * bw, col = ctx.groupColor(lv[k]);
            const sorted = [...g].sort((x, z) => x - z), med = sorted[Math.floor(sorted.length / 2)];
            return <g key={lv[k]}>
              {med > 0 && <line x1={cx - bw * 0.25} x2={cx + bw * 0.25} y1={y(Math.log10(med))} y2={y(Math.log10(med))} stroke={col} strokeWidth={3} />}
              {g.map((v, i) => v > 0 && <circle key={i} cx={cx + (((i * 37) % 100) / 100 - 0.5) * bw * 0.4} cy={y(Math.log10(v))} r={3.5} fill={col} fillOpacity={0.7} onMouseMove={(e) => showTip(e, `${esc(lv[k])}<br>${sci(v)} ${esc(unit)}`)} onMouseLeave={hideTip} />)}
              <text x={cx} y={H - 10} textAnchor="middle" fontSize={12}>{trunc(lv[k], 16)}</text>
            </g>;
          })}
        </svg>
      </Figure>
    </div>
  );
}

function RelVsAbs({ ctx }: { ctx: Ctx }) {
  const { proc, ds, st, idxA, idxB } = ctx;
  const res = useMemo(() => {
    if (idxA.length < 2 || idxB.length < 2) return null;
    const load = proc.samples.map((s) => ds.sampleLoad![s] ?? NaN);
    const abs = absoluteMatrix(proc.rel, proc.counts, load, !!st.absolute?.qmp, proc.isRelative);
    const ok = (j: number) => Number.isFinite(load[j]);
    const A = idxA.filter(ok), B = idxB.filter(ok);
    const mean = (v: number[]) => v.reduce((x, z) => x + z, 0) / Math.max(1, v.length);
    const rows = proc.taxa.map((t, i) => {
      const ra = A.map((j) => proc.rel[i][j]), rb = B.map((j) => proc.rel[i][j]);
      const aa = A.map((j) => abs[i][j]), ab = B.map((j) => abs[i][j]);
      const fcR = Math.log2((mean(rb) + 1e-6) / (mean(ra) + 1e-6)), fcA = Math.log2((mean(ab) + 1e-300) / (mean(aa) + 1e-300));
      return { t, fcR, fcA, pR: mannWhitney(ra, rb).p, pA: mannWhitney(aa, ab).p };
    });
    const qR = bh(rows.map((r) => r.pR)), qA = bh(rows.map((r) => r.pA));
    return rows.map((r, i) => ({ ...r, qR: qR[i], qA: qA[i] }));
  }, [proc, ds, st.absolute, idxA, idxB]);
  if (!res) return <div className="card"><h2>Relative vs absolute differences</h2><p className="muted">Choose two groups with at least two samples each under Compare ▾.</p></div>;
  const al = st.alpha;
  const cls = (r: (typeof res)[number]) => {
    const sR = r.qR < al, sA = r.qA < al;
    if (sR && sA && Math.sign(r.fcR) !== Math.sign(r.fcA)) return { k: 'flip', c: 'var(--violet)', label: 'opposite direction' };
    if (sR && !sA) return { k: 'relonly', c: 'var(--amber)', label: 'only in relative' };
    if (!sR && sA) return { k: 'absonly', c: 'var(--teal)', label: 'only in absolute' };
    if (sR && sA) return { k: 'both', c: 'var(--coral)', label: 'both' };
    return { k: 'ns', c: 'var(--line-strong)', label: 'neither' };
  };
  const counts = res.reduce((m, r) => { const k = cls(r).k; m[k] = (m[k] ?? 0) + 1; return m; }, {} as Record<string, number>);
  const lim = Math.max(1, ...res.flatMap((r) => [Math.abs(r.fcR), Math.abs(r.fcA)]).filter(Number.isFinite)) * 1.05;
  const W = 520, H = 440, m = { l: 50, r: 14, t: 14, b: 44 };
  const x = lin(-lim, lim, m.l, W - m.r), y = lin(-lim, lim, H - m.b, m.t);
  const flagged = res.filter((r) => ['flip', 'relonly', 'absonly'].includes(cls(r).k)).sort((a, b) => Math.min(a.qR, a.qA) - Math.min(b.qR, b.qA));
  return (
    <div className="card">
      <Figure title="Relative vs absolute differences" name="relative_vs_absolute" subtitle={`log2 fold change (${st.groupB} / ${st.groupA}) of each ${proc.rank.toLowerCase()} in relative (x) and absolute (y) abundance; Wilcoxon with FDR < ${al}. Points off the diagonal changed because the total load changed. ${counts.both ?? 0} taxa differ in both, ${counts.relonly ?? 0} only in proportion, ${counts.absonly ?? 0} only in amount, ${counts.flip ?? 0} in opposite directions.`}
        onCsv={() => download('relative_vs_absolute.tsv', toTsv(['taxon', 'log2FC_relative', 'q_relative', 'log2FC_absolute', 'q_absolute', 'call'], res.map((r) => [r.t, r.fcR, r.qR, r.fcA, r.qA, cls(r).label])))}>
        <div className="split">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Relative vs absolute fold changes" style={{ maxWidth: W }}>
            {niceTicks(-lim, lim).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={x(t)} y={H - m.b + 16} textAnchor="middle">{t}</text><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
            <line x1={x(-lim)} y1={y(-lim)} x2={x(lim)} y2={y(lim)} stroke="var(--muted)" strokeDasharray="4 4" />
            {res.map((r) => { const c = cls(r); return <circle key={r.t} cx={x(r.fcR)} cy={y(r.fcA)} r={c.k === 'ns' ? 3 : 5} fill={c.c} fillOpacity={0.85} stroke="var(--panel)" onClick={() => ctx.toggle(r.t)} style={{ cursor: 'pointer' }} onMouseMove={(e) => showTip(e, `<b>${esc(r.t)}</b><br>relative log2FC ${r.fcR.toFixed(2)} (q ${fmtP(r.qR)})<br>absolute log2FC ${r.fcA.toFixed(2)} (q ${fmtP(r.qA)})<br>${c.label}`)} onMouseLeave={hideTip} />; })}
            <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={12}>log2FC, relative abundance</text>
            <text transform={`translate(13,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>log2FC, absolute abundance</text>
          </svg>
          <div>
            <div className="legend" style={{ marginBottom: 8 }}>{[['both', 'var(--coral)'], ['only in relative', 'var(--amber)'], ['only in absolute', 'var(--teal)'], ['opposite direction', 'var(--violet)']].map(([l, c]) => <span key={l}><i style={{ background: c }} />{l}</span>)}</div>
            <div className="scroll" style={{ maxHeight: 360 }}>
              <table className="data"><thead><tr><th>{proc.rank.toLowerCase()}</th><th>rel. log2FC</th><th>q</th><th>abs. log2FC</th><th>q</th></tr></thead>
                <tbody>{(flagged.length ? flagged : res.slice(0, 30)).map((r) => <tr key={r.t} style={{ color: cls(r).c }}><td>{trunc(r.t, 28)}</td><td>{r.fcR.toFixed(2)}</td><td>{fmtP(r.qR)}</td><td>{r.fcA.toFixed(2)}</td><td>{fmtP(r.qA)}</td></tr>)}</tbody></table>
            </div>
          </div>
        </div>
      </Figure>
    </div>
  );
}
