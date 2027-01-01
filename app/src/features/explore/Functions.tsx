// Functional profiles (HUMAnN / PICRUSt2): which functions differ, and which taxa contribute to them.
// The function table itself runs through every other view (composition, diversity, differential, ML…) as features.
import { openTutorial } from '../data/tutorials';
import { useMemo, useState } from 'react';
import { useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { rankLabel } from '../../lib/core/process';
import { contributionShift } from '../../lib/core/functional';
import { labelAt } from '../../lib/core/taxonomy';
import { RANKS } from '../../lib/core/types';
import { download, toTsv } from '../../lib/io/export';
import { hitDirection, hitName, requiredVotes, voteThreshold } from '../../lib/methods/da';
import { PAGE_W, tooWide } from './chart';
import { levelName } from './names';
import { Hint, About, Empty, Figure, OTHER_COLOR, RowButton, Seg, TAXON_COLORS, esc, fixed, fmtP, fmtPct, hideTip, lin, niceTicks, showTip, trunc, useRowCap } from '../../ui';
import LabExports from '../network/LabExports';
import Activity from './Activity';
import { offered } from '../../app/postponed';
import { hitSide, wasTested } from '../compare/wording';

export default function Functions({ ctx }: { ctx: Ctx }) {
  const { ds } = ctx;
  if (ds.kind !== 'functions') {
    return (
      <>
      <div className="card">
        <h2>Load a table of functions</h2>
        <p className="lede">Analyse what the community can do instead of who is there. Functions then go through every page: composition, diversity, differential abundance, machine learning and networks.</p>
        <Empty text="The loaded table does not hold functions. Load a pathway or gene-family table from HUMAnN or PICRUSt2.">
          <button className="btn primary" onClick={() => ctx.goto('data')}>Upload a HUMAnN / PICRUSt2 table</button>
          <button className="btn" onClick={() => void ctx.requestWorkspace(openTutorial('functions', 'functions'))}>Load the functional example</button>
        </Empty>
        <About title="Which files can be loaded">
          <p>HUMAnN <code>pathabundance</code> / <code>genefamilies</code> (joined; stratified rows are kept as taxon contributions).</p>
          <p>PICRUSt2 <code>path_abun_unstrat.tsv</code>, <code>pred_metagenome_unstrat.tsv</code> (KO, EC), their stratified versions or <code>pred_metagenome_contrib.tsv</code>.</p>
          <p>EC numbers also collapse to their enzyme classes.</p>
        </About>
      </div>
      {offered('activity') && <Activity ctx={ctx} />}
      </>
    );
  }
  return <FunctionsView ctx={ctx} />;
}

function FunctionsView({ ctx }: { ctx: Ctx }) {
  const { ds, proc, da, st } = ctx;
  const rankIdx = RANKS.indexOf(st.rank);
  // processed function (or level) label → contributing features of the raw table
  const members = useMemo(() => {
    const m = new Map<string, string[]>();
    ds.features.forEach((f) => { const l = labelAt(ds.taxonomy[f] ?? [], rankIdx).path.join('|'); (m.get(l) ?? m.set(l, []).get(l)!).push(f); });
    // matched by the whole path: two levels can have one name, and a name can end with something in brackets
    return new Map(proc.taxa.map((t, i) => [t, m.get(proc.lineage[i].join('|')) ?? []]));
  }, [ds, proc, rankIdx]);
  const ranked = useMemo(() => {
    const call = new Map(da?.map((r) => [r.taxon, r]) ?? []);
    return proc.taxa.map((t, i) => { const r = call.get(t); return { t, i, mean: proc.rel[i].reduce((a, b) => a + b, 0) / Math.max(1, proc.samples.length), r, hit: r ? hitDirection(r, ctx.methods, st.alpha) : 'ns' }; })
      .sort((a, b) => (a.r && b.r ? (a.hit !== 'ns' ? 0 : 1) - (b.hit !== 'ns' ? 0 : 1) || a.r.rra - b.r.rra : b.mean - a.mean));
  }, [proc, da, ctx.methods, st.alpha]);
  const { shown, note: more } = useRowCap(ranked, { first: 80, rest: 'The Methods & exports page has the full table.' });
  const [picked, setPicked] = useState<string | null>(null);
  const cur = picked && proc.taxa.includes(picked) ? picked : ranked[0]?.t ?? null;
  const hits = ranked.filter((x) => x.hit !== 'ns').length;
  const types = [...new Set(ds.features.map((f) => ds.taxonomy[f]?.[0]))].join(', ');

  return (
    <>
      <div className="card">
        <h2>{da ? `${hits} of ${proc.taxa.length.toLocaleString('en')} functions ${hits === 1 ? 'differs' : 'differ'}` : `${proc.taxa.length.toLocaleString('en')} functions, most abundant first`}</h2>
        <p className="lede">{da ? <>{ctx.contrast.numeric && 'Change '}{ctx.contrast.title}, by {ctx.methods.length === 1 ? hitName(ctx.methods) : 'the consensus of methods'} (<button type="button" className="link-btn" onClick={() => ctx.goto('differential')}>see the full results</button>). </> : null}{ds.contrib ? 'Choose a function to see which taxa carry it.' : 'This table does not say which taxa carry each function: for that, load HUMAnN stratified rows or PICRUSt2 stratified/contrib output.'}</p>
        <div className="scroll" style={{ maxHeight: 340 }}><table className="data">
          <thead><tr><th>Function</th><th>Mean share</th><th>{hitName(ctx.methods)} log2</th><th>Result</th></tr></thead>
          <tbody>{shown.map(({ t, mean, r, hit }) => (
            <tr key={t} className={t === cur ? 'sel' : ''} style={{ cursor: 'pointer' }} onClick={() => setPicked(t)}>
              <td><RowButton pressed={t === cur} title={t} onClick={() => setPicked(t)}><b>{trunc(t, 70)}</b></RowButton></td><td>{fmtPct(mean)}</td><td>{r && wasTested(r, ctx.methods) ? fixed(r.consensusEffect, 2) : '–'}</td>
              <td>{hit !== 'ns' ? <span className={'pill ' + hit}>{hitSide(hit, ctx)}</span> : ''}</td>
            </tr>))}</tbody>
        </table></div>
        {more}
        <p className="small muted">{ds.features.length.toLocaleString('en')} features ({types}), shown at the {rankLabel(ds, proc)} level: {proc.taxa.length.toLocaleString('en')} after filtering.{ds.contrib ? ` ${ds.contrib.taxa.length} taxa contribute to them.` : ''}</p>
      </div>
      {ds.contrib && cur && <Contributions ctx={ctx} label={cur} features={members.get(cur) ?? []} />}
      {ds.contrib && <FunctionTaxonExport ctx={ctx} ranked={ranked} members={members} />}
      {offered('activity') && <Activity ctx={ctx} />}
    </>
  );
}

/** contributions of each taxon to a set of features, per analysed sample */
function useContrib(ctx: Ctx, features: string[]) {
  const c = ctx.ds.contrib!;
  return useMemo(() => {
    const sPos = new Map(c.samples.map((s, j) => [s, j]));
    const idx = ctx.proc.samples.map((s) => sPos.get(s) ?? -1);
    const byTaxon = new Map<number, number[]>();
    for (const f of features) for (const { t, v } of c.rows[f] ?? []) {
      const acc = byTaxon.get(t) ?? new Array(idx.length).fill(0);
      idx.forEach((j, k) => { if (j >= 0) acc[k] += v[j]; });
      byTaxon.set(t, acc);
    }
    return [...byTaxon.entries()].map(([t, v]) => ({ taxon: c.taxa[t], v, total: v.reduce((a, b) => a + b, 0) })).sort((a, b) => b.total - a.total);
  }, [c, ctx.proc, features]);
}

function Contributions({ ctx, label, features }: { ctx: Ctx; label: string; features: string[] }) {
  const { proc, st, levels, groups } = ctx;
  const rows = useContrib(ctx, features);
  const [mode, setMode] = useKept<'abs' | 'share'>('functions scale', 'abs', (v) => ['abs', 'share'].includes(v));
  const top = rows.slice(0, 10);
  const other = rows.slice(10);
  const series = [...top.map((r, k) => ({ name: r.taxon, v: r.v, color: r.taxon === 'unclassified' ? '#CBD5E1' : TAXON_COLORS[k % TAXON_COLORS.length] })),
    ...(other.length ? [{ name: `Other (${other.length})`, v: proc.samples.map((_, j) => other.reduce((s, r) => s + r.v[j], 0)), color: OTHER_COLOR }] : [])];
  const order = levels.flatMap((l) => [...(groups.get(l) ?? [])].sort((a, b) => series.reduce((s, x) => s + x.v[b], 0) - series.reduce((s, x) => s + x.v[a], 0)));
  const tot = proc.samples.map((_, j) => series.reduce((s, x) => s + x.v[j], 0));
  const val = (x: number[], j: number) => (mode === 'share' ? (tot[j] > 0 ? x[j] / tot[j] : 0) : x[j]);
  const maxV = mode === 'share' ? 1 : Math.max(1e-12, ...tot);
  const W = Math.max(PAGE_W, 70 + order.length * 12), H = 320, m = { l: 58, r: 10, t: 12, b: 34 };
  const bw = (W - m.l - m.r) / Math.max(1, order.length);
  const y = lin(0, maxV, H - m.b, m.t);
  // who drives the difference between the groups, in shares of the sample (see contributionShift)
  const A = ctx.idxA, B = ctx.idxB;
  const shift = contributionShift(rows, proc.depth, A, B);
  const sumAbs = shift.reduce((s, r) => s + Math.abs(r.d), 0) || 1;
  shift.sort((p, q) => Math.abs(q.d) - Math.abs(p.d));
  const { shown, note: more } = useRowCap(shift, { first: 15 });
  // the test of the function itself: the FDR at which enough methods agree, or the FDR of the only method
  const tested = ctx.da?.find((r) => r.taxon === label), n = ctx.methods.length, votes = requiredVotes(n);
  const fdr = !tested ? NaN : n === 1 ? tested.methods[ctx.methods[0].id].q : voteThreshold(tested, ctx.methods, ctx.st.alpha);
  const verdict = !tested ? '' : ` Test of the function itself (${ctx.contrast.title}): ${n === 1 ? `FDR ${fmtP(fdr)} (${ctx.methods[0].name}).`
    : Number.isFinite(fdr) ? `${votes === n ? '' : 'at least '}${votes} of ${n} methods find the same direction at FDR ${fmtP(fdr)}.` : `fewer than ${votes} of ${n} methods agree on a direction.`}`;

  return (
    <div className="card">
      <Figure title={`Who carries it: ${trunc(label, 60)}`} name="function_contributions"
        subtitle={`Contribution of each taxon in each sample${features.length > 1 ? `, summed over ${features.length} functions at this level` : ''}. ${mode === 'share' ? 'Bars show each taxon\'s share of the function.' : 'Bars show absolute contributions.'}`}
        tools={<Seg value={mode} options={[{ value: 'abs', label: 'Absolute' }, { value: 'share', label: 'Share' }]} onChange={setMode} />}
        onCsv={() => download('function_contributions.tsv', toTsv(['taxon', ...proc.samples], rows.map((r) => [r.taxon, ...r.v])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Function contributions" className={tooWide(W)} width={W}>
          {niceTicks(0, maxV).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{mode === 'share' ? `${+(t * 100).toPrecision(6)}%` : +t.toPrecision(3)}</text></g>)}
          {order.map((j, k) => {
            let acc = 0;
            return <g key={j}>{series.map((sr) => {
              const v = val(sr.v, j); const y0 = y(acc), y1 = y(acc + v); acc += v;
              return v > 0 ? <rect key={sr.name} x={m.l + k * bw + 0.5} width={Math.max(1, bw - 1)} y={y1} height={Math.max(0, y0 - y1)} fill={sr.color}
                onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[j])}</b> (${esc(levelName(ctx.sampleGroup(j)))})<br>${esc(sr.name)}: ${mode === 'share' ? fmtPct(v) : v.toPrecision(3)}`)} onMouseLeave={hideTip} /> : null;
            })}</g>;
          })}
          {levels.map((l) => {
            const idx = order.map((j, k) => ({ j, k })).filter(({ j }) => ctx.sampleGroup(j) === l);
            if (!idx.length) return null;
            const x0 = m.l + idx[0].k * bw, x1 = m.l + (idx[idx.length - 1].k + 1) * bw;
            return <g key={l}><line x1={x0 + 2} x2={x1 - 2} y1={H - m.b + 6} y2={H - m.b + 6} stroke={ctx.groupColor(l)} strokeWidth={4} /><text x={(x0 + x1) / 2} y={H - m.b + 22} textAnchor="middle" fontSize={12}>{trunc(levelName(l), 18)}</text></g>;
          })}
        </svg>
        <div className="legend">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{trunc(s.name, 28)}</span>)}</div>
      </Figure>
      {A.length > 0 && B.length > 0 && (
        <>
          <h3>Which taxa drive the change from {st.groupA} to {st.groupB}</h3>
          <div className="scroll" style={{ maxHeight: 300 }}><table className="data">
            <thead><tr><th>Taxon</th><th>Mean share in {trunc(st.groupA, 12)}</th><th>Mean share in {trunc(st.groupB, 12)}</th><th>Difference (Δ)</th><th>Share of the change</th></tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.taxon} className={ctx.selected.has(r.taxon) ? 'sel' : ''} style={{ cursor: 'pointer' }} onClick={() => ctx.toggle(r.taxon)}>
                <td><RowButton pressed={ctx.selected.has(r.taxon)} title={r.taxon} onClick={() => ctx.toggle(r.taxon)}><b>{trunc(r.taxon, 36)}</b></RowButton></td><td>{fmtPct(r.a)}</td><td>{fmtPct(r.b)}</td>
                <td style={{ color: r.d > 0 ? 'var(--coral-ink)' : 'var(--teal)' }}>{r.d > 0 ? '+' : '−'}{fmtPct(Math.abs(r.d))}</td><td>{fmtPct(Math.abs(r.d) / sumAbs)}</td>
              </tr>))}</tbody>
          </table></div>
          {more}
          <p className="small muted">{verdict} <Hint>Δ = difference of the group means of each taxon's contribution, as a share of all the functions measured in that sample, so that a difference in sequencing depth is not read as a difference in the community. The shares say how much of the total change each taxon accounts for (a function can rise because one taxon expands while others shrink).</Hint></p>
        </>
      )}
    </div>
  );
}

/** Function–taxon network for the differential (or most abundant) functions, for Arena3D / NORMA. */
function FunctionTaxonExport({ ctx, ranked, members }: { ctx: Ctx; ranked: { t: string; hit: string }[]; members: Map<string, string[]> }) {
  const c = ctx.ds.contrib!;
  const net = useMemo(() => {
    const sig = ranked.filter((x) => x.hit !== 'ns');
    const pick = (sig.length ? sig : ranked).slice(0, 40);
    const sPos = new Map(c.samples.map((s, j) => [s, j]));
    const idx = ctx.proc.samples.map((s) => sPos.get(s)).filter((j): j is number => j !== undefined);
    const edges: { source: string; target: string; weight: number; sourceLayer: string; targetLayer: string }[] = [];
    const groups: Record<string, string[]> = {};
    for (const { t } of pick) {
      const tot = new Map<number, number>();
      for (const f of members.get(t) ?? []) for (const { t: k, v } of c.rows[f] ?? []) tot.set(k, (tot.get(k) ?? 0) + idx.reduce((s, j) => s + v[j], 0));
      const sum = [...tot.values()].reduce((a, b) => a + b, 0) || 1;
      const keep = [...tot.entries()].map(([k, v]) => ({ taxon: c.taxa[k], share: v / sum })).filter((x) => x.share >= 0.02 && x.taxon !== 'unclassified');
      keep.forEach((x) => edges.push({ source: t, target: x.taxon, weight: +x.share.toFixed(4), sourceLayer: 'Functions', targetLayer: 'Taxa' }));
      groups[t] = keep.map((x) => x.taxon);
    }
    return { edges, groups, n: pick.length, sig: sig.length > 0 };
  }, [ranked, members, c, ctx.proc]);
  return (
    <div className="card">
      <h2>Function–taxon network</h2>
      <p className="lede">{net.n} {net.sig ? 'differential' : 'most abundant'} functions, each linked to the taxa that contribute to it. <Hint>A link needs a share of at least 2%. The weight of a link is that share.</Hint></p>
      <LabExports name="madame_function_taxon" edges={net.edges} layered groupings={{ functions: net.groups }} note="Arena3D: functions and taxa in two layers. NORMA: one annotation group per function (its contributors)." />
    </div>
  );
}
