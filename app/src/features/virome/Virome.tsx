// Virome view: vOTU quality (CheckV), ICTV taxonomy (geNomad), predicted hosts (iPHoP), lifestyles (BACPHLIP / PhaTYP),
// virus–host coupling against a bacterial table, and a virus–host network for Arena3D / NORMA.
import { openTutorial } from '../data/tutorials';
import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { QUALITY_ORDER, hostLevelDataset, hostsOf, temperateFraction, type CheckVQuality } from '../../lib/core/virome';
import HostRange from './HostRange';
import Proviruses, { hasProviruses } from './Proviruses';
import { offered } from '../../app/postponed';
import { download, toTsv } from '../../lib/io/export';
import { corTest } from '../../lib/methods/integration';
import { hitDirection } from '../../lib/methods/da';
import { bh, mannWhitney, quantile } from '../../lib/stats/stats';
import { Hint, About, Empty, Field, Figure, OTHER_COLOR, RowButton, Seg, TAXON_COLORS, esc, fmtP, fmtPct, hideTip, lin, niceTicks, showTip, trunc, useRowCap, PHONE_W, useNarrow, shade } from '../../ui';
import { useFocusResults } from '../integrate/AddFiles';
import LabExports from '../network/LabExports';
import LayoutPick from '../network/LayoutPick';
import NetworkView, { type VEdge, type VNode } from '../network/NetworkView';
import { isLayout, type Layout } from '../network/layouts';
import { levelName } from '../explore/names';

const QCOL: Record<CheckVQuality, string> = { Complete: '#0F766E', 'High-quality': '#14B8A6', 'Medium-quality': '#F59E0B', 'Low-quality': '#FB7185', 'Not-determined': '#CBD5E1' };

export default function Virome({ ctx }: { ctx: Ctx }) {
  const { ds, dsAll } = ctx;
  useFocusResults(ds.kind === 'virome' && !dsAll.hostOf);
  if (dsAll.hostOf) {
    return (
      <div className="card">
        <h2>This table holds hosts, not viruses</h2>
        <Empty text="Viral abundance is summed by predicted host, so every view (composition, differential abundance, networks, prediction) now works on hosts. Go back to the vOTUs for viral quality, lifestyles and coupling.">
          <button className="btn primary" onClick={() => void ctx.requestWorkspace({ name: dsAll.hostOf!.name, derived: true, get: () => ({ dataset: dsAll.hostOf! }) })}>Back to the vOTU table</button>
        </Empty>
      </div>
    );
  }
  if (ds.kind !== 'virome') {
    return (
      <div className="card">
        <h2>Load a table of viruses</h2>
        <p className="lede">See which viruses each sample holds, which bacteria they infect, and whether they lie dormant or kill. You need a vOTU abundance table and the results of the usual viral tools.</p>
        <div className="row">
          <button className="btn primary" onClick={() => ctx.goto('data')}>Upload vOTU table and annotations</button>
          <button className="btn" onClick={() => void ctx.requestWorkspace(openTutorial('virome', 'virome'))}>Load the IBD virome example</button>
        </div>
        <About title="Formats and methods">
          <p>Viral OTUs (vOTUs) can come from metagenomes or VLP viromes. Load the vOTU abundance table (CoverM output, or any table with contigs as rows) on the Load data page, together with the annotation:</p>
          <ul>
            <li><b>geNomad</b> <code>*_virus_summary.tsv</code>: ICTV taxonomy</li>
            <li><b>CheckV</b> <code>quality_summary.tsv</code>: completeness, MIUViG quality</li>
            <li><b>iPHoP</b> <code>Host_prediction_to_genus_*.csv</code>: hosts</li>
            <li><b>BACPHLIP</b> or <b>PhaTYP</b>: lifestyle</li>
            <li><b>vConTACT2</b>: viral clusters</li>
          </ul>
          <p>vOTUs then follow the ICTV hierarchy (realm, family, vOTU) in every view, and this page adds viral QC, host and lifestyle summaries, virus–host coupling and a virus–host network.</p>
        </About>
      </div>
    );
  }
  return <ViromeView ctx={ctx} />;
}

