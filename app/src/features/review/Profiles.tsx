import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { About, Empty, Field, Figure, RowButton, fmtP, fmtPct, trunc, useNarrow } from '../../ui';
import { download, toTsv } from '../../lib/io/export';
import { clrEvidence, diagnostics } from '../../lib/core/diagnostics';
import { hitDirection } from '../../lib/methods/da';
import { mean, variance, tTwoSided, bh } from '../../lib/stats/stats';
import { calibration, predictionInterval } from '../../lib/methods/explorers';
import type { MetaRow } from '../../lib/methods/meta';
import { levelsOf } from '../../lib/core/defaults';
import { isMissing } from '../../lib/core/missing';
import { saidAbove } from '../compare/Cautions';
import { checkTaxon } from '../compare/Evidence';
import { useWords } from '../studies/words';
import { Blocked, canTest } from '../compare/RunTests';
import { sides } from '../compare/wording';
import { levelName } from '../explore/names';

const LOOK_UP = { 'NCBI Taxonomy': 'https://www.ncbi.nlm.nih.gov/Taxonomy/Browser/wwwtax.cgi?name=', PubMed: 'https://pubmed.ncbi.nlm.nih.gov/?term=', BacDive: 'https://bacdive.dsmz.de/search?search=' };

export function Taxon({ ctx }: { ctx: Ctx }) {
  const { proc: p, ds, selected, st } = ctx;
  const [query, search] = useState('');
  const [choice, setChoice] = useState(ctx.focused.taxa);
  const choose = (t: string) => { setChoice(t); if (t) ctx.focus('taxa', t, true); };
  const [wanted, setTime] = useKept('taxon time', ''), time = ds.metaFields.includes(wanted) ? wanted : '';
  const hits = p.taxa.filter((t) => t.toLowerCase().includes(query.toLowerCase()));
  const name = hits.includes(choice) ? choice : hits.find((t) => selected.has(t)) ?? hits[0];
  const i = p.taxa.indexOf(name);
  const links = useMemo(() => {
    if (i < 0 || p.samples.length < 4) return [];
    const x = p.clr[i], mx = mean(x), sx = variance(x);
    if (!sx) return [];
    const all = p.clr.flatMap((y, k) => {
      if (k === i || !variance(y)) return [];
      const my = mean(y);
      const r = Math.max(-1, Math.min(1, x.reduce((s, v, j) => s + (v - mx) * (y[j] - my), 0) / ((x.length - 1) * Math.sqrt(sx * variance(y)))));
      return [{ name: p.taxa[k], r, p: tTwoSided(r * Math.sqrt((x.length - 2) / Math.max(1e-12, 1 - r * r)), x.length - 2) }];
    });
    const q = bh(all.map((t) => t.p));
    return all.map((t, k) => ({ ...t, q: q[k] })).sort((a, b) => Math.abs(b.r) - Math.abs(a.r)).slice(0, 8);
  }, [p, i]);
  const da = ctx.da?.find((r) => r.index === i);
  const review = useMemo(() => diagnostics(ctx), [p, ds, st, ctx.idxA, ctx.idxB, ctx.design]), said = saidAbove(ctx), warnings = review.warnings.filter((w) => !said.some((t) => w.startsWith(t)));
  const ci = da && !st.design?.enabled ? clrEvidence(ctx.idxA.map((j) => p.clr[i][j]), ctx.idxB.map((j) => p.clr[i][j])) : null;
  const place = useMemo(() => new Map(time ? levelsOf(ds, time, p.samples).map((v, k) => [v, k]) : []), [ds, p, time]), at = (v: string) => place.get(v) ?? place.size; // samples without a value come last
  const data = p.samples.map((s, j) => ({ s, j, v: p.rel[i]?.[j] ?? 0, group: ctx.sampleGroup(j), time: ds.metadata[s]?.[time] ?? '' }))
    .sort((a, b) => (time ? at(a.time) - at(b.time) : b.v - a.v));
  const own = [...selected].filter((t) => p.taxa.includes(t)).slice(0, 10);
  const open = (t: string) => { search(''); choose(t); };
  const call = da ? hitDirection(da, ctx.methods, st.alpha) : 'ns';
  const verdict = !da ? 'Does it differ between the groups?' : call === 'ns' ? `No clear difference, ${ctx.contrast.title}` : `${sides(ctx)[call]}, ${ctx.methods.length > 1 ? `say ${da.nSig} of ${ctx.methods.length} methods` : 'in one model'}`;
  return <>
    <section className="card">
      <h2>{name ?? 'No taxon matches'}</h2>
      {i >= 0 && <p className="lede">{p.lineage[i].join(' › ')}</p>}
      <div className="fields">
        <Field label="Search"><input className="input" type="search" value={query} onChange={(e) => { search(e.target.value); choose(''); }} /></Field>
        <Field label={query ? `Taxon (${hits.length} found)` : 'Taxon'}><select value={name ?? ''} disabled={!hits.length} onChange={(e) => choose(e.target.value)}>{hits.map((t, k) => <option key={k} value={t}>{t}</option>)}</select></Field>
        {name && <button className="btn" aria-pressed={selected.has(name)} onClick={() => ctx.toggle(name)}>{selected.has(name) ? 'Remove from selected taxa' : 'Add to selected taxa'}</button>}
      </div>
      {own.length > 0 && <div className="row"><span className="lbl">Your selected taxa</span><div className="taglist">{own.map((t) => <button key={t} className={'chip' + (t === name ? ' on' : '')} aria-pressed={t === name} onClick={() => open(t)}>{t}</button>)}</div></div>}
      {i < 0 ? <Empty text="No taxon left after the filters matches this search."><button className="btn" onClick={() => search('')}>Clear the search</button><button className="btn" onClick={() => ctx.openSettings('features')}>Change the filters</button></Empty> : <>
        <div className="grid3" style={{ marginTop: 18 }}>{[...ctx.groups].map(([g, idx]) => <div key={g} className="stat"><b>{fmtPct(mean(idx.map((j) => p.rel[i][j])))}</b><span>mean in {isMissing(g) ? `${idx.length} sample${idx.length === 1 ? '' : 's'} without a value` : `${g} (${idx.length} sample${idx.length === 1 ? '' : 's'})`}, present in {fmtPct(idx.filter((j) => p.rel[i][j] > 0).length / idx.length)}</span></div>)}</div>
        {!ds.rankNames && <p className="small muted">Look it up in {Object.entries(LOOK_UP).map(([label, url], k, all) => <span key={label}>{k ? (k === all.length - 1 ? ' or ' : ', ') : ''}<a target="_blank" rel="noreferrer" href={url + encodeURIComponent(name)}>{label}</a></span>)}. The site receives the name of the taxon.</p>}
      </>}
    </section>
    {i >= 0 && <>
      <section className="card">
        <Figure name="feature_profile" title={name + ' in every sample'} subtitle="Relative abundance. One bar per sample, coloured by group."
          tools={<select value={time} aria-label="Order samples by" onChange={(e) => setTime(e.target.value)}><option value="">Highest first</option>{ds.metaFields.map((f) => <option key={f} value={f}>Ordered by {f}</option>)}</select>}
          onCsv={() => download('profile.tsv', toTsv(['sample', 'group', time || 'order_field', name], data.map((r) => [r.s, r.group, r.time, r.v])))}>
          <ProfileBars ctx={ctx} name={name} data={data} />
          {ctx.levels.length > 1 && <div className="legend">{ctx.levels.map((g) => <span key={g}><i style={{ background: ctx.groupColor(g) }} />{levelName(g)}</span>)}</div>}
        </Figure>
        <details><summary>Leave single samples out of the analysis</summary><div className="scroll"><table className="data" {...(data.length > 200 ? { 'data-nosort': true } : {})}><thead><tr><th>Sample</th><th>Group</th>{time && <th>{time}</th>}<th>Abundance</th><th data-nosort><span className="sr-only">Action</span></th></tr></thead><tbody>
          {data.slice(0, 200).map((r) => <tr key={r.s}><td>{r.s}</td><td>{levelName(r.group)}</td>{time && <td>{r.time}</td>}<td>{fmtPct(r.v)}</td><td><button className="btn small" aria-label={'Leave out ' + r.s} onClick={(e) => {
            // this row goes away, so the focus moves to its neighbour first
            const row = e.currentTarget.closest('tr'), next = row?.nextElementSibling ?? row?.previousElementSibling;
            next?.querySelector('button')?.focus();
            ctx.setSt({ excluded: [...st.excluded ?? [], r.s] });
          }}>Leave out</button></td></tr>)}</tbody></table></div>
          {data.length > 200 && <p className="small muted">The first 200 samples are shown.</p>}
        </details>
      </section>
      <section className="card">
        <h2>{verdict}</h2>
        {da ? <>
          {ci && <p className="lede">Mean CLR difference: 95% interval {ci.lower.toFixed(2)} to {ci.upper.toFixed(2)} (log₂). Leave-one-out direction: {ci.stability === null ? 'undefined' : `the same in ${fmtPct(ci.stability)}`}.</p>}
          <div className="scroll"><table className="data"><thead><tr><th>Method</th><th>Effect in {ctx.contrast.b}</th><th>Adjusted p</th></tr></thead><tbody>{Object.entries(da.methods).map(([m, t]) => <tr key={m}><td>{ctx.methods.find((def) => def.id === m)?.name ?? m}</td><td>{Number.isFinite(t.effect) ? t.effect.toFixed(3) : 'Unavailable'}</td><td>{fmtP(t.q)}</td></tr>)}</tbody></table></div>
          {warnings.length > 0 && <details className="about"><summary>{warnings.length === 1 ? 'One' : warnings.length}{warnings.length < review.warnings.length ? ' more' : ''} {warnings.length === 1 ? 'warning' : 'warnings'} about the study design</summary><ul>{warnings.map((w) => <li key={w}>{w}</li>)}</ul></details>}
          <About title="How to read this">
            <p>{ctx.methods.length > 1 ? 'The vote of the methods is exploratory.' : 'A single model was fitted, so agreement cannot be assessed.'} A positive effect means more in {ctx.contrast.b}.</p>
            {ci && <p>The interval is pointwise, not adjusted for the number of taxa, and assumes independent observations. Leave-one-out direction is the share of the repeats, each without one sample, in which the difference has the same sign.</p>}
          </About>
        </> : canTest(ctx) ? <p className="lede">The groups have not been tested with the current settings yet.</p> : <Blocked ctx={ctx} />}
        <div className="row" style={{ marginTop: 12 }}>
          {(call !== 'ns' || !st.design?.enabled) && <button className="btn small" onClick={() => checkTaxon(ctx, name)}>{call === 'ns' ? 'See it with other filters' : 'How robust is this finding?'}</button>}
          <button className="btn small" onClick={() => ctx.goto('meta')}>Compare across studies</button>
        </div>
      </section>
      {links.length > 0 && <section className="card" data-closed>
        <h2>Taxa that rise and fall with it</h2>
        <p className="lede">A correlation does not show an interaction.</p>
        <div className="scroll"><table className="data"><thead><tr><th>Taxon</th><th>Pearson r</th><th>Adjusted p</th></tr></thead><tbody>
          {links.map((t) => <tr key={t.name}><td><RowButton onClick={() => open(t.name)} title="Open this taxon">{t.name}</RowButton></td><td><span className="bar-mini" aria-hidden><i style={{ width: `${100 * Math.abs(t.r)}%`, background: t.r < 0 ? '#E11D48' : '#0EA5E9' }} /></span>{t.r.toFixed(2)}</td><td>{fmtP(t.q)}</td></tr>)}
        </tbody></table></div>
        <About><p>The strongest pairwise Pearson correlations of CLR values, across all analysed samples. P values are adjusted for the taxa tested against this one only.</p></About>
      </section>}
    </>}
  </>;
}

