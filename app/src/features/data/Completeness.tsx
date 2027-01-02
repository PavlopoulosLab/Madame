// "How many samples can be analysed?" Every sample of the file has one fate under the chosen fields, drawn per study or group.
// The chips are a preview: they change nothing until "Use in the comparison". Which samples are complete is asked from the model.
import { useMemo, type ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { oneOf, useKept } from '../../app/kept';
import { useStudyIdentity } from '../../app/studyIdentity';
import { completeness, designWith, FATES, losses, lossNotes, missingBy, NO_VALUE, tally, tallyBy, type Completeness as Count, type Fate, type Tally } from '../../lib/core/completeness';
import { covariateFields, kindOf, resolveDesign } from '../../lib/core/design';
import { isMissing, notRecorded } from '../../lib/core/missing';
import { download } from '../../lib/io/export';
import { figureTable, type Note } from '../../lib/io/figureTable';
import { em, esc, Figure, fitName, Hint, PHONE_W, samplesOf, Seg, useNarrow } from '../../ui';
import { useRoving } from '../overlap/roving';
import { Overlap } from '../overlap/Overlap';
import './completeness.css';

const WORD: Record<Fate, string> = { used: 'used', missing: 'missing metadata', other: 'in another group', filtered: 'left out by your filters' };
/** fill and border differ as well as the colour */
const PAINT: Record<Fate, { fill: string; stroke: string; dash?: string; ink: string }> = {
  used: { fill: 'var(--teal)', stroke: 'var(--teal)', ink: 'var(--on-teal)' },
  missing: { fill: 'var(--panel)', stroke: 'var(--warn-mark)', ink: 'var(--ink)' },
  other: { fill: 'var(--line)', stroke: 'var(--line)', ink: 'var(--ink)' },
  filtered: { fill: 'var(--panel)', stroke: 'var(--muted)', dash: '3 3', ink: 'var(--ink)' },
};
const WHOLE = 'All samples', SHOWN_FIELDS = 24, MOST_ROWS = 30;
const percent = (n: number, of: number) => (of ? `${+((100 * n) / of).toFixed(of > 200 ? 1 : 0)}%` : '–');
const and = (names: string[]) => names.join(', ').replace(/, ([^,]*)$/, ' and $1');

/** The samples that the comparison can use with the fields of `design`, or as it is set now. */
function useCount({ dsAll, ds, proc, st }: Ctx, covariates: string[] | null) {
  const now = st.design?.enabled ? st.design : null, fields = (covariates ?? now?.covariates ?? []).join('\n');
  return useMemo(() => {
    const own = fields ? fields.split('\n') : [], design = now || own.length ? designWith(st, own, now?.block ?? '') : null;
    return { design, count: completeness(dsAll, ds, proc, st, design) };
  }, [dsAll, ds, proc, st, fields]);
}
/** the field that identifies the studies, or is named like one, else the compared field. A table of rows is no analysis across studies, so it needs no confirmation. */
const useRowField = ({ dsAll, st }: Ctx) => { const id = useStudyIdentity(dsAll, st); return id.now?.field || id.suggestion || st.groupField; };
const possible = ({ st }: Ctx) => !!st.groupField && (st.groupA !== st.groupB || !!st.design?.enabled);

export default function Completeness({ ctx }: { ctx: Ctx }) {
  const { dsAll, ds, proc, st } = ctx;
  const now = st.design?.enabled ? st.design : null, main = now?.main || st.groupField;
  const [draft, setDraft] = useKept<string[] | null>('view completeness fields', null, (v) => v === null || (Array.isArray(v) && v.every((f) => typeof f === 'string'))), [rowWanted, setRow] = useKept('view completeness rows', ''), [unit, setUnit] = useKept<'n' | 'share'>('view completeness unit', 'n', oneOf('n', 'share'));
  const fields = useMemo(() => covariateFields(ds, main, now?.block), [ds, main, now?.block]);
  const preview = draft?.filter((f) => fields.includes(f)) ?? null, chosen = preview ?? now?.covariates ?? [];
  const { design, count } = useCount(ctx, chosen);
  const rowFields = useMemo(() => dsAll.metaFields.filter((f) => { if (kindOf(dsAll, f) === 'number') return false; const n = new Set(dsAll.samples.map((s) => dsAll.metadata[s]?.[f])).size; return n >= 2 && n <= MOST_ROWS; }), [dsAll]);
  const usual = useRowField(ctx), rowField = rowFields.includes(rowWanted) ? rowWanted : rowFields.includes(usual) ? usual : '';
  const error = useMemo(() => { if (!design || design.block) return ''; const r = resolveDesign(ds, proc, { ...st, design }); return r && !r.ok ? r.error : ''; }, [design, ds, proc, st]); // with a block the model takes too long to try at every click
  const lacks = useMemo(() => new Map(fields.map((f) => { const none = kindOf(ds, f) === 'groups' ? isMissing : notRecorded; return [f, proc.samples.filter((s) => none(ds.metadata[s]?.[f])).length]; })), [fields, ds, proc]);
  if (!possible(ctx)) return null;
  const whole = tally(count, st, WHOLE), rows = rowField ? tallyBy(count, dsAll, st, rowField) : [], loss = losses(count, rows, whole, ds, proc, now?.block ?? '');
  const notes = lossNotes(count, rows, whole, loss, dsAll, st, rowField), same = chosen.length === (now?.covariates.length ?? 0) && chosen.every((f) => now?.covariates.includes(f));
  const toggle = (f: string) => setDraft(chosen.includes(f) ? chosen.filter((x) => x !== f) : [...chosen, f]);
  const listed = fields.filter((f, i) => i < SHOWN_FIELDS || chosen.includes(f));
  const filed: Note[] = [['figure', 'How many samples can be analysed?'], ['comparison', ctx.contrast.title], ['fields of the model', count.fields.join(', ')], ['used', 'a value for every field of the model, in the analysis'], ['missing metadata', 'no value for at least one field of the model'], ['in another group', 'not one of the two compared groups'], ['left out by your filters', 'by the sample selection, the minimum of reads or the feature filters'], ['order', 'every sample has one reason: filters first, then the group, then missing values']];
  const save = () => download('samples_available.tsv', figureTable([...filed, ['rows', rowField || WHOLE]], [rowField || 'samples', 'samples', ...FATES.map((f) => WORD[f]), 'used_share', ...(count.groups ? [`${st.groupA}: with a group`, `${st.groupA}: used`, `${st.groupB}: with a group`, `${st.groupB}: used`] : [])],
    [whole, ...rows].map((r) => [r.level, r.total, ...FATES.map((f) => r.n[f]), r.total ? r.n.used / r.total : 'NA', ...(count.groups ? [r.before[0], r.after[0], r.before[1], r.after[1]] : [])])));
  return (
    <section className="card" data-closed={(!whole.n.missing && !chosen.length && ![...lacks.values()].some(Boolean)) || undefined}>
      <Figure title="How many samples can be analysed?" name="samples_available" onCsv={save}
        subtitle={<>Choose the fields to adjust for and see how many samples are left for {ctx.contrast.title}.{' '}
          <Hint label="How the samples are counted">A model can only use samples that have a value for each of its fields. Every sample is counted once, with the first reason that applies: your filters, then its group, then a missing value. "None" counts as missing for numbers and for the IDs of subjects, and as an answer elsewhere. The model itself decides which samples are complete, so these numbers are those of the tests. The bar of all samples has a scale of its own.</Hint></>}
        tools={<><Seg value={unit} options={[{ value: 'n', label: 'Counts' }, { value: 'share', label: 'Percent' }]} onChange={setUnit} />
          {rowFields.length > 0 && <select className="input" aria-label="One row for each" value={rowField} onChange={(e) => setRow(e.target.value)}>{!rowField && <option value="">All samples</option>}{rowFields.map((f) => <option key={f} value={f}>Rows: {f}</option>)}</select>}</>}>
        <div className="field-chips" role="group" aria-label="Adjust for">
          <b className="small">Adjust for</b>
          {listed.map((f) => { const n = lacks.get(f)!; return <button key={f} type="button" className={'chip' + (chosen.includes(f) ? ' on' : '')} aria-pressed={chosen.includes(f)} onClick={() => toggle(f)}>{f}{n > 0 && <small> ({n} missing)</small>}</button>; })}
          {!fields.length && <span className="small muted">There is no other field with at least two values.</span>}
          {fields.length > listed.length && <span className="small muted">and {fields.length - listed.length} more in Settings</span>}
        </div>
        <p className="available" role="status"><b>{whole.n.used}</b> of {samplesOf(whole.total)} {chosen.length ? <>can be used with {and(chosen)}</> : 'can be used without other fields'}{count.groups && <span className="muted">: {whole.after[0]} {st.groupA}, {whole.after[1]} {st.groupB}</span>}</p>
        {!same && <div className="row"><button type="button" className="btn small primary" title="The tests run again with this model" disabled={!!error} onClick={() => { ctx.setSt({ design: designWith(st, chosen, now?.block ?? '') }); setDraft(null); }}>Use in the comparison</button>
          <button type="button" className="btn small" onClick={() => setDraft(null)}>Back to your settings</button><span className="small muted">This is a preview. Your comparison {now?.covariates.length ? `adjusts for ${and(now.covariates)}` : 'adjusts for nothing'}.</span></div>}
        {error && <p className="note">This model cannot be fitted: {error}</p>}
        {notes.length > 0 && <ul className="loss-notes">{notes.map((x) => <li key={x.id}>{x.text}</li>)}{notes.some((x) => x.id === 'population') && <li>To see what adjusting does on the same samples, open <button type="button" className="link-btn" onClick={() => ctx.goto('robustness')}>Robustness</button> and look at "How does the result change?".</li>}</ul>}
        {!now && chosen.length > 0 && tally(completeness(dsAll, ds, proc, st, null), st, '').n.other > 0 && <p className="small">A model with other fields also uses the samples of the groups that are not compared. They help to estimate the effect of those fields, not the difference between {st.groupA} and {st.groupB}.</p>}
        <Bars rows={[whole, ...rows]} unit={unit} groups={count.groups ? [st.groupA, st.groupB] : null} label={`Samples that can be analysed${rowField ? `, by ${rowField}` : ''}: ${whole.n.used} of ${whole.total}`} />
      </Figure>
      {fields.length > 0 && <details className="about"><summary>Which values are missing?</summary><div><Missing ctx={ctx} count={count} fields={[main, ...chosen, ...listed]} rowField={rowField} notes={filed} /></div></details>}
      {chosen.length > 1 && <Together ctx={ctx} count={count} fields={chosen} notes={filed} />}
    </section>
  );
}

function Bars({ rows, unit, groups, label }: { rows: Tally[]; unit: 'n' | 'share'; groups: [string, string] | null; label: string }) {
  const narrow = useNarrow(), { box, mark } = useRoving<SVGSVGElement>(rows.length, '.avail-row', 'y');
  const W = narrow ? PHONE_W : 760, rh = 30, top = 34, names = rows.map((r) => fitName(r.level, narrow ? 7.5 : 20)), left = Math.ceil(Math.max(70, ...names.map((n) => em(n) * 12)) + 12), right = narrow ? 58 : 116, H = top + rows.length * rh + 8;
  // in counts the row of all samples would squeeze the others: it is drawn on its own scale, which its number shows
  const most = Math.max(1, ...rows.slice(rows.length > 1 ? 1 : 0).map((r) => r.total)), scale = (r: Tally, i: number) => (W - left - right) / (unit === 'share' || (i === 0 && rows.length > 1) ? Math.max(1, r.total) : most);
  const shown = FATES.filter((f) => rows.some((r) => r.n[f])), text = (r: Tally, f: Fate) => (unit === 'n' ? String(r.n[f]) : percent(r.n[f], r.total));
  let kx = 4;
  const key = shown.map((f) => { const at = { f, x: kx }; kx += 24 + em(WORD[f]) * 12 + 8; return at; }), two = kx > W; // two lines on a phone
  const tip = (r: Tally) => `<b>${esc(r.level)}</b><br>${FATES.filter((f) => r.n[f]).map((f) => `${r.n[f]} ${WORD[f]} (${percent(r.n[f], r.total)})`).join('<br>')}<br>${samplesOf(r.total)}${groups ? `<br>${groups.map((g, k) => `${esc(g)}: ${r.after[k]} of ${r.before[k]} used`).join('<br>')}` : ''}`;
  const off = two ? 18 : 0;
  return (
    <svg ref={box} viewBox={`0 0 ${W} ${H + off}`} width={W} role="group" aria-label={label} className={narrow ? 'fit-plot' : undefined}>
      <g fontSize={12}>{key.map(({ f, x }, i) => { const x2 = two && i > 1 ? x - key[2].x + 4 : x, y = two && i > 1 ? 20 : 2; return <g key={f}><rect x={x2 + 1} y={y + 1} width={13} height={11} fill={PAINT[f].fill} stroke={PAINT[f].stroke} strokeWidth={1.5} strokeDasharray={PAINT[f].dash} /><text x={x2 + 20} y={y + 11}>{WORD[f]}</text></g>; })}</g>
      <g transform={`translate(0 ${off})`}>
        <text x={W - 4} y={top - 6} textAnchor="end" fontSize={11} style={{ fill: 'var(--muted)' }}>{narrow || unit === 'share' ? 'used' : 'used / samples'}</text>
        {rows.map((r, i) => {
          const y = top + i * rh, k = scale(r, i);
          let x = left;
          return (
            <g key={r.level} className="roving avail-row" {...mark(i, () => {}, () => tip(r))} role="img" aria-label={`${r.level}: ${FATES.map((f) => `${r.n[f]} ${WORD[f]}`).join(', ')}`}>
              <rect className="roving-hit" x={1} y={y} width={W - 2} height={rh - 2} rx={4} fill="transparent" />
              <text x={left - 8} y={y + 19} textAnchor="end" fontSize={12} fontWeight={i || rows.length < 2 ? 400 : 700}>{names[i]}</text>
              {FATES.map((f) => {
                const w = r.n[f] * k, at = x; x += w;
                return r.n[f] > 0 && <g key={f}><rect x={at + 0.75} y={y + 5} width={Math.max(0.5, w - 1.5)} height={rh - 12} fill={PAINT[f].fill} stroke={PAINT[f].stroke} strokeWidth={1.5} strokeDasharray={PAINT[f].dash} />
                  {w > em(text(r, f)) * 11 + 8 && <text x={at + w / 2} y={y + 18} textAnchor="middle" fontSize={11} style={{ fill: PAINT[f].ink }}>{text(r, f)}</text>}</g>;
              })}
              <text x={W - 4} y={y + 19} textAnchor="end" fontSize={12} fontWeight={700} style={{ fill: r.n.used ? 'var(--ink)' : 'var(--warn-ink)' }}>{unit === 'share' ? percent(r.n.used, r.total) : narrow ? `${r.n.used}/${r.total}` : `${r.n.used} / ${r.total}`}</text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}

const ROW = 26;
/** One row per field. Per study: how many values are missing; or every sample as a thin line, in the order of the studies and groups. */
function Missing({ ctx, count, fields, rowField, notes }: { ctx: Ctx; count: Count; fields: string[]; rowField: string; notes: Note[] }) {
  const { dsAll } = ctx, narrow = useNarrow(), [by, setBy] = useKept<'study' | 'sample'>('view completeness matrix', 'study', oneOf('study', 'sample'));
  const { levels, rows } = useMemo(() => missingBy(count, dsAll, [...new Set(fields)], rowField), [count, dsAll, fields.join('\n'), rowField]);
  const levelAt = (s: string) => { const v = dsAll.metadata[s]?.[rowField]; return isMissing(v) ? NO_VALUE : v!.trim(); }, place = new Map(levels.map((l, i) => [l.level, i]));
  const samples = count.samples.filter((r) => r.fate === 'used' || r.fate === 'missing').sort((a, b) => place.get(levelAt(a.sample))! - place.get(levelAt(b.sample))! || a.group.localeCompare(b.group));
  const names = rows.map((r) => fitName(r.field, narrow ? 8 : 18)), left = Math.ceil(Math.max(60, ...names.map((n) => em(n) * 12)) + 12), each = by === 'sample';
  const W = narrow ? Math.max(PHONE_W, each ? 0 : left + levels.length * 46) : Math.max(760, each ? 0 : left + levels.length * 46), top = 44, H = top + rows.length * ROW + 6, room = W - left - 4, col = each ? room / Math.max(1, samples.length) : room / Math.max(1, levels.length);
  let from = 0;
  const heads = levels.map((l, i) => { const w = each ? l.of * col : col, x = left + (each ? from : i * col); from += l.of * col; return { ...l, x, w }; });
  const path = (field: string) => { const none = kindOf(dsAll, field) === 'groups' ? isMissing : notRecorded, y = top + rows.findIndex((r) => r.field === field) * ROW + 4; const gone = samples.map((s) => none(dsAll.metadata[s.sample]?.[field]));
    return gone.map((g, j) => { if (!g || gone[j - 1]) return ''; let n = 1; while (gone[j + n]) n++; return `M${(left + j * col).toFixed(2)},${y}h${(n * col).toFixed(2)}v${ROW - 8}h${(-n * col).toFixed(2)}z`; }).join(''); }; // neighbours are one box
  const save = () => download('missing_values.tsv', figureTable([...notes, ['counted', 'samples that pass the filters and belong to the comparison']], ['field', ...levels.flatMap((l) => [`${l.level}: missing`, `${l.level}: samples`])], rows.map((r) => [r.field, ...r.missing.flatMap((m, k) => [m, levels[k].of])])));
  return (
    <Figure title="Missing values by field" name="missing_values" onCsv={save} tools={<Seg value={by} options={[{ value: 'study', label: rowField ? `By ${rowField}` : 'Together' }, { value: 'sample', label: 'Every sample' }]} onChange={setBy} />}
      subtitle={each ? `Every thin line is a sample${rowField ? `, ordered by ${rowField} and group` : ''}. Green is a value, the outlined gaps are missing.` : 'The green part of a box is the share of samples that have a value; the number is how many lack it.'}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} role="img" aria-label={`Missing values: ${rows.map((r) => `${r.field} ${r.missing.reduce((a, b) => a + b, 0)}`).join(', ')}, of ${samplesOf(samples.length)}`} className={W <= PHONE_W ? 'fit-plot' : narrow ? 'fixed' : undefined}>
        {heads.map((h, i) => (!each || h.w > 22) && <g key={h.level}><text x={h.x + h.w / 2} y={i % 2 && h.w < 70 ? 30 : 16} textAnchor="middle" fontSize={11}><title>{h.level}, {samplesOf(h.of)}</title>{fitName(h.level, Math.min(h.w * (h.w < 70 ? 1.7 : 0.95), 2 * (W - h.x - h.w / 2)) / 11)}</text></g>)}
        {rows.map((r, k) => {
          const y = top + k * ROW;
          return <g key={r.field}><text x={left - 8} y={y + 17} textAnchor="end" fontSize={12}>{names[k]}</text>
            {each ? <><rect x={left} y={y + 4} width={room} height={ROW - 8} fill="var(--teal)" /><path d={path(r.field)} fill="var(--panel)" stroke="var(--warn-mark)" strokeWidth={Math.min(1, col / 2)} /></>
              : heads.map((h, i) => { const have = 1 - r.missing[i] / h.of, w = h.w - 4; return <g key={h.level}><title>{`${h.level}: ${r.field} is missing in ${r.missing[i]} of ${h.of} samples`}</title>
                <rect x={h.x + 2} y={y + 3} width={w} height={ROW - 6} fill="var(--panel)" stroke={r.missing[i] ? 'var(--warn-mark)' : 'var(--teal)'} />{have > 0 && <rect x={h.x + 2} y={y + 3} width={w * have} height={ROW - 6} fill="var(--teal-soft)" stroke="var(--teal)" />}
                <text x={h.x + h.w / 2} y={y + 17} textAnchor="middle" fontSize={11} fontWeight={r.missing[i] ? 700 : 400}>{r.missing[i]}</text></g>; })}</g>;
        })}
        {each && heads.slice(1).map((h) => <line key={h.level} x1={h.x} x2={h.x} y1={top} y2={H - 4} stroke="var(--ink)" />)}
      </svg>
    </Figure>
  );
}

/** Which of the chosen fields are missing in the same samples. */
function Together({ ctx, count, fields, notes }: { ctx: Ctx; count: Count; fields: string[]; notes: Note[] }) {
  const sets = useMemo(() => fields.map((f) => ({ id: f, name: f, members: new Set(count.samples.filter((r) => r.fate === 'missing' && r.lacks.includes(f)).map((r) => r.sample)) })).filter((s) => s.members.size), [count, fields.join('\n')]);
  if (sets.length < 2) return null;
  return (
    <details className="about"><summary>Which fields are missing in the same samples?</summary><div>
      <Overlap ctx={ctx} name="missing_together" title="Fields without a value" subtitle="Each set holds the samples that lack one of the fields you chose." sets={sets} noun={(n) => (n === 1 ? 'sample' : 'samples')} notes={notes} empty="No sample lacks any of these fields." plain />
    </div></details>
  );
}

/** One line for pages that show a result: how many samples the model in use has, and what it lost. Nothing when it lost nothing. */
export function SamplesNotice({ ctx, children }: { ctx: Ctx; children?: ReactNode }) {
  const { dsAll, ds, proc, st } = ctx, { count } = useCount(ctx, null), field = useRowField(ctx);
  if (!possible(ctx)) return null;
  const whole = tally(count, st, WHOLE), rows = tallyBy(count, dsAll, st, field), notes = lossNotes(count, rows, whole, losses(count, rows, whole, ds, proc, st.design?.enabled ? st.design.block : ''), dsAll, st, field);
  if (!whole.n.missing || !notes.length) return null;
  return <div className="note info"><b>{whole.n.used} of {samplesOf(whole.eligible)} are in this model.</b> {notes.filter((n) => n.id !== 'subject').map((n) => n.text).join(' ')} <button type="button" className="link-btn" onClick={() => ctx.goto('check')}>See how many samples can be analysed</button>{children}</div>;
}
