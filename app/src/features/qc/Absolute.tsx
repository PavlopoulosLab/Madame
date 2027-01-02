// Absolute abundance: set up the microbial load (measured, or from a spike-in), see how it differs between groups,
// and compare differences in relative and in absolute abundance (compositional effects: a taxon can look "up" in
// proportion only because others went down).
import { openTutorial } from '../data/tutorials';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { idOf } from '../../workers/useTask';
import { absoluteMatrix, computeLoad, validLoad, numericFields, suggestSpikes, type AbsoluteSettings } from '../../lib/core/absolute';
import { rankLabel } from '../../lib/core/process';
import { download, toTsv } from '../../lib/io/export';
import { isStrArr } from '../../lib/io/sessionParts';
import { bh, mannWhitney, median } from '../../lib/stats/stats';
import { About, Empty, Field, Figure, RowButton, Seg, esc, fmtP, hideTip, lin, niceTicks, showTip, trunc, PHONE_W, useNarrow } from '../../ui';
import NoGroups from '../compare/NoGroups';
import { levelName } from '../explore/names';
import { rowsNoun, usableGroups } from '../compare/wording';

const power = (e: string | number) => '10' + String(e).replace(/[-0-9]/g, (c) => (c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[+c]));
const sci = (v: number, digits = 2) => {
  if (!Number.isFinite(v)) return 'none';
  const [m, e] = v.toExponential(digits).split('e');
  return `${m} × ${power(e.replace('+', ''))}`;
};

/** The column that measures the load, when its name says so ("cells_per_g", "16S copies/mL"), with the unit in that name. */
function suggestLoad(fields: string[]): Pick<AbsoluteSettings, 'loadField' | 'unit'> {
  for (const f of fields) {
    const m = /(cells|copies)[ _.]?(?:per|\/)[ _.]?(g|ml)(?![a-z])/i.exec(f);
    if (m) return { loadField: f, unit: `${m[1].toLowerCase()}/${m[2].toLowerCase() === 'g' ? 'g' : 'mL'}` };
  }
  return { unit: 'cells/g' };
}

/** A form as this page keeps it; empty until the user changes something, as a suggestion is no work of the user. */
type Draft = Partial<AbsoluteSettings>;
const isDraft = ({ method, spike, spikeAmount, qmp, ...texts }: Draft) => (!method || method === 'load' || method === 'spike') && (!spike || isStrArr(spike))
  && ['undefined', 'number'].includes(typeof spikeAmount) && ['undefined', 'boolean'].includes(typeof qmp) && Object.values(texts).every((t) => t === undefined || typeof t === 'string');

// starts again when the data change; columns and taxa that the new data do not have give way to the suggestions
export default function Absolute({ ctx }: { ctx: Ctx }) { return <AbsoluteSetup key={idOf(ctx.dsAll)} ctx={ctx} />; }