function ViromeView({ ctx }: { ctx: Ctx }) {
  const { ds, dsAll, st } = ctx;
  const vir = dsAll.virome ?? {};
  const f = st.viralFilter ?? {};
  const setF = (patch: Partial<typeof f>) => ctx.setSt({ viralFilter: { ...f, ...patch } });
  const stats = useMemo(() => {
    const ids = ds.features;
    const total = ds.counts.map((r) => r.reduce((a, b) => a + b, 0));
    const all = total.reduce((a, b) => a + b, 0) || 1;
    const share = (pred: (id: string) => boolean) => ids.reduce((s, id, i) => s + (pred(id) ? total[i] : 0), 0) / all;
    const q = Object.fromEntries(QUALITY_ORDER.map((k) => [k, ids.filter((id) => (vir[id]?.quality ?? 'Not-determined') === k).length])) as Record<CheckVQuality, number>;
    return {
      n: ids.length, nAll: dsAll.features.length, q,
      classified: share((id) => !!vir[id]?.taxonomy?.[3]), host: share((id) => !!vir[id]?.host?.some((x) => x)),
      temperate: ids.filter((id) => vir[id]?.lifestyle === 'temperate').length, virulent: ids.filter((id) => vir[id]?.lifestyle === 'virulent').length,
      hasQuality: ids.some((id) => vir[id]?.quality), hasHost: ids.some((id) => vir[id]?.host), hasLife: ids.some((id) => vir[id]?.lifestyle),
    };
  }, [ds, dsAll, vir]);
  return (
    <>
      {stats.hasHost && <HostComposition ctx={ctx} />}
      <div className="card">
        <h2>Quality of the viruses</h2>
        <p className="lede">{stats.n} of {stats.nAll} vOTUs pass the filter below, which applies to every view. Shares are of total viral abundance in the analysed samples.</p>
        <div className="fields">
          <Field label="Minimum CheckV quality" hint="MIUViG: medium quality = ≥ 50% complete, high quality = ≥ 90%">
            <select value={f.minQuality ?? 'Not-determined'} disabled={!stats.hasQuality && !f.minQuality} onChange={(e) => setF({ minQuality: e.target.value === 'Not-determined' ? undefined : (e.target.value as CheckVQuality) })}>
              <option value="Not-determined">Any (keep all)</option><option value="Low-quality">Low or better</option><option value="Medium-quality">Medium or better (MIUViG)</option><option value="High-quality">High or complete</option><option value="Complete">Complete only</option>
            </select>
          </Field>
          <Field label="Minimum length">
            <select value={f.minLength ?? 0} onChange={(e) => setF({ minLength: +e.target.value || undefined })}>{[0, 1000, 5000, 10000, 20000].map((v) => <option key={v} value={v}>{v ? `${v / 1000} kb` : 'any'}</option>)}</select>
          </Field>
        </div>
        {stats.hasQuality && (
          <>
            <div className="kbar" role="img" aria-label={`CheckV quality of the analysed vOTUs: ${QUALITY_ORDER.slice().reverse().map((k) => `${k} ${stats.q[k]}`).join(', ')}`}>
              {QUALITY_ORDER.slice().reverse().map((k) => stats.q[k] ? <i key={k} title={`${k}: ${stats.q[k]}`} style={{ width: `${(stats.q[k] / Math.max(1, stats.n)) * 100}%`, background: QCOL[k] }} /> : null)}
            </div>
            <div className="legend">{QUALITY_ORDER.slice().reverse().map((k) => <span key={k}><i style={{ background: QCOL[k] }} />{k.replace('-', ' ')} ({stats.q[k]})</span>)}</div>
          </>
        )}
        <div className="grid3" style={{ marginTop: 18 }}>
          <div className="stat"><b>{stats.n}</b><span>vOTUs analysed</span></div>
          <div className="stat"><b>{fmtPct(stats.classified)}</b><span>classified to class (rest = viral dark matter)</span></div>
          <div className="stat"><b>{stats.hasHost ? fmtPct(stats.host) : '–'}</b><span>with a predicted host</span></div>
          <div className="stat"><b>{stats.hasLife ? `${stats.temperate} / ${stats.virulent}` : '–'}</b><span>temperate / virulent vOTUs</span></div>
        </div>
      </div>
      {(stats.hasLife || stats.hasHost) && <div className="grid2">
        {stats.hasLife && <LifestyleView ctx={ctx} />}
        {stats.hasHost && <Coupling ctx={ctx} />}
      </div>}
      {stats.hasHost && <VirusHostNetwork ctx={ctx} />}
      {stats.hasHost && <HostRange ctx={ctx} />}
      {!offered('crispr') && hasProviruses(dsAll) && <Proviruses ctx={ctx} />}
      <VotuTable ctx={ctx} />
    </>
  );
}

