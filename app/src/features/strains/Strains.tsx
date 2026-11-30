// Strains: same strain in two samples? Persistence within people, and transmission between related people
// (mother–infant, household, donor–recipient), from StrainPhlAn trees or inStrain comparisons.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { addStrainFile, strainExample, strainSharing, type Relation } from '../../lib/core/strains';
import { download, toTsv } from '../../lib/io/export';
import { mannWhitney } from '../../lib/stats/stats';
import { Field, Figure, TAXON_COLORS, esc, fmtP, fmtPct, hideTip, lin, niceTicks, showTip, trunc } from '../../ui';
import NetworkView, { type VEdge, type VNode } from '../network/NetworkView';
import LabExports from '../network/LabExports';

const RELS: Relation[] = ['same person', 'related', 'unrelated'];
const REL_COLOR: Record<Relation, string> = { 'same person': 'var(--violet)', related: 'var(--coral)', unrelated: 'var(--line-strong)' };

export default function Strains({ ctx }: { ctx: Ctx }) {
  const { dsAll } = ctx;
  const [err, setErr] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const upload = async (files: FileList) => {
    setErr('');
    let d = dsAll.strains;
    const msgs: string[] = [];
    for (const f of Array.from(files)) {
      try { const x = addStrainFile(d, await f.text(), f.name, dsAll.samples); d = x.data; msgs.push(`${f.name}: ${x.kind === 'tree' ? 'StrainPhlAn tree' : x.kind === 'instrain' ? `inStrain, ${x.n} comparisons` : `${x.n} sample pairs`}`); }
      catch (e) { setErr((e as Error).message); }
    }
    if (d) ctx.patchDataset({ ...dsAll, strains: d });
    setLog((l) => [...msgs, ...l].slice(0, 8));
  };
  return (
    <>
      <div className="card">
        <h2>Strain sharing and transmission</h2>
        <p className="lede">Two samples share a strain of a species when their genomes are nearly identical. Within a person this shows persistence; between related people (mother and infant, household members, faecal-transplant donor and recipient) it is evidence of transmission. Load StrainPhlAn trees (one per species) or inStrain comparisons; sample names are matched to the loaded table.</p>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          <label className="drop">
            <input type="file" multiple onChange={(e) => { if (e.target.files?.length) upload(e.target.files); e.target.value = ''; }} />
            <b>Add strain files</b>
            <span className="small muted">StrainPhlAn <code>RAxML_bestTree.s__*.tre</code> (several at once), inStrain <code>genomeWide_compare.tsv</code>, or a table with species, sample1, sample2 and a distance or ANI</span>
          </label>
          <div className="small muted" style={{ alignSelf: 'center' }}>
            <button className="btn small" onClick={() => { ctx.loadDataset(strainExample()); ctx.goto('strains'); }}>Load the simulated mother–infant example</button>
            <div style={{ marginTop: 6 }}><a href="#help/format-strains">Formats</a></div>
          </div>
        </div>
        {log.length > 0 && <ul className="issues">{log.map((m, i) => <li key={i} className="issue info"><span className="issue-tag">OK</span><span>{m}</span></li>)}</ul>}
        {err && <div className="note">{err}</div>}
      </div>
      {dsAll.strains && Object.keys(dsAll.strains.species).length > 0 && <Analysis key={dsAll.name} ctx={ctx} />}
    </>
  );
}