function AbsoluteSetup({ ctx }: { ctx: Ctx }) {
  const { dsAll, st, setSt } = ctx;
  const nums = useMemo(()=>numericFields(dsAll),[dsAll]);
  const spikes = useMemo(() => suggestSpikes(dsAll), [dsAll]);
  const [own, setDraft] = useKept<Draft>('absolute draft', {}, isDraft);
  const draft = useMemo((): AbsoluteSettings => {
    const { method, loadField, spikeField, massField, spike } = own, guess = suggestLoad(nums), there = spike?.filter((f) => dsAll.features.includes(f));
    if (!method) return st.absolute ?? { method: 'load', ...guess };
    const column = (f: string | undefined) => (f && nums.includes(f) ? f : undefined);
    const now: AbsoluteSettings = { ...own, method, loadField: loadField === '' ? '' : column(loadField) ?? guess.loadField, spikeField: column(spikeField), massField: column(massField), spike: spike?.length && !there!.length ? spikes : there };
    return Object.fromEntries(Object.entries(now).filter(([, v]) => v !== undefined)) as unknown as AbsoluteSettings; // settings with an empty field are refused in a session
  }, [own, st.absolute, nums, spikes, dsAll]);
  const [search, setSearch] = useState('');
  const [unread, setUnread] = useState(false); // the browser cannot read the amount as a number
  useEffect(() => setUnread(false), [draft.method, draft.spikeField]); // the box is a new one
  const preview = useMemo(() => computeLoad(dsAll, draft), [dsAll, draft]);
  const valid = preview.filter(validLoad);
  const okN = valid.length;
  // once it is applied, the form shows the settings themselves, also when a branch with another load is opened
  const apply = () => { setSt({ absolute: { ...draft, ...(draft.unit && { unit: draft.unit.trim() }) }, normalisation: 'absolute' }); setDraft({}); };
  const applyButton = useRef<HTMLButtonElement>(null);
  // the button that was pressed goes away, so the keyboard focus moves to the one that applies the load again
  const clear = () => { setDraft(draft); setSt({ absolute: undefined, normalisation: st.normalisation === 'absolute' ? 'relative' : st.normalisation }); applyButton.current?.focus(); };
  // the search looks through the taxonomy, so a feature named by an ID shows its lowest taxon too
  const spikeName = (f: string) => { const t = (dsAll.taxonomy[f] ?? []).filter(Boolean).at(-1); return t && t !== f ? `${trunc(t, 28)} (${trunc(f, 14)})` : trunc(f, 30); };
  const up = (p: Partial<AbsoluteSettings>) => setDraft({ ...draft, ...p });
  const matches = search.length > 1 ? dsAll.features.filter((f) => (f + ' ' + (dsAll.taxonomy[f] ?? []).join(' ')).toLowerCase().includes(search.toLowerCase())).slice(0, 12) : [];

  const spike = draft.spike ?? [];
  const numbers = nums.map((f) => <option key={f} value={f}>{f}</option>);
  const example = <button className="btn" onClick={() => void ctx.requestWorkspace(openTutorial('absolute', 'absolute'))}>Try an example</button>;
  const results = st.absolute && ctx.ds.sampleLoad;
  return (
    <>
      <section className="card">
        <h2>{st.absolute ? 'The load is applied' : 'Where does the load come from?'}</h2>
        <p className="lede">The total load of a sample turns its proportions into amounts.</p>
        <Seg value={draft.method} options={[{ value: 'load', label: 'Measured load' }, { value: 'spike', label: 'Spike-in' }]} onChange={(m) => up(m === 'spike' ? { method: m, spike: spike.length ? spike : spikes, spikeField: draft.spikeField } : { method: m, loadField: draft.loadField })} />
        {draft.method === 'load' && !nums.length ? <Empty text="The metadata have no numeric column. Add the total cells or 16S copies of each sample, from flow cytometry or qPCR."><button className="btn primary" onClick={() => ctx.goto('data')}>Add metadata</button>{example}</Empty> : <>
          <div className="fields">
            {draft.method === 'load'
              ? <Field label="Load column (per sample)"><select value={draft.loadField ?? ''} onChange={(e) => up({ loadField: e.target.value })}><option value="">Choose a column</option>{numbers}</select></Field>
              : <>
                <Field label="Amount of spike-in added"><select value={draft.spikeField ?? ''} onChange={(e) => up({ spikeField: e.target.value || undefined })}><option value="">Same for all samples</option>{numbers}</select></Field>
                {!draft.spikeField && <Field label="Cells or copies per sample"><input type="number" min={0} value={draft.spikeAmount ?? ''} step="any" onInput={(e) => setUnread(e.currentTarget.validity.badInput)} onChange={(e) => up({ spikeAmount: e.target.value === '' ? undefined : +e.target.value })} /></Field>}
              </>}
            <Field label="Divide by mass or volume"><select value={draft.massField ?? ''} onChange={(e) => up({ massField: e.target.value || undefined })}><option value="">No</option>{numbers}</select></Field>
            <Field label="Unit shown"><input type="text" value={draft.unit ?? ''} onChange={(e) => up({ unit: e.target.value })} placeholder="cells/g" /></Field>
          </div>
          {draft.method === 'spike' && <>
            <div className="fields">
              <Field label="Find the spike-in taxon"><input type="search" className="input" placeholder="Salinibacter" value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
              {matches.length > 0 && <div className="taglist">{matches.map((f) => <button key={f} className="chip" onClick={() => { up({ spike: [...new Set([...spike, f])] }); setSearch(''); }}>{spikeName(f)}</button>)}</div>}
            </div>
            <div className="row"><span className="lbl">Spike-in taxa</span>{spike.length ? <div className="taglist">{spike.map((f) => <button type="button" key={f} className="chip on" aria-label={`Remove ${spikeName(f)}`} onClick={() => up({ spike: spike.filter((x) => x !== f) })}>{spikeName(f)} ×</button>)}</div> : <span className="small muted">None chosen</span>}</div>
          </>}
          <label className="check-row"><input type="checkbox" checked={!!draft.qmp} disabled={dsAll.isRelative} onChange={(e) => up({ qmp: e.target.checked })} />
            <span>Rarefy to even sampling depth first (QMP){dsAll.isRelative && <><br /><span className="small muted">Needs read counts.</span></>}</span></label>
          <p role="status" className="small muted">{okN ? <>{okN} of {dsAll.samples.length} samples {okN === 1 ? 'has' : 'have'} a positive load, with a median of {sci(median(valid))}{draft.unit?.trim() && ` ${draft.unit.trim()}`}. {okN < dsAll.samples.length && 'Samples without a valid measurement are left out on the absolute scale.'}</> : draft.method === 'load' ? 'Choose a column that measures microbial load. Age, weight and other traits of the host are unsuitable.' : unread && !draft.spikeField ? 'The amount is not a number. Write it with a point, such as 2.5.' : 'Choose the spike-in taxon and the amount that was added.'}</p>
          <div className="row">
            <button ref={applyButton} className={st.absolute ? 'btn' : 'btn primary'} disabled={okN < 2} onClick={apply}>Use absolute abundances</button>
            {st.absolute ? <button key="back" className="btn" onClick={clear}>Back to relative</button> : example}
          </div>
        </>}
        {st.absolute && <p className="note info">The load comes from {st.absolute.method === 'load' ? st.absolute.loadField : 'the spike-in'}{st.absolute.unit && ` (${st.absolute.unit})`}. {st.normalisation === 'absolute' ? 'Composition shows absolute abundances.' : <>To see amounts on Composition too, <button className="link-btn" onClick={() => ctx.goto('composition')}>choose the absolute scale there</button>.</>} The tests on other pages still compare proportions.</p>}
        <About>
          <p>Sequencing measures proportions, so a taxon can seem to rise only because others fall.</p>
          <p>The absolute abundance of a taxon is the load of the sample multiplied by its proportion. The load is a number of cells or 16S copies, per gram or mL, or per sample if you also give the mass or volume. It comes from flow cytometry, from qPCR, or from a spike-in of known amount. Spike-in taxa are removed from every page once they are applied. A lower load means fewer microbes overall, which proportions cannot show.</p>
          <p>The option to rarefy first gives every sample the same number of reads per unit of load, so that samples with a low load are not over-represented (quantitative microbiome profiling, QMP; Vandeputte et al. 2017). It needs read counts.</p>
        </About>
      </section>
      {results && <RelVsAbs ctx={ctx} load={<LoadByGroup ctx={ctx} />} />}
    </>
  );
}

