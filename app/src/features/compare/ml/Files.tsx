// The record of a comparison: every number as a table, the settings as JSON, scripts that repeat it elsewhere, and a text for a paper.
import { useState } from 'react';
import type { Ctx } from '../../../app/context';
import { download } from '../../../lib/io/export';
import { figureTable, type Note } from '../../../lib/io/figureTable';
import { evaluationTables, manifest } from '../../../lib/ml/evaluate';
import type { Evaluation } from '../../../lib/ml/types';
import { stability } from '../../../lib/ml/stability';
import { announce } from '../../../lib/announce';
import { About } from '../../../ui';
import { CopyButton } from '../../../ui/CopyButton';
import { MEASURES, measureFor } from './agreement';
import { modelInfo } from './models';
import { reportText } from './report';
import { designOf, type Base, type Comparison } from './setup';

type TableId = keyof ReturnType<typeof evaluationTables>;
const TABLES: { id: TableId | 'stability'; label: string }[] = [
  { id: 'models', label: 'Measures' }, { id: 'differences', label: 'Differences' }, { id: 'splits', label: 'Folds, with every sample' }, { id: 'predictions', label: 'Predictions' }, { id: 'confusion', label: 'Right and wrong calls' },
  { id: 'roc', label: 'ROC curves' }, { id: 'precisionRecall', label: 'Precision and recall' }, { id: 'features', label: 'Weights and importance' }, { id: 'stability', label: 'Stability of the taxa' }, { id: 'settings', label: 'Chosen settings' }];

export default function Files({ ctx, base, cmp, e, notes }: { ctx: Ctx; base: Base; cmp: Comparison; e: Evaluation; notes: Note[] }) {
  const { setup, check, options } = cmp, groups: [string, string] = [ctx.contrast.a, ctx.contrast.b], [busy, setBusy] = useState(false), [failed, setFailed] = useState('');
  const table = (id: TableId | 'stability') => {
    if (id !== 'stability') return evaluationTables(e, groups)[id];
    return { head: ['model', 'ranked by', 'feature', 'share of fits that used it', 'median rank', 'rank quartile 1', 'rank quartile 3', 'median weight or importance', 'points to', 'share with that sign'], rows: e.runs.filter((r) => !r.error).flatMap((r) => { const by = measureFor(r, 'own'); return stability(r, { by }).map((s) => [modelInfo(r.id)!.name, by ? MEASURES[by] : 'nothing', s.feature, s.selected, s.medianRank, s.rankQ1, s.rankQ3, s.median, s.sign ? groups[s.sign > 0 ? 1 : 0] : 'no sign', s.direction]); }) };
  };
  const save = (id: TableId | 'stability') => { const t = table(id); download(`ml_${id}.tsv`, figureTable([['table', TABLES.find((x) => x.id === id)!.label], ...notes], t.head, t.rows)); };
  const record = async () => {
    const { LEARNERS } = await import('../../../lib/ml/learners'), st = ctx.st;
    return manifest(e, e.runs.map((r) => LEARNERS[r.id]), options, { evaluations: cmp.tried, software: `MADAME ${__APP_VERSION__} (${__REVISION__})`, groups, subjectField: base.block || undefined, studyField: e.plan.scheme === 'study' ? check.study : undefined,
      selection: { data: ctx.ds.name, field: st.groupField, rank: st.rank, minimumDepth: st.minDepth, filters: st.filters ?? [], excluded: st.excluded ?? [], samplesInTheFile: ctx.dsAll.samples.length, samplesUsed: e.samples.length, leftOut: [base.leftOut, check.lost ? `${check.lost} samples without a value for ${check.study}` : ''].filter(Boolean), failed: e.runs.filter((r) => r.error).map((r) => ({ model: r.id, why: r.error })) } });
  };
  const attempt = (work: () => Promise<void>) => { setBusy(true); setFailed(''); work().catch((x) => setFailed((x as Error).message)).finally(() => setBusy(false)); };
  const settings = () => attempt(async () => download('ml_settings.json', JSON.stringify(await record(), null, 1), 'application/json'));
  const scripts = () => attempt(async () => {
    const [{ zipSync, strToU8 }, { mlScripts, mlScriptTables }] = await Promise.all([import('fflate'), import('../../../lib/io/mlScripts')]), ran = e.runs.filter((r) => !r.error).map((r) => r.id);
    const s = mlScripts({ models: ran, options: { prep: e.prep, classWeight: setup.classWeight, threshold: options.threshold!, calibration: setup.calibration, tuneBy: setup.tuneBy, params: options.params }, seed: setup.seed });
    const files: Record<string, string> = { 'compare_models.R': s.R, 'compare_models.py': s.Python, ...mlScriptTables(designOf(base, check.at), e, groups), 'madame_ml_settings.json': JSON.stringify(await record(), null, 1) };
    download('ml_scripts.zip', new Blob([zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), { level: 6 }) as BlobPart], { type: 'application/zip' }));
    announce('Downloaded the scripts');
  });
  const text = reportText(ctx, base, cmp, e);
  return (
    <div className="card" data-closed>
      <h2>Files and text for your paper</h2>
      <p className="lede">Everything behind the numbers above. Each table names the groups, the filters, the splits and the seed.</p>
      <div className="row">{TABLES.map((t) => <button key={t.id} type="button" className="btn small" onClick={() => save(t.id)}>{t.label} (TSV)</button>)}<button type="button" className="btn small" disabled={busy} onClick={settings}>All settings (JSON)</button></div>
      <h3>Repeat it in R or Python</h3>
      <p className="small">The ZIP has a script for R (glmnet, randomForest, e1071, pROC) and one for Python (scikit-learn), with your table and the same training and test samples. Their results are close to these, not identical: they are other programs, with other random numbers. Gradient boosting is in the Python script only.</p>
      <div className="row"><button type="button" className="btn small" disabled={busy} onClick={scripts}>Scripts and tables (ZIP)</button></div>
      {failed && <p className="note" role="alert">The file could not be made: {failed}</p>}
      <About title="Text for your paper"><p>{text}</p><CopyButton text={text} className="btn small">Copy the text</CopyButton></About>
    </div>
  );
}