function Analysis({ ctx }: { ctx: Ctx }) {
  const { dsAll } = ctx;
  const data = dsAll.strains!;
  const fields = dsAll.metaFields;
  const [subject, setSubject] = useState(fields.find((f) => /^(subject|individual|participant|person|host_?id|patient)/i.test(f)) ?? '');
  const [family, setFamily] = useState(fields.find((f) => /family|household|pair|donor|dyad|cage/i.test(f)) ?? '');
  const [mode, setMode] = useState<'auto' | 'fixed'>('auto');
  const [fixed, setFixed] = useState(0.01);
  const [aniCut, setAniCut] = useState(0.99999);
  const res = useMemo(() => strainSharing(dsAll, data, { subjectField: subject || undefined, familyField: family || undefined, fixed: mode === 'fixed' ? fixed : undefined, aniCut }), [dsAll, data, subject, family, mode, fixed, aniCut]);
  const nSamples = new Set(Object.values(data.species).flatMap((p) => p.flatMap((x) => [x.a, x.b]))).size;
  const byRel = RELS.map((r) => res.pairRates.filter((p) => p.rel === r));
  const pRel = byRel[1].length > 1 && byRel[2].length > 1 ? mannWhitney(byRel[1].map((p) => p.rate), byRel[2].map((p) => p.rate)).p : NaN;
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

  return (
    <>
      <div className="card">
        <h2>Settings</h2>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
          <Field label="Same person (subject) field" hint="Samples of one person: persistence"><select value={subject} onChange={(e) => setSubject(e.target.value)}><option value="">none</option>{fields.map((f) => <option key={f}>{f}</option>)}</select></Field>
          <Field label="Related people (family, household, donor pair)" hint="Different people sharing this value are 'related'"><select value={family} onChange={(e) => setFamily(e.target.value)}><option value="">none</option>{fields.map((f) => <option key={f}>{f}</option>)}</select></Field>
          {data.measure === 'distance' ? (
            <Field label="Same-strain threshold" hint={mode === 'auto' ? 'Per species: 3rd percentile of distances between unrelated people (Valles-Colomer et al. 2023)' : 'Normalised phylogenetic distance'}>
              <div className="row"><select value={mode} onChange={(e) => setMode(e.target.value as 'auto' | 'fixed')}><option value="auto">per species (unrelated 3%)</option><option value="fixed">fixed</option></select>{mode === 'fixed' && <input type="number" step={0.001} value={fixed} onChange={(e) => setFixed(+e.target.value)} style={{ width: 90 }} />}</div>
            </Field>
          ) : (
            <Field label="Same strain at popANI ≥" hint="inStrain recommends 99.999%"><select value={aniCut} onChange={(e) => setAniCut(+e.target.value)}>{[0.999, 0.9999, 0.99999, 0.999999].map((v) => <option key={v} value={v}>{(v * 100).toFixed(4).replace(/0+$/, '')}%</option>)}</select></Field>
          )}
        </div>
        <div className="grid3" style={{ marginTop: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
          <div className="stat"><b>{Object.keys(data.species).length}</b><span>species with strain data</span></div>
          <div className="stat"><b>{nSamples}</b><span>samples</span></div>
          {RELS.map((r, k) => <div key={r} className="stat"><b>{byRel[k].length ? fmtPct(mean(byRel[k].map((p) => p.rate))) : '—'}</b><span>mean sharing rate, {r} ({byRel[k].length} pairs)</span></div>)}
        </div>
      </div>
      <RateFigure ctx={ctx} res={res} pRel={pRel} />
      <PerSpecies res={res} />
      <TransmissionNetwork ctx={ctx} res={res} subject={subject} family={family} />
      <Distances data={data} res={res} subject={subject} family={family} ctx={ctx} />
    </>
  );
}

function RateFigure({ ctx, res, pRel }: { ctx: Ctx; res: ReturnType<typeof strainSharing>; pRel: number }) {
  const W = 520, H = 280, m = { l: 50, r: 10, t: 10, b: 36 };
  const y = lin(0, 1, H - m.b, m.t), bw = (W - m.l - m.r) / RELS.length;
  return (
    <div className="card">
      <Figure title="Strain-sharing rate by relationship" name="strain_sharing_rate" subtitle={`For each pair of samples: shared strains ÷ species profiled in both. ${Number.isFinite(pRel) ? `Related vs unrelated: Wilcoxon p = ${fmtP(pRel)}.` : 'Set a family field to compare related and unrelated people.'}`}
        onCsv={() => download('strain_sharing_pairs.tsv', toTsv(['sample_a', 'sample_b', 'relationship', 'species_profiled_in_both', 'shared_strains', 'sharing_rate', 'shared_species'], res.pairRates.map((p) => [p.a, p.b, p.rel, p.profiled, p.shared, p.rate, p.species.join('; ')])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Strain-sharing rate by relationship" style={{ maxWidth: W }}>
          {niceTicks(0, 1).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{Math.round(t * 100)}%</text></g>)}
          {RELS.map((r, k) => {
            const v = res.pairRates.filter((p) => p.rel === r).map((p) => p.rate);
            const cx = m.l + (k + 0.5) * bw, sorted = [...v].sort((a, b) => a - b);
            const q = (p: number) => sorted[Math.floor(p * (sorted.length - 1))] ?? 0;
            const show = v.length > 400 ? v.filter((_, i) => i % Math.ceil(v.length / 400) === 0) : v;
            return <g key={r}>
              {v.length > 0 && <rect x={cx - bw * 0.2} width={bw * 0.4} y={y(q(0.75))} height={Math.max(1, y(q(0.25)) - y(q(0.75)))} fill={REL_COLOR[r]} fillOpacity={0.18} stroke={REL_COLOR[r]} rx={4} />}
              {v.length > 0 && <line x1={cx - bw * 0.2} x2={cx + bw * 0.2} y1={y(q(0.5))} y2={y(q(0.5))} stroke={REL_COLOR[r]} strokeWidth={3} />}
              {show.map((x, i) => <circle key={i} cx={cx + (((i * 37) % 100) / 100 - 0.5) * bw * 0.5} cy={y(x)} r={2.4} fill={REL_COLOR[r]} fillOpacity={0.55} />)}
              <text x={cx} y={H - 12} textAnchor="middle" fontSize={12}>{r} (n={v.length})</text>
            </g>;
          })}
        </svg>
      </Figure>
    </div>
  );
}

function PerSpecies({ res }: { res: ReturnType<typeof strainSharing> }) {
  const rows = res.perSpecies.map((s) => ({ ...s, rel: s.byRel.related.n ? s.byRel.related.shared / s.byRel.related.n : NaN, un: s.byRel.unrelated.n ? s.byRel.unrelated.shared / s.byRel.unrelated.n : NaN, same: s.byRel['same person'].n ? s.byRel['same person'].shared / s.byRel['same person'].n : NaN }))
    .sort((a, b) => (Number.isFinite(b.rel) ? b.rel : -1) - (Number.isFinite(a.rel) ? a.rel : -1));
  const W = 700, rowH = 22, m = { l: 210, r: 70, t: 24, b: 24 }, H = m.t + m.b + rows.length * rowH;
  const x = lin(0, 1, m.l, W - m.r);
  return (
    <div className="card">
      <Figure title="Which species are shared" name="strain_sharing_species" subtitle="Share of sample pairs with the same strain, per species and relationship: persistence within a person (violet), transmission between related people (coral), background between unrelated people (grey)."
        onCsv={() => download('strain_sharing_species.tsv', toTsv(['species', 'threshold', 'same_person_pairs', 'same_person_shared', 'related_pairs', 'related_shared', 'unrelated_pairs', 'unrelated_shared'], res.perSpecies.map((s) => [s.species, s.threshold, s.byRel['same person'].n, s.byRel['same person'].shared, s.byRel.related.n, s.byRel.related.shared, s.byRel.unrelated.n, s.byRel.unrelated.shared])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Strain sharing per species">
          {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - 6} textAnchor="middle">{Math.round(t * 100)}%</text></g>)}
          {rows.map((r, i) => <g key={r.species} transform={`translate(0 ${m.t + i * rowH})`} onMouseMove={(e) => showTip(e, `<b>${esc(r.species)}</b><br>same person ${r.byRel['same person'].shared}/${r.byRel['same person'].n} · related ${r.byRel.related.shared}/${r.byRel.related.n} · unrelated ${r.byRel.unrelated.shared}/${r.byRel.unrelated.n}<br>threshold ${r.threshold.toPrecision(3)}`)} onMouseLeave={hideTip}>
            <text x={m.l - 8} y={rowH * 0.65} textAnchor="end" fontSize={11.5} fontStyle="italic">{trunc(r.species, 32)}</text>
            {([['same', REL_COLOR['same person'], -5], ['rel', REL_COLOR.related, 0], ['un', REL_COLOR.unrelated, 5]] as const).map(([k, c, dy]) => { const v = r[k]; return Number.isFinite(v) ? <circle key={k} cx={x(v)} cy={rowH / 2 + dy} r={4.5} fill={c} /> : null; })}
          </g>)}
          {RELS.map((r, k) => <text key={r} x={m.l + k * 140} y={14} fontSize={11}><tspan style={{ fill: REL_COLOR[r] }}>●</tspan> {r}</text>)}
        </svg>
      </Figure>
    </div>
  );
}

function TransmissionNetwork({ ctx, res, subject, family }: { ctx: Ctx; res: ReturnType<typeof strainSharing>; subject: string; family: string }) {
  const { dsAll } = ctx;
  const [showUnrelated, setShowUnrelated] = useState(false);
  const who = (s: string) => (subject && dsAll.metadata[s]?.[subject]) || s;
  const edges = new Map<string, { a: string; b: string; n: number; species: Set<string>; rel: Relation }>();
  for (const p of res.pairRates) {
    if (!p.shared || p.rel === 'same person' || (p.rel === 'unrelated' && !showUnrelated && family)) continue;
    const a = who(p.a), b = who(p.b); if (a === b) continue;
    const k = a < b ? `${a}\t${b}` : `${b}\t${a}`;
    const e = edges.get(k) ?? { a, b, n: 0, species: new Set<string>(), rel: p.rel };
    p.species.forEach((s) => e.species.add(s)); e.n = e.species.size; edges.set(k, e);
  }
  const list = [...edges.values()].sort((x, y) => y.n - x.n).slice(0, 500);
  if (!list.length) return null;
  const people = [...new Set(list.flatMap((e) => [e.a, e.b]))];
  const sampleOf = (person: string) => dsAll.samples.find((s) => who(s) === person) ?? person;
  const fams = [...new Set(people.map((p) => (family && dsAll.metadata[sampleOf(p)]?.[family]) || ''))];
  const nodes: VNode[] = people.map((p) => { const f = (family && dsAll.metadata[sampleOf(p)]?.[family]) || ''; return { id: p, label: p, color: TAXON_COLORS[fams.indexOf(f) % TAXON_COLORS.length], size: 6 + Math.min(8, list.filter((e) => e.a === p || e.b === p).length), group: f, tip: `<b>${esc(p)}</b>${f ? `<br>${esc(family)}: ${esc(f)}` : ''}` }; });
  const vedges: VEdge[] = list.map((e) => ({ source: e.a, target: e.b, color: e.rel === 'related' ? 'var(--coral)' : 'var(--line-strong)', width: 0.8 + Math.min(4, e.n), dash: e.rel === 'unrelated', tip: `${esc(e.a)} – ${esc(e.b)}: ${e.n} shared strain(s)<br>${[...e.species].map(esc).join(', ')}` }));
  return (
    <div className="card">
      <Figure title="Who shares strains with whom" name="strain_transmission_network"
        tools={family ? <label className="small"><input type="checkbox" checked={showUnrelated} onChange={(e) => setShowUnrelated(e.target.checked)} /> unrelated pairs too</label> : undefined}
        subtitle={`People (by ${subject || 'sample'}) linked by shared strains; node colour = ${family || 'none'}. Red solid edges: related people (likely transmission); grey dashed: unrelated (shared environment, or very common strains). Edge width = number of shared species.`}>
        <NetworkView nodes={nodes} edges={vedges} layout="fcose" labels="hubs" title="Strain-sharing network" />
      </Figure>
      <LabExports name="madame_strain_sharing" edges={list.map((e) => ({ source: e.a, target: e.b, weight: e.n }))} groupings={family ? { [family]: Object.fromEntries(fams.filter(Boolean).map((f) => [f, people.filter((p) => dsAll.metadata[sampleOf(p)]?.[family] === f)])) } : undefined} note="NORMA: people grouped by family." />
    </div>
  );
}

function Distances({ ctx, data, res, subject, family }: { ctx: Ctx; data: NonNullable<Ctx['dsAll']['strains']>; res: ReturnType<typeof strainSharing>; subject: string; family: string }) {
  const species = res.perSpecies.map((s) => s.species);
  const [sp, setSp] = useState(species[0]);
  const pairs = data.species[sp] ?? [];
  const thr = res.perSpecies.find((s) => s.species === sp)?.threshold ?? NaN;
  const { dsAll } = ctx;
  const rel = (a: string, b: string): Relation => { const sa = subject && dsAll.metadata[a]?.[subject], sb = subject && dsAll.metadata[b]?.[subject]; if (sa && sa === sb) return 'same person'; const fa = family && dsAll.metadata[a]?.[family], fb = family && dsAll.metadata[b]?.[family]; return fa && fa === fb ? 'related' : 'unrelated'; };
  const vals = pairs.map((p) => p.d);
  if (!vals.length) return null;
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const bins = 40, bwid = (hi - lo) / bins || 1;
  const hist = RELS.map((r) => { const h = new Array(bins).fill(0); pairs.forEach((p) => { if (rel(p.a, p.b) === r) h[Math.min(bins - 1, Math.floor((p.d - lo) / bwid))]++; }); return h; });
  const ymax = Math.max(1, ...hist.flat());
  const W = 640, H = 240, m = { l: 44, r: 10, t: 10, b: 36 };
  const x = lin(lo, hi, m.l, W - m.r), y = lin(0, ymax, H - m.b, m.t), cw = (W - m.l - m.r) / bins;
  return (
    <div className="card">
      <Figure title="Distance distribution and threshold" name="strain_distances" subtitle={`${data.measure === 'ani' ? 'popANI' : 'Normalised phylogenetic distance'} between sample pairs for one species, by relationship; the dashed line is the same-strain threshold. A clear gap between close (shared) and distant pairs makes the calls reliable.`}
        tools={<select className="input" style={{ width: 'auto' }} value={sp} onChange={(e) => setSp(e.target.value)}>{species.map((s) => <option key={s}>{s}</option>)}</select>}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Strain distance histogram">
          {niceTicks(0, ymax).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
          {hist.map((h, k) => h.map((c, i) => { const below = hist.slice(0, k).reduce((s, hh) => s + hh[i], 0); return c ? <rect key={k + '-' + i} x={m.l + i * cw + 0.5} width={cw - 1} y={y(below + c)} height={y(below) - y(below + c)} fill={REL_COLOR[RELS[k]]} /> : null; }))}
          {Number.isFinite(thr) && <line x1={x(thr)} x2={x(thr)} y1={m.t} y2={H - m.b} stroke="var(--amber)" strokeWidth={2} strokeDasharray="5 4" />}
          {niceTicks(lo, hi, 6).map((t) => <text key={t} x={x(t)} y={H - m.b + 16} textAnchor="middle" fontSize={10.5}>{+t.toPrecision(3)}</text>)}
        </svg>
        <div className="legend">{RELS.map((r) => <span key={r}><i style={{ background: REL_COLOR[r] }} />{r}</span>)}<span><i style={{ background: 'var(--amber)' }} />threshold {Number.isFinite(thr) ? thr.toPrecision(3) : ''}</span></div>
      </Figure>
    </div>
  );
}