function ProfileBars({ ctx, name, data }: { ctx: Ctx; name: string; data: { s: string; v: number; group: string; time: string }[] }) {
  const W = 1000, H = 230, m = { l: 50, r: 4, t: 12, b: 24 };
  const top = data.reduce((v, r) => Math.max(v, r.v), 1e-12), w = (W - m.l - m.r) / data.length;
  const y = (v: number) => H - m.b - (H - m.b - m.t) * v / top;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="fixed" width={W} role="img" aria-label={'Sample abundances for ' + name}>
      {[0, .5, 1].map((f) => <g key={f} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(f * top)} y2={y(f * top)} /><text x={m.l - 6} y={y(f * top) + 4} textAnchor="end">{f ? fmtPct(f * top) : '0'}</text></g>)}
      {data.map((r, j) => <rect key={r.s} x={m.l + j * w} y={y(r.v)} width={w * .92} height={y(0) - y(r.v)} fill={ctx.groupColor(r.group)}><title>{[r.s, levelName(r.group), r.time, fmtPct(r.v)].filter(Boolean).join(', ')}</title></rect>)}
      <text x={(m.l + W - m.r) / 2} y={H - 6} textAnchor="middle" fontSize={12}>{data.length} {data.length === 1 ? 'sample' : 'samples'}</text>
    </svg>
  );
}

