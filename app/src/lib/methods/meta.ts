// Cross-study meta-analysis: per-study effect sizes, taxon harmonisation across studies, random-effects pooling
// (REML as metafor::rma, or DerSimonian–Laird), heterogeneity, leave-one-study-out, and batch diagnostics.
import type { Dataset, Processed, Settings } from '../core/types';
import { processDataset, groupsOf } from '../core/process';
import { meanShiftMode } from './da';
import { candidateKeys } from './enrichment';
import { bh, chi2Upper, mean, variance } from '../stats/stats';

export interface Study { id: string; name: string; ds: Dataset; field: string; a: string; b: string }
export type EffectKind = 'clr' | 'linda';
export interface StudyEffects { study: string; taxa: string[]; effect: number[]; se: number[]; prevalence: number[]; nA: number; nB: number; proc: Processed; idxA: number[]; idxB: number[] }

/** Per-taxon log2 effect (B vs A) and standard error in one study: difference of mean CLR (Welch SE), optionally LinDA-bias-corrected. */
export function studyEffects(st: Study, settings: Settings, kind: EffectKind): StudyEffects {
  const p = processDataset(st.ds, settings);
  const g = groupsOf(st.ds, p.samples, st.field);
  const A = g.get(st.a) ?? [], B = g.get(st.b) ?? [];
  const L2 = Math.LN2;
  const eff: number[] = [], se: number[] = [];
  p.clr.forEach((r) => {
    const a = A.map((j) => r[j]), b = B.map((j) => r[j]);
    eff.push((mean(b) - mean(a)) / L2);
    se.push(Math.sqrt(variance(a) / Math.max(1, a.length) + variance(b) / Math.max(1, b.length)) / L2);
  });
  if (kind === 'linda' && eff.length > 2) {
    const n = A.length + B.length;
    const bias = meanShiftMode(eff.map((e) => Math.sqrt(n) * e)) / Math.sqrt(n);
    for (let i = 0; i < eff.length; i++) eff[i] -= bias;
  }
  return { study: st.name, taxa: p.taxa, effect: eff, se, prevalence: p.rel.map(r=>[...A,...B].filter(j=>r[j]>0).length/Math.max(1,A.length+B.length)), nA: A.length, nB: B.length, proc: p, idxA: A, idxB: B };
}

