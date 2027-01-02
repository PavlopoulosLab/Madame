// Every taxon with every method: sorted on all rows, drawn 300 at a time.
import { useMemo, useState } from 'react';
import { useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { disputed, hitDirection, voteText, type DARow, type MethodDef, type MethodId } from '../../lib/methods/da';
import { download, toTsv } from '../../lib/io/export';
import { Lede, RowButton, fixed, fmtP, fmtPct, trunc } from '../../ui';
import { checkTaxon } from './Evidence';
import { FindingsName, rowsNoun, wasTested } from './wording';

type SortKey = 'taxon' | 'consensusEffect' | 'rra' | 'nSig' | 'meanA' | 'meanB' | MethodId;
type Sort = { k: SortKey; dir: 1 | -1 };
const SHOWN = 300;

const valueOf = (r: DARow, k: SortKey): number | string => (k in r.methods ? r.methods[k].q : (r as unknown as Record<string, number | string>)[k]);
/** sorted copy; results that could not be computed go last in both directions */
export function sortRows(rows: DARow[], { k, dir }: Sort): DARow[] {
  return [...rows].sort((a, b) => {
    const x = valueOf(a, k), y = valueOf(b, k);
    if (typeof x === 'string' || typeof y === 'string') return String(x).localeCompare(String(y)) * dir;
    const fx = Number.isFinite(x), fy = Number.isFinite(y);
    return fx && fy ? (x - y) * dir : Number(fy) - Number(fx);
  });
}

/** the effect of a prevalence model is a log odds ratio (base 2 in MADAME, natural in MaAsLin 3), not a fold change */
export const effectUnit = (m: MethodDef) => (m.inEffect !== false ? 'log2FC' : m.id === 'prev' ? 'log2 odds ratio' : 'log odds ratio');
export const effectColumn = (m: MethodDef) => `${m.short}_${m.inEffect !== false ? 'log2FC' : m.id === 'prev' ? 'log2OR' : 'logOR'}`;
/** "Prev", "Prev and MaAsLin3-prev", or '' without a prevalence model */
const oddsNames = (methods: MethodDef[]) => methods.filter((m) => m.inEffect === false).map((m) => m.short).join(' and ');
/** a sentence for figures that draw every method on the log2 fold change scale */
export const oddsNote = (methods: MethodDef[]) => (oddsNames(methods) && ` ${oddsNames(methods)}: change in the odds of finding the taxon (a log odds ratio), cut off where it exceeds this scale.`);

export const differentialTsv = ({ contrast, methods, st }: Ctx, da: DARow[]) => toTsv(
  ['taxon', 'lineage', `mean_${contrast.a}`, `mean_${contrast.b}`, 'prevalence', ...methods.flatMap((m) => [effectColumn(m), `${m.short}_p`, `${m.short}_q`]), 'median_log2FC', 'votes_up', 'votes_down', 'RRA_rho', 'RRA_q', 'call'],
  // NA, not 0, where nothing was tested
  da.map((r) => { const real = (x: number) => (wasTested(r, methods) ? x : NaN); return [r.taxon, r.lineage.join(';'), r.meanA, r.meanB, r.prevalence, ...methods.flatMap((m) => [real(r.methods[m.id].effect), r.methods[m.id].p, r.methods[m.id].q]), real(r.consensusEffect), r.votes.up, r.votes.down, real(r.rra), real(r.rraQ), hitDirection(r, methods, st.alpha)]; }));
/** the whole table as a file, also in the ZIP of the Methods & exports page */
export const downloadDifferential = (ctx: Ctx, da: DARow[]) => download(`differential_${ctx.contrast.b}_vs_${ctx.contrast.a}.tsv`, differentialTsv(ctx, da));

export default function ResultsTable({ ctx, da, selectedOnly, setSelectedOnly }: { ctx: Ctx; da: DARow[]; selectedOnly: boolean; setSelectedOnly: (on: boolean) => void }) {
  const { st, selected, methods } = ctx;
  const [chosen, setSort] = useKept<Sort>('differential sort', { k: 'rra', dir: 1 }, ({ dir }) => dir === 1 || dir === -1);
  const [onlyHits, setOnlyHits] = useKept('differential hits only', false);
  const [all, setAll] = useState(false);
  const single = methods.length === 1;
  // the design can change the methods while the table is open: fall back to the evidence column that exists
  const known = ['taxon', 'consensusEffect', 'meanA', 'meanB', ...(single ? [] : ['rra', 'nSig']), ...methods.map((m) => m.id)].includes(chosen.k);
  const { k, dir }: Sort = known ? chosen : { k: single ? methods[0].id : 'rra', dir: 1 };
  const picked = selectedOnly ? selected : null;
  const rows = useMemo(() => sortRows(da.filter((r) => (!onlyHits || hitDirection(r, methods, st.alpha) !== 'ns') && (!picked || picked.has(r.taxon))), { k, dir }), [da, onlyHits, picked, k, dir, methods, st.alpha]);
  const shown = all ? rows : rows.filter((r, i) => i < SHOWN || selected.has(r.taxon));

  const th = (key: SortKey, label: string, title?: string) => (
    <th key={key} aria-sort={k === key ? (dir === 1 ? 'ascending' : 'descending') : 'none'} title={title}>
      <button type="button" className="row-btn" onClick={() => setSort({ k: key, dir: k === key ? (-dir as 1 | -1) : 1 })}>{label}<span aria-hidden>{k === key ? (dir === 1 ? ' ▲' : ' ▼') : ''}</span></button>
    </th>
  );
  const odds = oddsNames(methods), per = ctx.contrast.numeric ? ` per ${st.design?.standardise ? 'standard deviation' : 'unit'}` : '';
  const change = single ? `the log2 change${per} from the ${methods[0].name}` : `the median log2 change${per} over the methods${odds && ` except ${odds}`}`;
  const differs = 'Methods that use log-ratios (CLR) do not compare the mean shares, so the change can differ from them, even in direction.';
  return (
    <>
      <div className="figure-head">
        <div><h2>All results</h2><Lede title="How to read the table" more={<>
          <p>{ctx.contrast.numeric ? 'Mean share at low and at high values' : 'Mean share in each group'}, {change}, and the FDR (q) of {single ? 'the test' : 'each method'}, in bold below {st.alpha}.</p>
          <p>{differs}</p>
          {!single && <p>RRA q ranks the taxa over all methods. It does not decide the result, so a hit can have a high value.</p>}
        </>}>Click a column to sort, or a name to select it everywhere.</Lede></div>
        <div className="figure-tools">
          <label className="small"><input type="checkbox" checked={onlyHits} onChange={(e) => setOnlyHits(e.target.checked)} /> {FindingsName(methods)} only</label>
          <label className="small"><input type="checkbox" checked={selectedOnly} onChange={(e) => setSelectedOnly(e.target.checked)} /> Selected only ({selected.size})</label>
          <button className="btn small" onClick={() => downloadDifferential(ctx, da)}>Download TSV</button>
        </div>
      </div>
      <div className="scroll" data-keep-scroll>
        <table className="data da-all" data-nosort>
          <thead><tr>{th('taxon', 'Taxon')}<th>Result</th>{!single && th('nSig', 'Methods', 'How many methods find it')}{th('meanA', ctx.contrast.a)}{th('meanB', ctx.contrast.b)}{th('consensusEffect', 'log2FC', `${change[0].toUpperCase()}${change.slice(1)}. ${differs}`)}{methods.map((m) => th(m.id, `${m.short} q`, m.desc))}{!single && th('rra', 'RRA q', 'Robust Rank Aggregation: is the taxon near the top in every method?')}</tr></thead>
          <tbody>
            {shown.map((r) => {
              const call = hitDirection(r, methods, st.alpha), on = selected.has(r.taxon), known = wasTested(r, methods);
              return (
                <tr key={r.taxon} className={on ? 'sel' : ''} onClick={() => ctx.toggle(r.taxon)} style={{ cursor: 'pointer' }}>
                  <td title={r.lineage.join(' › ')}><RowButton pressed={on} onClick={() => ctx.toggle(r.taxon)}><b>{trunc(r.taxon, 36)}</b></RowButton></td>
                  <td>{call !== 'ns' && <><span className={'pill ' + call}>{call === 'up' ? '↑' : '↓'} {trunc(ctx.contrast.b, 12)}</span> <button type="button" className="link-btn" aria-label={`Inspect robustness of ${r.taxon}`} title="Does it hold with other filters, fields and studies?" onClick={(e) => { e.stopPropagation(); checkTaxon(ctx, r.taxon); }}>Inspect robustness</button></>}{disputed(r, methods) && <span className="small muted" title="Enough methods find a change, but they disagree on its direction">methods disagree</span>}{!known && <span className="small muted" title="Absent from every compared sample">not tested</span>}</td>
                  {!single && <td>{known ? voteText(r, methods.length) : '–'}</td>}
                  <td>{fmtPct(r.meanA)}</td><td>{fmtPct(r.meanB)}</td>
                  <td style={{ color: !known || !r.consensusEffect ? undefined : r.consensusEffect > 0 ? 'var(--coral-ink)' : 'var(--teal)' }}>{known ? fixed(r.consensusEffect, 2) : '–'}</td>
                  {methods.map((m) => <td key={m.id} style={{ fontWeight: r.methods[m.id].q < st.alpha ? 700 : 400 }}>{fmtP(r.methods[m.id].q)}</td>)}
                  {!single && <td>{known ? fmtP(r.rraQ) : '–'}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {picked && <p className="small muted row" role="status">
        <span>{rows.length ? `Only what you selected is shown: ${rows.length.toLocaleString('en')} of ${da.length.toLocaleString('en')} ${rowsNoun(ctx.ds, ctx.proc, da.length)}. The TSV has every row.` : picked.size ? 'Nothing that you selected is among these rows.' : `Nothing is selected. Click a point of the volcano plot, or show every ${rowsNoun(ctx.ds, ctx.proc, 1)} and click a name.`}</span>
        <button className="btn small" onClick={() => setSelectedOnly(false)}>Show all rows</button>
      </p>}
      {rows.length > SHOWN && <p className="small muted row" role="status">
        <span>Showing {shown.length.toLocaleString('en')} of {rows.length.toLocaleString('en')} {rowsNoun(ctx.ds, ctx.proc, rows.length)}{!all && ' (what you selected is always included)'}. The TSV has every row.</span>
        <button className="btn small" onClick={() => setAll(!all)}>{all ? `Show the first ${SHOWN}` : 'Show all'}</button>
      </p>}
    </>
  );
}