/** Predicted against observed probability of a cross-validated classifier (Prediction page). */
/** One circle: samples with similar predictions. `ci`: interval of the observed share. */
export interface CalibrationPoint { n: number; prob: number; rate: number; ci?: [number, number]; from: number }
/** Observed against predicted. Without `points` the predictions are cut into tenths, and each circle carries its number of samples.
 * `lead` and `foot` replace the sentences where the points and the Brier score were worked out elsewhere. */
export function Calibration({ pred, y, points, lead, foot, title = 'Probability calibration', name = 'calibration', save }: { pred: number[]; y: number[]; points?: CalibrationPoint[]; lead?: string; foot?: string; title?: string; name?: string; save?: () => void }) {
  const narrow = useNarrow();
  const c = calibration(pred, y);
  const S = narrow ? 258 : 320; // width of the plot
  if (!c) return <p>Calibration needs finite held-out probabilities for both classes.</p>;
  const shown: CalibrationPoint[] = points ?? c.bins.map((b) => ({ n: b.n, prob: b.prob, rate: b.rate, from: b.k / 10 })), x = (v: number) => 75 + v * S, up = (v: number) => 210 - v * 195;
  return (
    <section className="card"><Figure title={title} name={name}
      subtitle={lead ?? `Circles on the dashed line are well calibrated. Brier score ${c.brier.toFixed(3)}, against ${c.baseline.toFixed(3)} for always predicting the overall rate (lower is better).`}
      onCsv={save ?? (() => download('calibration.tsv', toTsv(['bin_start', 'n', 'predicted', 'observed'], c.bins.map((b) => [b.k / 10, b.n, b.prob, b.rate]))))}>
      <svg viewBox={narrow ? '22 0 340 260' : '0 0 440 260'} className={narrow ? 'fit-plot' : points ? 'small-plot' : undefined} width={points ? undefined : 520} role="img" aria-label="Observed vs predicted probability">
        <path d={`M75 15V210H${75 + S}M75 210L${75 + S} 15`} stroke="var(--muted)" strokeDasharray="5 4" fill="none" />
        {[0, .5, 1].map((t) => <g key={t} className="axis"><text x={75 + t * S} y="226" textAnchor="middle">{t}</text><text x="68" y={214 - t * 195} textAnchor="end">{t}</text></g>)}
        <text x={75 + S / 2} y="248" textAnchor="middle" fontSize={12}>Predicted probability</text><text transform="translate(38 112) rotate(-90)" textAnchor="middle" fontSize={12}>Observed fraction</text>
        {shown.map((b) => b.ci && <line key={b.from} x1={x(b.prob)} x2={x(b.prob)} y1={up(b.ci[0])} y2={up(b.ci[1])} stroke="var(--teal)" strokeWidth={1.5} strokeOpacity={.55} />)}
        {shown.map((b) => { const r = 4 + Math.sqrt(b.n / pred.length) * 12; return <g key={b.from}>
          <circle cx={x(b.prob)} cy={up(b.rate)} r={points ? 5 : r} fill="var(--teal)" fillOpacity=".8"><title>{b.n} samples, {fmtPct(b.prob)} predicted, {fmtPct(b.rate)} observed{b.ci && `, 95% interval ${fmtPct(b.ci[0])} to ${fmtPct(b.ci[1])}`}</title></circle>
          {!points && <text x={x(b.prob)} y={up(b.rate) - r - 3 < 12 ? up(b.rate) + r + 11 : up(b.rate) - r - 3} textAnchor="middle" fontSize={11} style={{ fill: 'var(--muted)' }}>{b.n}</text>}</g>; })}
      </svg></Figure>
      <p className="small muted">{foot ?? 'Each circle is a tenth of the out-of-fold predictions that is not empty. The number beside it, and its size, show how many samples it holds. Small bins are uncertain.'}</p>
    </section>
  );
}

