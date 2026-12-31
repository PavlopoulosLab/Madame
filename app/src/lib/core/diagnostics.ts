import type { Processed, Dataset, Settings } from './types';
import type { Design } from '../stats/lm';
import { isMissing } from './missing';
import { SUBJECT_ID, repeatedSubjects, repeatsNote } from './repeats';
import { mean, variance, tTwoSided, welchT } from '../stats/stats';

export { SUBJECT_ID };

/** what a point is about, so that a page can leave out what it already says elsewhere */
export type PointKind = 'missing' | 'dropped' | 'choose' | 'small' | 'uneven' | 'depth' | 'repeats' | 'relative' | 'sparse';

/** Read depths of two groups that differ enough to produce false calls by themselves: in simulated tables without any effect, 12.5% had
 * a consensus call at 1.5-fold and 66.5% at twofold (validation/consensus_benchmark). */
export const unevenDepth = (a: number, b: number) => Math.max(a, b) > 1.5 * Math.min(a, b);

export function diagnostics({proc, ds, st, idxA, idxB, design}: { proc: Processed; ds: Dataset; st: Settings; idxA: number[]; idxB: number[]; design: {d: Design} | null }) {
  const points: { kind: PointKind; text: string }[] = [];
  const add = (kind: PointKind, text: string) => points.push({ kind, text });
  const disjointFields: string[] = [];
  const n = Math.min(idxA.length, idxB.length);
  const indices = design ? design.d.samples : [...idxA, ...idxB];
  const samples = indices.map(j => proc.samples[j]);
  const valueOf = (f: string, j: number) => { const v = ds.metadata[proc.samples[j]]?.[f]; return isMissing(v) ? '' : v.trim(); };
  const valuesOf = (f: string, idx: number[]) => idx.map(j => valueOf(f, j)).filter(Boolean);
  const main = st.design?.enabled ? st.design.main || st.groupField : st.groupField;
  const missing = main ? proc.samples.filter(s => isMissing(ds.metadata[s]?.[main])).length : 0; // no field chosen: nothing can be missing
  if (main && missing) add('missing', missing + ' retained samples lack a value for ' + main + '. Check group assignments.');
  if (design?.d.dropped) add('dropped', design.d.dropped + ' samples omitted from the model for missing values.');
  if (!st.design?.enabled) {
    if (!st.groupField || st.groupA === st.groupB || n < 2) add('choose', 'Choose two different groups with at least two observations each.');
    else {
      if (n < 6) add('small', 'The smaller group has fewer than six samples. Check precision and study power.');
      if (Math.max(idxA.length, idxB.length) > 3*n) add('uneven', 'Group sizes differ by more than threefold. Review outliers and uncertainty.');
      if (!proc.isRelative) {
        const a = mean(idxA.map(i => proc.depth[i])), b = mean(idxB.map(i => proc.depth[i]));
        if (unevenDepth(a,b)) add('depth', 'Mean retained depth differs by more than 1.5-fold between groups. In sparse tables this alone can produce false calls, most of all of rare taxa. Repeat the test on a table that was rarefied to even depth before loading.');
      }
    }
  }
  const repeats = repeatedSubjects(ds, samples, main);
  // a block needs subjects with samples on both sides; otherwise the model cannot tell subjects from groups
  if (repeats && !(repeats.crossed && st.design?.enabled && st.design.block === repeats.field)) add('repeats', 'Repeated IDs in ' + repeats.field + '. ' + (!repeats.crossed
    ? repeatsNote(repeats) + ' Keep one sample per subject.'
    : st.design?.enabled ? 'Model it as the block or use one sample per subject.' : 'Review pairing and consider a subject block.'));
  // the two groups being contrasted; a numeric variable of interest has none, nor has a design that cannot be fitted
  const inModel = design ? design.d.terms.map(t => t.name) : [main];
  const [left, right] = !st.design?.enabled ? [idxA, idxB] : design?.d.terms[0].type !== 'categorical' ? [[], []]
    : [st.groupA, st.groupB].map(level => indices.filter(j => ds.metadata[proc.samples[j]]?.[main] === level));
  if (st.groupField && st.groupA !== st.groupB && Math.min(left.length, right.length) >= 2) {
    for (const f of ds.metaFields.filter(f => !inModel.includes(f) && f !== repeats?.field)) {
      const a = valuesOf(f, left), b = valuesOf(f, right), levels = new Set([...a, ...b]).size;
      // a field recorded in one group only (tumour stage) says nothing about overlap
      if (!a.length || !b.length || levels > Math.min(20, (a.length + b.length)/2) || b.some(x => a.includes(x))) continue;
      disjointFields.push(f);
    }
  }
  const names = disjointFields.length > 1 ? disjointFields.slice(0, -1).join(', ') + ' and ' + disjointFields[disjointFields.length - 1] : disjointFields[0];
  const confounding = names ? `The groups share no value of ${names}. ${disjointFields.length > 1 ? 'Each' : 'It'} may simply describe the groups, for example the type of a diagnosis, and does not by itself show a batch effect. If ${disjointFields.length > 1 ? 'one' : 'it'} is a batch, a centre or another technical variable, its effect cannot be separated from that of the groups.` : null;
  if (proc.isRelative) add('relative', 'Relative input. Differential abundance excludes count models because original read depths are unknown.');
  let zeros = 0;
  for (const row of proc.rel) for (const j of indices) if (row[j] === 0) zeros++;
  const cells = proc.taxa.length * indices.length;
  const sparsity = cells ? zeros / cells : null;
  if (sparsity !== null && sparsity > 0.8) add('sparse', 'Over 80% of entries are zero. Review prevalence and sensitivity to filtering.');
  // that the values are proportions says which tests run; it is no weakness of the design
  const open = points.filter((p) => p.kind !== 'relative');
  return { warnings: points.map((p) => p.text), points: open, sparsity, samples, disjointFields, confounding };
}

// Unadjusted pointwise interval and leave-one-out direction stability for the independent CLR contrast only.
export function clrEvidence(a: number[], b: number[]) {
  const {df, p} = welchT(a,b);
  if (!df || !Number.isFinite(p)) return null;
  let lo = 0, hi = 16;
  for (let k = 0; k < 36; k++) {
    const mid = (lo + hi) / 2;
    if (tTwoSided(mid, df) > 0.05) lo = mid; else hi = mid;
  }
  const ma = mean(a), mb = mean(b), delta = mb-ma;
  const margin = hi * Math.sqrt(variance(a)/a.length + variance(b)/b.length);
  const same = (v:number) => Math.sign(v) === Math.sign(delta);
  const stable = a.filter(v => same(delta + (v-ma)/(a.length-1))).length
    + b.filter(v => same(delta - (v-mb)/(b.length-1))).length;
  return { lower: (delta-margin)/Math.LN2, upper: (delta+margin)/Math.LN2,
    stability: delta === 0 ? null : stable/(a.length+b.length) };
}
