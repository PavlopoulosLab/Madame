import { useEffect, useMemo, useState } from 'react';
import LabExports from '../network/LabExports';
import type { Ctx } from '../../app/context';
import { type MethodId } from '../../lib/methods/da';
import {
  candidateKeys, conditionSets, enrich, loadBugSigDB, loadTraits, matchSet, normName, replication, runningScore, signatureMatches, traitSets,
  type BugSigLib, type SetResult, type SigFilter, type TraitLib,
} from '../../lib/methods/enrichment';
import { download, toTsv } from '../../lib/io/export';
import { mean } from '../../lib/stats/stats';
import { Field, Figure, Seg, TaskProgress, TAXON_COLORS, diverging, esc, fmtP, hideTip, lin, niceTicks, showTip, trunc } from '../../ui';

type RankBy = 'consensus' | MethodId;

/** Guess BugSigDB conditions from the compared group's name (e.g. "IBD" → Crohn's disease, ulcerative colitis, IBD). */
function guessConditions(lib: BugSigLib, groupB: string): number[] {
  const g = groupB.toLowerCase();
  const ALIAS: Record<string, string[]> = {
    ibd: ['inflammatory bowel disease', "crohn's disease", 'ulcerative colitis'], cd: ["crohn's disease"], uc: ['ulcerative colitis'],
    crc: ['colorectal cancer'], t2d: ['type 2 diabetes mellitus'], pd: ["parkinson's disease"], ibs: ['irritable bowel syndrome'], asd: ['autism spectrum disorder'],
    obese: ['obesity'], smoker: ['smoking behavior'], covid: ['covid-19'],
  };
  const targets = ALIAS[g] ?? [g];
  return lib.conditions.map((c, i) => [c.toLowerCase(), i] as const).filter(([c]) => targets.some((t) => c === t || (t.length > 4 && c.includes(t)))).map(([, i]) => i);
}

