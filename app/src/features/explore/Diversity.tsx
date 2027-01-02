// Diversity, in three tabs: within samples, between samples, and links to the metadata.
import { viewOf } from '../../app/navigation';
import { useCallback, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import * as d3 from 'd3';
import { oneOf, useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { manyDistances, type AlphaMetric, type Distance } from '../../lib/stats/diversity';
import { useMatrix } from '../../app/useMatrix';
import { MatrixStatus, DistancePick, depthNote, treeNote, unadjusted, useAlpha } from './diversityControls';
import { leftText, levelName, pText, subMatrix, testable, testedGroups } from './names';
import ItolExport from './ItolExport';
import Richness from './Richness';
import { DbrdaCard, RpcaCard } from './Ordinations';
import { idOf, useTask } from '../../workers/useTask';
import { colorStrip, simpleBar, treeNodeNewick, type ItolFile } from '../../lib/io/itol';
import { isMissing } from '../../lib/core/missing';
import { categoricalFields, levelWord } from '../../lib/core/process';
import { repeatedSubjects, repeatsNote } from '../../lib/core/repeats';
import { kruskalWallis, mannWhitney, quantile } from '../../lib/stats/stats';
import { download, toTsv } from '../../lib/io/export';
import { distanceLines } from '../../lib/io/scripts';
import { leaves, type Linkage, type TreeNode } from '../../lib/stats/cluster';
import { arrangements, autoPermutations, groupings, groupsTable, PERMANOVA_SEED, permanovaRows, PERMUTATIONS, permutationsFor, type PermResult, type PermTest } from '../../lib/stats/permanova';
import { Hint, About, Lede, Empty, Figure, Pending, RowButton, Seg, TAXON_COLORS, TaskProgress, esc, fmtP, hideTip, lin, niceTicks, shortNames, showTip, trunc, placeLabels, PHONE_W, useFigureStyle, useNarrow, Covers, CoverPick, DimsPick, Space3D, TurnButtons, coverText, useTurn, type Cover, type Dims } from '../../ui';
import { GroupLegend, Mark, PAGE_W, tooWide, widest } from './chart';
import DispersionTest from './DispersionTest';
import { useRan } from './diversityRuns';
import AssocTests from './AssocTests';

/** Alpha diversity, within samples: how rich and even each sample is. */
export function WithinSamples({ ctx }: { ctx: Ctx }) {
  return <>
    <Repeats ctx={ctx} />
    <div className="card"><Alpha ctx={ctx} /></div>
    <Richness ctx={ctx} />
  </>;
}

/** Beta diversity, between samples: which samples are alike, and whether the groups separate. */
export function BetweenSamples({ ctx }: { ctx: Ctx }) {
  return <>
    <Repeats ctx={ctx} />
    <Distances ctx={ctx} title="Beta diversity">
      <div className="card"><Beta ctx={ctx} /></div>
      <RpcaCard ctx={ctx} />
      <div className="card"><SampleTree ctx={ctx} /></div>
    </Distances>
  </>;
}

/** Metadata associations: which variables go with the differences between the samples. */
export function MetadataLinks({ ctx }: { ctx: Ctx }) {
  return <>
    <Repeats ctx={ctx} />
    <Distances ctx={ctx} title="Metadata associations">
      <div className="card"><VarianceExplained ctx={ctx} /></div>
      {ctx.design && <div className="card"><DesignPermanova ctx={ctx} /></div>}
      <AssocTests ctx={ctx} />
      <DbrdaCard ctx={ctx} />
    </Distances>
  </>;
}

function Repeats({ ctx }: { ctx: Ctx }) {
  const { ds, proc, st } = ctx;
  const repeats = useMemo(() => repeatedSubjects(ds, proc.samples, st.groupField), [ds, proc, st.groupField]);
  return repeats ? <p className="note">{repeatsNote(repeats)}</p> : null;
}

/** the large table whose distances the user asked for; both tabs with distances then compute them */
let accepted: number | undefined;

/** What needs the distances between all samples: at least three samples, and a click first when there are very many. */
function Distances({ ctx, title, children }: { ctx: Ctx; title: string; children: ReactNode }) {
  const { proc } = ctx, id = idOf(proc);
  const [, redraw] = useState(0);
  const n = proc.samples.length;
  if (n < 3) return <div className="card"><h2>{title}</h2><Empty text="Distances between samples need at least three samples." /></div>;
  if (manyDistances(n, proc.taxa.length) && accepted !== id) return (
    <div className="card">
      <h2>{title}</h2>
      <Empty text={<>Pairwise distances for {n} samples require at least {Math.ceil(n ** 2 * 8 / 2**20)} MiB per matrix. Filtering samples first reduces memory use.</>}>
        <button className="btn" onClick={() => { accepted = id; redraw((k) => k + 1); }}>Compare all samples</button>
      </Empty>
    </div>
  );
  return <>{children}</>;
}

/** The number of permutations, shared by the PERMANOVA and dispersion tests of all pages. */
function PermutationPick({ ctx, test }: { ctx: Ctx; test: PermTest }) {
  const auto = autoPermutations(test, ctx.proc.samples.length);
  return (
    <select className="input" value={ctx.st.permutations ?? ''} onChange={(e) => ctx.setSt({ permutations: +e.target.value || undefined })} aria-label="Permutations">
      <option value="">Automatic: {auto} permutations</option>
      {PERMUTATIONS.map((v) => <option key={v} value={v}>{v} permutations</option>)}
    </select>
  );
}
/** Four significant digits, without an exponent for a large value. */
const sig4 = (x: number) => (Math.abs(x) >= 9999.5 && Number.isFinite(x) ? x.toFixed(0) : x.toPrecision(4));
const sigPct = (x: number) => (Number.isFinite(x) ? `${sig4(x * 100)}%` : '–');
/** A permutation p-value with all its digits (at most 1 in 10,000). */
const permP = (p: number) => (Number.isNaN(p) ? '–' : p.toFixed(4));
/** "p = 0.0020 = (1 + 1)/(999 + 1)" */
const permText = (p: number, perms: number) => `p = ${permP(p)} = (${Math.round(p * (perms + 1)) - 1} + 1)/(${perms} + 1)`;
/** Said where the samples can be arranged in fewer ways than there are permutations; `ways` from lib/stats/permanova */
const fewWays = (ways: number, perms: number, within = '') => (ways > perms ? '' : ` With these samples only ${ways} different arrangements exist${within}, so p can hardly fall below 1/${ways}; more permutations do not change this.`);
const saveTable = (name: string, res: PermResult, o: Parameters<typeof permanovaRows>[1]) => { const { header, rows } = permanovaRows(res, o); download(name, toTsv(header, rows)); };

function Alpha({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { proc, levels, groups } = ctx;
  const [choice, setMetric] = useKept<AlphaMetric>('diversity index', 'Shannon');
  const { values: alpha, metrics, depth } = useAlpha(ctx);
  const metric = metrics.includes(choice) ? choice : 'Shannon';
  const tested = useMemo(() => testedGroups(ctx), [proc, levels, groups]);
  const pair = ctx.idxA.length > 0 && ctx.idxB.length > 0;
  const tests = useMemo(() => Object.fromEntries(metrics.map((m) => {
    const gs = tested.levels.map((l) => groups.get(l)!.map((j) => alpha[m][j]));
    const kw = testable(tested) ? kruskalWallis(gs) : { p: NaN };
    const p2 = pair ? mannWhitney(ctx.idxA.map((j) => alpha[m][j]), ctx.idxB.map((j) => alpha[m][j])).p : NaN;
    return [m, { kw: kw.p, pair: p2 }];
  })), [alpha, tested, levels]);
  useRan(ctx, 'alpha', pair || testable(tested));

  const vals = alpha[metric];
  // many groups take the whole width, and the table of tests goes below
  const beside = levels.length <= 7;
  const W = narrow ? Math.max(PHONE_W, 72 + levels.length * 52) : beside ? 660 : Math.max(PAGE_W, 72 + levels.length * 80), H = narrow ? 320 : 400, m = { l: 56, r: 16, t: 26, b: 48 };
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const y = lin(lo - (hi - lo) * 0.08, hi + (hi - lo) * 0.12, H - m.b, m.t);
  const bandW = (W - m.l - m.r) / levels.length;
  const jit = (j: number) => ((Math.sin(j * 12.9898) * 43758.5453) % 1) * 0.5;

  return (
    <Figure title="Alpha diversity" name={`alpha_${metric}`}
      subtitle={`${metric}${metric === 'Faith PD' ? " (Faith's phylogenetic diversity)" : ''} of each sample${metric === 'Faith PD' ? '' : `, at ${levelWord(ctx.ds, proc)} level`}.${pair ? ` ${ctx.st.groupA} vs ${ctx.st.groupB}: ${pText(tests[metric].pair)} (Wilcoxon).` : ''}${testable(tested) && !(pair && tested.levels.length === 2) ? ` Across all groups: ${pText(tests[metric].kw)} (Kruskal–Wallis).` : ''}${pair || testable(tested) ? unadjusted(ctx) : ''}${depthNote(metric, depth)}${leftText(tested, ctx.st.groupField)}${treeNote(ctx, metric)}`}
      tools={<Seg value={metrics.includes(metric) ? metric : 'Shannon'} options={metrics} onChange={setMetric} />}
      onCsv={() => download('alpha_diversity.tsv', toTsv(['sample', 'group', ...metrics.map((mm) => (mm === 'Faith PD' && depth !== null ? 'Faith PD (not rarefied)' : mm)), ...(depth === null ? [] : ['rarefied_to_reads'])], proc.samples.map((s, j) => [s, ctx.sampleGroup(j), ...metrics.map((mm) => alpha[mm][j]), ...(depth === null ? [] : [depth])])))}>
      <div className={beside ? 'split' : undefined}>
        <svg className={(narrow ? W === PHONE_W : beside) ? 'fit-plot' : tooWide(W)} width={W} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Alpha diversity boxplots">
          {niceTicks(lo, hi).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
          <text transform={`translate(14,${(H - m.b + m.t) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>{metric}</text>
          {levels.map((l, k) => {
            const idx = groups.get(l) ?? [];
            const v = idx.map((j) => vals[j]);
            const q1 = quantile(v, 0.25), q2 = quantile(v, 0.5), q3 = quantile(v, 0.75), iqr = q3 - q1;
            const wl = Math.min(...v.filter((x) => x >= q1 - 1.5 * iqr)), wh = Math.max(...v.filter((x) => x <= q3 + 1.5 * iqr));
            const cx = m.l + bandW * (k + 0.5), bw = Math.min(90, bandW * 0.5);
            const col = ctx.groupColor(l);
            return (
              <g key={l}>
                <line x1={cx} x2={cx} y1={y(wl)} y2={y(wh)} stroke={col} />
                <rect x={cx - bw / 2} width={bw} y={y(q3)} height={Math.max(1, y(q1) - y(q3))} fill={col} fillOpacity={0.15} stroke={col} rx={4} />
                <line x1={cx - bw / 2} x2={cx + bw / 2} y1={y(q2)} y2={y(q2)} stroke={col} strokeWidth={2.5} />
                {idx.map((j) => (
                  <circle key={j} cx={cx + jit(j) * bw * 0.9} cy={y(vals[j])} r={4} fill={col} fillOpacity={0.8} stroke="var(--panel)" strokeWidth={0.8}
                    onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[j])}</b><br>${esc(levelName(l))}<br>${metric}: ${vals[j].toFixed(3)}`)} onMouseLeave={hideTip} />
                ))}
                <text x={cx} y={H - m.b + 18} textAnchor="middle" fontSize={12}>{trunc(levelName(l), Math.max(8, Math.floor(bandW / 7)))}</text>
                <text x={cx} y={H - m.b + 33} textAnchor="middle" fontSize={11} style={{ fill: 'var(--muted)' }}>n = {idx.length}</text>
              </g>
            );
          })}
          {testable(tested) && <text x={W - m.r} y={14} textAnchor="end" fontSize={12}>Kruskal–Wallis {pText(tests[metric].kw)}</text>}
        </svg>
        <div>
          <table className="data">
            <thead><tr><th>Metric</th><th>Kruskal–Wallis p</th>{pair && <th>{trunc(ctx.st.groupA, 10)} vs {trunc(ctx.st.groupB, 10)} p</th>}</tr></thead>
            <tbody>
              {metrics.map((mm) => (
                <tr key={mm} className={mm === metric ? 'sel' : ''} onClick={() => setMetric(mm)} style={{ cursor: 'pointer' }}>
                  <td><RowButton pressed={mm === metric} onClick={() => setMetric(mm)}>{mm}</RowButton></td><td>{fmtP(tests[mm].kw)}</td>{pair && <td>{fmtP(tests[mm].pair)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          {!proc.isRelative && <p className="small">{depth === null
            ? <>Richness grows with the number of reads. If they differ a lot, <button type="button" className="link-btn" onClick={() => ctx.openSettings('features')}>set the scale to “Rarefy to min. depth”</button> first.</>
            : 'All metrics here except Faith PD use the rarefied counts.'}</p>}
          <About title="What the metrics mean">
            <p>Observed = richness; Shannon = entropy (ln); Simpson = 1 − Σp²; Chao1 uses singletons, so it is hidden for relative-abundance inputs; Pielou = evenness.</p>
          </About>
        </div>
      </div>
    </Figure>
  );
}

/** The distance of the ordination and the tests is part of the settings, so sessions, links and the archive keep it. */
function useTestDistance(ctx: Ctx): [Distance, (d: Distance) => void] {
  const set = useRef(ctx.setSt);
  set.current = ctx.setSt;
  return [ctx.st.distance ?? 'Bray–Curtis', useCallback((distance: Distance) => set.current({ distance }), [])];
}

function Beta({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { proc, levels, groups } = ctx;
  const [dist, setDist] = useTestDistance(ctx);
  const matrix = useMatrix(ctx.div, dist);
  const perms = permutationsFor(ctx.st, 'groups', proc.samples.length);
  const [axes, setAxes] = useKept<'12' | '13' | '23'>('diversity axes', '12', oneOf('12', '13', '23'));
  const [method, setMethod] = useKept<'pcoa' | 'nmds'>('diversity method', 'pcoa', oneOf('pcoa', 'nmds'));
  const [cover, setCover] = useKept<Cover>('diversity cover', 'hulls', oneOf('hulls', 'fog', 'none'));
  const [dims, setDims] = useKept<Dims>('diversity dims', '2d', oneOf('2d', '3d'));
  const turn = useTurn();
  const D = matrix.data;
  const tested = useMemo(() => testedGroups(ctx), [proc, levels, groups]);
  const pc = useTask('ordination', () => D ? { D, k: 3 } : null, JSON.stringify([idOf(D), 3]), { cache: true });
  const pmTask = useTask('permanova', () => D && testable(tested) ? { D: subMatrix(D, tested.keep), labels: tested.labels, perms } : null, JSON.stringify([idOf(D), tested.keep, tested.labels, perms]), { cache: true });
  useRan(ctx, 'permanova', Number.isFinite(pmTask.data?.p));
  const nm = useTask('nmds', () => D && method === 'nmds' ? { D, k: dims === '3d' ? 3 : 2 } : null, JSON.stringify([idOf(D), method, dims]), { cache: true });
  // until NMDS has a result (or if it failed) the PCoA is plotted, and everything is labelled as PCoA
  const isN = method === 'nmds' && !!nm.data, name = `${isN ? 'nmds' : 'pcoa'}_${dist}`;
  const { points } = useFigureStyle(name).style;
  if (!D) return <MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} title="Beta diversity (PCoA)" />;
  if (!pc.data) return <><h2>Beta diversity (PCoA)</h2><p role="status">{pc.error || 'Computing principal coordinates…'}</p></>;
  const res = { pc: pc.data, pm: pmTask.data };
  const [ax, ay] = isN || res.pc.explained.length < 3 ? [0, 1] : [Number(axes[0]) - 1, Number(axes[1]) - 1];
  const pts = isN ? nm.data!.coords : res.pc.coords;
  const has3 = pts.length > 3 && (method === 'nmds' || res.pc.explained.length >= 3), in3 = dims === '3d' && has3 && pts[0].length >= 3;
  const axLabel = (a: number) => (isN ? `NMDS${a + 1}` : `PCo${a + 1} (${(res.pc.explained[a] * 100).toFixed(1)}%)`);
  const W = narrow ? PHONE_W : 660, H = narrow ? 340 : 500, m = { l: 50, r: 16, t: 16, b: 44 };
  const xs = pts.map((p) => p[ax]), ys = pts.map((p) => p[ay]);
  const pad = (a: number[]) => { const lo = Math.min(...a), hi = Math.max(...a), r = hi - lo || 1; return [lo - r * 0.08, hi + r * 0.08]; };
  const [x0, x1] = pad(xs), [y0, y1] = pad(ys);
  const x = lin(x0, x1, m.l, W - m.r), y = lin(y0, y1, H - m.b, m.t);

  const frame = { x0: m.l, x1: W - m.r, y0: m.t, y1: H - m.b };
  const tip = (j: number) => ({ onMouseMove: (e: MouseEvent) => showTip(e, `<b>${esc(proc.samples[j])}</b><br>${esc(levelName(ctx.sampleGroup(j)))}`), onMouseLeave: hideTip });
  /** the group centroids, labelled without overlapping each other or the edge of the plot */
  const centres = (at: (idx: number[]) => { x: number; y: number }, box: typeof frame) => {
    const cents = levels.map((l) => ({ l, idx: ctx.groups.get(l) ?? [] })).filter((c) => c.idx.length).map((c) => { const p = at(c.idx); return { l: c.l, cx: p.x, cy: p.y }; });
    const labs = placeLabels(cents.map((c) => ({ key: c.l, x: c.cx, y: c.cy, text: trunc(levelName(c.l), 18), fontSize: 12, side: c.cx > (box.x0 + box.x1) / 2 ? 'left' : 'right' })), box, cents.map((c) => ({ x: c.cx, y: c.cy, r: 9 })));
    return <>
      {cents.map((c) => <circle key={'c' + c.l} cx={c.cx} cy={c.cy} r={8} fill="none" stroke={ctx.groupColor(c.l)} strokeWidth={3} />)}
      {labs.map((lb) => <g key={'t' + lb.key}>
        {lb.moved && <line x1={lb.px} y1={lb.py} x2={lb.anchor === 'start' ? lb.x - 2 : lb.x + 2} y2={lb.y - 4} stroke={ctx.groupColor(lb.key)} strokeWidth={0.8} strokeOpacity={0.7} />}
        <text x={lb.x} y={lb.y} fontSize={12} fontWeight={700} textAnchor={lb.anchor} style={{ paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 3 }}>{lb.text}</text>
      </g>)}
    </>;
  };

  const all = tested.levels.length > 2 && tested.levels.length, notAdjusted = unadjusted(ctx);

  return (
    <div className={levels.length > 1 ? 'split' : undefined}>
    <Figure title={isN ? 'Beta diversity (NMDS)' : 'Beta diversity (PCoA)'} name={name}
      subtitle={<>{dist} distance.{treeNote(ctx, dist)} {method === 'nmds' && (nm.busy ? <><TaskProgress label="NMDS (several random starts)" progress={nm.progress} compact /> Showing the PCoA until it finishes. </> : isN ? <>NMDS stress{in3 ? ' in three dimensions' : ''} = <b>{nm.data!.stress.toFixed(3)}</b> ({nm.data!.stress < 0.1 ? 'good' : nm.data!.stress < 0.2 ? 'usable' : 'poor: read with care'}). </> : nm.error ? <span className="note">NMDS failed ({nm.error}); showing the PCoA. </span> : null)}{pmTask.busy ? <TaskProgress label={`PERMANOVA (${perms} permutations)`} progress={pmTask.progress} onCancel={pmTask.cancel} compact /> : !res.pm ? (pmTask.error || (testable(tested) && <>PERMANOVA has no result yet. <button type="button" className="link-btn" onClick={pmTask.run}>Start the test</button></>) || 'PERMANOVA needs at least two groups and more samples than groups.') : Number.isNaN(res.pm.p) || Number.isNaN(res.pm.F) ? 'PERMANOVA cannot be computed: the tested samples all have the same profile.' : <>PERMANOVA ({perms} permutations) on <b>{ctx.st.groupField}</b>{all && ` across all ${all} groups (${tested.levels.map((l) => `${l} ${groups.get(l)!.length}`).join(', ')})`}: pseudo-F = {sig4(res.pm.F)}, R² = {sigPct(res.pm.R2)}, {permText(res.pm.p, perms)}.{fewWays(groupings(tested.labels), perms)}{all && <> For one pair, see <button type="button" className="link-btn" onClick={() => ctx.goto('groups')}>{viewOf('groups').label}</button>.</>}{notAdjusted}{notAdjusted && ctx.design!.d.terms[0].name === ctx.st.groupField && <> The <button type="button" className="link-btn" onClick={() => ctx.open({ tab: 'drivers', section: 'PERMANOVA for the design' })}>PERMANOVA for the design</button> takes this into account.</>}</>}{leftText(tested, ctx.st.groupField)}{cover !== 'none' && <> <Hint>{coverText(cover).trim()}</Hint></>}</>}
      tools={<>
        <DistancePick ctx={ctx} value={dist} onChange={setDist} />
        <Seg value={method} options={[{ value: 'pcoa', label: 'PCoA' }, { value: 'nmds', label: 'NMDS' }]} onChange={setMethod} />
        {testable(tested) && <PermutationPick ctx={ctx} test="groups" />}
        {has3 && <DimsPick value={dims} onChange={setDims} />}
        <CoverPick value={cover} onChange={setCover} />
        {!isN && !in3 && res.pc.explained.length >= 3 && <Seg value={axes} options={[{ value: '12', label: 'Axes 1, 2' }, { value: '13', label: '1, 3' }, { value: '23', label: '2, 3' }]} onChange={setAxes} />}
      </>}
      onCsv={() => download(`${name}.tsv`, toTsv(['sample', 'group', ...pts[0].map((_, i) => (isN ? 'NMDS' : 'PCo') + (i + 1))], proc.samples.map((s, j) => [s, ctx.sampleGroup(j), ...pts[j]])))}>
        {in3 ? <>
          <Space3D label={isN ? 'NMDS ordination in 3D' : 'PCoA ordination in 3D'} W={W} H={H} narrow={narrow} pts={pts} axes={[0, 1, 2].map(axLabel)} turn={turn}
            cover={cover} sets={levels.map((l) => ({ name: l, color: ctx.groupColor(l), idx: ctx.groups.get(l) ?? [] }))}
            dot={(j, p) => <Mark key={j} ctx={ctx} group={ctx.sampleGroup(j)} x={p.x} y={p.y} r={5 * points * p.k} fillOpacity={0.45 + 0.5 * p.near} {...tip(j)} />}
            over={(at) => centres((idx) => at([0, 1, 2].map((d) => d3.mean(idx, (j) => pts[j][d]) ?? 0)), { x0: 0, x1: W, y0: 0, y1: H })} />
          <TurnButtons turn={turn} />
        </> :
        <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label={isN ? "NMDS ordination" : "PCoA ordination"}>
          {niceTicks(x0, x1).map((t) => <g key={'x' + t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 16} textAnchor="middle">{t}</text></g>)}
          {niceTicks(y0, y1).map((t) => <g key={'y' + t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
          <text x={(m.l + W - m.r) / 2} y={H - 6} textAnchor="middle" fontSize={12}>{axLabel(ax)}</text>
          <text transform={`translate(14,${(H - m.b + m.t) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>{axLabel(ay)}</text>
          <Covers kind={cover} frame={frame} sets={levels.map((l) => ({ name: l, color: ctx.groupColor(l), pts: (ctx.groups.get(l) ?? []).map((j) => [x(pts[j][ax]), y(pts[j][ay])] as [number, number]) }))} />
          {pts.map((p, j) => (
            <Mark key={j} ctx={ctx} group={ctx.sampleGroup(j)} x={x(p[ax])} y={y(p[ay])} r={5 * points} fillOpacity={0.85} {...tip(j)} />
          ))}
          {centres((idx) => ({ x: x(d3.mean(idx, (j) => pts[j][ax]) ?? 0), y: y(d3.mean(idx, (j) => pts[j][ay]) ?? 0) }), frame)}
        </svg>}
        {levels.length > 1 && <GroupLegend ctx={ctx} marks />}
        <div className="row" role="group" aria-label="Tables with full precision" style={{ marginTop: 8 }}>
          <button className="btn small" onClick={() => download(`distance_matrix_${dist}.tsv`, new Blob(distanceLines(proc.samples, D, dist).map((l) => l + '\n'), { type: 'text/plain' }))}>Distance matrix (TSV)</button>
          {res.pm && Number.isFinite(res.pm.p) && <button className="btn small" onClick={() => saveTable(`permanova_${dist}.tsv`, groupsTable(subMatrix(D, tested.keep), tested.labels, ctx.st.groupField, res.pm!, perms), { distance: dist, samples: tested.keep.length })}>PERMANOVA table (TSV)</button>}
        </div>
    </Figure>
    {levels.length > 1 && <DispersionTest ctx={ctx} D={D} distance={dist} />}
    </div>
  );
}

/** Hierarchical clustering of samples on a beta-diversity distance, drawn as a rectangular or circular dendrogram. */
function SampleTree({ ctx }: { ctx: Ctx }) {
  const { proc } = ctx;
  const [dist, setDist] = useKept<Distance>('clustering distance', ctx.st.distance ?? 'Bray–Curtis', (v) => ctx.div.distances.includes(v));
  const matrix = useMatrix(ctx.div, dist);
  const [link, setLink] = useKept<Linkage>('diversity linkage', 'average', oneOf('average', 'complete', 'single', 'ward'));
  const [layout, setLayout] = useKept<'rect' | 'radial'>('diversity layout', 'rect', oneOf('rect', 'radial'));
  const task = useTask('clusterSamples', () => matrix.data ? { D: matrix.data, samples: proc.samples, link } : null, JSON.stringify([idOf(matrix.data), link]), { cache: true });
  if (!matrix.data) return <MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} title="Sample clustering" />;
  if (!task.data) return <><h2>Sample clustering</h2><p role="status">{task.error || 'Clustering samples…'}</p></>;
  return <TreeView {...{ctx, proc, dist, setDist, link, setLink, layout, setLayout, tree: task.data}} />;
}

function TreeView({ ctx, proc, dist, setDist, link, setLink, layout, setLayout, tree }: {
  ctx: Ctx; proc: Ctx['proc']; dist: Distance; setDist: (v: Distance) => void;
  link: Linkage; setLink: (v: Linkage) => void; layout: 'rect' | 'radial'; setLayout: (v: 'rect' | 'radial') => void; tree: TreeNode;
}) {
  const lv = leaves(tree), { points } = useFigureStyle(`sample_tree_${dist}`).style;
  const { values: alphaV, depth } = useAlpha(ctx);
  const itol = useMemo(() => {
    const files: ItolFile[] = [];
    const fields = [ctx.st.groupField, ...categoricalFields(ctx.ds).filter((f) => f !== ctx.st.groupField)].filter(Boolean).slice(0, 4);
    fields.forEach((f) => {
      const vals = proc.samples.map((sm) => ctx.ds.metadata[sm]?.[f] || 'NA');
      const lvls = [...new Set(vals)];
      files.push({ name: `madame_samples_itol_${f.replace(/[^\p{L}\p{N}]+/gu, '_')}_strip.txt`, content: colorStrip(f, proc.samples.map((sm, j) => ({ id: sm, cat: vals[j], color: f === ctx.st.groupField ? ctx.groupColor(ctx.sampleGroup(j)) : TAXON_COLORS[lvls.indexOf(vals[j]) % TAXON_COLORS.length] }))) });
    });
    files.push({ name: 'madame_samples_itol_shannon_bars.txt', content: simpleBar(depth === null ? 'Shannon diversity' : `Shannon diversity (rarefied to ${depth} reads)`, '#7C3AED', proc.samples.map((sm, j) => ({ id: sm, value: alphaV.Shannon[j] }))) });
    return { newick: treeNodeNewick(tree, 'heights', false), files };
  }, [tree, proc, ctx.ds, ctx.st.groupField, alphaV, depth, ctx.palette]);
  // purity: how often a sample's nearest neighbour in the tree shares its group
  const n = lv.length;
  const names = shortNames(proc.samples, 16);
  const labelH = 16 + widest(names) * 0.94;
  const W = layout === 'rect' ? Math.max(PAGE_W, n * 14 + 80) : 720;
  const H = layout === 'rect' ? Math.round(270 + labelH) : 720;
  const pos = new Map<TreeNode, [number, number]>();
  const maxH = tree.height || 1;
  if (layout === 'rect') {
    const x0 = 50, step = (W - x0 - 20) / n, top = 20, depth = 240;
    lv.forEach((l, i) => pos.set(l, [x0 + i * step + step / 2, top + depth]));
    const walk = (t: TreeNode): [number, number] => {
      if (!t.children) return pos.get(t)!;
      const cs = t.children.map(walk);
      const p: [number, number] = [(Math.min(...cs.map((c) => c[0])) + Math.max(...cs.map((c) => c[0]))) / 2, top + depth * (1 - t.height / maxH)];
      pos.set(t, p);
      return p;
    };
    walk(tree);
  } else {
    const R = H / 2 - 20 - widest(names);
    lv.forEach((l, i) => { const a = (i / n) * 2 * Math.PI; pos.set(l, [a, R]); });
    const walk = (t: TreeNode): [number, number] => {
      if (!t.children) return pos.get(t)!;
      const cs = t.children.map(walk);
      const p: [number, number] = [(Math.min(...cs.map((c) => c[0])) + Math.max(...cs.map((c) => c[0]))) / 2, R * (1 - t.height / maxH)];
      pos.set(t, p);
      return p;
    };
    walk(tree);
  }
  const xy = (p: [number, number]): [number, number] => (layout === 'rect' ? p : [W / 2 + p[1] * Math.sin(p[0]), H / 2 - p[1] * Math.cos(p[0])]);
  const segs: string[] = [];
  const draw = (t: TreeNode) => {
    if (!t.children) return;
    const [pa, pr] = pos.get(t)!;
    const kids = t.children.map((c) => pos.get(c)!);
    if (layout === 'rect') {
      for (const [cx, cy] of kids) segs.push(`M${cx},${cy}V${pr}`);
      segs.push(`M${Math.min(...kids.map((k) => k[0]))},${pr}H${Math.max(...kids.map((k) => k[0]))}`);
    } else {
      for (const [ca, cr] of kids) { const [x1, y1] = xy([ca, cr]); const [x2, y2] = xy([ca, pr]); segs.push(`M${x1},${y1}L${x2},${y2}`); }
      const a0 = Math.min(...kids.map((k) => k[0])), a1 = Math.max(...kids.map((k) => k[0]));
      const [sx, sy] = xy([a0, pr]), [ex, ey] = xy([a1, pr]);
      if (pr > 0) segs.push(`M${sx},${sy}A${pr},${pr} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${ex},${ey}`);
    }
    t.children.forEach(draw);
    void pa;
  };
  draw(tree);
  let same = 0, grouped = 0;
  lv.forEach((l, i) => {
    const g = ctx.sampleGroup(l.index!);
    if (isMissing(g)) return;
    grouped++;
    if ([lv[i - 1], lv[i + 1]].some((x) => x && ctx.sampleGroup(x.index!) === g)) same++;
  });
  return (
    <Figure title="Sample clustering" name={`sample_tree_${dist}`}
      subtitle={<>{Math.round((same / Math.max(1, grouped)) * 100)}% of samples sit next to a sample of the same group. <Hint>Hierarchical clustering ({link === 'average' ? 'UPGMA' : link} linkage) on {dist} distance; leaves coloured by {ctx.st.groupField || 'group'}.</Hint></>}
      tools={<>
        <DistancePick ctx={ctx} value={dist} onChange={setDist} />
        <select className="input" value={link} onChange={(e) => setLink(e.target.value as Linkage)} aria-label="Linkage">
          <option value="average">UPGMA (average) linkage</option><option value="complete">Complete linkage</option><option value="single">Single linkage</option><option value="ward">Ward linkage</option>
        </select>
        <Seg value={layout} options={[{ value: 'rect', label: 'Rectangular' }, { value: 'radial', label: 'Circular' }]} onChange={setLayout} />
      </>}>
      <svg viewBox={`0 0 ${W} ${H}`} className={tooWide(W)} width={W} style={layout === 'radial' ? { margin: '0 auto' } : undefined} role="img" aria-label="Sample dendrogram">
        {segs.map((d, k) => <path key={k} d={d} fill="none" stroke="var(--muted)" strokeWidth={1.1} />)}
        {lv.map((l) => {
          const j = l.index!;
          const [x, y] = xy(pos.get(l)!);
          const leaf = <Mark ctx={ctx} group={ctx.sampleGroup(j)} x={x} y={y} r={4.5 * points} />;
          const tip = (e: React.MouseEvent) => showTip(e, `<b>${esc(proc.samples[j])}</b><br>${esc(levelName(ctx.sampleGroup(j)))}`);
          if (layout === 'rect') return (
            <g key={j} onMouseMove={tip} onMouseLeave={hideTip}>
              {leaf}
              <text transform={`translate(${x},${y + 10}) rotate(-70)`} textAnchor="end" fontSize={11}>{names[j]}</text>
            </g>
          );
          const a = pos.get(l)![0];
          const deg = (a * 180) / Math.PI - 90;
          const flip = a > Math.PI;
          return (
            <g key={j} onMouseMove={tip} onMouseLeave={hideTip}>
              {leaf}
              <text transform={`translate(${W / 2},${H / 2}) rotate(${deg}) translate(${H / 2 - 12 - widest(names)},0) rotate(${flip ? 180 : 0})`} textAnchor={flip ? 'end' : 'start'} dy="0.32em" fontSize={11}>{names[j]}</text>
            </g>
          );
        })}
        {layout === 'rect' && <g className="axis">{[0, 0.25, 0.5, 0.75, 1].map((f) => { const yy = 20 + 240 * (1 - f); return <g key={f}><line x1={40} x2={46} y1={yy} y2={yy} /><text x={36} y={yy + 4} textAnchor="end">{+(maxH * f).toPrecision(maxH < 100 ? 2 : 3)}</text></g>; })}</g>}
      </svg>
      <GroupLegend ctx={ctx} marks />
      <details className="about">
        <summary>Export this dendrogram to iTOL</summary>
        <div><ItolExport name={`madame_samples_${link}`} newick={itol.newick} datasets={itol.files} note="Metadata fields become colour strips; Shannon diversity is shown as bars." /></div>
      </details>
    </Figure>
  );
}

/** Multi-term PERMANOVA for the current design (adonis2 by = "terms"), permutations within blocks for paired designs. The
 * covariates enter before the variable of interest, so its row is adjusted for them (lib/stats/permanova). */
function DesignPermanova({ ctx }: { ctx: Ctx }) {
  const { proc, ds } = ctx;
  const [dist, setDist] = useTestDistance(ctx);
  const matrix = useMatrix(ctx.div, dist);
  const des = ctx.design!, n = proc.samples.length, perms = permutationsFor(ctx.st, 'design', n);
  const block = des.d.terms.find((t) => t.type === 'block');
  const task = useTask('permanovaDesign', () => {
    const D = matrix.data;
    if (!D) return null;
    const blocks = block ? des.d.samples.map((j) => ds.metadata[proc.samples[j]]?.[block.name] ?? '') : undefined;
    return { D, design: des.d, perms, blocks };
  }, JSON.stringify([idOf(matrix.data), dist, idOf(des.d), idOf(proc), perms]), { cache: true });
  useRan(ctx, 'permanovaDesign', !!task.data?.rows.some((r) => Number.isFinite(r.p)));
  if (!matrix.data) return <MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} title="PERMANOVA for the design" />;
  const res = task.data;
  if (!res) return <><h2>PERMANOVA for the design</h2><div className="row"><PermutationPick ctx={ctx} test="design" /></div><Pending task={task} label="PERMANOVA for the design" /></>;
  const within = block && des.d.samples.map((j) => ds.metadata[proc.samples[j]]?.[block.name] ?? '');
  const own = des.d.terms.filter((t) => t !== block).flatMap((t) => t.cols), few = fewWays(arrangements(des.d.X.map((r) => own.map((c) => r[c]).join()), within), res.permutations, block && ` within ${block.name}`);
  const main = res.main, covariates = res.rows.map((r) => r.term).filter((t) => t !== main);
  return (
    <>
      <div className="figure-head">
        <div>
          <h2>PERMANOVA for the design</h2>
          <Lede more={covariates.length ? <p>The covariates are fitted before the variable of interest: <code>{res.formula}</code> (sequential sums of squares, as vegan::adonis2 with by = "terms"). Each covariate is adjusted only for the ones listed before it.</p> : <p>Sums of squares for <code>{res.formula}</code>, as vegan::adonis2.</p>}>{covariates.length ? <><b>{main}</b> is adjusted for {covariates.join(', ')}.</> : <>The model has one variable: <b>{main}</b>.</>}{block ? <> Permutations within <b>{block.name}</b> (paired / repeated design).</> : ''} {res.permutations} permutations{!ctx.st.permutations && n > 300 && ' (fewer than the usual 999, because there are more than 300 samples; you can choose more)'}{few ? `.${few}` : `, so the smallest possible p is ${1 / (res.permutations + 1)}.`}</Lede>
        </div>
        <div className="figure-tools">
          <DistancePick ctx={ctx} value={dist} onChange={setDist} />
          <PermutationPick ctx={ctx} test="design" />
          <button className="btn small" onClick={() => saveTable(`permanova_design_${dist}.tsv`, res, { distance: dist, samples: des.d.samples.length, strata: block?.name })}>TSV</button>
        </div>
      </div>
      <PermTable res={res} adjusted={covariates.length > 0} />
    </>
  );
}

function PermTable({ res, adjusted }: { res: PermResult; adjusted: boolean }) {
  const rows = [...res.rows].sort((a, b) => Number(b.term === res.main) - Number(a.term === res.main));
  return (
    <div className="scroll">
      <table className="data">
        <thead><tr><th>Term</th><th>Df</th><th>Sum of squares</th><th>R²</th><th>F</th><th>p</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.term}><td><b>{r.term}</b>{adjusted && r.term === res.main && <span className="muted"> adjusted for the covariates</span>}</td><td>{r.df}</td><td>{r.ss.toFixed(4)}</td><td>{sigPct(r.r2)}</td><td>{sig4(r.F)}</td><td style={{ fontWeight: r.p < 0.05 ? 700 : 400 }}>{permP(r.p)}</td></tr>)}
          <tr><td>Residual</td><td>{res.residual.df}</td><td>{res.residual.ss.toFixed(4)}</td><td>{sigPct(res.residual.r2)}</td><td /><td /></tr>
          <tr><td>Total</td><td>{res.total.df}</td><td>{res.total.ss.toFixed(4)}</td><td>100%</td><td /><td /></tr>
        </tbody>
      </table>
      {rows.some((r) => Number.isNaN(r.p) || Number.isNaN(r.F)) && <p className="note">The test cannot be computed: the samples all have the same profile, or there are too few samples for this many variables.</p>}
    </div>
  );
}

/** Variance in community composition explained by each metadata variable on its own (PERMANOVA R², as in Falony 2016). */
function VarianceExplained({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { proc, ds } = ctx;
  const [dist, setDist] = useKept<Distance>('variance distance', ctx.st.distance ?? 'Bray–Curtis', (v) => ctx.div.distances.includes(v));
  const matrix = useMatrix(ctx.div, dist);
  // the smallest p-value a permutation test can give is 1 / (permutations + 1)
  const n = proc.samples.length, perms = permutationsFor(ctx.st, 'fields', n), floor = 1 / (perms + 1);
  // many permutations of a large table take long, so they start with a button
  const auto = !ctx.st.permutations || n * n * perms * ds.metaFields.length < 5e9;
  // one single-term PERMANOVA per metadata field, in a worker with progress
  const task = useTask('varianceExplained', () => !matrix.data ? null : ({
    D: matrix.data, samples: proc.samples, metadata: ds.metadata, fields: ds.metaFields, perms,
  }), JSON.stringify([idOf(matrix.data), dist, idOf(proc), ds.metaFields, perms]), { auto, cache: true });
  if (!matrix.data) return <MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} title="Variance explained by metadata" />;
  const rows = (task.data ?? []).filter((r) => Number.isFinite(r.r2));
  if (task.error) return <><h2>Variance explained by metadata</h2><div className="note" role="alert">{task.error} <button className="btn small" onClick={task.run}>Try again</button></div></>;
  const cut = narrow ? 15 : 22;
  const W = narrow ? PHONE_W : 660, rh = 26, m = { l: 20 + widest(rows.map((r) => trunc(r.field, cut)), 12.5), r: 70, t: 10, b: 42 };
  const H = m.t + Math.max(1, rows.length) * rh + m.b;
  const maxR = Math.max(0.01, ...rows.map((r) => r.r2));
  const x = lin(0, maxR * 1.1, m.l, W - m.r);
  return (
    <Figure title="Variance explained by metadata" name={`variance_explained_${dist}`}
      subtitle={<>Share of the variation between samples that each variable explains on its own. <Hint>{dist} distance. Overlapping effects are counted more than once. Single-term PERMANOVA R², as in Falony et al. 2016. The variables are not adjusted for each other. {perms} permutations, so no p can be smaller than {fmtP(floor)}.</Hint></>}
      tools={<><DistancePick ctx={ctx} value={dist} onChange={setDist} /><PermutationPick ctx={ctx} test="fields" /></>}
      onCsv={() => download(`variance_explained_${dist}.tsv`, toTsv(['variable', 'type', 'n', 'Df', 'R2', 'p', 'permutations', 'seed', 'distance'], rows.map((r) => [r.field, r.type, r.n, r.df, r.r2, r.p, perms, PERMANOVA_SEED, dist])))}>
      {!task.data ? <Pending task={task} label={`Single-variable PERMANOVA for ${ds.metaFields.length} metadata fields`} />
        : rows.length === 0 ? <Empty text={task.data.length ? 'This cannot be computed: the samples all have the same profile.' : 'The metadata have no variable that can be tested.'} /> : (
        <div className="split">
        <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Variance explained by metadata">
          {niceTicks(0, maxR * 1.1, narrow ? 3 : 5).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 16} textAnchor="middle">{+(t * 100).toPrecision(6)}%</text></g>)}
          {rows.map((r, i) => {
            const y = m.t + i * rh;
            const sig = r.p < 0.05;
            return (
              <g key={r.field} onMouseMove={(e) => showTip(e, `<b>${esc(r.field)}</b> (${r.type}, n=${r.n})<br>R² ${(r.r2 * 100).toFixed(2)}%, ${pText(r.p)}`)} onMouseLeave={hideTip}>
                <text x={m.l - 8} y={y + rh * 0.65} textAnchor="end" fontSize={12} fontWeight={sig ? 700 : 400}>{trunc(r.field, cut)}</text>
                <rect x={x(0)} y={y + 4} width={Math.max(1, x(r.r2) - x(0))} height={rh - 8} rx={3} fill={sig ? 'var(--teal)' : 'var(--line-strong)'} />
                <text x={x(r.r2) + 6} y={y + rh * 0.65} fontSize={12} style={{ fill: 'var(--muted)' }}>{(r.r2 * 100).toFixed(1)}% {r.p < 0.01 ? '**' : r.p < 0.05 ? '*' : ''}</text>
              </g>
            );
          })}
          <text x={(m.l + W - m.r) / 2} y={H - 4} textAnchor="middle" fontSize={12}>R² (single-variable PERMANOVA)</text>
        </svg>
        <div>
          <table className="data">
            <thead><tr><th>Variable</th><th>Samples</th><th>R²</th><th>p</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.field}><td title={r.field}>{trunc(r.field, 22)}</td><td>{r.n}</td><td>{sigPct(r.r2)}</td><td style={{ fontWeight: r.p < 0.05 ? 700 : 400 }}>{permP(r.p)}</td></tr>)}</tbody>
          </table>
          <p className="small muted">Teal bars: p &lt; 0.05 (* below 0.05{floor < 0.01 && ', ** below 0.01'}).{' '}
            {ctx.design?.d.terms.some((t, k) => k > 0 && t.type !== 'block') ? 'The PERMANOVA for the design, below, has the adjusted effects.' : <>For effects adjusted for covariates, <button type="button" className="link-btn" onClick={() => ctx.openSettings('compare')}>{ctx.design ? 'add covariates to the design formula' : 'add a design formula'}</button>.</>}</p>
        </div>
        </div>
      )}
    </Figure>
  );
}
