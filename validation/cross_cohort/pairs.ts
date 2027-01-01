// Penalised regression within a study, from one study to another and with one study left out, on the taxa that every study shares:
// the first code of MADAME for this, kept as a second route to the numbers of lib/ml/crossStudy. The page uses only the latter.
import { crossValidate, trainTest, type MLOptions } from '../../app/src/lib/methods/ml';
import { harmonise, studyEffects, type Study } from '../../app/src/lib/methods/meta';
import type { Settings } from '../../app/src/lib/core/types';
import { reportProgress, subProgress } from '../../app/src/lib/progress';

export async function crossPairs(a: { studies: Study[]; settings: Settings; rank: string; opts: MLOptions }) {
  const eff = a.studies.map((s) => studyEffects(s, { ...a.settings, minPrevalence: 0, minRelAbundance: 0, minCount:0, varDrop:0 }, 'clr'));
  a.studies.forEach((s, i) => {
    if (s.a === s.b) throw Error(`${s.name}: choose two different groups.`);
    if (Math.min(eff[i].nA, eff[i].nB) < a.opts.folds) throw Error(`${s.name} has ${eff[i].nA} and ${eff[i].nB} usable samples in its groups; ${a.opts.folds} folds need at least ${a.opts.folds} in each.`);
  });
  const groups = harmonise(eff, a.rank).filter((g) => g.members.every((m) => m !== null));
  if(!groups.length) throw Error('No unambiguous features are shared across studies.');
  const data = eff.map((e, s) => {
    const idx = [...e.idxA, ...e.idxB];
    return { rel: idx.map((j) => Float64Array.from(groups.map((g) => e.proc.rel[g.members[s]!][j]))), y: idx.map((j) => (e.idxB.includes(j) ? 1 : 0)) };
  });
  // a sample in two studies would be trained on and tested on
  const profiles = data.map((d) => new Set(d.rel.map((r) => r.join())));
  const shared = profiles.reduce((n, own, x) => n + [...own].filter((r) => profiles.some((other, b) => b < x && other.has(r))).length, 0);
  const k = eff.length;
  // DeLong intervals: valid for a transfer and for leave-one-study-out (separate test samples), approximate on the diagonal
  const fits = Array.from({ length: k }, () => new Array<ReturnType<typeof trainTest>['auc']>(k));
  for (let x = 0; x < k; x++) {
    fits[x][x] = (await subProgress(x / (k + 1), (x + 0.7) / (k + 1), () => crossValidate(data[x].rel, data[x].y, a.opts))).auc;
    for (let b = 0; b < k; b++) if (x !== b) fits[x][b] = trainTest(data[x].rel, data[x].y, data[b].rel, data[b].y, a.opts).auc;
    reportProgress((x + 1) / (k + 1));
  }
  const left = eff.map((_, b) => {
    const tr = data.filter((_, s) => s !== b);
    return trainTest(tr.flatMap((d) => d.rel), tr.flatMap((d) => d.y), data[b].rel, data[b].y, a.opts).auc;
  });
  return {
    names: eff.map((e) => e.study), n: eff.map((e): [number, number] => [e.nA, e.nB]), features: groups.length, shared,
    auc: fits.map((r) => r.map((f) => f.auc)), ci: fits.map((r) => r.map((f) => f.ci)),
    loso: left.map((f) => f.auc), losoCi: left.map((f) => f.ci),
  };
}