function LoadByGroup({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { ds, st } = ctx;
  const samples = ctx.proc.samples.filter(s=>validLoad(ds.sampleLoad![s]));
  const load = samples.map((s) => ds.sampleLoad![s]);
  const groupOf = new Map(ctx.proc.samples.map((s, j) => [s, ctx.sampleGroup(j)]));
  const lv = ctx.levels.filter((l) => samples.some((s) => groupOf.get(s) === l));
  const groups = lv.map((l) => load.filter((_, j) => groupOf.get(samples[j]) === l));
  const a = groups[lv.indexOf(st.groupA)] ?? [], b = groups[lv.indexOf(st.groupB)] ?? [];
  const p = a.length > 1 && b.length > 1 ? mannWhitney(a, b).p : NaN;
  const vals = groups.flat().filter((v) => v > 0);
  if (!vals.length) return null;
  const lo = Math.log10(Math.min(...vals)), hi = Math.log10(Math.max(...vals)), pad = (hi - lo) * 0.1 || 0.2;
  const W = narrow ? Math.max(PHONE_W, 92 + 66 * lv.length) : Math.max(400, Math.min(560, 90 + 130 * lv.length)), H = narrow ? 300 : 340, m = { l: 82, r: 10, t: 10, b: 34 };
  const y = lin(lo - pad, hi + pad, H - m.b, m.t), bw = (W - m.l - m.r) / Math.max(1, lv.length);
  const unit = st.absolute?.unit || '';
  // powers of ten, with 2 and 5 between them when the loads span little
  const steps = hi - lo > 3 ? [1] : [1, 2, 5], first = Math.floor(lo - pad);
  const ticks = Array.from({ length: Math.ceil(hi + pad) - first + 1 }, (_, k) => steps.map((s) => first + k + Math.log10(s))).flat().filter((t) => t >= lo - pad && t <= hi + pad);
  return (
      <Figure title="Total load per group" name="microbial_load" subtitle={`One dot per sample (${unit || 'load'}, log scale), with the median as a line. ${Number.isFinite(p) ? `${st.groupB} against ${st.groupA}: p = ${fmtP(p)} (Wilcoxon).` : ''}`}
        onCsv={() => download('microbial_load.tsv', toTsv(['sample', 'group', unit ? `load_${unit}` : 'load'], samples.map((s, j) => [s, groupOf.get(s) ?? '', load[j]])))}>
        <svg viewBox={`0 0 ${W} ${H}`} className={narrow && W <= PHONE_W ? 'fit-plot' : undefined} width={W} role="img" aria-label="Microbial load by group">
          {ticks.map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{Number.isInteger(t) ? power(t) : sci(10 ** t, 0)}</text></g>)}
          {groups.map((g, k) => {
            const cx = m.l + (k + 0.5) * bw, col = ctx.groupColor(lv[k]);
            const med = median(g);
            return <g key={lv[k]}>
              {med > 0 && <line x1={cx - bw * 0.25} x2={cx + bw * 0.25} y1={y(Math.log10(med))} y2={y(Math.log10(med))} stroke={col} strokeWidth={3} />}
              {g.map((v, i) => v > 0 && <circle key={i} cx={cx + (((i * 37) % 100) / 100 - 0.5) * bw * 0.4} cy={y(Math.log10(v))} r={3.5} fill={col} fillOpacity={0.7} onMouseMove={(e) => showTip(e, `${esc(levelName(lv[k]))}<br>${sci(v)} ${esc(unit)}`)} onMouseLeave={hideTip} />)}
              <text x={cx} y={H - 10} textAnchor="middle" fontSize={12}>{trunc(levelName(lv[k]), narrow ? Math.floor(bw / 6.5) : 16)}</text>
            </g>;
          })}
        </svg>
      </Figure>
  );
}

