import type { Processed, Dataset, Settings } from './types';
import type { Design } from '../stats/lm';
import { mean, variance, tTwoSided, welchT } from '../stats/stats';

export function diagnostics({proc, ds, st, idxA, idxB, design}: { proc: Processed; ds: Dataset; st: Settings; idxA: number[]; idxB: number[]; design: {d: Design} | null }) {
  const warnings: string[] = [];
  const disjointFields: string[] = [];
  const n = Math.min(idxA.length, idxB.length);
  const indices = design ? design.d.samples : [...idxA, ...idxB];
  const samples = indices.map(j => proc.samples[j]);
  const values = (f: string) => samples.map(s => ds.metadata[s]?.[f]?.trim() ?? '');
  const main = st.design?.enabled ? st.design.main || st.groupField : st.groupField;
  const missing = proc.samples.filter(s => !ds.metadata[s]?.[main]?.trim()).length;
  if (missing) warnings.push(missing + ' retained samples lack a value for ' + main + '. Check group assignments.');
  if (design?.d.dropped) warnings.push(design.d.dropped + ' samples omitted from the model for missing values.');
  if (!st.design?.enabled) {
    if (!st.groupField || st.groupA === st.groupB || n < 2) warnings.push('Choose two different groups with at least two observations each.');
    else {
      if (n < 6) warnings.push('The smaller group has fewer than six samples. Check precision and study power.');
      if (Math.max(idxA.length, idxB.length) > 3*n) warnings.push('Group sizes differ by more than threefold. Review outliers and uncertainty.');
      if (!proc.isRelative) {
        const a = mean(idxA.map(i => proc.depth[i])), b = mean(idxB.map(i => proc.depth[i]));
        if (Math.max(a,b) > 2*Math.min(a,b)) warnings.push('Mean retained depth differs by more than twofold between groups.');
      }
      for (const f of ds.metaFields.filter(f => f !== main)) {
        const v = values(f);
        const distinct = new Set(v.filter(Boolean));
        if (/subject|patient|participant|individual|donor/i.test(f) && distinct.size < v.filter(Boolean).length && st.design?.block !== f)
          warnings.push('Repeated IDs in ' + f + '. Review pairing and consider a subject block.');
        if (v.every(Boolean) && distinct.size > 1 && distinct.size <= Math.min(20, samples.length/2)) {
          const left = new Set(v.slice(0, idxA.length));
          if (v.slice(idxA.length).every(x => !left.has(x))) {
            disjointFields.push(f);
            warnings.push(f + ' has no levels shared across groups. Check for confounding or a duplicate group label.');
          }
        }
      }
    }
  }
  if (proc.isRelative) warnings.push('Relative input. Differential abundance excludes count models because original read depths are unknown.');
  let zeros = 0;
  for (const row of proc.rel) for (const j of indices) if (row[j] === 0) zeros++;
  const cells = proc.taxa.length * indices.length;
  const sparsity = cells ? zeros / cells : null;
  if (sparsity !== null && sparsity > 0.8) warnings.push('Over 80% of entries are zero. Review prevalence and sensitivity to filtering.');
  const confounding = disjointFields.length ? 'Groups have no overlap for at least one metadata field. If that field is a batch, group and batch effects cannot be separated from these data.' : null;
  return { warnings, sparsity, samples, disjointFields, confounding };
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