/** Mean share of the viral reads per vOTU over the analysed samples: from the vOTU table, as the other pages may work at another rank. */
function meanShare({ ds, proc }: Pick<Ctx, 'ds' | 'proc'>): Map<string, number> {
  const at = new Map(ds.samples.map((s, j) => [s, j])), idx = proc.samples.map((s) => at.get(s)!);
  const tot = idx.map((j) => ds.counts.reduce((s, row) => s + row[j], 0) || 1);
  return new Map(ds.features.map((f, i) => [f, idx.reduce((s, j, t) => s + ds.counts[i][j] / tot[t], 0) / Math.max(1, idx.length)]));
}

const hostName = (h: string[] | undefined, rank: number) => (h && h.some((x) => x) ? h[rank] || `unclassified ${[...h.slice(0, rank)].reverse().find((x) => x) ?? ''}`.trim() : 'No host predicted');

function HostComposition({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { ds, dsAll, levels, groups, proc } = ctx;
  const vir = dsAll.virome ?? {};
  const [rank, setRank] = useKept<'5' | '1'>('virome host rank', '5', (v) => v === '5' || v === '1');
  const r = +rank;
  const sIdx = useMemo(() => proc.samples.map((s) => ds.samples.indexOf(s)), [proc, ds]);
  const series = useMemo(() => {
    const by = new Map<string, number[]>();
    const tot = sIdx.map((j) => ds.counts.reduce((s, row) => s + row[j], 0) || 1);
    ds.features.forEach((f, i) => {
      const k = hostName(vir[f]?.host, r);
      const v = by.get(k) ?? new Array(sIdx.length).fill(0);
      sIdx.forEach((j, t) => (v[t] += ds.counts[i][j] / tot[t]));
      by.set(k, v);
    });
    const ranked = [...by.entries()].filter(([k]) => k !== 'No host predicted').sort((a, b) => b[1].reduce((x, y) => x + y, 0) - a[1].reduce((x, y) => x + y, 0));
    const top = ranked.slice(0, 10), rest = ranked.slice(10);
    return [
      ...top.map(([k, v], i) => ({ name: k, v, color: shade(TAXON_COLORS, i) })),
      ...(rest.length ? [{ name: `Other hosts (${rest.length})`, v: sIdx.map((_, t) => rest.reduce((s, [, x]) => s + x[t], 0)), color: OTHER_COLOR }] : []),
      ...(by.has('No host predicted') ? [{ name: 'No host predicted', v: by.get('No host predicted')!, color: 'var(--line)' }] : []),
    ];
  }, [ds, vir, r, sIdx]);
  const order = levels.flatMap((l) => groups.get(l) ?? []);
  const W = Math.max(1000, 70 + order.length * 12), H = 320, m = { l: 48, r: 10, t: 10, b: 32 };
  const bw = (W - m.l - m.r) / Math.max(1, order.length);
  const y = lin(0, 1, H - m.b, m.t);
  return (
    <div className="card">
      <Figure title="Viral abundance by predicted host" name="virome_by_host"
        subtitle={<>Share of each sample's viral reads that belong to phages of each host {r === 5 ? 'genus' : 'phylum'}{ctx.st.groupField && <>, grouped by {ctx.st.groupField}</>}. To test hosts between groups, open the host-level table: every view then works on hosts.</>}
        tools={<>
          <Seg value={rank} options={[{ value: '5', label: 'Host genus' }, { value: '1', label: 'Host phylum' }]} onChange={setRank} />
          <button className="btn small" onClick={() => void ctx.requestWorkspace({ name: 'The table of hosts', derived: true, get: () => ({ dataset: hostLevelDataset(ctx.dsAll, r) }) })}>Open host-level table</button>
        </>}
        onCsv={() => download('virome_by_host.tsv', toTsv(['host', ...proc.samples], series.map((s) => [s.name, ...s.v])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Viral abundance by host" className={W > 1100 ? 'fixed' : ''} width={W > 1100 ? W : undefined} style={{ minWidth: narrow ? W : 900 }}>
          {[0, 0.5, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t * 100}%</text></g>)}
          {order.map((j, k) => { let acc = 0; return <g key={j}>{series.map((s) => { const v = s.v[j]; const y0 = y(acc), y1 = y(acc + v); acc += v; return v > 0 ? <rect key={s.name} x={m.l + k * bw + 0.5} width={Math.max(1, bw - 1)} y={y1} height={Math.max(0, y0 - y1)} fill={s.color} onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[j])}</b> (${esc(levelName(ctx.sampleGroup(j)))})<br>${esc(s.name)}: ${fmtPct(v)}`)} onMouseLeave={hideTip} /> : null; })}</g>; })}
          {levels.map((l) => { const ks = order.map((j, k) => ({ j, k })).filter(({ j }) => ctx.sampleGroup(j) === l); if (!ks.length) return null; const x0 = m.l + ks[0].k * bw, x1 = m.l + (ks[ks.length - 1].k + 1) * bw; return <g key={l}><line x1={x0 + 2} x2={x1 - 2} y1={H - m.b + 6} y2={H - m.b + 6} stroke={ctx.groupColor(l)} strokeWidth={4} /><text x={(x0 + x1) / 2} y={H - m.b + 22} textAnchor="middle" fontSize={12}>{trunc(levelName(l), 18)}</text></g>; })}
        </svg>
        <div className="legend">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{trunc(s.name, 28)}</span>)}</div>
      </Figure>
    </div>
  );
}

function LifestyleView({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { ds, proc, levels, groups, st } = ctx;
  const frac = useMemo(() => { const all = temperateFraction(ds); return proc.samples.map((s) => all[ds.samples.indexOf(s)]); }, [ds, proc]);
  const test = ctx.idxA.length && ctx.idxB.length ? mannWhitney(ctx.idxA.map((j) => frac[j]).filter(Number.isFinite), ctx.idxB.map((j) => frac[j]).filter(Number.isFinite)) : null;
  const W = narrow ? Math.max(PHONE_W, 60 + levels.length * 70) : Math.max(500, 100 + levels.length * 120), H = narrow ? 300 : 340, m = { l: 50, r: 10, t: 16, b: 40 };
  const y = lin(0, 1, H - m.b, m.t);
  const bandW = (W - m.l - m.r) / Math.max(1, levels.length);
  const jit = (j: number) => ((Math.sin(j * 12.9898) * 43758.5453) % 1) * 0.5;
  return (
    <div className="card">
      <Figure title="Temperate phage fraction" name="virome_lifestyle"
        subtitle={<>Abundance-weighted share of temperate (lysogenic) vOTUs among those with a lifestyle call.{test && <> Wilcoxon {st.groupB} vs {st.groupA}: p = {fmtP(test.p)}.</>} <Hint>More of them means more prophage-derived or lysogenic phages (e.g. induction during inflammation).</Hint></>}
        onCsv={() => download('temperate_fraction.tsv', toTsv(['sample', 'group', 'temperate_fraction'], proc.samples.map((s, j) => [s, ctx.sampleGroup(j), frac[j]])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Temperate fraction by group" className={narrow && W <= PHONE_W ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.15 }}>
          {niceTicks(0, 1).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{Math.round(t * 100)}%</text></g>)}
          {levels.map((l, k) => {
            const idx = (groups.get(l) ?? []).filter((j) => Number.isFinite(frac[j]));
            const v = idx.map((j) => frac[j]);
            if (!v.length) return null;
            const q1 = quantile(v, 0.25), q2 = quantile(v, 0.5), q3 = quantile(v, 0.75);
            const cx = m.l + bandW * (k + 0.5), bw = Math.min(60, bandW * 0.5), col = ctx.groupColor(l);
            return <g key={l}>
              <rect x={cx - bw / 2} width={bw} y={y(q3)} height={Math.max(1, y(q1) - y(q3))} fill={col} fillOpacity={0.15} stroke={col} rx={4} />
              <line x1={cx - bw / 2} x2={cx + bw / 2} y1={y(q2)} y2={y(q2)} stroke={col} strokeWidth={2.5} />
              {idx.map((j) => <circle key={j} cx={cx + jit(j) * 1.4 * bw} cy={y(frac[j])} r={3.2} fill={col} fillOpacity={0.8} onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[j])}</b><br>${fmtPct(frac[j])} temperate`)} onMouseLeave={hideTip} />)}
              <text x={cx} y={H - m.b + 18} textAnchor="middle" fontSize={12}>{trunc(levelName(l), narrow ? Math.floor(bandW / 6.5) : 16)}</text>
            </g>;
          })}
        </svg>
      </Figure>
    </div>
  );
}

/** Virus–host coupling: does each phage track its predicted host across samples? Needs a bacterial table among the second tables. */
function Coupling({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { ds, dsAll, proc } = ctx;
  const vir = dsAll.virome ?? {};
  const layers = dsAll.omics ?? [];
  // name and place: another table can take the place, and two files can have the same name
  const [own, setOwn] = useKept<(string | number)[]>('virome host table', []);
  const li = Math.max(0, layers.findIndex((l, k) => l.name === own[0] && (k === own[1] || layers[+own[1]]?.name !== own[0])));
  const res = useMemo(() => {
    // pick the layer whose features best match the predicted host genera
    const hostGenera = new Set(ds.features.map((f) => vir[f]?.host?.[5]).filter((x): x is string => !!x));
    const scored = layers.map((l, k) => ({ k, hits: l.features.filter((x) => hostGenera.has(x)).length })).sort((a, b) => b.hits - a.hits);
    const used = li < layers.length && scored.find((s) => s.k === li)?.hits ? li : scored[0]?.k ?? -1, layer = layers[used];
    if (!layer) return null;
    const sPos = new Map(layer.samples.map((s, j) => [s, j]));
    const shared = proc.samples.map((s) => ({ d: ds.samples.indexOf(s), l: sPos.get(s) })).filter((x): x is { d: number; l: number } => x.l !== undefined && x.d >= 0);
    const tot = shared.map(({ d }) => ds.counts.reduce((s, r) => s + r[d], 0) || 1);
    // the host table may be in read counts: both sides are compared as shares of their sample, or its sequencing depth
    // would weaken the correlation. Values that are already transformed (negative, empty samples) are used as they are.
    const hTot = shared.map(({ l }) => layer.values.reduce((s, r) => s + (Number.isFinite(r[l]) ? r[l] : 0), 0));
    const hostShares = layer.values.every((r) => r.every((v) => !(v < 0))) && hTot.every((t) => t > 0);
    const rows: { votu: string; host: string; rho: number; p: number; q: number; n: number }[] = [];
    ds.features.forEach((f, i) => {
      const g = vir[f]?.host?.[5];
      const hk = g ? layer.features.indexOf(g) : -1;
      if (hk < 0) return;
      const v = shared.map(({ d }, t) => ds.counts[i][d] / tot[t]);
      const h = shared.map(({ l }, t) => (hostShares ? layer.values[hk][l] / hTot[t] : layer.values[hk][l]));
      const c = corTest(v, h, 'spearman');
      if (Number.isFinite(c.r)) rows.push({ votu: f, host: g!, rho: c.r, p: c.p, q: 1, n: c.n });
    });
    const q = bh(rows.map((r) => r.p));
    rows.forEach((r, k) => (r.q = q[k]));
    const byHost = new Map<string, number[]>();
    rows.forEach((r) => byHost.set(r.host, [...(byHost.get(r.host) ?? []), r.rho]));
    const hosts = [...byHost.entries()].map(([h, v]) => ({ host: h, n: v.length, med: quantile(v, 0.5), sig: rows.filter((r) => r.host === h && r.q < 0.05 && r.rho > 0).length })).sort((a, b) => b.n - a.n);
    return { layer, used, fits: scored.filter((s) => s.hits).map((s) => s.k), rows: rows.sort((a, b) => a.p - b.p), hosts, shared: shared.length, hostShares };
  }, [ds, vir, layers, li, proc]);
  if (!layers.length) return (
    <div className="card"><h2>Virus–host coupling</h2><Empty text="Does each phage rise and fall with its predicted host? Add the bacterial profile of the same samples (genus table, any units) to find out."><button className="btn" onClick={() => ctx.goto('integration')}>Add the bacterial table</button></Empty></div>
  );
  if (!res || !res.rows.length) return <div className="card"><h2>Virus–host coupling</h2><Empty text={`None of the predicted host genera are features of the second table (${layers.map((l) => l.name).join(', ')}).`}><button className="btn" onClick={() => ctx.goto('integration')}>Change the second table</button></Empty></div>;
  const W = narrow ? PHONE_W : 500, rowH = 22, H = 24 + res.hosts.length * rowH, ml = narrow ? 124 : 170;
  const x = lin(-1, 1, ml, W - 20);
  return (
    <div className="card">
      <Figure title="Virus–host coupling" name="virus_host_coupling"
        subtitle={<>Spearman correlation across {res.shared} samples between each vOTU (dot) and its predicted host genus in “{res.layer.name}”, both as shares of their sample{res.hostShares ? '' : ' (the host values are used as they are: they are not all positive)'}; the bar is the median per host. {res.rows.filter((r) => r.q < 0.05 && r.rho > 0).length} of {res.rows.length} pairs are significantly positive (FDR &lt; 0.05).</>}
        tools={layers.length > 1 ? <select className="input" aria-label="Second table" value={res.used} onChange={(e) => setOwn([layers[+e.target.value].name, +e.target.value])}>{layers.map((l, k) => <option key={k} value={k} disabled={!res.fits.includes(k)}>{l.name}</option>)}</select> : undefined}
        onCsv={() => download('virus_host_coupling.tsv', toTsv(['vOTU', 'host_genus', 'spearman_rho', 'p', 'q', 'n'], res.rows.map((r) => [r.votu, r.host, r.rho, r.p, r.q, r.n])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Virus–host coupling" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.15 }}>
          {[-1, -0.5, 0, 0.5, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={4} y2={H - 16} /><text x={x(t)} y={H - 4} textAnchor="middle">{t}</text></g>)}
          {res.hosts.map((h, k) => {
            const yy = 14 + k * rowH;
            return <g key={h.host}>
              <text x={ml - 8} y={yy + 4} textAnchor="end" fontSize={11}
                {...(narrow && { onMouseMove: (e: React.MouseEvent) => showTip(e, `<b>${esc(h.host)}</b>, ${h.n} vOTUs`), onMouseLeave: hideTip })}>{trunc(h.host, narrow ? 14 : 24)} ({h.n})</text>
              <line x1={x(h.med)} x2={x(h.med)} y1={yy - 8} y2={yy + 8} stroke="var(--ink)" strokeWidth={2.5} />
              {res.rows.filter((r) => r.host === h.host).map((r) => <circle key={r.votu} cx={x(r.rho)} cy={yy} r={3.4} fill={r.q < 0.05 ? (r.rho > 0 ? '#0EA5E9' : '#E11D48') : '#94A3B8'} fillOpacity={0.8}
                onMouseMove={(e) => showTip(e, `<b>${esc(r.votu)}</b> and ${esc(r.host)}<br>ρ = ${r.rho.toFixed(2)}, q ${fmtP(r.q)}`)} onMouseLeave={hideTip} onClick={() => ctx.toggle(r.votu)} style={{ cursor: 'pointer' }} />)}
            </g>;
          })}
        </svg>
      </Figure>
      <About><p>Positive coupling is expected when phages replicate with their hosts; decoupling can point to lysogeny or wrong host predictions.</p></About>
    </div>
  );
}

function VirusHostNetwork({ ctx }: { ctx: Ctx }) {
  const { ds, dsAll, proc } = ctx;
  const vir = dsAll.virome ?? {};
  const [layout, setLayout] = useKept<Layout>('virome layout', 'fcose', isLayout);
  const net = useMemo(() => {
    const call = new Map(ctx.da?.map((r) => [r.taxon, hitDirection(r, ctx.methods, ctx.st.alpha)]) ?? []);
    const mean = meanShare({ ds, proc });
    const fams = [...new Set(ds.features.map((f) => vir[f]?.taxonomy?.[5] || vir[f]?.taxonomy?.[3] || 'Unclassified'))];
    const pairs = ds.features.flatMap((f) => hostsOf(vir[f]).filter((h) => h.lineage[5]).map((h) => ({ v: f, h: h.lineage[5], w: (h.confidence ?? 100) / 100 })));
    const hosts = [...new Set(pairs.map((p) => p.h))];
    const nodes: VNode[] = [
      ...[...new Set(pairs.map((p) => p.v))].map((v) => { const fam = vir[v]?.taxonomy?.[5] || vir[v]?.taxonomy?.[3] || 'Unclassified'; const c = call.get(v); return { id: v, label: v, size: 3 + Math.sqrt(mean.get(v) ?? 0) * 40, group: fam, color: shade(TAXON_COLORS, fams.indexOf(fam)), ring: c && c !== 'ns' ? ctx.groupColor(c === 'up' ? ctx.st.groupB : ctx.st.groupA) : undefined, tip: `<b>${esc(v)}</b><br>${esc(fam)}, ${esc(vir[v]?.lifestyle ?? 'lifestyle unknown')}<br>host ${esc(vir[v]?.host?.[5] ?? '')}` }; }),
      ...hosts.map((h) => ({ id: 'host:' + h, label: h, size: 9, group: 'host', named: true, shape: 'square' as const, color: 'var(--muted)', tip: `<b>${esc(h)}</b><br>${pairs.filter((p) => p.h === h).length} phages` })),
    ];
    const edges: VEdge[] = pairs.map((p) => ({ source: p.v, target: 'host:' + p.h, color: vir[p.v]?.lifestyle === 'temperate' ? '#F59E0B' : '#64748B', width: 0.6 + p.w, dash: vir[p.v]?.lifestyle === 'temperate' }));
    const lab = {
      edges: pairs.map((p) => ({ source: p.v, target: p.h, weight: p.w, sourceLayer: 'Virome', targetLayer: 'Bacterial hosts' })),
      groups: {
        hosts: Object.fromEntries(hosts.map((h) => [h, pairs.filter((p) => p.h === h).map((p) => p.v)])),
        'viral families': Object.fromEntries(fams.map((fm) => [fm, pairs.filter((p) => (vir[p.v]?.taxonomy?.[5] || vir[p.v]?.taxonomy?.[3] || 'Unclassified') === fm).map((p) => p.v)])),
      },
    };
    return { nodes, edges, lab, fams };
  }, [ds, vir, proc, ctx.da, ctx.methods, ctx.st.alpha, ctx.palette]);
  return (
    <div className="card">
      <Figure title="Virus–host network" name="virus_host_network"
        subtitle={<>vOTUs (circles) linked to their predicted host genus (squares). <Hint label="Colours and lines">Circles are coloured by viral family, sized by abundance and ringed in the colour of the group they are higher in. Amber dashed edges = temperate phages.</Hint></>}
        tools={<LayoutPick value={layout} onChange={setLayout} />}>
        <NetworkView nodes={net.nodes} edges={net.edges} layout={layout} labels="hubs" selected={ctx.selected} onNodeClick={(id) => !id.startsWith('host:') && ctx.toggle(id)} title="Virus–host network" />
        <div className="legend">{net.fams.slice(0, 12).map((fm, k) => <span key={fm}><i style={{ background: shade(TAXON_COLORS, k) }} />{fm}</span>)}{net.fams.length > 12 && <span>and {net.fams.length - 12} more, named when you point at a circle</span>}</div>
      </Figure>
      <LabExports name="madame_virus_host" edges={net.lab.edges} layered groupings={net.lab.groups} note="Arena3D: phages and their bacterial hosts as two layers (weight = host-prediction confidence, 1 where the method gives none). NORMA: groups by host or by viral family." />
    </div>
  );
}

function VotuTable({ ctx }: { ctx: Ctx }) {
  const { ds, dsAll, proc } = ctx;
  const vir = dsAll.virome ?? {};
  const call = useMemo(() => new Map(ctx.da?.map((r) => [r.taxon, hitDirection(r, ctx.methods, ctx.st.alpha)]) ?? []), [ctx.da, ctx.methods, ctx.st.alpha]);
  const rows = useMemo(() => {
    const mean = meanShare({ ds, proc });
    return ds.features.map((f) => { const v = vir[f] ?? {}; return { f, fam: v.taxonomy?.[5] || (v.taxonomy?.[3] ? `${v.taxonomy[3]} (class)` : 'Unclassified'), len: v.length, q: v.quality, comp: v.completeness, host: v.host?.[5] || '', life: v.lifestyle ?? '', cl: v.cluster ?? '', mean: mean.get(f) ?? 0 }; }).sort((a, b) => b.mean - a.mean);
  }, [ds, vir, proc]);
  const { shown, note: more } = useRowCap(rows, { first: 200 });
  return (
    <div className="card">
      <Figure title="Every virus" name="votus" subtitle="The analysed vOTUs, most abundant first. Click a row to select it in every view."
        onCsv={() => download('votu_annotation.tsv', toTsv(['vOTU', 'family', 'length', 'checkv_quality', 'completeness', 'host_genus', 'lifestyle', 'cluster', 'mean_rel_abundance', 'differential_call'], rows.map((r) => [r.f, r.fam, r.len ?? '', r.q ?? '', r.comp ?? '', r.host, r.life, r.cl, r.mean, call.get(r.f) ?? ''])))}>
        <div className="scroll"><table className="data">
          <thead><tr><th>vOTU</th><th>Family</th><th>Length</th><th>CheckV</th><th>Host</th><th>Lifestyle</th><th>Mean</th><th>Difference</th></tr></thead>
          <tbody>{shown.map((r) => { const c = call.get(r.f); return (
            <tr key={r.f} className={ctx.selected.has(r.f) ? 'sel' : ''} style={{ cursor: 'pointer' }} onClick={() => ctx.toggle(r.f)}>
              <td><RowButton pressed={ctx.selected.has(r.f)} title={r.f} onClick={() => ctx.toggle(r.f)}><b>{trunc(r.f, 26)}</b></RowButton></td><td>{trunc(r.fam, 26)}</td><td>{r.len ? `${(r.len / 1000).toFixed(1)} kb` : '–'}</td>
              <td>{r.q ? <span style={{ color: QCOL[r.q] }}>●</span> : ''} {r.q ?? '–'}{r.comp !== undefined ? ` (${r.comp.toFixed(0)}%)` : ''}</td>
              <td>{r.host || '–'}</td><td>{r.life || '–'}</td><td>{fmtPct(r.mean)}</td>
              <td>{c && c !== 'ns' ? <span className={'pill ' + c}>higher in {c === 'up' ? ctx.st.groupB : ctx.st.groupA}</span> : <span className="muted">{c ? 'none found' : '–'}</span>}</td>
            </tr>); })}</tbody>
        </table></div>
        {more}
      </Figure>
    </div>
  );
}
