import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import LabExports from '../network/LabExports';
import { oneOf, useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { hitDirection, type MethodId } from '../../lib/methods/da';
import {
  candidateKeys, conditionSets, enrich, matchSet, normName, replication, runningScore, signatureMatches, traitSets,
  type BugSigLib, type SetResult, type SigFilter, type TraitLib,
} from '../../lib/methods/enrichment';
import { download, toTsv } from '../../lib/io/export';
import { day } from '../../lib/io/provenance';
import { LIBRARIES, LIBRARY_SOURCES, type LibraryId } from '../../lib/io/referenceLibraries';
import { sourceById } from '../../lib/io/sources';
import { fullRef } from '../../lib/references';
import { mean } from '../../lib/stats/stats';
import { effectUnit } from './ResultsTable';
import RunTests from './RunTests';
import { levelName } from '../explore/names';
import { hitWord } from './wording';
import './compare.css';
import { Hint, About, Lede, Empty, Field, Figure, RowButton, Seg, TAXON_COLORS, diverging, esc, fixed, fmtP, hideTip, lin, niceTicks, showTip, trunc, useRowCap, PHONE_W, phoneName, useNarrow, SubTabs, TaskProgress, shade } from '../../ui';
import { groupText } from '../../ui/groupText';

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

/** The library once it is in memory; the progress of reading is left to ReadLibraries, so that the page is not drawn for every step. */
const useLibrary = <K extends LibraryId>(id: K) => useSyncExternalStore(LIBRARIES[id].subscribe, () => LIBRARIES[id].get().lib) as ReturnType<(typeof LIBRARIES)[K]['get']>['lib'] | undefined;

/** What a library is, where it comes from and how large it is, with the button that reads it. Empty when all are in memory. */
function ReadLibraries({ ids }: { ids: LibraryId[] }) {
  const states = { bugsigdb: useSyncExternalStore(LIBRARIES.bugsigdb.subscribe, LIBRARIES.bugsigdb.get), traits: useSyncExternalStore(LIBRARIES.traits.subscribe, LIBRARIES.traits.get) };
  const open = ids.filter((id) => !states[id].lib), busy = open.filter((id) => states[id].step), failed = open.filter((id) => states[id].error);
  if (!open.length) return null;
  const names = open.map((id) => LIBRARY_SOURCES[id].name).join(' and ');
  const act = () => open.forEach((id) => (busy.length ? LIBRARIES[id].cancel() : void LIBRARIES[id].read()));
  return (
    <div className="sub">
      {failed.map((id) => <p key={id} className="note" role="alert">{LIBRARY_SOURCES[id].name[0].toUpperCase() + LIBRARY_SOURCES[id].name.slice(1)} could not be read. {states[id].error} Your data and all other analyses are not affected.</p>)}
      {busy.length ? busy.map((id) => <TaskProgress key={id} compact label={states[id].step!} progress={states[id].share ?? 0} />) : <p>This analysis needs {open.map((id) => `${LIBRARY_SOURCES[id].name} (${LIBRARY_SOURCES[id].mb} MB)`).join(' and ')}. Your browser reads {open.length > 1 ? 'them' : 'it'} from GitHub and keeps {open.length > 1 ? 'them' : 'it'} until you close the page. Nothing of your data is sent.</p>}
      <div className="row"><button type="button" className={busy.length ? 'btn' : 'btn primary'} onClick={act}>{busy.length ? 'Cancel' : failed.length ? 'Try again' : `Read ${names} (${open.reduce((mb, id) => mb + LIBRARY_SOURCES[id].mb, 0).toFixed(1)} MB)`}</button></div>
    </div>
  );
}

/** For the popup: which version will be read. */
const Versions = ({ ids }: { ids: LibraryId[] }) => <p>MADAME always reads the same version and checks the file: {ids.map((id) => `${LIBRARY_SOURCES[id].name} in ${LIBRARY_SOURCES[id].version}`).join(' and ')}.</p>;

/** Source, release, licence and checksum of a library that was read. */
function LibraryNote({ id, children }: { id: LibraryId; children: React.ReactNode }) {
  const { record } = LIBRARIES[id].get(), source = LIBRARY_SOURCES[id], licence = sourceById(id)!.dataLicence;
  if (!record) return null;
  return <p style={{ overflowWrap: 'anywhere' }}>{children} {fullRef(source.ref)}. Licence of the data: <a href={licence.url} target="_blank" rel="noreferrer">{licence.text.replace(/\.$/, '')}</a>. Read on {day(record.retrieved)} from <a href={record.url} target="_blank" rel="noreferrer">GitHub</a> ({source.version}{record.sha256 && `, SHA-256 ${record.sha256}`}).</p>;
}

/** what a positive effect points to: group B, or the variable of a design formula along which taxa change */
const sideOf = (ctx: Ctx) => (ctx.contrast.numeric ? ctx.st.design?.main || ctx.st.groupField : ctx.contrast.b);

export default function Enrichment({ ctx }: { ctx: Ctx }) {
  const { proc, da, st } = ctx;
  const lib = useLibrary('bugsigdb'), tlib = useLibrary('traits');
  const [chosen, setRankBy] = useKept<RankBy>('enrichment rank', 'consensus');
  const single = ctx.methods.length === 1; // one model: its own ranking and hits, no consensus
  const rankBy = ctx.methods.some(m=>m.id===chosen) ? chosen : single ? ctx.methods[0].id : 'consensus';
  const [host, setHost] = useKept('enrichment host', 'Homo sapiens');
  const [site, setSite] = useKept('enrichment site', 'any');
  const [minSig, setMinSig] = useKept('enrichment signatures', 2, oneOf(1, 2, 3, 5));
  const [minSize, setMinSize] = useKept('enrichment size', 5, oneOf(3, 5, 10));
  const [useBsdb, setUseBsdb] = useKept('enrichment bugsigdb', true);
  const [useTraits, setUseTraits] = useKept('enrichment traits', true);
  const [picked, setPicked] = useState<string | null>(null);
  // chosen by the user, by name; until then, or when the library has none of them, they follow the compared group
  const [ownConds, setConds] = useKept<string[] | null>('enrichment conditions', null, (v) => v === null || Array.isArray(v));
  const conds = useMemo(() => {
    if (!lib) return [];
    const own = ownConds?.map((c) => lib.conditions.indexOf(c)).filter((i) => i >= 0);
    return own && (own.length || !ownConds!.length) ? own : guessConditions(lib, ctx.contrast.b);
  }, [ownConds, lib, ctx.contrast.b]);

  const rankOk = ['Phylum', 'Family', 'Genus', 'Species'].includes(proc.rank);
  const userKeys = useMemo(() => proc.taxa.map((t) => candidateKeys(t, proc.rank)), [proc]);
  const effects = useMemo(() => {
    if (!da) return null;
    const e = new Array(proc.taxa.length).fill(NaN); // a taxon that no method could test has no place in the ranking
    da.forEach((r) => { if (Object.values(r.methods).some((t) => Number.isFinite(t.p))) e[r.index] = rankBy === 'consensus' ? r.consensusEffect : r.methods[rankBy].effect; });
    return e;
  }, [da, rankBy, proc]);
  const calls = useMemo(() => { if (!da) return null; const c: ('up' | 'down' | 'ns')[] = new Array(proc.taxa.length).fill('ns'); da.forEach((r) => (c[r.index] = hitDirection(r, ctx.methods, st.alpha))); return c; }, [da, proc, ctx.methods, st.alpha]);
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

  if (!da) return <RunTests ctx={ctx} title="Test the taxa first" why="Enrichment ranks taxa by how much they differ between the groups, so it needs the differential tests first." />;

  const pickedRes = results.find((r) => r.set.id === picked) ?? results[0];

  const across = ctx.contrast.numeric ? `with ${sideOf(ctx)}` : `between ${ctx.contrast.b} and ${ctx.contrast.a}`;
  const known = !coverage || coverage.hit > 0; // without a known name the literature sections would be empty
  const nSig = results.filter((r) => r.q < st.alpha).length, nOra = results.filter((r) => r.ora && Math.min(r.ora.up.q, r.ora.down.q) < st.alpha).length;
  const wanted: LibraryId[] = rankOk ? [...(useBsdb ? ['bugsigdb' as const] : []), ...(useTraits && proc.rank === 'Genus' ? ['traits' as const] : [])] : [];
  const changed = wanted.filter((id) => LIBRARIES[id].get().record?.changed);
  const ranker = ctx.methods.find((m) => m.id === rankBy); // undefined for the consensus
  const ranking = ranker?.name ?? 'consensus', unit = ranker ? effectUnit(ranker) : 'log2FC';
  // which signatures count, for the sets and for the comparison with published studies
  const origin = <>
    <Field label="BugSigDB host">
      <select value={host} onChange={(e) => setHost(e.target.value)}>
        <option value="any">any</option>{lib?.hosts.filter((h) => h !== 'NA').slice(0, 30).map((h) => <option key={h} value={h}>{h}</option>)}
      </select>
    </Field>
    <Field label="Body site">
      <select value={site} onChange={(e) => setSite(e.target.value)}>
        <option value="any">any</option>{lib?.sites.filter((h) => h !== 'NA').sort().map((h) => <option key={h} value={h}>{h}</option>)}
      </select>
    </Field>
  </>;
  return (
    <SubTabs name="enrichment" label="Questions" tabs={[{ id: 'sets', label: 'Taxon sets', content: <>
      <div className="card">
        <h2>{!results.length ? 'Which known groups of microbes shift?' : nSig ? `${nSig} of ${results.length} taxon sets ${nSig === 1 ? 'shifts' : 'shift'} ${across}` : `None of ${results.length} taxon sets shifts clearly ${across}`}</h2>
        <p className="lede">{results.length > 0 && !nSig ? `No set shifts as a whole (KS test, FDR ${st.alpha}); the plot shows those with the smallest p-values.${nOra ? ` But ${nOra} ${nOra === 1 ? 'set holds' : 'sets hold'} more of your hits than expected by chance (over-representation, ORA in the table).` : ''}` : 'A set shifts when most of its members rise, or most fall.'}</p>
        <div className="fields snug">
          <Field label="Rank taxa by">
            <select value={rankBy} onChange={(e) => setRankBy(e.target.value as RankBy)}>
              {!single && <option value="consensus">Consensus log2FC</option>}{ctx.methods.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
          {lib && origin}
          {lib && <Field label="Taxon reported by at least" hint="A condition set holds the taxa found in this many signatures of the condition"><select value={minSig} onChange={(e) => setMinSig(+e.target.value)}>{[1, 2, 3, 5].map((v) => <option key={v} value={v}>{v} {v === 1 ? 'signature' : 'signatures'}</option>)}</select></Field>}
          <Field label="Smallest set in your data"><select value={minSize} onChange={(e) => setMinSize(+e.target.value)}>{[3, 5, 10].map((v) => <option key={v} value={v}>{v} taxa</option>)}</select></Field>
        </div>
        <div className="row">
          <label className="field-check"><input type="checkbox" checked={useBsdb} onChange={(e) => setUseBsdb(e.target.checked)} /> BugSigDB condition signatures</label>
          <label className="field-check"><input type="checkbox" checked={useTraits} onChange={(e) => setUseTraits(e.target.checked)} disabled={proc.rank !== 'Genus'} /> Traits (genus level)</label>
        </div>
        {!rankOk && <Empty text="Enrichment works at phylum, family, genus or species level."><button className="btn" onClick={() => ctx.openSettings('features')}>Change the taxonomic level</button></Empty>}
        <ReadLibraries ids={wanted} />
        {changed.map((id) => <p key={id} className="note" role="status">The file of {LIBRARY_SOURCES[id].name} is not the one that MADAME was checked with, so the source may have changed it. The sets follow the file as it is now.</p>)}
        {lib && coverage && <p className="small muted" title="Your taxa whose names (after harmonisation) occur in BugSigDB">{coverage.hit} of your {coverage.total} taxa occur in BugSigDB, and {results.length} of {sets.length} sets can be tested.</p>}
        {coverage?.hit === 0 && <Empty text="None of your taxa has a name that BugSigDB knows. Enrichment needs taxon names, such as Faecalibacterium." />}
        {results.length > 0 && (
          <div className="beside sub">
            <DotPlot ctx={ctx} unit={unit} results={results} picked={pickedRes?.set.id} onPick={setPicked} />
            <div>{pickedRes && effects && <Barcode ctx={ctx} unit={unit} res={pickedRes} effects={effects} />}</div>
          </div>
        )}
        <About>
          <p>A taxon set is a known group of microbes: a published disease signature (BugSigDB) or a shared trait such as oxygen tolerance. This page asks whether whole sets shift {across}.</p>
          <p>Taxa are ranked by their {ranking} {unit === 'log2FC' ? 'log2 fold change' : unit}, and each set is tested with a two-sided Kolmogorov–Smirnov test against the whole ranking (as in TaxSEA, Pham et al. 2025) plus one-sided Fisher over-representation among the {hitWord(ctx.methods)} hits (up and down). FDR (Benjamini–Hochberg) within each library.</p>
          <p>Statistics follow TaxSEA (Pham et al., Brief Bioinform 2025, doi:10.1093/bib/bbaf173); validated against the TaxSEA R package (validation/enrichment). Name harmonisation maps SILVA/Greengenes names to current NCBI names (phylum renames, the 2020 <i>Lactobacillus</i> split, “[Genus] species group” labels); unmatched taxa are simply not in any set. Libraries are dominated by human gut studies.</p>
          {wanted.some((id) => !(id === 'traits' ? tlib : lib)) && <Versions ids={wanted.filter((id) => !(id === 'traits' ? tlib : lib))} />}
          {lib && <LibraryNote id="bugsigdb">BugSigDB, export of {day(lib.release.slice(0, 10))}, {lib.signatures.length.toLocaleString('en')} signatures. MADAME keeps those that are reviewed or complete and name a direction and taxa.</LibraryNote>}
          {tlib && <LibraryNote id="traits">Traits: a genus gets a trait when at least 70% of its species with data share it.</LibraryNote>}
        </About>
      </div>
      {results.length > 0 && <div className="card"><ResultsTable ctx={ctx} unit={unit} results={results} onPick={setPicked} picked={pickedRes?.set.id} /></div>}
    </> }, calls && rankOk && known && { id: 'studies', label: 'Published studies', content: !lib ? <div className="card"><h2>Do published studies agree?</h2><Lede title="The file that is read" more={<Versions ids={['bugsigdb']} />}>See how often each of your taxa is reported up or down in published studies of a condition.</Lede><ReadLibraries ids={['bugsigdb']} /></div> : <>
        <div className="card">
          <div className="fields snug">{origin}</div>
          <Replication ctx={ctx} lib={lib} filter={filter} userKeys={userKeys} calls={calls} conds={conds} setConds={(c) => setConds(c.map((i) => lib.conditions[i]))} />
        </div>
      <div className="card"><Signatures ctx={ctx} lib={lib} filter={filter} userKeys={userKeys} calls={calls} /></div>
    </> }, proc.rank === 'Genus' && { id: 'traits', label: 'Community traits', content: <div className="card">{tlib ? <TraitProfile ctx={ctx} tlib={tlib} userKeys={userKeys} /> : <><h2>Traits of the whole community</h2><Lede title="The file that is read" more={<Versions ids={['traits']} />}>See how much of each group lives with or without oxygen, forms spores or moves.</Lede><ReadLibraries ids={['traits']} /></>}</div> }]} />
  );
}

function DotPlot({ ctx, unit, results, picked, onPick }: { ctx: Ctx; unit: string; results: SetResult[]; picked?: string; onPick: (id: string) => void }) {
  const narrow = useNarrow();
  const top = results.slice(0, 25);
  const W = narrow ? PHONE_W : 640, rh = 21, m = narrow ? { l: 118, r: 50, t: 46, b: 42 } : { l: 240, r: 60, t: 28, b: 42 };
  const H = m.t + top.length * rh + m.b;
  const side = sideOf(ctx), ex = Math.max(0.5, ...top.map((r) => Math.abs(r.medianEffect))) * 1.1;
  const x = lin(-ex, ex, m.l, W - m.r);
  const maxSize = Math.max(...top.map((r) => r.size));
  const rad = (n: number) => 3 + 8 * Math.sqrt(n / maxSize);
  const lq = (q: number) => Math.min(1, -Math.log10(Math.max(q, 1e-10)) / 4);
  return (
    <Figure title="Taxon sets with the strongest evidence" name="enrichment_dotplot"
      subtitle={<>The {top.length} sets with the smallest p. A larger circle has more members in your data, a stronger colour a lower FDR. Click a set to see its members.</>}
      onCsv={() => download('enrichment.tsv', toTsv(['set', 'library', 'size', `median_${unit.replace(/ /g, '_')}`, 'KS_D', 'p', 'FDR', 'ORA_up_q', 'ORA_down_q', 'members'], results.map((r) => [r.set.name, r.set.group, r.size, r.medianEffect, r.D, r.p, r.q, r.ora?.up.q ?? '', r.ora?.down.q ?? '', r.members.map((i) => ctx.proc.taxa[i]).join(';')])))}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Enrichment dot plot" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
        {niceTicks(-ex, ex).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{t}</text></g>)}
        <line x1={x(0)} x2={x(0)} y1={m.t} y2={H - m.b} stroke="var(--ink)" />
        <text x={narrow ? 2 : x(-ex)} y={14} fontSize={12} style={{ fill: 'var(--teal)' }}>← {ctx.contrast.numeric ? 'decreases with' : 'lower in'} {trunc(side, 14)}</text>
        <text x={narrow ? W - 2 : x(ex)} y={14} fontSize={12} textAnchor="end" style={{ fill: 'var(--coral)' }}>{ctx.contrast.numeric ? 'increases with' : 'higher in'} {trunc(side, 14)} →</text>
        {top.map((r, i) => {
          const y = m.t + i * rh + rh / 2;
          const sel = r.set.id === picked;
          const col = diverging(r.medianEffect >= 0 ? 1 : -1); // faded by opacity, so that it also fades on a dark page
          return (
            <g key={r.set.id} style={{ cursor: 'pointer' }} onClick={() => onPick(r.set.id)}
              onMouseMove={(e) => showTip(e, `<b>${esc(r.set.name)}</b> (${esc(r.set.group)})<br>${r.size} members, median ${unit} ${fixed(r.medianEffect, 2)}<br>KS D ${r.D.toFixed(2)}, p ${fmtP(r.p)}, FDR ${fmtP(r.q)}${r.set.info ? `<br><i>${esc(r.set.info)}</i>` : ''}`)} onMouseLeave={hideTip}>
              {sel && <rect x={4} y={y - rh / 2} width={W - 8} height={rh} fill="var(--teal-soft)" rx={4} />}
              <text x={m.l - 8} y={y + 4} textAnchor="end" fontSize={11} fontWeight={r.q < ctx.st.alpha ? 700 : 400}>{trunc(r.set.name, narrow ? 18 : r.set.group.startsWith('Trait') ? 26 : 34)}{r.set.group.startsWith('Trait') && !narrow ? ' (trait)' : ''}</text>
              <circle cx={x(r.medianEffect)} cy={y} r={rad(r.size)} fill={col} fillOpacity={0.12 + 0.88 * lq(r.q)} stroke={r.q < ctx.st.alpha ? 'var(--ink)' : col} strokeWidth={r.q < ctx.st.alpha ? 1.4 : 0.8} />
              <text x={W - m.r + 8} y={y + 4} fontSize={11} style={{ fill: 'var(--muted)' }}>{fmtP(r.q)}</text>
            </g>
          );
        })}
        <text x={W - m.r + 8} y={m.t - 8} fontSize={11} style={{ fill: 'var(--muted)' }}>FDR</text>
        <text x={(m.l + W - m.r) / 2} y={H - 4} textAnchor="middle" fontSize={12}>median {unit === 'log2FC' ? 'log2 fold change' : unit} of the members</text>
      </svg>
    </Figure>
  );
}

function Barcode({ ctx, unit, res, effects }: { ctx: Ctx; unit: string; res: SetResult; effects: number[] }) {
  const narrow = useNarrow();
  const [open, setOpen] = useState(false);
  const rs = useMemo(() => runningScore(effects, res.members), [effects, res]);
  const n = rs.order.length;
  const W = narrow ? PHONE_W : 420, m = { l: 34, r: 8, t: 20 }, curveH = 150, barY = m.t + curveH + 10, barH = 26, effY = barY + barH + 8, effH = 50;
  const H = effY + effH + 30;
  const x = lin(0, n - 1, m.l, W - m.r);
  const lim = Math.max(0.05, ...rs.path.map(Math.abs));
  const y = lin(-lim, lim, m.t + curveH, m.t);
  const eMax = Math.max(...rs.order.map((i) => Math.abs(effects[i])), 1e-9);
  const ey = lin(-eMax, eMax, effY + effH, effY);
  return (
    <Figure title={res.set.name} name="enrichment_running_score"
      subtitle={<>{res.size} members, KS D = {res.D.toFixed(3)}, p = {fmtP(res.p)}, FDR = {fmtP(res.q)}. Each tick is a member, from most increased to most decreased {ctx.contrast.numeric ? `with ${sideOf(ctx)}` : `in ${ctx.contrast.b}`}.</>}
      tools={<button className="btn small" onClick={() => ctx.setSelected(new Set(res.members.map((i) => ctx.proc.taxa[i])))}>Select members</button>}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Running enrichment score" className="small-plot" style={{ maxWidth: W * 1.15 }}>
        <line x1={m.l} x2={W - m.r} y1={y(0)} y2={y(0)} stroke="var(--line-strong)" />
        {niceTicks(-lim, lim, 4).map((t) => <g key={t} className="axis"><text x={m.l - 4} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
        <path d={'M' + rs.path.map((v, k) => `${x(k).toFixed(1)},${y(v).toFixed(1)}`).join('L')} fill="none" stroke="var(--violet)" strokeWidth={2} />
        <line x1={x(rs.bestAt)} x2={x(rs.bestAt)} y1={y(0)} y2={y(rs.best)} stroke="var(--amber)" strokeDasharray="3 3" />
        <text x={m.l} y={m.t - 4} fontSize={11} style={{ fill: 'var(--muted)' }}>running score (KS walk)</text>
        {rs.hits.map((k) => {
          const i = rs.order[k];
          return <line key={k} x1={x(k)} x2={x(k)} y1={barY} y2={barY + barH} stroke={effects[i] >= 0 ? 'var(--coral)' : 'var(--teal)'} strokeWidth={2}
            onMouseMove={(e) => showTip(e, `<b>${esc(ctx.proc.taxa[i])}</b><br>rank ${k + 1} of ${n}, ${unit} ${fixed(effects[i], 2)}`)} onMouseLeave={hideTip} />;
        })}
        <rect x={m.l} y={barY} width={W - m.l - m.r} height={barH} fill="none" stroke="var(--line-strong)" />
        {rs.order.map((i, k) => <rect key={k} x={x(k) - 0.5} width={Math.max(1, (W - m.l - m.r) / n)} y={Math.min(ey(0), ey(effects[i]))} height={Math.abs(ey(effects[i]) - ey(0))} fill={effects[i] >= 0 ? 'var(--coral)' : 'var(--teal)'} opacity={0.45} />)}
        <text x={m.l} y={H - 8} fontSize={11} style={{ fill: 'var(--muted)' }}>all {n} taxa ranked by {unit}</text>
      </svg>
      <div className="taglist">{(open ? res.members : res.members.slice(0, 12)).map((i) => { const t = ctx.proc.taxa[i], on = ctx.selected.has(t); return <button key={i} type="button" className={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => ctx.toggle(t)}>{t}</button>; })}
        {res.members.length > 12 && <button type="button" className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show fewer' : `Show all ${res.members.length} members`}</button>}</div>
    </Figure>
  );
}

function ResultsTable({ ctx, unit, results, onPick, picked }: { ctx: Ctx; unit: string; results: SetResult[]; onPick: (id: string) => void; picked?: string }) {
  const [group, setGroup] = useKept<'all' | 'bsdb' | 'trait'>('view enrichment group', 'all', (v) => ['all', 'bsdb', 'trait'].includes(v));
  const rows = results.filter((r) => group === 'all' || (group === 'trait' ? r.set.group.startsWith('Trait') : !r.set.group.startsWith('Trait')));
  const cap = useRowCap(rows, { first: 10, keep: (r) => r.set.id === picked, rest: 'The TSV above has all of them.' });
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
        <div><h2>All tested sets</h2><p className="lede">Two tests per set, KS and ORA. <Hint>KS tests the shift of the whole set along the ranking. ORA tests over-representation among your {hitWord(ctx.methods)} hits, up or down (one-sided Fisher; hits in brackets).</Hint></p></div>
        <div className="figure-tools"><Seg value={group} options={[{ value: 'all', label: 'All' }, { value: 'bsdb', label: 'BugSigDB' }, { value: 'trait', label: 'Traits' }]} onChange={setGroup} /></div>
      </div>
      <div className="scroll">
        <table className="data" {...cap.nosort}>
          <thead><tr><th>Set</th><th>Library</th><th>Taxa</th><th>Median {unit}</th><th>KS p</th><th>FDR</th><th>ORA ↑ FDR</th><th>ORA ↓ FDR</th></tr></thead>
          <tbody>{cap.shown.map((r) => (
            <tr key={r.set.id} className={r.set.id === picked ? 'sel' : ''} onClick={() => onPick(r.set.id)} style={{ cursor: 'pointer' }}>
              <td title={r.set.info}><RowButton pressed={r.set.id === picked} onClick={() => onPick(r.set.id)}><b>{trunc(r.set.name, 40)}</b></RowButton></td><td className="muted">{r.set.group}</td><td>{r.size}</td>
              <td style={{ color: r.medianEffect >= 0 ? 'var(--coral-ink)' : 'var(--teal)' }}>{fixed(r.medianEffect, 2)}</td>
              <td>{fmtP(r.p)}</td><td style={{ fontWeight: r.q < ctx.st.alpha ? 700 : 400 }}>{fmtP(r.q)}</td>
              {[r.ora?.up, r.ora?.down].map((o, i) => <td key={i} style={{ fontWeight: o && o.q < ctx.st.alpha ? 700 : 400 }}>{o ? `${fmtP(o.q)} (${o.k})` : ''}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
      {cap.note}
      {labSets.n > 0 ? <>
        <h3>Send significant sets to a network viewer</h3>
        <LabExports name="madame_enrichment" edges={labSets.edges} layered groupings={{ sets: labSets.groups }}
          note={`${labSets.n} ${labSets.n === 1 ? 'set' : 'sets'} with FDR < ${ctx.st.alpha}. Arena3D: sets and member taxa in two layers. NORMA: one annotation group per set.`} />
      </> : <p className="small muted">When a set passes FDR {ctx.st.alpha}, you can send it and its taxa to the network viewers Arena3D and NORMA from here.</p>}
    </>
  );
}

function Replication({ ctx, lib, filter, userKeys, calls, conds, setConds }: {
  ctx: Ctx; lib: BugSigLib; filter: SigFilter; userKeys: string[][]; calls: ('up' | 'down' | 'ns')[]; conds: number[]; setConds: (c: number[]) => void;
}) {
  const narrow = useNarrow();
  const { proc, st } = ctx;
  const options = useMemo(() => {
    const n = new Map<number, number>();
    lib.signatures.forEach((s) => n.set(s[1], (n.get(s[1]) || 0) + 1));
    return lib.conditions.map((c, i) => ({ c, i, n: n.get(i) || 0 })).filter((o) => o.n >= 3).sort((a, b) => b.n - a.n);
  }, [lib]);
  const [query, setQuery] = useState('');
  const [missed, setMissed] = useState(''); // text that Enter could not turn into a condition
  const box = useRef<HTMLInputElement>(null);
  const open = options.filter((o) => !conds.includes(o.i));
  /** adds the condition of this name; with `near`, else the one with the most signatures that contains the text */
  const pick = (text: string, near: boolean) => {
    const t = text.trim().toLowerCase();
    const hit = t ? open.find((o) => o.c.toLowerCase() === t) ?? (near ? open.find((o) => o.c.toLowerCase().includes(t)) : undefined) : undefined;
    if (hit) setConds([...conds, hit.i]);
    setQuery(hit ? '' : text);
    setMissed(!hit && near && t ? text.trim() : '');
  };
  const rep = useMemo(() => replication(lib, proc.rank, { ...filter, minSignatures: 1 }, conds, proc.taxa, userKeys, calls), [lib, proc, filter.host, filter.site, conds, userKeys, calls]);
  // at most 40 are drawn: your hits, then the taxa that most signatures report, in either direction
  const known = rep.filter((r) => r.call !== 'ns' || r.up + r.down >= 3);
  const shown = [...known].sort((a, b) => Number(b.call !== 'ns') - Number(a.call !== 'ns') || (b.up + b.down) - (a.up + a.down)).slice(0, 40).sort((a, b) => (b.up - b.down) - (a.up - a.down));
  const judged = rep.filter((r) => r.agrees !== null);
  const agree = judged.filter((r) => r.agrees).length;
  // the studies say what is higher in the condition: with the condition as the reference, every hit of yours points the other way
  const other = guessConditions(lib, ctx.contrast.a), reversed = !ctx.contrast.numeric && conds.some((c) => other.includes(c)) && !conds.some((c) => guessConditions(lib, ctx.contrast.b).includes(c));
  const W = narrow ? PHONE_W : 760, rh = 20, m = narrow ? { l: 118, r: 72, t: 46, b: 42 } : { l: 230, r: 110, t: 28, b: 42 };
  const H = m.t + shown.length * rh + m.b;
  const maxC = Math.max(1, ...shown.map((r) => Math.max(r.up, r.down)));
  const x = lin(-maxC, maxC, m.l, W - m.r);
  return (
    <>
      <h2>{judged.length ? `${agree} of ${judged.length} hits agree with published studies` : 'Do published studies agree?'}</h2>
      <p className="lede">{judged.length ? <>That is {Math.round((agree / judged.length) * 100)}% of the taxa you call up or down that also have a majority in BugSigDB signatures of the conditions below</> : 'Choose one or more conditions to see how often each of your taxa is reported up or down in BugSigDB signatures'} ({filter.host === 'any' ? 'any host' : filter.host}{filter.site === 'any' ? '' : `, ${filter.site}`}).</p>
      <div className="fields">
        <Field label="Add a condition"><input type="text" list="bugsigdb-conditions" placeholder="Search conditions…" value={query} ref={box}
          onChange={(e) => { const by = (e.nativeEvent as InputEvent).inputType; if (!by || by === 'insertReplacementText') pick(e.target.value, false); else { setQuery(e.target.value); setMissed(''); } }} // a suggestion was picked, or a key was typed
          onKeyDown={(e) => { if (e.key === 'Enter') pick(query, true); }} /></Field>
        {conds.length > 0 && <div className="taglist" role="group" aria-label="Chosen conditions">{conds.map((i) => <button key={i} type="button" className="btn small" aria-label={`Remove ${lib.conditions[i]}`} title="Remove" onClick={() => { setConds(conds.filter((c) => c !== i)); box.current?.focus(); }}>{trunc(lib.conditions[i], 40)} <span aria-hidden>×</span></button>)}</div>}
      </div>
      {reversed && <p className="note" role="status">Your hits say what is higher in {ctx.contrast.b}, but the studies say what is higher in the condition, here your reference {ctx.contrast.a}. Compare {ctx.contrast.a} with {ctx.contrast.b} to read the agreement. <button type="button" className="link-btn" onClick={() => ctx.openSettings('compare')}>Change the comparison</button></p>}
      {missed && <p className="small muted" role="status">No other condition with three or more signatures contains “{missed}”.</p>}
      <datalist id="bugsigdb-conditions">{open.map((o) => <option key={o.i} value={o.c}>{o.n} signatures</option>)}</datalist>
      {conds.length > 0 && (shown.length === 0 ? <p className="muted">None of your taxa are reported for these conditions.</p> : <div className="sub">
        <Figure title="Replication in the literature" name="replication_view" subtitle={`Bars count the signatures that report a taxon as decreased or increased. The last column is your own result: ✓ agrees with the majority, ✗ does not.${known.length > shown.length ? ` ${shown.length} of ${known.length} taxa are drawn, your hits first; the table has all.` : ''}`}
          onCsv={() => download('replication.tsv', toTsv(['taxon', 'reported_up', 'reported_down', 'studies', 'your_call', 'agrees'], rep.map((r) => [r.taxon, r.up, r.down, r.studies, r.call, r.agrees === null ? '' : r.agrees ? 'yes' : 'no'])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Replication view" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
          {niceTicks(-maxC, maxC, 6).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{Math.abs(t)}</text></g>)}
          <line x1={x(0)} x2={x(0)} y1={m.t} y2={H - m.b} stroke="var(--ink)" />
          <text x={narrow ? 2 : x(-maxC)} y={16} fontSize={12} style={{ fill: 'var(--teal)' }}>← reported decreased</text>
          <text x={narrow ? W - 2 : x(maxC)} y={16} fontSize={12} textAnchor="end" style={{ fill: 'var(--coral)' }}>reported increased →</text>
          <text x={W - m.r + 10} y={m.t - 12} fontSize={12} style={{ fill: 'var(--muted)' }}>your result</text>
          {shown.map((r, i) => {
            const y = m.t + i * rh;
            return (
              <g key={r.taxon} style={{ cursor: 'pointer' }} onClick={() => ctx.toggle(r.taxon)} onMouseMove={(e) => showTip(e, `<b>${esc(r.taxon)}</b><br>${r.up} signatures increased, ${r.down} decreased, ${r.studies} studies<br>your result: ${r.call}`)} onMouseLeave={hideTip}>
                <text x={m.l - 6} y={y + rh * 0.7} textAnchor="end" fontSize={12} fontWeight={ctx.selected.has(r.taxon) ? 700 : 400}>{narrow ? phoneName(r.taxon) : trunc(r.taxon, 32)}</text>
                <rect x={x(-r.down)} y={y + 3} width={x(0) - x(-r.down)} height={rh - 6} rx={2} fill="var(--teal)" opacity={0.8} />
                <rect x={x(0)} y={y + 3} width={x(r.up) - x(0)} height={rh - 6} rx={2} fill="var(--coral)" opacity={0.8} />
                <text x={W - m.r + 10} y={y + rh * 0.7} fontSize={11} style={{ fill: r.call === 'up' ? 'var(--coral)' : r.call === 'down' ? 'var(--teal)' : 'var(--muted)' }}>
                  {r.call === 'up' ? '↑ up' : r.call === 'down' ? '↓ down' : '–'} {r.agrees === true ? '✓' : r.agrees === false ? '✗' : ''}
                </text>
              </g>
            );
          })}
          <text x={x(0)} y={H - 4} textAnchor="middle" fontSize={12}>number of signatures</text>
        </svg>
        </Figure>
      </div>)}
    </>
  );
}

function Signatures({ ctx, lib, filter, userKeys, calls }: { ctx: Ctx; lib: BugSigLib; filter: SigFilter; userKeys: string[][]; calls: ('up' | 'down' | 'ns')[] }) {
  const { proc } = ctx;
  const matches = useMemo(() => signatureMatches(lib, proc.rank, filter, proc.taxa, userKeys, calls), [lib, proc, filter.host, filter.site, userKeys, calls]);
  const top = matches.slice(0, 25), cap = useRowCap(top, { first: 10 });
  return (
    <>
      <div className="figure-head">
        <div><h2>Most similar published signatures</h2><p className="lede">BugSigDB signatures whose taxa move in the same direction as your {hitWord(ctx.methods)} hits.{top.length > 0 && !matches.some((m) => m.q < 0.05) && ' None passes FDR 0.05, so read them as hints.'} <Hint>Concordant: reported increased and {ctx.contrast.numeric ? `rising with ${sideOf(ctx)}` : `up in your ${ctx.contrast.b}`}, or decreased and {ctx.contrast.numeric ? 'falling' : 'down'}.</Hint></p></div>
        {top.length > 0 && <button className="btn small" onClick={() => download('signature_matches.tsv', toTsv(['bsdb_id', 'condition', 'body_site', 'host', 'direction', 'group1', 'group0', 'year', 'pmid', 'concordant', 'discordant', 'p', 'FDR'], matches.map((m) => [m.sig[0], lib.conditions[m.sig[1]], lib.sites[m.sig[2]], lib.hosts[m.sig[3]], m.sig[4] > 0 ? 'increased' : 'decreased', m.sig[7], m.sig[6], m.sig[8], m.sig[5], m.concordant.join(';'), m.discordant.join(';'), m.p, m.q])))}>Download TSV</button>}
      </div>
      {top.length === 0 ? <p className="muted">No signature shares a taxon with your hits.</p> : <div className="scroll">
        <table className="data" {...cap.nosort}>
          <thead><tr><th>Condition</th><th>Compared groups</th><th>Site</th><th>Reported</th><th>Concordant</th><th>Discordant</th><th>FDR</th><th>Source</th></tr></thead>
          <tbody>{cap.shown.map((m) => {
            const study = m.sig[0].split('/')[0];
            return (
              <tr key={m.sig[0]}>
                <td title={lib.conditions[m.sig[1]]}><b>{trunc(lib.conditions[m.sig[1]], 24)}</b></td>
                <td title={`${m.sig[7]} vs ${m.sig[6]}`}>{trunc(`${m.sig[7]} vs ${m.sig[6]}`, 30)}</td>
                <td className="muted">{trunc(lib.sites[m.sig[2]], 16)}</td>
                <td style={{ color: m.sig[4] > 0 ? 'var(--coral-ink)' : 'var(--teal)' }}>{m.sig[4] > 0 ? '↑ up' : '↓ down'}</td>
                <td title={m.concordant.join(', ')}>{m.concordant.length} <span className="muted">{trunc(m.concordant.join(', '), 16)}</span></td>
                <td title={m.discordant.join(', ')}>{m.discordant.length}</td>
                <td style={{ fontWeight: m.q < 0.05 ? 700 : 400 }}>{fmtP(m.q)}</td>
                <td><a href={`https://bugsigdb.org/Study_${study}`} target="_blank" rel="noreferrer" aria-label={`BugSigDB study ${study}`} title={`Study ${study}`}>BugSigDB</a>{m.sig[5] && <>, <a href={`https://pubmed.ncbi.nlm.nih.gov/${m.sig[5]}`} target="_blank" rel="noreferrer">PubMed</a></>}{m.sig[8] ? ` (${m.sig[8]})` : ''}</td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>}
      {cap.note}
      <About><p>One-sided Fisher on the concordant overlap, BH over {matches.length.toLocaleString('en')} signatures. The table lists the first {top.length}; the TSV has all.</p></About>
    </>
  );
}

function TraitProfile({ ctx, tlib, userKeys }: { ctx: Ctx; tlib: TraitLib; userKeys: string[][] }) {
  const narrow = useNarrow();
  const { proc, levels, groups } = ctx;
  const traitsList = [...new Set(tlib.sets.map((s) => s.trait))];
  const [trait, setTrait] = useKept('view enrichment trait', traitsList.includes('oxygen') ? 'oxygen' : traitsList[0], (v) => traitsList.includes(v));
  const values = tlib.sets.filter((s) => s.trait === trait);
  const memb = values.map((v) => matchSet({ id: v.value, name: v.value, group: trait, keys: new Set(v.genera.map(normName)) }, userKeys));
  const rows = levels.map((l) => {
    const idx = groups.get(l) ?? [];
    const per = memb.map((ms) => mean(idx.map((j) => ms.reduce((s, i) => s + proc.rel[i][j], 0))));
    return { l, per, unknown: Math.max(0, 1 - per.reduce((a, b) => a + b, 0)) };
  });
  const W = narrow ? PHONE_W : 760, bh_ = 30, m = { l: narrow ? 100 : 130, r: 20, t: 10 };
  const H = m.t + rows.length * (bh_ + 10) + 30;
  const x = lin(0, 1, m.l, W - m.r);
  return (
    <Figure title="Traits of the whole community" name={`traits_${trait}`}
      subtitle={<>Share of each group's mean abundance carried by genera with each trait value. <Hint>Traits from Madin et al. 2020. Grey: genera without a confident call (fewer than 70% of their species agree).</Hint></>}
      tools={<Seg value={trait} options={traitsList.map((t) => ({ value: t, label: t === 'gram' ? 'Gram stain' : t[0].toUpperCase() + t.slice(1) }))} onChange={setTrait} />}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Trait profile" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
        {rows.map((r, k) => {
          const y = m.t + k * (bh_ + 10);
          let acc = 0;
          return (
            <g key={r.l}>
              <text x={m.l - 8} y={y + bh_ * 0.65} textAnchor="end" fontSize={12} style={{ fill: groupText(ctx.groupColor(r.l)) }}>{trunc(levelName(r.l), narrow ? 14 : 18)}</text>
              {r.per.map((v, i) => { const x0 = acc; acc += v; return <rect key={i} x={x(x0)} y={y} width={Math.max(0, x(acc) - x(x0))} height={bh_} fill={shade(TAXON_COLORS, i)} onMouseMove={(e) => showTip(e, `<b>${esc(values[i].value)}</b><br>${esc(levelName(r.l))}: ${(v * 100).toFixed(1)}%`)} onMouseLeave={hideTip} />; })}
              <rect x={x(acc)} y={y} width={Math.max(0, x(1) - x(acc))} height={bh_} fill="var(--line-strong)" />
            </g>
          );
        })}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => <text key={t} x={x(t)} y={H - 8} textAnchor="middle" fontSize={11} style={{ fill: 'var(--muted)' }}>{t * 100}%</text>)}
      </svg>
      <div className="legend">{values.map((v, i) => <span key={v.value}><i style={{ background: shade(TAXON_COLORS, i) }} />{v.value}</span>)}<span><i style={{ background: 'var(--line-strong)' }} />no confident call</span></div>
    </Figure>
  );
}