export default function Enrichment({ ctx }: { ctx: Ctx }) {
  const { proc, da, st } = ctx;
  const [lib, setLib] = useState<BugSigLib | null>(null);
  const [tlib, setTlib] = useState<TraitLib | null>(null);
  const [err, setErr] = useState('');
  const [chosen, setRankBy] = useState<RankBy>('consensus');
  const rankBy = ctx.methods.some(m=>m.id===chosen) ? chosen : 'consensus';
  const [host, setHost] = useState('Homo sapiens');
  const [site, setSite] = useState('any');
  const [minSig, setMinSig] = useState(2);
  const [minSize, setMinSize] = useState(5);
  const [useBsdb, setUseBsdb] = useState(true);
  const [useTraits, setUseTraits] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);
  const [conds, setConds] = useState<number[] | null>(null);
  const [condQuery, setCondQuery] = useState('');

  useEffect(() => {
    loadBugSigDB().then(setLib).catch((e) => setErr(String(e.message || e)));
    loadTraits().then(setTlib).catch((e) => setErr(String(e.message || e)));
  }, []);
  useEffect(() => { if (lib && conds === null) setConds(guessConditions(lib, ctx.contrast.b)); }, [lib, ctx.contrast.b]);

  const rankOk = ['Phylum', 'Family', 'Genus', 'Species'].includes(proc.rank);
  const userKeys = useMemo(() => proc.taxa.map((t) => candidateKeys(t, proc.rank)), [proc]);
  const effects = useMemo(() => {
    if (!da) return null;
    const e = new Array(proc.taxa.length).fill(0);
    da.forEach((r) => (e[r.index] = rankBy === 'consensus' ? r.consensusEffect : r.methods[rankBy].effect));
    return e;
  }, [da, rankBy, proc]);
  const calls = useMemo(() => { if (!da) return null; const c: ('up' | 'down' | 'ns')[] = new Array(proc.taxa.length).fill('ns'); da.forEach((r) => (c[r.index] = r.call)); return c; }, [da, proc]);
  const filter: SigFilter = { host, site, minSignatures: minSig };

  const sets = useMemo(() => {
    const out = [];
    if (lib && useBsdb && rankOk) out.push(...conditionSets(lib, proc.rank, filter));
    if (tlib && useTraits && proc.rank === 'Genus') out.push(...traitSets(tlib));
    return out;
  }, [lib, tlib, useBsdb, useTraits, proc.rank, host, site, minSig]);
  const results = useMemo(() => (effects && sets.length ? enrich(sets, userKeys, effects, calls, minSize) : []), [sets, userKeys, effects, calls, minSize]);
  const coverage = useMemo(() => {
    if (!lib || !rankOk) return null;
    const names = new Set((proc.rank === 'Phylum' ? lib.names.phylum : proc.rank === 'Family' ? lib.names.family : proc.rank === 'Species' ? lib.names.species : lib.names.genus).map(normName));
    const hit = userKeys.filter((ks) => ks.some((k) => names.has(k))).length;
    return { hit, total: proc.taxa.length };
  }, [lib, userKeys, proc]);

  if (!da && ctx.daStatus.busy) return <div className="card"><h2>Enrichment</h2><TaskProgress label="Waiting for the differential abundance results" progress={ctx.daStatus.progress} /></div>;
  if (!da) return <div className="card"><h2>Enrichment</h2><p className="muted">Pick two groups with at least 2 samples each under Compare ▾ in Settings: enrichment ranks taxa by their differential-abundance effect.</p></div>;

  const pickedRes = results.find((r) => r.set.id === picked) ?? results[0];

  return (
    <>
      <div className="card">
        <h2>Taxon-set enrichment</h2>
        <p className="lede">
          Are known groups of microbes (published disease signatures, oxygen tolerance, Gram stain…) shifted in <b>{ctx.contrast.b}</b> vs <b>{ctx.contrast.a}</b>? Taxa are ranked by their {rankBy === 'consensus' ? 'consensus' : ctx.methods.find((m) => m.id === rankBy)?.name} log2 fold change, and each set is tested with a two-sided Kolmogorov–Smirnov test against the whole ranking (as in TaxSEA, Pham et al. 2025) plus one-sided Fisher over-representation in the up / down calls. FDR (Benjamini–Hochberg) within each library.
        </p>
        {err && <div className="note">Could not load the libraries: {err}</div>}
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
          <Field label="Rank taxa by">
            <select value={rankBy} onChange={(e) => setRankBy(e.target.value as RankBy)}>
              <option value="consensus">Consensus log2FC</option>{ctx.methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
          <Field label="BugSigDB host">
            <select value={host} onChange={(e) => setHost(e.target.value)}>
              <option value="any">any</option>{lib?.hosts.filter((h) => h !== 'NA').slice(0, 30).map((h) => <option key={h}>{h}</option>)}
            </select>
          </Field>
          <Field label="Body site">
            <select value={site} onChange={(e) => setSite(e.target.value)}>
              <option value="any">any</option>{lib?.sites.filter((h) => h !== 'NA').sort().map((h) => <option key={h}>{h}</option>)}
            </select>
          </Field>
          <Field label="Condition set = taxa in ≥ N signatures"><select value={minSig} onChange={(e) => setMinSig(+e.target.value)}>{[1, 2, 3, 5].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
          <Field label="Min. set size in your data"><select value={minSize} onChange={(e) => setMinSize(+e.target.value)}>{[3, 5, 10].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
        </div>
        <div className="row small">
          <label><input type="checkbox" checked={useBsdb} onChange={(e) => setUseBsdb(e.target.checked)} /> BugSigDB condition signatures</label>
          <label><input type="checkbox" checked={useTraits} onChange={(e) => setUseTraits(e.target.checked)} disabled={proc.rank !== 'Genus'} /> Traits (genus level)</label>
          {lib && <span className="pill">BugSigDB {lib.release.replace(/_.*/, '')}: {lib.signatures.length.toLocaleString()} signatures</span>}
          {coverage && <span className="pill" title="Your taxa whose names (after harmonisation) occur in BugSigDB">{coverage.hit}/{coverage.total} of your taxa found in BugSigDB</span>}
          <span className="pill">{sets.length} sets · {results.length} testable</span>
        </div>
        {!rankOk && <div className="note">Enrichment works at phylum, family, genus or species level; switch the level under Features ▾ in Settings.</div>}
        {!lib && !err && <p className="muted small">Loading taxon-set libraries…</p>}
      </div>

      {results.length > 0 && (
        <div className="split" style={{ gridTemplateColumns: 'minmax(0,1.25fr) minmax(0,1fr)' }}>
          <div className="card"><DotPlot ctx={ctx} results={results} picked={pickedRes?.set.id} onPick={setPicked} /></div>
          <div className="card">{pickedRes && effects && <Barcode ctx={ctx} res={pickedRes} effects={effects} />}</div>
        </div>
      )}
      {results.length > 0 && <div className="card"><ResultsTable ctx={ctx} results={results} onPick={setPicked} picked={pickedRes?.set.id} /></div>}

      {lib && calls && rankOk && (
        <div className="card">
          <Replication ctx={ctx} lib={lib} filter={filter} userKeys={userKeys} calls={calls} conds={conds ?? []} setConds={setConds} query={condQuery} setQuery={setCondQuery} />
        </div>
      )}
      {lib && calls && rankOk && <div className="card"><Signatures ctx={ctx} lib={lib} filter={filter} userKeys={userKeys} calls={calls} /></div>}
      {tlib && proc.rank === 'Genus' && <div className="card"><TraitProfile ctx={ctx} tlib={tlib} userKeys={userKeys} /></div>}

      <div className="card small muted">
        <b>Sources.</b> {lib?.citation} BugSigDB data: {lib?.license}, {lib?.url}. {tlib?.citation} ({tlib?.rule}). Statistics follow TaxSEA (Pham et al., Brief Bioinform 2025, doi:10.1093/bib/bbaf173); validated against the TaxSEA R package (validation/enrichment). Name harmonisation maps SILVA/Greengenes names to current NCBI names (phylum renames, the 2020 <i>Lactobacillus</i> split, “[Genus] species group” labels); unmatched taxa are simply not in any set. Libraries are dominated by human gut studies.
      </div>
    </>
  );
}

function DotPlot({ ctx, results, picked, onPick }: { ctx: Ctx; results: SetResult[]; picked?: string; onPick: (id: string) => void }) {
  const top = results.slice(0, 25);
  const W = 640, rh = 20, m = { l: 250, r: 70, t: 26, b: 40 };
  const H = m.t + top.length * rh + m.b;
  const ex = Math.max(0.5, ...top.map((r) => Math.abs(r.medianEffect))) * 1.1;
  const x = lin(-ex, ex, m.l, W - m.r);
  const maxSize = Math.max(...top.map((r) => r.size));
  const rad = (n: number) => 3 + 8 * Math.sqrt(n / maxSize);
  const lq = (q: number) => Math.min(1, -Math.log10(Math.max(q, 1e-10)) / 4);
  return (
    <Figure title="Enriched taxon sets" name="enrichment_dotplot"
      subtitle={<>Top {top.length} sets by p. x = median log2FC of members ({ctx.contrast.b} vs {ctx.contrast.a}); size = members in your data; colour = −log10 FDR. Click a set.</>}
      onCsv={() => download('enrichment.tsv', toTsv(['set', 'library', 'size', 'median_log2FC', 'KS_D', 'p', 'FDR', 'ORA_up_q', 'ORA_down_q', 'members'], results.map((r) => [r.set.name, r.set.group, r.size, r.medianEffect, r.D, r.p, r.q, r.ora?.up.q ?? '', r.ora?.down.q ?? '', r.members.map((i) => ctx.proc.taxa[i]).join(';')])))}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Enrichment dot plot">
        {niceTicks(-ex, ex).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{t}</text></g>)}
        <line x1={x(0)} x2={x(0)} y1={m.t} y2={H - m.b} stroke="var(--ink)" />
        <text x={x(-ex)} y={14} fontSize={10.5} style={{ fill: 'var(--teal)' }}>← lower in {trunc(ctx.contrast.b, 14)}</text>
        <text x={x(ex)} y={14} fontSize={10.5} textAnchor="end" style={{ fill: 'var(--coral)' }}>higher in {trunc(ctx.contrast.b, 14)} →</text>
        {top.map((r, i) => {
          const y = m.t + i * rh + rh / 2;
          const sel = r.set.id === picked;
          const col = r.medianEffect >= 0 ? diverging(lq(r.q)) : diverging(-lq(r.q));
          return (
            <g key={r.set.id} style={{ cursor: 'pointer' }} onClick={() => onPick(r.set.id)}
              onMouseMove={(e) => showTip(e, `<b>${esc(r.set.name)}</b> (${esc(r.set.group)})<br>${r.size} members · median log2FC ${r.medianEffect.toFixed(2)}<br>KS D ${r.D.toFixed(2)} · p ${fmtP(r.p)} · FDR ${fmtP(r.q)}${r.set.info ? `<br><i>${esc(r.set.info)}</i>` : ''}`)} onMouseLeave={hideTip}>
              {sel && <rect x={4} y={y - rh / 2} width={W - 8} height={rh} fill="var(--teal-soft)" rx={4} />}
              <text x={m.l - 8} y={y + 4} textAnchor="end" fontSize={11} fontWeight={r.q < ctx.st.alpha ? 700 : 400}>{trunc(r.set.name, 36)}{r.set.group.startsWith('Trait') ? ' (trait)' : ''}</text>
              <circle cx={x(r.medianEffect)} cy={y} r={rad(r.size)} fill={col} stroke={r.q < ctx.st.alpha ? 'var(--ink)' : 'var(--line-strong)'} strokeWidth={r.q < ctx.st.alpha ? 1.4 : 0.8} />
              <text x={W - m.r + 8} y={y + 4} fontSize={10} style={{ fill: 'var(--muted)' }}>{fmtP(r.q)}</text>
            </g>
          );
        })}
        <text x={W - m.r + 8} y={m.t - 8} fontSize={10} style={{ fill: 'var(--muted)' }}>FDR</text>
        <text x={(m.l + W - m.r) / 2} y={H - 4} textAnchor="middle" fontSize={12}>median log2FC of set members</text>
      </svg>
    </Figure>
  );
}

function Barcode({ ctx, res, effects }: { ctx: Ctx; res: SetResult; effects: number[] }) {
  const rs = useMemo(() => runningScore(effects, res.members), [effects, res]);
  const n = effects.length;
  const W = 520, m = { l: 40, r: 12, t: 16 }, curveH = 150, barY = m.t + curveH + 10, barH = 26, effY = barY + barH + 8, effH = 50;
  const H = effY + effH + 30;
  const x = lin(0, n - 1, m.l, W - m.r);
  const lim = Math.max(0.05, ...rs.path.map(Math.abs));
  const y = lin(-lim, lim, m.t + curveH, m.t);
  const eMax = Math.max(...effects.map(Math.abs), 1e-9);
  const ey = lin(-eMax, eMax, effY + effH, effY);
  return (
    <Figure title={res.set.name} name="enrichment_running_score"
      subtitle={<>{res.set.group} · {res.size} members · KS D = {res.D.toFixed(3)}, p = {fmtP(res.p)}, FDR = {fmtP(res.q)}. Taxa ordered from most increased (left) to most decreased in {ctx.contrast.b}.</>}
      tools={<button className="btn small" onClick={() => ctx.setSelected(new Set(res.members.map((i) => ctx.proc.taxa[i])))}>Select members</button>}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Running enrichment score">
        <line x1={m.l} x2={W - m.r} y1={y(0)} y2={y(0)} stroke="var(--line-strong)" />
        {niceTicks(-lim, lim, 4).map((t) => <g key={t} className="axis"><text x={m.l - 4} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
        <path d={'M' + rs.path.map((v, k) => `${x(k).toFixed(1)},${y(v).toFixed(1)}`).join('L')} fill="none" stroke="var(--violet)" strokeWidth={2} />
        <line x1={x(rs.bestAt)} x2={x(rs.bestAt)} y1={y(0)} y2={y(rs.best)} stroke="var(--amber)" strokeDasharray="3 3" />
        <text x={m.l} y={m.t - 4} fontSize={10} style={{ fill: 'var(--muted)' }}>running score (KS walk)</text>
        {rs.hits.map((k) => {
          const i = rs.order[k];
          return <line key={k} x1={x(k)} x2={x(k)} y1={barY} y2={barY + barH} stroke={effects[i] >= 0 ? 'var(--coral)' : 'var(--teal)'} strokeWidth={2}
            onMouseMove={(e) => showTip(e, `<b>${esc(ctx.proc.taxa[i])}</b><br>rank ${k + 1}/${n} · log2FC ${effects[i].toFixed(2)}`)} onMouseLeave={hideTip} />;
        })}
        <rect x={m.l} y={barY} width={W - m.l - m.r} height={barH} fill="none" stroke="var(--line-strong)" />
        {rs.order.map((i, k) => <rect key={k} x={x(k) - 0.5} width={Math.max(1, (W - m.l - m.r) / n)} y={Math.min(ey(0), ey(effects[i]))} height={Math.abs(ey(effects[i]) - ey(0))} fill={effects[i] >= 0 ? 'var(--coral)' : 'var(--teal)'} opacity={0.45} />)}
        <text x={m.l} y={H - 8} fontSize={10} style={{ fill: 'var(--muted)' }}>all {n} taxa ranked by log2FC</text>
      </svg>
      <div className="taglist">{res.members.slice(0, 40).map((i) => <span key={i} className={'chip' + (ctx.selected.has(ctx.proc.taxa[i]) ? ' on' : '')} onClick={() => ctx.toggle(ctx.proc.taxa[i])}>{ctx.proc.taxa[i]}</span>)}</div>
    </Figure>
  );
}

function ResultsTable({ ctx, results, onPick, picked }: { ctx: Ctx; results: SetResult[]; onPick: (id: string) => void; picked?: string }) {
  const [group, setGroup] = useState<'all' | 'bsdb' | 'trait'>('all');
  const rows = results.filter((r) => group === 'all' || (group === 'trait' ? r.set.group.startsWith('Trait') : !r.set.group.startsWith('Trait')));
  const labSets = useMemo(() => {
    const sig = rows.filter((r) => r.q < ctx.st.alpha);
    return {
      n: sig.length,
      edges: sig.flatMap((r) => r.members.map((i) => ({ source: r.set.name, target: ctx.proc.taxa[i], weight: 1, sourceLayer: 'Taxon sets', targetLayer: 'Taxa' }))),
      groups: Object.fromEntries(sig.map((r) => [r.set.name, r.members.map((i) => ctx.proc.taxa[i])])),
    };
  }, [rows, ctx.st.alpha, ctx.proc]);
  return (
    <>
      <div className="figure-head">
        <div><h2>All tested sets</h2><p className="lede" style={{ margin: 0 }}>KS = shift of the whole set along the ranking; ORA = over-representation among your consensus ↑ / ↓ taxa (one-sided Fisher).</p></div>
        <div className="figure-tools"><Seg value={group} options={[{ value: 'all', label: 'All' }, { value: 'bsdb', label: 'BugSigDB' }, { value: 'trait', label: 'Traits' }]} onChange={setGroup} /></div>
      </div>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Set</th><th>library</th><th>n</th><th>median log2FC</th><th>KS p</th><th>FDR</th><th>ORA ↑ FDR</th><th>ORA ↓ FDR</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.set.id} className={r.set.id === picked ? 'sel' : ''} onClick={() => onPick(r.set.id)} style={{ cursor: 'pointer' }}>
              <td title={r.set.info}><b>{trunc(r.set.name, 40)}</b></td><td className="muted">{r.set.group}</td><td>{r.size}</td>
              <td style={{ color: r.medianEffect >= 0 ? 'var(--coral)' : 'var(--teal)' }}>{r.medianEffect.toFixed(2)}</td>
              <td>{fmtP(r.p)}</td><td style={{ fontWeight: r.q < ctx.st.alpha ? 700 : 400 }}>{fmtP(r.q)}</td>
              <td>{r.ora ? `${fmtP(r.ora.up.q)} (${r.ora.up.k})` : ''}</td><td>{r.ora ? `${fmtP(r.ora.down.q)} (${r.ora.down.k})` : ''}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div style={{ marginTop: 12 }}>
        <h3>Send significant sets to a network viewer</h3>
        <LabExports name="madame_enrichment" edges={labSets.edges} layered groupings={{ sets: labSets.groups }}
          note={`${labSets.n} set(s) with FDR < ${ctx.st.alpha}. Arena3D: sets and member taxa in two layers. NORMA: one annotation group per set.`} />
      </div>
    </>
  );
}

function Replication({ ctx, lib, filter, userKeys, calls, conds, setConds, query, setQuery }: {
  ctx: Ctx; lib: BugSigLib; filter: SigFilter; userKeys: string[][]; calls: ('up' | 'down' | 'ns')[]; conds: number[]; setConds: (c: number[]) => void; query: string; setQuery: (q: string) => void;
}) {
  const { proc, st } = ctx;
  const counts = useMemo(() => { const c = new Map<number, number>(); lib.signatures.forEach((s) => c.set(s[1], (c.get(s[1]) || 0) + 1)); return c; }, [lib]);
  const options = useMemo(() => lib.conditions.map((c, i) => ({ c, i, n: counts.get(i) || 0 })).filter((o) => o.n >= 3 && (!query || o.c.toLowerCase().includes(query.toLowerCase()))).sort((a, b) => b.n - a.n).slice(0, 40), [lib, query, counts]);
  const rep = useMemo(() => replication(lib, proc.rank, { ...filter, minSignatures: 1 }, conds, proc.taxa, userKeys, calls), [lib, proc, filter.host, filter.site, conds, userKeys, calls]);
  const shown = rep.filter((r) => r.call !== 'ns' || r.up + r.down >= 3).sort((a, b) => (b.up - b.down) - (a.up - a.down)).slice(0, 40);
  const judged = rep.filter((r) => r.agrees !== null);
  const agree = judged.filter((r) => r.agrees).length;
  const W = 700, rh = 18, m = { l: 230, r: 130, t: 28, b: 30 };
  const H = m.t + shown.length * rh + m.b;
  const maxC = Math.max(1, ...shown.map((r) => Math.max(r.up, r.down)));
  const x = lin(-maxC, maxC, m.l, W - m.r);
  return (
    <Figure title="Replication in the literature" name="replication_view"
      subtitle={<>How often each of your taxa is reported <span style={{ color: 'var(--coral)' }}>increased</span> or <span style={{ color: 'var(--teal)' }}>decreased</span> in BugSigDB signatures of the chosen condition(s) ({filter.host === 'any' ? 'any host' : filter.host}{filter.site === 'any' ? '' : `, ${filter.site}`}), next to your own call. {judged.length ? <>Your calls agree with the literature majority for <b>{agree} of {judged.length}</b> taxa ({Math.round((agree / judged.length) * 100)}%).</> : 'Pick conditions to compare.'}</>}
      onCsv={() => download('replication.tsv', toTsv(['taxon', 'reported_up', 'reported_down', 'studies', 'your_call', 'agrees'], rep.map((r) => [r.taxon, r.up, r.down, r.studies, r.call, r.agrees === null ? '' : r.agrees ? 'yes' : 'no'])))}>
      <div className="row small" style={{ marginBottom: 6 }}>
        <input className="input" style={{ width: 200 }} placeholder="Search conditions…" value={query} onChange={(e) => setQuery(e.target.value)} />
        {conds.map((i) => <span key={i} className="chip on" onClick={() => setConds(conds.filter((c) => c !== i))}>{lib.conditions[i]} ×</span>)}
        {conds.length === 0 && <span className="muted">No condition chosen; add one below.</span>}
      </div>
      <div className="taglist" style={{ marginBottom: 8, maxHeight: 64, overflow: 'auto' }}>
        {options.filter((o) => !conds.includes(o.i)).slice(0, 18).map((o) => <span key={o.i} className="chip" onClick={() => setConds([...conds, o.i])}>{o.c} <span className="muted">({o.n})</span></span>)}
      </div>
      {shown.length === 0 ? <p className="muted">None of your taxa are reported for these conditions.</p> : (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Replication view">
          {niceTicks(-maxC, maxC, 6).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{Math.abs(t)}</text></g>)}
          <line x1={x(0)} x2={x(0)} y1={m.t} y2={H - m.b} stroke="var(--ink)" />
          <text x={x(-maxC)} y={16} fontSize={10.5} style={{ fill: 'var(--teal)' }}>← reported decreased</text>
          <text x={x(maxC)} y={16} fontSize={10.5} textAnchor="end" style={{ fill: 'var(--coral)' }}>reported increased →</text>
          <text x={W - m.r + 10} y={16} fontSize={10.5} style={{ fill: 'var(--muted)' }}>your call</text>
          {shown.map((r, i) => {
            const y = m.t + i * rh;
            return (
              <g key={r.taxon} style={{ cursor: 'pointer' }} onClick={() => ctx.toggle(r.taxon)} onMouseMove={(e) => showTip(e, `<b>${esc(r.taxon)}</b><br>${r.up} signatures increased · ${r.down} decreased · ${r.studies} studies<br>your call: ${r.call}`)} onMouseLeave={hideTip}>
                <text x={m.l - 6} y={y + rh * 0.7} textAnchor="end" fontSize={11} fontWeight={ctx.selected.has(r.taxon) ? 700 : 400}>{trunc(r.taxon, 30)}</text>
                <rect x={x(-r.down)} y={y + 3} width={x(0) - x(-r.down)} height={rh - 6} rx={2} fill="var(--teal)" opacity={0.8} />
                <rect x={x(0)} y={y + 3} width={x(r.up) - x(0)} height={rh - 6} rx={2} fill="var(--coral)" opacity={0.8} />
                <text x={W - m.r + 10} y={y + rh * 0.7} fontSize={11} style={{ fill: r.call === 'up' ? 'var(--coral)' : r.call === 'down' ? 'var(--teal)' : 'var(--muted)' }}>
                  {r.call === 'up' ? '↑ up' : r.call === 'down' ? '↓ down' : '—'} {r.agrees === true ? '✓' : r.agrees === false ? '✗' : ''}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </Figure>
  );
}

function Signatures({ ctx, lib, filter, userKeys, calls }: { ctx: Ctx; lib: BugSigLib; filter: SigFilter; userKeys: string[][]; calls: ('up' | 'down' | 'ns')[] }) {
  const { proc } = ctx;
  const matches = useMemo(() => signatureMatches(lib, proc.rank, filter, proc.taxa, userKeys, calls), [lib, proc, filter.host, filter.site, userKeys, calls]);
  const top = matches.slice(0, 25);
  return (
    <>
      <div className="figure-head">
        <div><h2>Most similar published signatures</h2><p className="lede" style={{ margin: 0 }}>BugSigDB signatures whose taxa overlap your consensus calls in the same direction (one-sided Fisher on the concordant overlap, BH over {matches.length.toLocaleString()} signatures). Concordant = reported increased and up in your {ctx.contrast.b}, or decreased and down.</p></div>
        <button className="btn small" onClick={() => download('signature_matches.tsv', toTsv(['bsdb_id', 'condition', 'body_site', 'host', 'direction', 'group1', 'group0', 'year', 'pmid', 'concordant', 'discordant', 'p', 'FDR'], matches.map((m) => [m.sig[0], lib.conditions[m.sig[1]], lib.sites[m.sig[2]], lib.hosts[m.sig[3]], m.sig[4] > 0 ? 'increased' : 'decreased', m.sig[7], m.sig[6], m.sig[8], m.sig[5], m.concordant.join(';'), m.discordant.join(';'), m.p, m.q])))}>TSV</button>
      </div>
      <div className="scroll" style={{ maxHeight: 460 }}>
        <table className="data">
          <thead><tr><th>Condition</th><th>Contrast (group 1 vs 0)</th><th>Site</th><th>Dir.</th><th>Concordant</th><th>Discordant</th><th>FDR</th><th>Source</th></tr></thead>
          <tbody>{top.map((m) => {
            const study = m.sig[0].split('/')[0];
            return (
              <tr key={m.sig[0]}>
                <td><b>{trunc(lib.conditions[m.sig[1]], 28)}</b></td>
                <td title={`${m.sig[7]} vs ${m.sig[6]}`}>{trunc(`${m.sig[7]} vs ${m.sig[6]}`, 42)}</td>
                <td className="muted">{trunc(lib.sites[m.sig[2]], 16)}</td>
                <td style={{ color: m.sig[4] > 0 ? 'var(--coral)' : 'var(--teal)' }}>{m.sig[4] > 0 ? '↑' : '↓'}</td>
                <td title={m.concordant.join(', ')}>{m.concordant.length} <span className="muted">{trunc(m.concordant.join(', '), 40)}</span></td>
                <td title={m.discordant.join(', ')}>{m.discordant.length}</td>
                <td style={{ fontWeight: m.q < 0.05 ? 700 : 400 }}>{fmtP(m.q)}</td>
                <td><a href={`https://bugsigdb.org/Study_${study}`} target="_blank" rel="noreferrer">Study {study}</a>{m.sig[5] && <> · <a href={`https://pubmed.ncbi.nlm.nih.gov/${m.sig[5]}`} target="_blank" rel="noreferrer">PubMed</a></>}{m.sig[8] ? ` · ${m.sig[8]}` : ''}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </>
  );
}

function TraitProfile({ ctx, tlib, userKeys }: { ctx: Ctx; tlib: TraitLib; userKeys: string[][] }) {
  const { proc, levels, groups } = ctx;
  const traitsList = [...new Set(tlib.sets.map((s) => s.trait))];
  const [trait, setTrait] = useState(traitsList.includes('oxygen') ? 'oxygen' : traitsList[0]);
  const values = tlib.sets.filter((s) => s.trait === trait);
  const memb = values.map((v) => matchSet({ id: v.value, name: v.value, group: trait, keys: new Set(v.genera.map(normName)) }, userKeys));
  const rows = levels.map((l) => {
    const idx = groups.get(l) ?? [];
    const per = memb.map((ms) => mean(idx.map((j) => ms.reduce((s, i) => s + proc.rel[i][j], 0))));
    return { l, per, unknown: Math.max(0, 1 - per.reduce((a, b) => a + b, 0)) };
  });
  const W = 640, bh_ = 30, m = { l: 150, r: 20, t: 10 };
  const H = m.t + rows.length * (bh_ + 10) + 30;
  const x = lin(0, 1, m.l, W - m.r);
  return (
    <Figure title="Community trait profile" name={`traits_${trait}`}
      subtitle={<>Share of relative abundance (group mean) carried by genera with each trait value (Madin et al. 2020; genus called when ≥ 70% of its species agree). Grey = genera without a confident call.</>}
      tools={<Seg value={trait} options={traitsList} onChange={setTrait} />}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Trait profile">
        {rows.map((r, k) => {
          const y = m.t + k * (bh_ + 10);
          let acc = 0;
          return (
            <g key={r.l}>
              <text x={m.l - 8} y={y + bh_ * 0.65} textAnchor="end" fontSize={12} style={{ fill: ctx.groupColor(r.l) }}>{trunc(r.l, 18)}</text>
              {r.per.map((v, i) => { const x0 = acc; acc += v; return <rect key={i} x={x(x0)} y={y} width={Math.max(0, x(acc) - x(x0))} height={bh_} fill={TAXON_COLORS[i % TAXON_COLORS.length]} onMouseMove={(e) => showTip(e, `<b>${esc(values[i].value)}</b><br>${esc(r.l)}: ${(v * 100).toFixed(1)}%`)} onMouseLeave={hideTip} />; })}
              <rect x={x(acc)} y={y} width={Math.max(0, x(1) - x(acc))} height={bh_} fill="#CBD5E1" />
            </g>
          );
        })}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => <text key={t} x={x(t)} y={H - 8} textAnchor="middle" fontSize={10} style={{ fill: 'var(--muted)' }}>{t * 100}%</text>)}
      </svg>
      <div className="legend">{values.map((v, i) => <span key={v.value}><i style={{ background: TAXON_COLORS[i % TAXON_COLORS.length] }} />{v.value}</span>)}<span><i style={{ background: '#CBD5E1' }} />no confident call</span></div>
    </Figure>
  );
}
