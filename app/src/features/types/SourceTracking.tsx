// Microbial source tracking with FEAST (Shenhav et al. 2019; own version, written from the article): what fraction of each sink
// community comes from each source (or from an unknown source)? E.g. reagent blanks → samples (contamination),
// mother's skin/vagina/stool → infant gut, soil/water → host.
import { levelsOf } from '../../lib/core/defaults';
import { openTutorial } from '../data/tutorials';
import { MissingInput, NoCounts } from '../integrate/MissingInput';
import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { categoricalFields } from '../../lib/core/process';
import { median } from '../../lib/stats/stats';
import { download, toTsv } from '../../lib/io/export';
import { widest } from '../explore/chart';
import { Hint, About, Field, Figure, OTHER_COLOR, TAXON_COLORS, TaskProgress, esc, fmtPct, hideTip, showTip, trunc, AllNone, RunButton, PHONE_W, useNarrow, shade } from '../../ui';
import { idOf, useTask } from '../../workers/useTask';

export default function SourceTracking({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { ds, proc } = ctx;
  const cats = categoricalFields(ds);
  const guess = cats.find((f) => /sample_type|source|sink|type|env|body|site/i.test(f)) ?? cats[0] ?? '';
  // kept is only what the user chose: null, and what these data do not have, is the guess
  const [ownField, setField] = useKept<string | null>('source tracking field', null);
  const field = ownField !== null && cats.includes(ownField) ? ownField : guess;
  const levels = useMemo(() => levelsOf(ds, field, proc.samples), [proc, ds, field]);
  const likely = levels.filter((l) => /blank|control|negative|kit|source|mother|soil/i.test(l)).slice(0, 3);
  // a group is never both: its samples would be explained by themselves
  const sinkOf = (src: string[]) => { const free = levels.filter((l) => !src.includes(l)); return free.find((l) => /^sample$|sink|infant|stool|gut/i.test(l)) ?? free[0] ?? ''; };
  const [ownSrc, setSrcLv] = useKept<string[] | null>('source tracking sources', null, Array.isArray);
  const [ownSink, setSinkLv] = useKept<string | null>('source tracking sink', null);
  const srcLv = ownSrc?.every((l) => levels.includes(l)) ? ownSrc : likely;
  // without a choice the sink is the one that goes with the likely sources, so it does not move when a source is added or removed
  const sinkLv = [ownSink, sinkOf(likely)].find((l) => l === '' || (l && levels.includes(l) && !srcLv.includes(l))) ?? sinkOf(srcLv);
  const sources = proc.samples.map((s, j) => j).filter((j) => srcLv.includes(ds.metadata[proc.samples[j]]?.[field] ?? ''));
  const sinks = proc.samples.map((s, j) => j).filter((j) => (ds.metadata[proc.samples[j]]?.[field] ?? '') === sinkLv);
  // FEAST works on raw counts: use the analysed samples' feature-level counts
  const task = useTask('feast', () => {
    if (!sources.length || !sinks.length) return null;
    const idx = proc.samples.map((s) => ds.samples.indexOf(s));
    const counts = ds.counts.map((r) => idx.map((j) => Math.round(r[j])));
    return { counts, sources, sinks, seed: 1 };
  }, JSON.stringify([idOf(ds), idOf(proc), field, srcLv, sinkLv]), { auto: false, cache: true });
  const res = task.data;
  // aggregate per source level (field value)
  const agg = useMemo(() => {
    if (!res) return null;
    const lvls = srcLv;
    return res.map((row) => {
      const by = lvls.map((l) => sources.reduce((s, j, k) => s + ((ds.metadata[proc.samples[j]]?.[field] ?? '') === l ? row[k] : 0), 0));
      return { by, unknown: row[sources.length] };
    });
  }, [res, srcLv, sources, ds, proc, field]);
  const names = agg ? sinks.map((j) => trunc(proc.samples[j], narrow ? 16 : 22)) : [];
  const rowH = 17, ml = 12 + widest(names), W = narrow ? PHONE_W : 660, H = 4 + names.length * rowH + 24;
  const sx = (v: number) => ml + v * (W - ml - 16);
  const parts = agg ? [...srcLv.map((l, t) => ({ name: l, color: shade(TAXON_COLORS, t), v: agg.map((a) => a.by[t]) })), { name: 'Unknown', color: OTHER_COLOR, v: agg.map((a) => a.unknown) }] : [];
  const example = () => void ctx.requestWorkspace(openTutorial('lowbiomass', 'sources'));
  if (ds.isRelative) return <NoCounts ctx={ctx} example={example} />;
  if (!cats.length) return <MissingInput title="Sample groups are missing" why="This analysis needs a metadata field that says what each sample is, such as blank, environment or gut."
    load={{ label: 'Load metadata', go: () => ctx.goto('data') }} onExample={example} format={['meta']} />;
  return (
    <>
      <div className="card">
        <h2>Choose sources and sinks</h2>
        <p className="lede">You get the share of each <b>sink</b> sample that comes from each <b>source</b>, plus an unknown source. <Hint label="Example">In the example the sources are blanks, so the shares show how much of each sample is contamination.</Hint></p>
        <div className="fields">
          <Field label="Metadata field"><select value={field} onChange={(e) => { setField(e.target.value); if (ownSrc) setSrcLv(null); if (ownSink !== null) setSinkLv(null); }}>{cats.map((f) => <option key={f} value={f}>{f}</option>)}</select></Field>
          <div className="field wide">
            <span className="lbl" id="feast-sources">Sources <AllNone onAll={() => setSrcLv(levels.filter((l) => l !== sinkLv))} onNone={() => setSrcLv([])} /></span>
            <div className="taglist" style={{ minHeight: 36, alignItems: 'center' }} role="group" aria-labelledby="feast-sources">{levels.map((l) => <button key={l} type="button" className={'chip' + (srcLv.includes(l) ? ' on' : '')} aria-pressed={srcLv.includes(l)} disabled={l === sinkLv} title={l === sinkLv ? 'These samples are the sinks' : undefined} onClick={() => setSrcLv(srcLv.includes(l) ? srcLv.filter((x) => x !== l) : [...srcLv, l])}>{l}</button>)}</div>
          </div>
          <Field label="Sinks"><select value={sinkLv} onChange={(e) => setSinkLv(e.target.value)}><option value="">choose…</option>{levels.filter((l) => !srcLv.includes(l)).map((l) => <option key={l} value={l}>{l}</option>)}</select></Field>
        </div>
        <div className="row">
          <RunButton className="btn primary" task={task} disabled={!sources.length || !sinks.length}>Estimate source contributions ({sources.length} source sample{sources.length === 1 ? '' : 's'}, {sinks.length} sink{sinks.length === 1 ? '' : 's'})</RunButton>
          <button className="btn" onClick={example}>Try an example</button>
        </div>
        {task.busy && <TaskProgress label={`FEAST for ${sinks.length} sink${sinks.length === 1 ? '' : 's'}`} progress={task.progress} />}
        {task.error && <div className="note">{task.error}</div>}
        <About>
          <p>Uses the FEAST model (Shenhav et al. 2019) on raw counts. MADAME has its own version, written from the article, so results can differ from the R package. On ten known mixtures it was about as close to the truth as the package. Sources and sinks are chosen from a metadata field.</p>
          <p>The share of the unknown source is a cautious estimate: it is too low when the missing source resembles one that you listed.</p>
          <p>Typical uses: reagent and extraction blanks as sources of the samples (how much of each sample is contamination?), mothers' body sites as sources of the infant gut, and the environment as a source of the host.</p>
        </About>
      </div>
      {agg && (
        <div className="card">
          <Figure title="Source contributions per sink" name="feast_contributions"
            subtitle={<>Share of each sink sample that comes from each source group (sum over its source samples) and from an unknown source.</>}
            onCsv={() => download('feast_proportions.tsv', toTsv(['sink', ...srcLv, 'Unknown'], sinks.map((j, k) => [proc.samples[j], ...agg[k].by, agg[k].unknown])))}>
            <div className="split">
              <div>
                <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Source contributions">
                  {agg.map((_, k) => {
                    let acc = 0;
                    const yy = 4 + k * rowH;
                    return <g key={k}><text x={ml - 6} y={yy + 12} textAnchor="end" fontSize={11}>{names[k]}</text>
                      {parts.map((p) => { const x0 = sx(acc); acc += p.v[k]; return p.v[k] > 0 && <rect key={p.name} x={x0} y={yy} width={sx(acc) - x0} height={rowH - 2} fill={p.color} onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[sinks[k]])}</b><br>${esc(p.name)}: ${fmtPct(p.v[k])}`)} onMouseLeave={hideTip} />; })}</g>;
                  })}
                  {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t} className="axis"><text x={sx(t)} y={H - 5} textAnchor="middle">{t * 100}%</text></g>)}
                </svg>
                <div className="legend">{parts.map((p) => <span key={p.name}><i style={{ background: p.color }} />{p.name}</span>)}</div>
              </div>
              <table className="data">
                <thead><tr><th>Source</th><th>Median share</th><th>Largest share</th></tr></thead>
                <tbody>{parts.map((p) => <tr key={p.name}><td>{p.name}</td><td>{fmtPct(median(p.v))}</td><td>{fmtPct(Math.max(...p.v))}</td></tr>)}</tbody>
              </table>
            </div>
          </Figure>
        </div>
      )}
    </>
  );
}
