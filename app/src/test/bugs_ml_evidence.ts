// The part "Machine learning" in the evidence for one finding: every case has its own word, and none of them is a zero or a score.
import assert from 'node:assert/strict';
import { inLeftOut, inModels } from '../features/compare/ml/taxonEvidence';
import type { CrossOutput } from '../lib/ml/crossStudy';
import type { Evaluation, FoldFit, ModelId, ModelRun } from '../lib/ml/types';

const fold = (features: string[], values: number[], kind: 'weights' | 'native' | 'permutation' = 'weights'): FoldFit => ({ repeat: 0, split: 0, features, tuned: {}, threshold: 0.5, [kind]: values });
const run = (id: ModelId, folds: FoldFit[], error = ''): ModelRun => ({ id, name: id, scale: 'probability', score: [], prob: [], calibrated: 'none', call: [], folds, fitMs: 0, predictMs: 0, error });
const e = { taxa: 5, runs: [
  run('lasso', [fold(['A', 'B', 'C'], [2, 0, 0]), fold(['A', 'B', 'C'], [1, 0.1, 0]), fold(['A', 'B'], [1.5, 0])]),
  run('ridge', [fold(['A', 'B', 'C'], [-2, 1, 0.5]), fold(['A', 'B', 'C'], [-1, 1.5, 0.5]), fold(['A', 'B'], [-2, 1])]),
  run('svm_rbf', [fold(['A', 'B', 'C'], [], 'native'), fold(['A', 'B', 'C'], [], 'native')].map(({ native: _, ...f }) => f)),
  run('forest', [], 'failed'),
] } as unknown as Evaluation;
const top = { kind: 'top', n: 2 } as const, words = (taxon: string | undefined, dir: 'up' | 'down' = 'up') => inModels(e, taxon, dir, top, 'own').map((l) => l.word);

assert.deepEqual(words('A'), ['supports', 'tested without support', 'not available', 'not available'], 'the weight of ridge points to the other group');
assert.deepEqual(words('A', 'down'), ['tested without support', 'supports', 'not available', 'not available']);
assert.deepEqual(words('B'), ['tested without support', 'supports', 'not available', 'not available'], 'a median weight of zero is not among the most important');
assert.deepEqual(words('C').slice(0, 2), ['not selected', 'tested without support'], 'never a weight is another word than a small one');
assert.deepEqual(words('D').slice(0, 3), ['filtered', 'filtered', 'filtered'], 'a taxon that no training set offered');
assert.deepEqual(words(undefined).slice(0, 2), ['not available', 'not available'], 'a name that the table of the models does not have');
const [a] = inModels(e, 'A', 'up', top, 'own'), [b] = inModels(e, 'B', 'up', top, 'own');
assert.deepEqual([a.selected, a.top, a.rank, a.sign], ['3 of 3', '3 of 3', '1 of 3', 1]);
assert.equal(b.selected, '1 of 3');
assert.match(inModels(e, 'A', 'up', { kind: 'frequency', min: 0.5 }, 'own')[1].why!, /selects none/, 'a model that keeps everything has no answer to a rule about keeping');
console.log('ok  compared models: one word per model, with its counts');

const cell = (test: number, runs: ModelRun[], rare: number[] = [], untrained: number[] = []) => ({ scheme: 'loso', test, train: [], runs, panel: { taxa: [], rare, untrained, zero: [], absent: [], unclear: [] } });
const out = { taxa: ['A', 'B', 'C', 'D', 'E'], studies: ['North', 'South', 'East'].map((name) => ({ name })), cells: [
  cell(0, [run('lasso', [fold(['A', 'B', 'C'], [1, 0, 1])])], [3], [4]), cell(1, [run('lasso', [fold(['A', 'B', 'C'], [1, 0, 0])])], [3], [4]), cell(2, [run('lasso', [fold(['B', 'C'], [0, 0])])], [0, 3], [4]),
], options: { unit: 'study' } } as unknown as CrossOutput;
const left = (taxon: string, dir: 'up' | 'down' = 'up') => inLeftOut(out, taxon, dir)[0];
assert.deepEqual([left('A').word, left('A').selected, left('A').why], ['supports', '2 of 2', 'not offered without East'], 'a model that was not offered it does not count as a no');
assert.equal(left('A', 'down').word, 'tested without support');
assert.deepEqual([left('B').word, left('B').selected], ['not selected', '0 of 3']);
assert.deepEqual([left('C').word, left('C').selected, left('C').why], ['tested without support', '1 of 3', 'not without South and East']);
assert.deepEqual([left('D').word, left('E').word, left('Z').word], ['filtered', 'not available', 'not available']);
assert.deepEqual(inLeftOut({ ...out, cells: [] }, 'A', 'up'), [], 'a run without left-out studies says nothing');
console.log('ok  models trained without one study: selected, not selected, never offered and no row are four things');
