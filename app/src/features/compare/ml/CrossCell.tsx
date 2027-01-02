// One square of the matrix in detail: who was trained on and tested, what to be careful about, and the charts of the test.
import { useMemo, type RefObject } from 'react';
import type { Ctx } from '../../../app/context';
import { download } from '../../../lib/io/export';
import { figureTable, type Note } from '../../../lib/io/figureTable';
import type { CrossCell, CrossOutput } from '../../../lib/ml/crossStudy';
import type { ModelId } from '../../../lib/ml/types';
import { Calibration } from '../../review/Profiles';
import { CrossTop } from './CrossTaxa';
import { cellTitle, crossNotes, panelText, trainName, wordsOf } from './CrossText';
import { calibrationGroups, meanProb } from './curves';
import { ComparedCurves, ConfusionTable, PredictionStrips, type Classes, type Line } from './figures';
import { METRICS, modelInfo } from './models';
import { ChosenTable } from './Parameters';
import { num, range, ridgeText, times } from './sentences';

export function CellDetails({ ctx, out, cell: c, model, card }: { ctx: Ctx; out: CrossOutput; cell: CrossCell; model: ModelId; card: RefObject<HTMLDivElement> }) {
  const say = wordsOf(out), t = out.studies[c.test], within = c.scheme === 'within', run = c.runs.find((r) => r.id === model), ok = !!run && !run.error;
  const classes: Classes = { y: t.y, names: [t.a, t.b], colours: [ctx.groupColor(ctx.st.groupA), ctx.groupColor(ctx.st.groupB)] };
  const lines = useMemo(() => c.runs.filter((r) => !r.error).map((r): Line => { const m = modelInfo(r.id)!; return { id: r.id, name: m.name, colour: m.colour, dash: m.dash, prob: r.prob, metrics: c.metrics[r.id]! }; }), [c]);
  const line = lines.find((l) => l.id === model), pred = useMemo(() => (line ? meanProb(line.prob) : []), [line]), groups = useMemo(() => calibrationGroups(pred, t.y), [pred, t.y]);
  const title = cellTitle(out, c), common: Note[] = [['test', title], ...crossNotes(out)], notes: Note[] = [['model', modelInfo(model)!.name], ...common];
  const cuts = new Set(run?.folds.map((f) => f.threshold)), cut = cuts.size === 1 ? [...cuts][0] : NaN, share = c.nTest[1] / (c.nTest[0] + c.nTest[1]), label = run?.calibrated === 'platt' ? 'by Platt scaling, fitted on training samples' : 'given by the model itself';
  const open = (s: string) => { ctx.focus('samples', s); ctx.goto('samples'); };
  return (
    <div className="card" data-closed ref={card}>
      <h2>{title}</h2>
      <p className="lede">{within ? <>Every sample of {t.name} was predicted {say('by models that learned from other samples of the same study. This is not a test on another study, and is often better than one.')}</>
        : <>The model learned from {times(c.nTrain[0] + c.nTrain[1], 'sample')} of {trainName(out, c)} and was then asked about {times(c.nTest[0] + c.nTest[1], 'sample')} of {t.name}, which it had never seen.</>}</p>
      <div className="stats">
        {!within && <div className="stat"><b>{c.nTrain[1]} + {c.nTrain[0]}</b><span>training samples: {t.b} + {t.a}</span></div>}
        <div className="stat"><b>{c.nTest[1]} + {c.nTest[0]}</b><span>{within ? 'samples' : 'test samples'}: {t.b} + {t.a}</span></div>
        <div className="stat"><b>{within ? 'per fold' : c.panel.taxa.length}</b><span>{within ? 'taxa are chosen in each training fold' : <>taxa offered to the model; {c.panel.zero.length} of them have no read in {t.name}</>}</span></div>
        {line && <div className="stat"><b>{num(line.metrics.auroc.value, 2)}</b><span>AUROC of {line.name}, 95% interval {range(line.metrics.auroc.ci, 2)}</span></div>}
      </div>
      {c.warnings.length > 0 && <div className="note" role="note">{c.warnings.length === 1 ? c.warnings[0] : <ul className="cross-notes">{c.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}</div>}
      {c.error && <p className="note" role="alert">Not calculated: {c.error}</p>}
      {run?.error && <p className="note" role="alert">{modelInfo(model)!.name} failed here: {run.error}</p>}
      {!within && !c.error && <details className="choices"><summary><b>Taxa of this model</b> <span className="muted">{c.panel.taxa.length} offered, {c.panel.rare.length + c.panel.untrained.length} not offered</span></summary>
        <p className="small">Rule: {panelText(out.options)}.</p>
        <div className="scroll"><table className="data" data-nosort><thead><tr><th>Taxa</th><th>Number</th><th>What happens</th></tr></thead><tbody>
          <tr><td>Offered, with reads in {t.name}</td><td>{c.panel.taxa.length - c.panel.zero.length - c.panel.absent.length - c.panel.unclear.length}</td><td>used as measured</td></tr>
          <tr><td>Offered, without a read in any sample of {t.name}</td><td>{c.panel.zero.length}</td><td>zero, as measured</td></tr>
          <tr><td>Offered, without a row in the table of {t.name}</td><td>{c.panel.absent.length}</td><td>taken as zero, although nothing is known</td></tr>
          {c.panel.unclear.length > 0 && <tr><td>Offered, several rows with this name in {t.name}</td><td>{c.panel.unclear.length}</td><td>taken as zero, because the rows cannot be told apart</td></tr>}
          <tr><td>{out.options.panel === 'shared' ? say('Not found in every study, or too scarce in the training samples') : 'Too rare or too scarce in the training samples'}</td><td>{c.panel.rare.length}</td><td>not offered</td></tr>
          <tr><td>{say('Without a row in the table of a training study')}</td><td>{c.panel.untrained.length}</td><td>not offered</td></tr>
        </tbody></table></div>
        <p className="small muted">A taxon without a row was never seen, was named differently by another profiler, or was removed before the table was published. The table does not say which.</p></details>}
      {ok && line && <>
        <div className="grid2 sub">
          <ComparedCurves lines={lines} classes={classes} kind="roc" notes={common} name="ml_cross" />
          <ComparedCurves lines={lines} classes={classes} kind="pr" notes={common} name="ml_cross" />
          <PredictionStrips line={line} pred={pred} samples={t.samples} classes={classes} cut={cut} notes={notes} label={label} onPick={open} />
          <CrossTop ctx={ctx} out={out} run={run} groups={[t.a, t.b]} notes={notes} repeated={run.folds.length > 1} />
          <ConfusionTable call={run.call} classes={classes} notes={notes} name={line.name} how={cuts.size === 1 ? `Called ${t.b} from a probability of ${num(cut, 2)}, fixed before the test.` : `Called ${t.b} at the cut with the best balanced accuracy in each training set.`} />
          <Calibration pred={pred} y={t.y} name="ml_cross_calibration" title="Are the probabilities right here?" points={groups}
            lead={`Each point is a group of samples with similar predictions. On the dashed line the predicted and the observed share agree. Brier score ${num(line.metrics.brier.value)}, against ${num(share * (1 - share))} for always naming the share of ${t.b} in ${t.name} (lower is better).`}
            foot={say`${ridgeText(run)}Probabilities ${label}. Another study often has another share of ${t.b}, which shifts all points up or down.`}
            save={() => download('ml_cross_calibration.tsv', figureTable([['figure', 'Calibration'], ...notes, ['probability', label], ['interval', '95% Wilson score interval of the observed share']], ['group', 'samples', 'from', 'to', 'predicted', 'observed', 'low', 'high'], groups.map((g, k) => [k + 1, g.n, g.from, g.to, g.prob, g.rate, ...g.ci])))} />
        </div>
        <details className="choices"><summary><b>What training chose</b> <span className="muted">parameters of {lines.length === 1 ? 'this model' : `${lines.length} models`}{within && `, in ${times(run.folds.length, 'training set')}`}</span></summary><ChosenTable runs={c.runs.filter((r) => !r.error)} params={out.options.params} /></details>
        <details className="choices"><summary><b>All measures</b> <span className="muted">of {lines.length === 1 ? 'this model' : `${lines.length} models`} in this test</span></summary>
          <div className="scroll"><table className="data"><thead><tr><th>Model</th>{METRICS.map((m) => <th key={m.id} title={m.what}>{m.label}</th>)}</tr></thead><tbody>{lines.map((l) => <tr key={l.id}><td><b>{l.name}</b></td>{METRICS.map((m) => <td key={m.id}>{num(l.metrics[m.id].value)}<br /><span className="small muted">{range(l.metrics[m.id].ci, 2)}</span></td>)}</tr>)}</tbody></table></div></details>
      </>}
    </div>
  );
}
