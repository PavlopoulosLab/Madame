// Indicator species analysis (Dufrêne & Legendre 1997; De Cáceres & Legendre 2009), as indicspecies::multipatt with
// func = "IndVal.g": the taxa that characterise each group (or combination of groups) by being both specific to it (A)
// and found in most of its samples (B), with a permutation p per taxon and a BH q added by MADAME.
import { useMemo } from 'react';
import { useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { idOf, useTask } from '../../workers/useTask';
import { rankLabel } from '../../lib/core/process';
import { download, toTsv } from '../../lib/io/export';
import { Hint, About, Field, Figure, Pending, Seg, esc, fmtP, hideTip, lin, niceTicks, showTip, trunc, PHONE_W, phoneName, useNarrow } from '../../ui';
import { groupText } from '../../ui/groupText';
import { leftOutText, rowsName, rowsNoun, usableGroups } from './wording';

const PERMS = [199, 999, 4999, 9999];

// `field` is the "Groups from" field of the Multiple groups page, so the card follows that page's selector
export default function IndicatorSpecies({ ctx, field }: { ctx: Ctx; field: string }) {
  const narrow = useNarrow();
  const { ds, proc, st } = ctx;
  const [mode, setMode] = useKept<'single' | 'comb'>('indicator mode', 'single', (v) => ['single', 'comb'].includes(v));
  const [withAll, setWithAll] = useKept('indicator all groups', false);
  const [perms, setPerms] = useKept('indicator permutations', 999, (v) => PERMS.includes(v));
  const [onlySig, setOnlySig] = useKept('view indicator significant', true);
  // the same groups, in the same order, as the rest of the page
  const { groups, missing, small } = useMemo(() => usableGroups(ds, proc.samples, field), [ds, proc, field]);
  const lv = Object.keys(groups), leftOut = leftOutText(missing, field, small);
  const idx = lv.flatMap((l) => groups[l]);
  const cluster = lv.flatMap((l) => groups[l].map(() => l));
  const comb = mode === 'comb' && lv.length >= 3 && lv.length <= 8;
  // the key carries the group field and the samples of each group: another field can have the same level names
  // small studies start by themselves; larger ones, and more permutations, start with a button
  const quick = idx.length * proc.taxa.length * perms * (comb ? 2 ** lv.length : 1) <= 2e8;
  const task = useTask('indval', () => (lv.length >= 2 ? { X: proc.rel.map((r) => idx.map((j) => r[j])), cluster, levels: lv, combinations: comb, maxOrder: comb && !withAll ? lv.length - 1 : undefined, perms, seed: 1 } : null),
    JSON.stringify([idOf(proc), field, lv, idx, comb, withAll, perms]), { auto: quick, cache: true });
  const r = task.data;

  const rows = r ? proc.taxa.map((t, i) => ({ t, i, c: r.best[i] })).filter((x) => x.c >= 0)
    .map((x) => ({ ...x, A: r.A[x.i][x.c], B: r.B[x.i][x.c], s: r.stat[x.i][x.c], p: r.p[x.i], q: r.q[x.i] }))
    .sort((a, b) => a.c - b.c || (Number.isFinite(a.p) ? a.p : 2) - (Number.isFinite(b.p) ? b.p : 2) || b.s - a.s) : [];
  const sig = rows.filter((x) => x.q < st.alpha);
  const tableRows = onlySig && sig.length ? sig : rows; // with no indicator, the table lists every taxon
  // chart: significant indicators (or, when none, the 20 smallest p), at most 10 per combination and 40 in all
  const perCombo = new Map<number, typeof rows>();
  const pool = sig.length ? sig : rows.filter((x) => Number.isFinite(x.p)).sort((a, b) => a.p - b.p || b.s - a.s);
  let left = sig.length ? Infinity : 20;
  for (const x of pool) { if (!left) break; const l = perCombo.get(x.c) ?? []; if (l.length < 10) { l.push(x); left--; } perCombo.set(x.c, l); }
  const blocks = [...perCombo.entries()].sort((a, b) => a[0] - b[0]);
  let budget = 40;
  const shown = blocks.map(([c, l]) => { const k = Math.max(0, Math.min(l.length, budget)); budget -= k; return [c, l.slice(0, k)] as const; }).filter(([, l]) => l.length);
  const W = narrow ? PHONE_W : 640, ml = narrow ? 118 : 220, mr = narrow ? 62 : 84, rh = 19, hh = 24, mt = 6;
  const H = mt + shown.reduce((s, [, l]) => s + hh + l.length * rh, 0) + 40;
  const x = lin(0, 1, ml, W - mr);
  const comboName = (c: number) => (r ? r.members[c].map((g) => r.levels[g]).join(' + ') : '');
  const comboColor = (c: number) => (r && r.members[c].length === 1 ? ctx.groupColor(r.levels[r.members[c][0]]) : 'var(--ink)');
  let y = mt;
  const counts = r ? r.combos.map((_, c) => sig.filter((s) => s.c === c).length) : [];

  const comboOff = mode === 'comb' && lv.length > 8;
  return (
    <div className="card">
      <h2>Which taxa mark each group?</h2>
      <p className="lede">{!r ? 'An indicator taxon is found mostly in one group, and in most of its samples.' : <>{sig.length || 'None'} of {rows.length} {rowsNoun(ds, proc, rows.length)} {sig.length === 1 ? 'is an indicator' : 'are indicators'} (FDR below {st.alpha}).</>}</p>
      {lv.length < 2 ? <p className="muted">Choose a field under “Groups from” with at least two groups of two or more samples.</p> : <>
        <div className="fields">
          {lv.length >= 3 && <Field label="Look for indicators of"><Seg value={mode} options={[{ value: 'single', label: 'Single groups' }, { value: 'comb', label: 'Group combinations' }]} onChange={setMode} /></Field>}
          <Field label="Permutations"><select value={perms} onChange={(e) => setPerms(+e.target.value)}>{PERMS.map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
          {mode === 'comb' && lv.length >= 3 && <label className="field-check" title="multipatt's default includes the set of all groups; a taxon assigned to it is a generalist and gets no p-value"><input type="checkbox" checked={withAll} onChange={(e) => setWithAll(e.target.checked)} /> Include “all groups”</label>}
        </div>
        {leftOut && <p className="small muted" role="status">{leftOut}</p>}
        {comboOff ? <p className="note">Group combinations are limited to 8 groups; use single groups.</p>
          : !r && <Pending task={task} label={`IndVal with ${perms} permutations, ${idx.length} samples and ${proc.taxa.length} ${rowsNoun(ds, proc, proc.taxa.length)}`} />}
      </>}
      {r && !comboOff && <>
        <div className="beside sub">
          <Figure title={sig.length ? 'Strongest indicators of each group' : 'Taxa closest to being indicators'} name="indicator_species"
            subtitle={sig.length ? <>Click a taxon to select it. <Hint>IndVal runs from 0 to 1; 1 means found in every sample of the group and nowhere else.</Hint></> : `No taxon is a significant indicator at FDR ${st.alpha}. The chart shows the smallest p-values (up to 20 taxa, at most 10 per group).`}
            onCsv={() => download('indicator_species.tsv', toTsv(['taxon', 'indicator_of', 'A_specificity', 'B_fidelity', 'IndVal', 'p', 'q', ...r.combos.map((c) => `IndVal_${c}`)],
              rows.map((x) => [x.t, r.combos[x.c], x.A, x.B, x.s, Number.isFinite(x.p) ? x.p : 'NA', Number.isFinite(x.q) ? x.q : 'NA', ...r.stat[x.i]])))}>
            {shown.length > 0 && (
              <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Indicator value of the top indicator taxa per group, with specificity and fidelity" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
                {niceTicks(0, 1, 5).map((v) => <g key={v}><line x1={x(v)} x2={x(v)} y1={mt} y2={H - 34} stroke="var(--line)" /><text x={x(v)} y={H - 22} textAnchor="middle" fontSize={11}>{v}</text></g>)}
                {shown.map(([c, l]) => {
                  const y0 = y; y += hh + l.length * rh;
                  return (
                    <g key={c}>
                      <text x={4} y={y0 + 16} fontSize={12.5} fontWeight={700}>{trunc(comboName(c), narrow ? 44 : 60)}</text>
                      {l.map((d, k) => {
                        const yy = y0 + hh + k * rh + rh / 2;
                        return (
                          <g key={d.i} style={{ cursor: 'pointer' }} onClick={() => ctx.toggle(d.t)} onMouseLeave={hideTip}
                            onMouseMove={(e) => showTip(e, `<b>${esc(d.t)}</b><br>indicator of ${esc(comboName(c))}<br>IndVal ${d.s.toFixed(3)}<br>A (specificity) ${d.A.toFixed(3)}, B (fidelity) ${d.B.toFixed(3)}<br>p ${fmtP(d.p)}, q ${fmtP(d.q)}`)}>
                            <text x={ml - 6} y={yy + 3.5} textAnchor="end" fontSize={12} fontWeight={ctx.selected.has(d.t) ? 700 : 400}>{narrow ? phoneName(d.t) : trunc(d.t, 32)}</text>
                            <line x1={x(Math.min(d.A, d.B))} x2={x(Math.max(d.A, d.B))} y1={yy} y2={yy} stroke={comboColor(c)} strokeOpacity={0.45} strokeWidth={2} />
                            <rect x={x(d.A) - 3} y={yy - 3} width={6} height={6} fill="var(--bg, #fff)" stroke={comboColor(c)} />
                            <path d={`M${x(d.B)},${yy - 4} L${x(d.B) + 4},${yy + 3} L${x(d.B) - 4},${yy + 3} Z`} fill="var(--bg, #fff)" stroke={comboColor(c)} />
                            <circle cx={x(d.s)} cy={yy} r={4.5} fill={comboColor(c)} />
                            <text x={W - mr + (narrow ? 8 : 12)} y={yy + 3.5} fontSize={11} style={{ fill: 'var(--muted)' }}>q {fmtP(d.q)}</text>
                          </g>
                        );
                      })}
                    </g>
                  );
                })}
                <text x={(ml + W - mr) / 2} y={H - 6} textAnchor="middle" fontSize={12}>{'● IndVal\u2003□ A, specificity\u2003△ B, fidelity'}</text>
              </svg>
            )}
          </Figure>
          <aside>
            <h3>Indicators per group</h3>
            <ul className="plain-list">
              {r.combos.map((c, k) => (counts[k] > 0 || r.members[k].length === 1) && <li key={c}><span><i className="dot" style={{ background: comboColor(k) }} />{trunc(comboName(k), 40)}</span><b>{counts[k]}</b></li>)}
            </ul>
          </aside>
        </div>
        {sig.length > 0 && <label className="field-check"><input type="checkbox" checked={onlySig} onChange={(e) => setOnlySig(e.target.checked)} /> <span>Only significant indicators ({tableRows.length} of {rows.length} taxa{tableRows.length > 300 ? '; the first 300 are listed, the TSV has all' : ''})</span></label>}
        {tableRows.length > 0 && <div className="scroll">
          <table className="data" {...(tableRows.length > 300 ? { 'data-nosort': true } : {})}>
            <thead><tr><th>{rankLabel(ds, proc)}</th><th>Indicator of</th><th title="Specificity">A</th><th title="Fidelity">B</th><th>IndVal</th><th>p</th><th>q</th></tr></thead>
            <tbody>{tableRows.slice(0, 300).map((d) => (
              <tr key={d.i}><td>{trunc(d.t, 40)}</td><td><i className="dot" style={{ background: comboColor(d.c) }} />{trunc(comboName(d.c), 30)}</td><td>{d.A.toFixed(3)}</td><td>{d.B.toFixed(3)}</td>
                <td style={{ fontWeight: d.q < st.alpha ? 700 : 400 }}>{d.s.toFixed(3)}</td><td>{fmtP(d.p)}</td><td>{fmtP(d.q)}</td></tr>
            ))}</tbody>
          </table>
        </div>}
      </>}
      <About>
        <p>An indicator taxon is <i>specific</i> to one group and <i>faithful</i> to it, meaning present in most of its samples. Indicators describe association, not a difference in abundance. With repeated samples per subject the p-values can be wrong.</p>
        <p>Which {rowsName(ds, proc)} characterise each group of <b>{field || 'samples'}</b>? A, specificity: the share of the taxon's mean abundance, averaged per group, that falls in that group. B, fidelity: the share of that group's samples where it is present. IndVal = √(A × B), from 0 to 1; p from {perms} permutations of the group labels, q = FDR across taxa (IndVal.g of indicspecies::multipatt; Dufrêne &amp; Legendre 1997, De Cáceres &amp; Legendre 2009).</p>
        <p>Every taxon is assigned to the group{comb ? ' or combination of groups' : ''} where its IndVal is highest; p tests that maximum against permuted labels. Rare taxa can reach only modest values. Permutations assume independent samples.{comb && withAll ? ' Taxa assigned to “all groups” are generalists and get no p-value.' : ''}</p>
      </About>
    </div>
  );
}
