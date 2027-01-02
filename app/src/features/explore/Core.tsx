// Core microbiome: taxa found in most samples above a detection threshold (Shade & Handelsman 2012; the
// prevalence × detection heatmap of the microbiome R package, Lahti & Shetty). Also the core of each group and what
// the groups share.
import { useMemo, useState } from 'react';
import { oneOf, useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { isMissing } from '../../lib/core/missing';
import { groupCores, prevalences } from '../../lib/core/occurrence';
import type { EntitySet } from '../../lib/core/sets';
import { download, toTsv } from '../../lib/io/export';
import { median } from '../../lib/stats/stats';
import { rowsName, rowsNoun } from '../compare/wording';
import { addList } from '../overlap/addList';
import { tableNotes } from '../overlap/notes';
import { Overlap } from '../overlap/Overlap';
import { widest } from './chart';
import { Explain, Empty, Field, Figure, RowButton, Seg, esc, fmtPct, hideTip, sequential, showTip, trunc, useRowCap, PHONE_W, phoneName, useNarrow } from '../../ui';
import { groupText } from '../../ui/groupText';

const DETECTIONS = [0, 0.00001, 0.0001, 0.001, 0.005, 0.01, 0.02, 0.05, 0.1];
const detLabel = (d: number) => (d === 0 ? '> 0' : `${+(d * 100).toPrecision(2)}%`);

export default function Core({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { proc, groups } = ctx;
  const levels = useMemo(() => ctx.levels.filter((l) => !isMissing(l)), [ctx.levels]);
  const [prev, setPrev] = useKept('core prevalence', 0.8, oneOf(0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 1));
  const [det, setDet] = useKept('core detection', 0.001, oneOf(...DETECTIONS));
  const [wanted, setScope] = useKept<'all' | 'groups'>('core scope', 'all', oneOf('all', 'groups')), scope = levels.length > 1 ? wanted : 'all';
  const [view, setView] = useKept<'table' | 'upset'>('view core groups', 'table', oneOf('table', 'upset'));
  const [leftOut, setLeftOut] = useKept<string[]>(`view core left out ${ctx.st.groupField}`, []), [asked, setAsked] = useKept('view core at least', 1);
  const all = useMemo(() => proc.samples.map((_, j) => j), [proc]);
  const grid = useMemo(() => DETECTIONS.map((d) => prevalences(proc.rel, all, d)), [proc, all]);
  const pAt = useMemo(() => prevalences(proc.rel, all, det), [proc, all, det]);
  const core = useMemo(() => proc.taxa.map((t, i) => ({ t, i, p: pAt[i], m: proc.rel[i].reduce((a, b) => a + b, 0) / Math.max(1, all.length) })).filter((x) => x.p >= prev).sort((a, b) => b.p - a.p || b.m - a.m), [proc, all, pAt, prev]);
  const coreShare = useMemo(() => all.map((j) => core.reduce((s, c) => s + proc.rel[c.i][j], 0)), [all, core, proc]);
  const medShare = coreShare.length ? median(coreShare) : 0;
  // heatmap rows: taxa that reach the prevalence at the lowest detection, most prevalent first (max 40)
  const candidates = proc.taxa.map((t, i) => ({ t, i })).filter(({ i }) => grid[0][i] >= Math.min(prev, 0.5));
  const rows = [...candidates].sort((a, b) => DETECTIONS.reduce((s, _, d) => s + grid[d][b.i], 0) - DETECTIONS.reduce((s, _, d) => s + grid[d][a.i], 0)).slice(0, 40);
  const label = (t: string) => (narrow ? phoneName(t) : trunc(t, 36));
  const rh = 18, ml = narrow ? 118 : 14 + widest(rows.map(({ t }) => label(t)), 11.5), mt = narrow ? 50 : 28, W = narrow ? PHONE_W : 660, keyX = narrow ? 14 : ml, cell = Math.min(58, (W - ml - (narrow ? 8 : 0)) / DETECTIONS.length), H = mt + rows.length * rh + 62;
  // per-group cores
  const used = useMemo(() => { const own = levels.filter((l) => !leftOut.includes(l)); return own.length > 1 ? own : levels; }, [levels, leftOut]);
  const cores = useMemo(() => groupCores(proc.taxa, proc.rel, used.map((l) => [l, groups.get(l) ?? []]), det, prev), [used, groups, proc, det, prev]);
  const sets = useMemo(() => cores.map((g): EntitySet => ({ id: g.group, name: g.group, members: g.core, color: ctx.groupColor(g.group) })), [cores, ctx.palette]);
  const atLeast = Math.min(asked, Math.max(1, cores.length));
  const shared = proc.taxa.filter((t) => cores.length > 0 && cores.every((g) => g.core.has(t)));
  const inCores = proc.taxa.map((t, i) => ({ t, i, inN: cores.filter((g) => g.core.has(t)).length })).filter((x) => x.inN >= atLeast).sort((a, b) => b.inN - a.inN);
  const above = `more than ${detLabel(det).replace('> ', '')} abundance`, share = `${Math.round(prev * 100)}%`, noun = (n: number) => rowsNoun(ctx.ds, ctx.proc, n);
  const tools = <>
    <select value={prev} onChange={(e) => setPrev(+e.target.value)} aria-label="Prevalence">{[0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 1].map((v) => <option key={v} value={v}>In at least {Math.round(v * 100)}% of samples</option>)}</select>
    <select value={det} onChange={(e) => setDet(+e.target.value)} aria-label="Detection threshold">{DETECTIONS.map((d) => <option key={d} value={d}>Abundance above {detLabel(d).replace('> ', '')}</option>)}</select>
    {levels.length > 1 && <Seg value={scope} options={[{ value: 'all', label: 'All samples' }, { value: 'groups', label: 'By group' }]} onChange={setScope} />}
    {scope === 'groups' && <Seg value={view} options={[{ value: 'table', label: 'Table' }, { value: 'upset', label: 'UpSet' }]} onChange={setView} />}
  </>;
  // a taxon outside the core of a group is not absent from it: its share of samples is shown wherever it is missing from a core
  const notAbsent = <p className="small muted">A {noun(1)} outside the core of a group can still be present there. <Explain title="What outside the core means" label="More"><p>It is in fewer than {share} of the samples of the group, or below the abundance you chose.</p></Explain></p>;
  const dependence = <p className="small muted">The core depends strongly on the thresholds and on sequencing depth; report both.</p>;
  const choice = <AtLeast ctx={ctx} n={atLeast} setN={setAsked} groups={cores.length} taxa={inCores.map((x) => x.t)} noun={noun} />;
  const coreTable = useRowCap(core, { keep: (c) => ctx.selected.has(c.t) });
  const table = useRowCap(inCores, { keep: ({ t }) => ctx.selected.has(t) });
  const include = levels.length > 2 && <div className="fields"><Field size="wide" label="Groups to include"><div className="taglist">{levels.map((l) => { const on = used.includes(l); return <button key={l} type="button" className={'chip' + (on ? ' on' : '')} aria-pressed={on} disabled={on && cores.length < 3} onClick={() => setLeftOut(levels.filter((x) => (x === l ? on : !used.includes(x))))}>{l}</button>; })}</div></Field></div>;
  if (scope === 'groups' && view === 'upset' && levels.length > 1) return (
    <div className="card">
      <Overlap ctx={ctx} name="core_upset" title="Which core taxa do the groups share?" sets={sets} noun={noun} tools={tools} aside={choice}
        subtitle={<>A {noun(1)} is in the core of a group when it has {above} in at least {share} of its samples. Every group is judged by its own samples.</>}
        empty={`No ${noun(1)} has ${above} in at least ${share} of the samples of any group. Choose a lower prevalence or a lower abundance.`}
        notes={[...tableNotes(ctx), ['groups_from', ctx.st.groupField], ['samples', cores.map((g) => `${g.group} ${g.of}`).join('; ')], ['member', `core of the group: ${above} in at least ${share} of its samples`], ['no', 'not in the core; it can still be present in fewer samples or at a lower abundance']]}>
        {(taxa) => <>
          <h4>Share of the samples of each group</h4>
          <div className="scroll core-shares"><table className="data"><thead><tr><th>{noun(1).replace(/^./, (c) => c.toUpperCase())}</th>{used.map((l) => <th key={l} title={l}>{trunc(l, 12)}</th>)}</tr></thead>
            <tbody>{proc.taxa.flatMap((t, i) => (taxa.includes(t) ? [<tr key={t}><td title={t}>{trunc(t, 24)}</td>{cores.map((g) => <td key={g.group} style={{ fontWeight: g.core.has(t) ? 700 : 400 }}>{fmtPct(g.shares[i])}</td>)}</tr>] : []))}</tbody></table></div>
          <p className="small muted">With {above}. Bold: in the core of the group.</p>
        </>}
      </Overlap>
      {include}{dependence}{notAbsent}
    </div>
  );
  return (
    <div className="card">
      <Figure title={scope === 'all' ? `Core microbiome: ${core.length} ${rowsName(ctx.ds, ctx.proc, core.length)}` : 'Core microbiome of each group'} name="core_microbiome"
        subtitle={scope === 'all' ? core.length === 0 ? <>No {noun(1)} has more than {detLabel(det).replace('> ', '')} abundance in at least {Math.round(prev * 100)}% of the samples. Choose a lower prevalence or a lower abundance.</> : <>{core.length === 1 ? `This ${noun(1)} has` : `These ${noun(2)} have`} more than {detLabel(det).replace('> ', '')} abundance in at least {Math.round(prev * 100)}% of the samples. {core.length === 1 ? 'It makes' : 'Together they make'} up a median {fmtPct(medShare)} of each sample.</>
          : <>A taxon is in the core of a group when it has {above} in at least {share} of its samples. The numbers are the share of samples, in bold where it is in the core.</>}
        tools={tools}
        onCsv={() => download('core_microbiome.tsv', toTsv(['taxon', ...DETECTIONS.map((d) => `prevalence_det_${d}`), ...cores.map((g) => `prevalence_${g.group}_det_${det}`)], proc.taxa.map((t, i) => [t, ...DETECTIONS.map((_, d) => grid[d][i]), ...cores.map((g) => g.shares[i])])))}>
        {scope === 'all' ? (
          rows.length === 0 ? <Empty text="No taxon is found in this many samples. Choose a lower prevalence." /> : (
            <div className="split">
              <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Prevalence of taxa across detection thresholds">
                {DETECTIONS.map((d, k) => <text key={d} {...(narrow ? { transform: `translate(${ml + k * cell + cell / 2 + 4},${mt - 6}) rotate(-60)` } : { x: ml + k * cell + cell / 2, y: mt - 9, textAnchor: 'middle' })} fontSize={11} fontWeight={d === det ? 700 : 400}>{detLabel(d)}</text>)}
                {rows.map(({ t, i }, r) => (
                  <g key={t}>
                    <text x={ml - 8} y={mt + r * rh + rh * 0.72} textAnchor="end" fontSize={11.5} fontWeight={pAt[i] >= prev ? 700 : 400}>{label(t)}</text>
                    {DETECTIONS.map((d, k) => { const v = grid[k][i]; return <rect key={d} x={ml + k * cell} y={mt + r * rh} width={cell - 1} height={rh - 1} fill={sequential(v)}
                      onMouseMove={(e) => showTip(e, `<b>${esc(t)}</b><br>above ${detLabel(d)} in ${fmtPct(v)} of samples`)} onMouseLeave={hideTip} />; })}
                  </g>
                ))}
                <rect x={ml + DETECTIONS.indexOf(det) * cell - 1} y={mt - 1} width={cell + 1} height={rows.length * rh + 1} fill="none" stroke="var(--ink)" strokeWidth={1.5} />
                <text x={ml + (DETECTIONS.length * cell) / 2} y={H - 42} textAnchor="middle" fontSize={12}>detection threshold{narrow ? '' : ' (relative abundance)'}</text>
                <defs><linearGradient id="core-grad">{Array.from({ length: 11 }, (_, k) => <stop key={k} offset={`${k * 10}%`} stopColor={sequential(k / 10)} />)}</linearGradient></defs>
                <text x={keyX} y={H - 8} fontSize={11}>0%</text>
                <rect x={keyX + 24} y={H - 18} width={150} height={12} fill="url(#core-grad)" />
                <text x={keyX + 180} y={H - 8} fontSize={11}>100% of samples</text>
              </svg>
              {core.length > 0 && (
                <div>
                  <div className="scroll" style={{ maxHeight: 760 }}><table className="data" {...coreTable.nosort}>
                    <thead><tr><th>Core taxon</th><th>Samples</th><th>Mean</th></tr></thead>
                    <tbody>{coreTable.shown.map((c) => (
                      <tr key={c.t} className={ctx.selected.has(c.t) ? 'sel' : ''}><td><RowButton pressed={ctx.selected.has(c.t)} title={c.t} onClick={() => ctx.toggle(c.t)}>{trunc(c.t, 32)}</RowButton></td><td>{fmtPct(c.p)}</td><td>{fmtPct(c.m)}</td></tr>))}</tbody>
                  </table></div>
                  {coreTable.note}
                </div>
              )}
            </div>
          )
        ) : (
          <>
            <div className="grid3">
              {cores.map((g) => <div className="stat" key={g.group}><b style={{ color: groupText(ctx.groupColor(g.group)) }}>{g.core.size}</b><span>core taxa in {g.group} (n = {g.of})</span></div>)}
              <div className="stat"><b>{shared.length}</b><span>in the core of every group</span></div>
            </div>
            {choice}
            <div className="scroll" style={{ marginTop: 14 }}><table className="data" {...table.nosort}>
              <thead><tr><th>Taxon</th>{used.map((l) => <th key={l}>{trunc(l, 14)}</th>)}<th>Core in</th></tr></thead>
              <tbody>{table.shown.map(({ t, i }) => (
                <tr key={t} className={ctx.selected.has(t) ? 'sel' : ''}><td><RowButton pressed={ctx.selected.has(t)} title={t} onClick={() => ctx.toggle(t)}>{trunc(t, 40)}</RowButton></td>{cores.map((g) => <td key={g.group} style={{ fontWeight: g.core.has(t) ? 700 : 400 }}>{fmtPct(g.shares[i])}</td>)}
                  <td>{cores.filter((g) => g.core.has(t)).map((g) => g.group).join(', ')}</td></tr>))}</tbody>
            </table></div>
            {table.note}
          </>
        )}
      </Figure>
      {scope === 'all' && candidates.length > rows.length && <p className="small muted">The chart shows the {rows.length} most prevalent of {candidates.length} taxa.</p>}
      {scope === 'groups' && include}
      {dependence}
      {scope === 'groups' && notAbsent}
    </div>
  );
}

/** "In the core of at least N groups": how many that are, and what can be done with them. */
function AtLeast({ ctx, n, setN, groups, taxa, noun }: { ctx: Ctx; n: number; setN: (n: number) => void; groups: number; taxa: string[]; noun: (n: number) => string }) {
  const [saved, setSaved] = useState('');
  return (
    <div className="core-least">
      <p><label>In the core of at least <select value={n} onChange={(e) => { setN(+e.target.value); setSaved(''); }}>{Array.from({ length: groups }, (_, k) => <option key={k} value={k + 1}>{k + 1}</option>)}</select> of {groups} groups</label>: <b>{taxa.length} {noun(taxa.length)}</b></p>
      {taxa.length > 0 && <p className="small"><button type="button" className="link-btn" onClick={() => ctx.setSelected(new Set(taxa))}>Select {taxa.length === 1 ? 'it' : 'them'}</button> or <button type="button" className="link-btn" onClick={() => setSaved(addList(ctx, { name: `Core of at least ${n} of ${groups} groups`, taxa, source: 'core microbiome' }))}>save {taxa.length === 1 ? 'it' : 'them'} as a list</button>{saved && <span role="status">. {saved}</span>}</p>}
    </div>
  );
}
