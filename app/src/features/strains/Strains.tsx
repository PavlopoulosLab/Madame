// Strains: same strain in two samples? Persistence within people, and sharing between related people
// (mother–infant, household, donor–recipient), from StrainPhlAn trees or inStrain comparisons.
import { openTutorial } from '../data/tutorials';
import { useMemo, useState, type ReactNode } from 'react';
import { offered } from '../../app/postponed';
import type { Ctx } from '../../app/context';
import { fieldOr, useKept } from '../../app/kept';
import { addStrainFile, relation, sharingNetwork, strainSharing, type Relation, type ThresholdBasis } from '../../lib/core/strains';
import { download, toTsv } from '../../lib/io/export';
import { mannWhitney, maxOf, minOf, quantile } from '../../lib/stats/stats';
import { fileMessage, readFile } from '../../lib/core/files';
import { Hint, About, Field, Figure, NumberField, TAXON_COLORS, esc, fmtP, fmtPct, hideTip, lin, niceTicks, showTip, trunc, PHONE_W, phoneName, useNarrow, shade } from '../../ui';
import NetworkView, { type VEdge, type VNode } from '../network/NetworkView';
import LabExports from '../network/LabExports';
import { AddFiles, FileReport, useFocusResults } from '../integrate/AddFiles';
import FigureFields from '../network/FigureFields';

const RELS: Relation[] = ['same person', 'related', 'unrelated'];
const REL_COLOR: Record<Relation, string> = { 'same person': 'var(--violet)', related: 'var(--coral)', unrelated: 'var(--line-strong)' };