/** Effects of every taxon in every study side by side (Meta-analysis page). */
export function Replication({ rows, names, pick }: { rows: MetaRow[]; names: string[]; pick: (s: string) => void }) {
  const say = useWords(), [filter, set] = useState('');
  const summary = rows.map((r) => ({
    r, support: r.perStudy.filter((v) => v && Math.sign(v.effect) === Math.sign(r.fit.est) && v.effect !== 0).length, pi: predictionInterval(r.fit),
  }));
  const shown = summary.filter(({ r }) => r.taxon.toLowerCase().includes(filter.toLowerCase()));
  return (
    <section className="card"><h2>{say('Do the studies agree?')}</h2>
      <p className="lede">{say('Effect of each taxon in each study. Check that group B means the same thing in every study, and choose a taxon to update its forest plot.')}</p>
      <div className="fields">
        <Field label="Find a taxon"><input className="input" type="search" value={filter} onChange={(e) => set(e.target.value)} /></Field>
        <button className="btn" onClick={() => download('replication.tsv', toTsv(['feature', 'aliases', ...names, 'agree', 'available', 'I2', 'pooled_q', 'lower_PI', 'upper_PI'], summary.map(({ r, support, pi }) => [r.taxon, r.labels.join(' | '), ...r.perStudy.map((v) => v?.effect ?? 'NA'), support, r.k, r.fit.I2, r.q, ...(pi ?? ['NA', 'NA'])])))}>Export table</button>
      </div>
      <div className="scroll"><table className="data" {...(shown.length > 100 ? { 'data-nosort': true } : {})}><thead><tr><th>Taxon</th>{names.map((n, i) => <th key={i}>{n}</th>)}<th>Same direction</th><th>I²</th><th>Pooled q</th><th>Prediction interval</th></tr></thead><tbody>
        {shown.slice(0, 100).map(({ r, support, pi }) => <tr key={r.taxon}>
          <td><RowButton title={r.labels.join(', ') || r.taxon} onClick={() => pick(r.taxon)}>{trunc(r.taxon, 26)}</RowButton></td>
          {r.perStudy.map((v, i) => <td key={i}>{v ? (v.effect > 0 ? '↑ ' : v.effect < 0 ? '↓ ' : '') + v.effect.toFixed(2) : <span className="muted">no estimate</span>}</td>)}
          <td>{support} of {r.k}</td><td>{r.fit.I2.toFixed(1)}%</td><td>{fmtP(r.q)}</td><td>{pi ? pi.map((x) => x.toFixed(2)).join(' to ') : <span className="muted">{say('needs 3 studies')}</span>}</td></tr>)}</tbody></table></div>
      {shown.length > 100 && <p className="small muted">The first 100 of {shown.length} taxa are shown.</p>}
      <About><p>{say('Agreement in direction counts the studies with an estimate, whether it is significant or not. The approximate 95% prediction interval uses a t distribution with k − 2 degrees of freedom and is unstable with few studies.')}</p></About>
    </section>
  );
}