/** Merge taxa across studies: labels that share any harmonised name key (synonyms, split genera, SILVA suffixes) become one meta-taxon. */
export function harmonise(studies: StudyEffects[], rank: string): { name: string; members: (number | null)[]; labels: string[] }[] {
  const parent = new Map<string, string>();
  const find = (x: string): string => { const p = parent.get(x) ?? x; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
  const union = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const keysOf = studies.map((s) => s.taxa.map((t) => { const k = candidateKeys(t, rank); return k.length ? k : [`__raw:${t}`]; }));
  keysOf.forEach((ks) => ks.forEach((k) => { k.forEach((x) => parent.has(x) || parent.set(x, x)); for (let i = 1; i < k.length; i++) union(k[0], k[i]); }));
  const ambiguous=new Set<string>();
  const groups = new Map<string, { members: (number | null)[]; labels: string[] }>();
  keysOf.forEach((ks, s) => ks.forEach((k, i) => {
    const root = find(k[0]);
    if (!groups.has(root)) groups.set(root, { members: studies.map(() => null), labels: [] });
    const g = groups.get(root)!;
    const slot=JSON.stringify([root,s]);
    if(g.members[s]!==null) ambiguous.add(slot);
    g.members[s]=ambiguous.has(slot)?null:i;
    g.labels.push(studies[s].taxa[i]);
  }));
  return [...groups.values()].map((g) => {
    const cnt = new Map<string, number>(); g.labels.forEach((l) => cnt.set(l, (cnt.get(l) || 0) + 1));
    const name = [...cnt.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
    return { name, members: g.members, labels: [...new Set(g.labels)] };
  });
}

export interface RMA { est: number; se: number; ci: [number, number]; z: number; p: number; tau2: number; I2: number; Q: number; Qp: number; k: number }

/** Random-effects meta-analysis of effects y with sampling variances v (metafor::rma, method "REML" or "DL", test "z"). */
export function rma(y: number[], v: number[], method: 'REML' | 'DL' = 'REML'): RMA {
  const k = y.length;
  const w0 = v.map((x) => 1 / x);
  const sw0 = w0.reduce((a, b) => a + b, 0);
  const mu0 = w0.reduce((a, w, i) => a + w * y[i], 0) / sw0;
  const Q = w0.reduce((a, w, i) => a + w * (y[i] - mu0) ** 2, 0);
  let tau2 = 0;
  if (k > 1) {
    const c = sw0 - w0.reduce((a, w) => a + w * w, 0) / sw0;
    const dl = Math.max(0, (Q - (k - 1)) / c);
    if (method === 'DL') tau2 = dl;
    else {
      // REML by Fisher scoring (Viechtbauer 2005), started at the DL estimate, truncated at 0 as in metafor
      tau2 = dl;
      for (let it = 0; it < 100; it++) {
        const w = v.map((x) => 1 / (x + tau2));
        const sw = w.reduce((a, b) => a + b, 0);
        const mu = w.reduce((a, wi, i) => a + wi * y[i], 0) / sw;
        const P_diag_terms = w.map((wi) => wi - (wi * wi) / sw); // diag of P = W − W11'W/sw
        const ry = y.map((yi) => yi - mu);
        // score: −½ tr(P) + ½ y'PPy ; information: ½ tr(PP)
        const Py = w.map((wi, i) => wi * ry[i]);
        const trP = P_diag_terms.reduce((a, b) => a + b, 0);
        const yPPy = Py.reduce((a, b) => a + b * b, 0);
        // tr(PP) = Σ w_i² − 2 Σ w_i³/sw + (Σ w_i²/sw)²
        const sw2 = w.reduce((a, b) => a + b * b, 0), sw3 = w.reduce((a, b) => a + b * b * b, 0);
        const trPP = sw2 - (2 * sw3) / sw + (sw2 / sw) ** 2;
        let step = (yPPy - trP) / trPP;
        let next = tau2 + step;
        let halv = 0;
        while (next < 0 && halv++ < 60) { step /= 2; next = tau2 + step; }
        if (next < 0) next = 0;
        if (Math.abs(next - tau2) < 1e-10) { tau2 = next; break; }
        tau2 = next;
      }
    }
  }
  const w = v.map((x) => 1 / (x + tau2));
  const sw = w.reduce((a, b) => a + b, 0);
  const est = w.reduce((a, wi, i) => a + wi * y[i], 0) / sw;
  const se = Math.sqrt(1 / sw);
  const z = est / se;
  const vt = (k - 1) * sw0 / (sw0 * sw0 - w0.reduce((a, b) => a + b * b, 0)); // "typical" within-study variance (Higgins & Thompson)
  return { est, se, ci: [est - 1.959964 * se, est + 1.959964 * se], z, p: chi2Upper(z * z, 1), tau2, I2: k > 1 ? (100 * tau2) / (tau2 + vt) : 0, Q, Qp: k > 1 ? chi2Upper(Q, k - 1) : 1, k };
}

export interface MetaRow {
  taxon: string; labels: string[]; k: number; perStudy: ({ effect: number; se: number; n: number } | null)[];
  fit: RMA; q: number; loo: { study: string; est: number; p: number }[]; robust: boolean | null; consistent: number;
}

/** Meta-analyse every harmonised taxon present (and prevalent) in at least `minStudies` studies. */
export function metaAnalyse(eff: StudyEffects[], rank: string, method: 'REML' | 'DL', minStudies: number, minPrev: number): MetaRow[] {
  const groups = harmonise(eff, rank);
  const rows: MetaRow[] = [];
  for (const g of groups) {
    const per = g.members.map((i, s) => (i === null || Math.min(eff[s].nA,eff[s].nB)<2 || eff[s].prevalence[i] < minPrev || !(eff[s].se[i] > 0) ? null : { effect: eff[s].effect[i], se: eff[s].se[i], n: eff[s].nA + eff[s].nB }));
    const present = per.map((x, s) => [x, s] as const).filter(([x]) => x !== null) as [{ effect: number; se: number; n: number }, number][];
    if (present.length < minStudies || /^unassigned|^unclassified/i.test(g.name)) continue;
    const y = present.map(([x]) => x.effect), v = present.map(([x]) => x.se ** 2);
    const fit = rma(y, v, method);
    const loo = present.length > 2 ? present.map(([, s], j) => { const f = rma(y.filter((_, i) => i !== j), v.filter((_, i) => i !== j), method); return { study: eff[s].study, est: f.est, p: f.p }; }) : [];
    rows.push({ taxon: g.name, labels: g.labels, k: present.length, perStudy: per, fit, q: 1, loo, robust: null, consistent: y.filter((e) => Math.sign(e) === Math.sign(fit.est)).length });
  }
  const q = bh(rows.map((r) => r.fit.p));
  rows.forEach((r, i) => {
    r.q = q[i];
    // robust: stays significant (raw p < 0.05) and keeps its sign when any single study is left out
    r.robust = r.loo.length === 0 ? null : r.loo.every((l) => l.p < 0.05 && Math.sign(l.est) === Math.sign(r.fit.est));
  });
  return rows.sort((a, b) => a.fit.p - b.fit.p);
}

/** Pooled relative abundances (meta-taxa × all samples) for batch diagnostics: how much does study vs condition explain? */
export function pooledMatrix(eff: StudyEffects[], rows: MetaRow[]): { rel: number[][]; study: string[]; condition: string[] } {
  const rel: number[][] = rows.map(() => []);
  const study: string[] = [], condition: string[] = [];
  eff.forEach((e, s) => {
    const idx = [...e.idxA.map((j) => [j, 'reference'] as const), ...e.idxB.map((j) => [j, 'compared'] as const)];
    idx.forEach(([j, c]) => {
      const vals = rows.map((r) => { const i = harmoniseIndex(r, s, e); return i === null ? 0 : e.proc.rel[i][j]; });
      const tot = vals.reduce((a, b) => a + b, 0) || 1;
      vals.forEach((v, t) => rel[t].push(v / tot));
      study.push(e.study); condition.push(c);
    });
  });
  return { rel, study, condition };
}
function harmoniseIndex(r: MetaRow, s: number, e: StudyEffects): number | null {
  const lab = r.labels.find((l) => e.taxa.includes(l));
  return lab === undefined ? null : e.taxa.indexOf(lab);
}