export default function Strains({ ctx }: { ctx: Ctx }) {
  const { dsAll } = ctx;
  const [errs, setErrs] = useState<string[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const upload = async (files: File[]) => {
    const wrong: string[] = [];
    let d = dsAll.strains;
    const msgs: string[] = [];
    for (const f of files) {
      try { const x = addStrainFile(d, await readFile(f, 'strains'), f.name, dsAll.samples); d = x.data; msgs.push(`${f.name}: ${x.kind === 'tree' ? 'StrainPhlAn tree' : x.kind === 'instrain' ? `inStrain, ${x.n} comparisons` : `${x.n} sample pairs`}`); }
      catch (e) { wrong.push(fileMessage(f, e)); }
    }
    setErrs(wrong);
    if (d && msgs.length) ctx.patchDataset({ ...dsAll, strains: d });
    setLog((l) => [...msgs, ...l].slice(0, 8));
  };
  const ready = !!dsAll.strains && Object.keys(dsAll.strains.species).length > 0;
  useFocusResults(ready);
  return (
    <>
      <FileReport read={log} problems={errs} />
      {ready && <Analysis key={dsAll.name} ctx={ctx} />}
      <div className="card">
        <h2>{ready ? 'Add more strain files' : 'Add your strain files'}</h2>
        {!ready && <p className="lede">See which strains stay in a person over time, and which are shared by related people such as mother and infant. You need StrainPhlAn trees (one per species) or inStrain comparisons.</p>}
        <AddFiles place="strains" kind="strains" title="Choose or drop strain files" onFiles={upload}
          formats={<>StrainPhlAn <code>RAxML_bestTree.s__*.tre</code> (several at once), inStrain <code>genomeWide_compare.tsv</code>, or a table of sample pairs</>}>
          <button className="btn" onClick={() => void ctx.requestWorkspace(openTutorial('strains', 'strains'))}>Load the simulated mother–infant example</button>
        </AddFiles>
        <About title="Formats and methods">
          <p>Two samples share a strain of a species when their genomes are nearly identical. Within a person this shows persistence; between related people (mother and infant, household members, faecal-transplant donor and recipient) it fits transmission, but does not prove it or show its direction.</p>
          <p>Load StrainPhlAn trees (one per species), inStrain comparisons, or a table with species, sample1, sample2 and a distance or ANI; sample names are matched to the loaded table. A threshold set per species is the 3rd percentile of distances between unrelated people (Valles-Colomer et al. 2023); where fewer than 10 unrelated pairs exist, all pairs of different people are used, and the figure says which. <a href="#help/format-strains">See the formats with examples</a>.</p>
        </About>
      </div>
    </>
  );
}

const ANI_CUTS = [0.999, 0.9999, 0.99999, 0.999999];

function Analysis({ ctx }: { ctx: Ctx }) {
  const { dsAll, ds } = ctx;
  // pairs with a sample that is left out of the analysis do not count
  const data = useMemo(() => {
    const kept = new Set(ds.samples), out = new Set(dsAll.samples.filter((s) => !kept.has(s))), all = dsAll.strains!;
    return out.size ? { ...all, species: Object.fromEntries(Object.entries(all.species).map(([s, p]) => [s, p.filter((x) => !out.has(x.a) && !out.has(x.b))] as const).filter(([, p]) => p.length)) } : all;
  }, [dsAll, ds]);
  const fields = dsAll.metaFields;
  // null until the user chooses, as a guess of the page is no work of the user
  const [ownSubject, setSubject] = useKept<string | null>('strains subject', null), subject = fieldOr(ownSubject, fields, fields.find((f) => /^(subject|individual|participant|person|host_?id|patient)/i.test(f)) ?? '');
  const [ownFamily, setFamily] = useKept<string | null>('strains family', null), family = fieldOr(ownFamily, fields, fields.find((f) => /family|household|pair|donor|dyad|cage/i.test(f)) ?? '');
  const [mode, setMode] = useKept<'auto' | 'fixed'>('strains threshold', 'auto', (v) => v === 'auto' || v === 'fixed');
  const [fixed, setFixed] = useKept('strains distance', 0.01, (v) => v >= 0 && v < 1e3);
  const [aniCut, setAniCut] = useKept('strains ani', 0.99999, (v) => ANI_CUTS.includes(v));
  const res = useMemo(() => strainSharing(dsAll, data, { subjectField: subject || undefined, familyField: family || undefined, fixed: mode === 'fixed' ? fixed : undefined, aniCut }), [dsAll, data, subject, family, mode, fixed, aniCut]);
  const nSamples = new Set(Object.values(data.species).flatMap((p) => p.flatMap((x) => [x.a, x.b]))).size;
  const byRel = RELS.map((r) => res.pairRates.filter((p) => p.rel === r));
  const pRel = byRel[1].length > 1 && byRel[2].length > 1 ? mannWhitney(byRel[1].map((p) => p.rate), byRel[2].map((p) => p.rate)).p : NaN;
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

  return (
    <>
      <RateFigure res={res} pRel={pRel} family={family} controls={
        <FigureFields>
          <Field label="Same person (subject)" hint="Samples of one person: persistence"><select value={subject} onChange={(e) => setSubject(e.target.value)}><option value="">none</option>{fields.map((f) => <option key={f} value={f}>{f}</option>)}</select></Field>
          <Field label="Related people (family, pair)" hint="Family, household or donor pair: different people sharing this value are 'related'"><select value={family} onChange={(e) => setFamily(e.target.value)}><option value="">none</option>{fields.map((f) => <option key={f} value={f}>{f}</option>)}</select></Field>
          {data.measure === 'distance' ? <>
            <Field label="Same-strain threshold" hint={mode === 'auto' ? 'Per species: 3rd percentile of distances between unrelated people (Valles-Colomer et al. 2023), or between all pairs of different people where there are fewer than 10 unrelated pairs' : 'Normalised phylogenetic distance'}>
              <select value={mode} onChange={(e) => setMode(e.target.value as 'auto' | 'fixed')}><option value="auto">set per species</option><option value="fixed">fixed distance</option></select>
            </Field>
            {mode === 'fixed' && <Field label="Distance"><NumberField label="Same-strain distance" min={0} step={0.001} value={fixed} onCommit={setFixed} /></Field>}
          </> : (
            <Field label="Same strain at popANI ≥" hint="inStrain recommends 99.999%"><select value={aniCut} onChange={(e) => setAniCut(+e.target.value)}>{ANI_CUTS.map((v) => <option key={v} value={v}>{(v * 100).toFixed(4).replace(/0+$/, '')}%</option>)}</select></Field>
          )}
        </FigureFields>
      }>
        <div className="grid3">
          {RELS.map((r, k) => <div key={r} className="stat"><b>{byRel[k].length ? fmtPct(mean(byRel[k].map((p) => p.rate))) : '–'}</b><span>mean sharing rate, {r} ({byRel[k].length.toLocaleString('en')} pairs)</span></div>)}
          <div className="stat"><b>{Object.keys(data.species).length}</b><span>species with strain data</span></div>
          <div className="stat"><b>{nSamples}</b><span>samples</span></div>
        </div>
        <p className="small muted">A sample without a subject ID counts as a person of its own, and one without a family as unrelated to the others.</p>
      </RateFigure>
      <div className="grid2">
        <PerSpecies res={res} ani={data.measure === 'ani'} />
        <Distances data={data} res={res} subject={subject} family={family} ctx={ctx} />
      </div>
      {offered('transmission') && <TransmissionNetwork ctx={ctx} res={res} subject={subject} family={family} />}
    </>
  );
}

const pValue = (p: number) => { const t = fmtP(p); return /^[<>]/.test(t) ? t : `= ${t}`; };

/** `controls` above the chart, `children` beside it */
function RateFigure({ res, pRel, family, controls, children }: { res: ReturnType<typeof strainSharing>; pRel: number; family: string; controls: ReactNode; children: ReactNode }) {
  const narrow = useNarrow();
  const W = narrow ? PHONE_W : 520, H = 280, m = { l: 50, r: 10, t: 10, b: 36 };
  const y = lin(0, 1, H - m.b, m.t), bw = (W - m.l - m.r) / RELS.length, byRelated = res.pairRates.some((p) => p.rel === 'related');
  return (
    <div className="card split">
      <Figure title="Strain-sharing rate by relationship" name="strain_sharing_rate" subtitle={`For each pair of samples: shared strains ÷ species profiled in both. ${Number.isFinite(pRel) ? `Related vs unrelated: Wilcoxon p ${pValue(pRel)}.` : byRelated ? 'Too few pairs to compare related and unrelated people.' : family ? `No two people share a value of ${family}, so related and unrelated people cannot be compared.` : 'Set a family field to compare related and unrelated people.'}`}
        tools={controls}
        onCsv={() => download('strain_sharing_pairs.tsv', toTsv(['sample_a', 'sample_b', 'relationship', 'species_profiled_in_both', 'shared_strains', 'sharing_rate', 'shared_species'], res.pairRates.map((p) => [p.a, p.b, p.rel, p.profiled, p.shared, p.rate, p.species.join('; ')])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Strain-sharing rate by relationship" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.2 }}>
          {niceTicks(0, 1).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{Math.round(t * 100)}%</text></g>)}
          {RELS.map((r, k) => {
            const v = res.pairRates.filter((p) => p.rel === r).map((p) => p.rate);
            const cx = m.l + (k + 0.5) * bw;
            const q = (p: number) => quantile(v, p);
            const show = v.length > 400 ? v.filter((_, i) => i % Math.ceil(v.length / 400) === 0) : v;
            return <g key={r}>
              {v.length > 0 && <rect x={cx - bw * 0.2} width={bw * 0.4} y={y(q(0.75))} height={Math.max(1, y(q(0.25)) - y(q(0.75)))} fill={REL_COLOR[r]} fillOpacity={0.18} stroke={REL_COLOR[r]} rx={4} />}
              {v.length > 0 && <line x1={cx - bw * 0.2} x2={cx + bw * 0.2} y1={y(q(0.5))} y2={y(q(0.5))} stroke={REL_COLOR[r]} strokeWidth={3} />}
              {show.map((x, i) => <circle key={i} cx={cx + (((i * 37) % 100) / 100 - 0.5) * bw * 0.5} cy={y(x)} r={2.4} fill={REL_COLOR[r]} fillOpacity={0.55} />)}
              {narrow ? <text x={cx} y={H - 20} textAnchor="middle" fontSize={12}>{r}<tspan x={cx} dy={15}>n={v.length}</tspan></text>
                : <text x={cx} y={H - 12} textAnchor="middle" fontSize={12}>{r} (n={v.length})</text>}
            </g>;
          })}
        </svg>
      </Figure>
      <div>{children}</div>
    </div>
  );
}

/** a popANI needs more digits than a distance: 99.999% is not 1 */
const cutText = (v: number, ani: boolean) => (ani ? `${+(v * 100).toFixed(5)}%` : `${+v.toPrecision(3)}`);

/** Where this species' threshold comes from, so that a fallback is never read as the published rule. */
function basisText(basis: ThresholdBasis | undefined, thr: number, ani: boolean): string {
  const at = Number.isFinite(thr) ? cutText(thr, ani) : '';
  if (basis === 'unrelated') return `Threshold ${at}: 3rd percentile of the distances between unrelated people.`;
  if (basis === 'different people') return `Threshold ${at}: 3rd percentile of the distances between all pairs of different people, because this species has fewer than 10 unrelated pairs.`;
  if (basis === 'none') return 'No threshold: this species has no pair of different people to take one from. Set a fixed distance above, or add samples of other people.';
  if (basis === 'cut-off') return `Same strain at popANI ${at} or above, as chosen above.`;
  return `Fixed threshold ${at}, as chosen above.`;
}

function PerSpecies({ res, ani }: { res: ReturnType<typeof strainSharing>; ani: boolean }) {
  const narrow = useNarrow();
  const rows = res.perSpecies.map((s) => ({ ...s, rel: s.byRel.related.n ? s.byRel.related.shared / s.byRel.related.n : NaN, un: s.byRel.unrelated.n ? s.byRel.unrelated.shared / s.byRel.unrelated.n : NaN, same: s.byRel['same person'].n ? s.byRel['same person'].shared / s.byRel['same person'].n : NaN }))
    .sort((a, b) => (Number.isFinite(b.rel) ? b.rel : -1) - (Number.isFinite(a.rel) ? a.rel : -1));
  const W = narrow ? PHONE_W : 500, rowH = 22, m = { l: narrow ? 118 : 180, r: 16, t: 24, b: 24 }, H = m.t + m.b + rows.length * rowH;
  const x = lin(0, 1, m.l, W - m.r);
  return (
    <div className="card">
      <Figure title="Which species are shared" name="strain_sharing_species" subtitle="Share of sample pairs with the same strain, per species and relationship: persistence within a person (violet), sharing between related people (red), background between unrelated people (grey)."
        onCsv={() => download('strain_sharing_species.tsv', toTsv(['species', 'threshold', 'threshold_from', 'same_person_pairs', 'same_person_shared', 'related_pairs', 'related_shared', 'unrelated_pairs', 'unrelated_shared'], res.perSpecies.map((s) => [s.species, s.threshold, s.basis, s.byRel['same person'].n, s.byRel['same person'].shared, s.byRel.related.n, s.byRel.related.shared, s.byRel.unrelated.n, s.byRel.unrelated.shared])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Strain sharing per species" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.2 }}>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - 6} textAnchor="middle">{Math.round(t * 100)}%</text></g>)}
          {rows.map((r, i) => <g key={r.species} transform={`translate(0 ${m.t + i * rowH})`} onMouseMove={(e) => showTip(e, `<b>${esc(r.species)}</b><br>same person ${r.byRel['same person'].shared}/${r.byRel['same person'].n}, related ${r.byRel.related.shared}/${r.byRel.related.n}, unrelated ${r.byRel.unrelated.shared}/${r.byRel.unrelated.n}<br>threshold ${cutText(r.threshold, ani)}`)} onMouseLeave={hideTip}>
            <text x={m.l - 8} y={rowH * 0.65} textAnchor="end" fontSize={11.5} fontStyle="italic">{narrow ? phoneName(r.species) : trunc(r.species, 32)}</text>
            {([['same', REL_COLOR['same person'], -5], ['rel', REL_COLOR.related, 0], ['un', REL_COLOR.unrelated, 5]] as const).map(([k, c, dy]) => { const v = r[k]; return Number.isFinite(v) ? <circle key={k} cx={x(v)} cy={rowH / 2 + dy} r={4.5} fill={c} /> : null; })}
          </g>)}
          {RELS.map((r, k) => <text key={r} x={(narrow ? 4 : m.l) + k * 105} y={14} fontSize={11}><tspan style={{ fill: REL_COLOR[r] }}>●</tspan> {r}</text>)}
        </svg>
      </Figure>
    </div>
  );
}

function TransmissionNetwork({ ctx, res, subject, family }: { ctx: Ctx; res: ReturnType<typeof strainSharing>; subject: string; family: string }) {
  const [showUnrelated, setShowUnrelated] = useKept('view strains unrelated', false);
  const { people, edges } = sharingNetwork(ctx.dsAll, res.pairRates, { subjectField: subject || undefined, familyField: family || undefined, unrelated: showUnrelated });
  if (!edges.length) return null;
  const fams = [...new Set(people.map((p) => p.family))];
  const nodes: VNode[] = people.map((p) => ({ id: p.id, label: p.id, color: shade(TAXON_COLORS, fams.indexOf(p.family)), size: 6 + Math.min(8, edges.filter((e) => e.a === p.id || e.b === p.id).length), group: p.family, tip: `<b>${esc(p.id)}</b>${p.family ? `<br>${esc(family)}: ${esc(p.family)}` : ''}` }));
  const vedges: VEdge[] = edges.map((e) => ({ source: e.a, target: e.b, color: e.rel === 'related' ? 'var(--coral)' : 'var(--line-strong)', width: 0.8 + Math.min(4, e.species.size), dash: e.rel === 'unrelated', tip: `${esc(e.a)} – ${esc(e.b)}: ${e.species.size} shared strain(s)<br>${[...e.species].map(esc).join(', ')}` }));
  return (
    <div className="card">
      <Figure title="Who shares strains with whom" name="strain_transmission_network"
        tools={family ? <label className="small"><input type="checkbox" checked={showUnrelated} onChange={(e) => setShowUnrelated(e.target.checked)} /> Show unrelated pairs too</label> : undefined}
        subtitle={<>People (by {subject || 'sample'}) linked by shared strains; node colour = {family || 'none'}. <Hint label="Colours and lines">Red solid edges: related people (likely transmission); grey dashed: unrelated (shared environment, or very common strains). Edge width = number of shared species.</Hint></>}>
        <NetworkView nodes={nodes} edges={vedges} layout="fcose" labels={nodes.length <= 40 ? 'fit' : 'hubs'} title="Strain-sharing network" />
      </Figure>
      <LabExports name="madame_strain_sharing" edges={edges.map((e) => ({ source: e.a, target: e.b, weight: e.species.size }))} groupings={family ? { [family]: Object.fromEntries(fams.filter(Boolean).map((f) => [f, people.filter((p) => p.family === f).map((p) => p.id)])) } : undefined} note="NORMA: people grouped by family." />
    </div>
  );
}

function Distances({ ctx, data, res, subject, family }: { ctx: Ctx; data: NonNullable<Ctx['dsAll']['strains']>; res: ReturnType<typeof strainSharing>; subject: string; family: string }) {
  const narrow = useNarrow();
  const species = res.perSpecies.map((s) => s.species);
  const [guess] = useState(species[0]); // the order changes with the threshold, the species shown does not
  const [chosen, setSp] = useKept('view strains species', ''), sp = [chosen, guess].find((s) => species.includes(s)) ?? species[0];
  const pairs = data.species[sp] ?? [];
  const found = res.perSpecies.find((s) => s.species === sp);
  const thr = found?.threshold ?? NaN;
  const vals = pairs.map((p) => p.d);
  if (!vals.length) return null;
  // the threshold is drawn too, so the axis reaches it
  const all = Number.isFinite(thr) ? [...vals, thr] : vals, lo = minOf(all), hi = maxOf(all), ani = data.measure === 'ani';
  const bins = 40, bwid = (hi - lo) / bins || 1;
  const rels = pairs.map((p) => relation(ctx.dsAll, p.a, p.b, subject || undefined, family || undefined));
  const hist = RELS.map((r) => { const h = new Array(bins).fill(0); pairs.forEach((p, i) => { if (rels[i] === r) h[Math.min(bins - 1, Math.floor((p.d - lo) / bwid))]++; }); return h; });
  const ymax = Math.max(1, ...hist.flat());
  const W = narrow ? PHONE_W : 500, H = narrow ? 260 : 300, m = { l: 40, r: 10, t: 10, b: 28 };
  const x = lin(lo, hi, m.l, W - m.r), y = lin(0, ymax, H - m.b, m.t), cw = (W - m.l - m.r) / bins;
  return (
    <div className="card">
      <Figure title="Distance distribution and threshold" name="strain_distances" subtitle={<>{data.measure === 'ani' ? 'popANI' : 'Normalised phylogenetic distance'} between sample pairs for one species; the dashed line is the same-strain threshold. <Hint>A clear gap between close (shared) and distant pairs makes the calls reliable.</Hint></>}
        tools={<select className="input" aria-label="Species" value={sp} onChange={(e) => setSp(e.target.value)}>{species.map((s) => <option key={s} value={s}>{s}</option>)}</select>}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Strain distance histogram" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.2 }}>
          {niceTicks(0, ymax).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
          {hist.map((h, k) => h.map((c, i) => { const below = hist.slice(0, k).reduce((s, hh) => s + hh[i], 0); return c ? <rect key={k + '-' + i} x={m.l + i * cw + 0.5} width={cw - 1} y={y(below + c)} height={y(below) - y(below + c)} fill={REL_COLOR[RELS[k]]} /> : null; }))}
          {Number.isFinite(thr) && <line x1={x(thr)} x2={x(thr)} y1={m.t} y2={H - m.b} stroke="var(--amber)" strokeWidth={2} strokeDasharray="5 4" />}
          {niceTicks(lo, hi, narrow ? 4 : 6).map((t) => <text key={t} x={x(t)} y={H - m.b + 16} textAnchor="middle" fontSize={narrow ? 11 : 10.5}>{cutText(t, ani)}</text>)}
        </svg>
        <div className="legend">{RELS.map((r) => <span key={r}><i style={{ background: REL_COLOR[r] }} />{r}</span>)}<span><i style={{ background: 'var(--amber)' }} />threshold {Number.isFinite(thr) ? cutText(thr, ani) : ''}</span></div>
        <p className="small muted">{basisText(found?.basis, thr, ani)}</p>
      </Figure>
    </div>
  );
}