const SHOWN: Record<string, string> = { both: 'both', relonly: 'only in proportion', absonly: 'only in amount', flip: 'opposite direction', ns: 'neither' };

function RelVsAbs({ ctx, load: loadFigure }: { ctx: Ctx; load: ReactNode }) {
  const narrow = useNarrow();
  const { proc, ds, st, idxA, idxB } = ctx;
  const res = useMemo(() => {
    if (idxA.length < 2 || idxB.length < 2) return null;
    const load = proc.samples.map((s) => ds.sampleLoad![s] ?? NaN);
    const abs = st.normalisation==='absolute' ? proc.norm : absoluteMatrix(proc.rel, proc.counts, load, !!st.absolute?.qmp, proc.isRelative, undefined, proc.kept);
    const ok = (j: number) => validLoad(load[j]);
    const A = idxA.filter(ok), B = idxB.filter(ok);
    if (A.length < 2 || B.length < 2) return null;
    // the same small share of a sample is added on both scales, so that a taxon absent from one group has a finite change
    const mean = (v: number[]) => v.reduce((x, z) => x + z, 0) / Math.max(1, v.length);
    const tiny = 1e-6 * mean([...A, ...B].map((j) => abs.reduce((s, row) => s + row[j], 0)));
    const rows = proc.taxa.map((t, i) => {
      const ra = A.map((j) => proc.rel[i][j]), rb = B.map((j) => proc.rel[i][j]);
      const aa = A.map((j) => abs[i][j]), ab = B.map((j) => abs[i][j]);
      const fcR = Math.log2((mean(rb) + 1e-6) / (mean(ra) + 1e-6)), fcA = Math.log2((mean(ab) + tiny) / (mean(aa) + tiny));
      return { t, fcR, fcA, pR: mannWhitney(ra, rb).p, pA: mannWhitney(aa, ab).p };
    });
    const qR = bh(rows.map((r) => r.pR)), qA = bh(rows.map((r) => r.pA));
    return rows.map((r, i) => ({ ...r, qR: qR[i], qA: qA[i] }));
  }, [proc, ds, st.absolute, st.normalisation, idxA, idxB]);
  // two groups are chosen, but samples without a load are left out of them
  const groups = usableGroups(ds, ds.samples, st.groupField).groups, chosen = st.groupA !== st.groupB && !!groups[st.groupA] && !!groups[st.groupB];
  if (!res) return <><section className="card">{loadFigure}</section><section className="card"><h2>Proportions against amounts</h2>{chosen ? <p className="note info">Each group needs at least two samples with a measured load above zero.</p> : <NoGroups ctx={ctx} />}</section></>;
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
  const W = narrow ? PHONE_W : 560, H = narrow ? 320 : 460, m = { l: 50, r: 14, t: 14, b: 44 };
  const x = lin(-lim, lim, m.l, W - m.r), y = lin(-lim, lim, H - m.b, m.t);
  const flagged = res.filter((r) => ['flip', 'relonly', 'absonly'].includes(cls(r).k)).sort((a, b) => Math.min(a.qR, a.qA) - Math.min(b.qR, b.qA));
  const n = (k: string) => counts[k] ?? 0, named = rowsNoun(ds, proc, 2), changed = n('relonly') + n('absonly') + n('flip');
  return (<>
    <section className="card grid2">
      <Figure title={changed ? `The load changes the conclusion for ${changed} ${rowsNoun(ds, proc, changed)}` : 'Proportions and amounts lead to the same conclusions'} name="relative_vs_absolute" subtitle={`${n('both')} ${named} differ in both proportion and amount, ${n('relonly')} only in proportion, ${n('absonly')} only in amount and ${n('flip')} in opposite directions. Points off the diagonal moved because the total load changed.`}
        onCsv={() => download('relative_vs_absolute.tsv', toTsv(['taxon', 'log2FC_relative', 'q_relative', 'log2FC_absolute', 'q_absolute', 'call'], res.map((r) => [r.t, r.fcR, r.qR, r.fcA, r.qA, cls(r).label])))}>
          <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Relative vs absolute fold changes">
            {niceTicks(-lim, lim).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={x(t)} y={H - m.b + 16} textAnchor="middle">{t}</text><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
            <line x1={x(-lim)} y1={y(-lim)} x2={x(lim)} y2={y(lim)} stroke="var(--muted)" strokeDasharray="4 4" />
            {res.map((r) => { const c = cls(r); return <circle key={r.t} cx={x(r.fcR)} cy={y(r.fcA)} r={c.k === 'ns' ? 3 : 5} fill={c.c} fillOpacity={0.85} stroke="var(--panel)" onClick={() => ctx.toggle(r.t)} style={{ cursor: 'pointer' }} onMouseMove={(e) => showTip(e, `<b>${esc(r.t)}</b><br>proportion: log2 change ${r.fcR.toFixed(2)} (q ${fmtP(r.qR)})<br>amount: log2 change ${r.fcA.toFixed(2)} (q ${fmtP(r.qA)})<br>differs: ${SHOWN[c.k]}`)} onMouseLeave={hideTip} />; })}
            <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={12}>log2 change in proportion</text>
            <text transform={`translate(13,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>log2 change in amount</text>
          </svg>
          <div className="legend">{[['both', 'var(--coral)'], ['relonly', 'var(--amber)'], ['absonly', 'var(--teal)'], ['flip', 'var(--violet)'], ['ns', 'var(--line-strong)']].map(([k, c]) => <span key={k}><i style={{ background: c }} />{SHOWN[k]}</span>)}</div>
      </Figure>
      {loadFigure}
    </section>
    <section className="card">
      <h2>{flagged.length ? 'Taxa for which the two scales disagree' : 'Change on both scales'}</h2>
      <p className="lede">log2 fold change in {st.groupB} compared with {st.groupA}, Wilcoxon test with FDR below {al}. Only samples with a positive load count.{!flagged.length && res.length > 30 && ' The first 30 taxa are shown.'}</p>
          <div className="scroll">
            <table className="data"><thead><tr><th>{rankLabel(ds, proc)}</th><th>In proportion</th><th>q</th><th>In amount</th><th>q</th><th>Differs</th></tr></thead>
              <tbody>{(flagged.length ? flagged : res.slice(0, 30)).map((r) => <tr key={r.t} className={ctx.selected.has(r.t) ? 'sel' : ''}>
                <td><RowButton pressed={ctx.selected.has(r.t)} onClick={() => ctx.toggle(r.t)}>{r.t}</RowButton></td>
                <td>{r.fcR.toFixed(2)}</td><td>{fmtP(r.qR)}</td><td>{r.fcA.toFixed(2)}</td><td>{fmtP(r.qA)}</td><td>{SHOWN[cls(r).k]}</td></tr>)}</tbody></table>
          </div>
    </section>
  </>);
}
