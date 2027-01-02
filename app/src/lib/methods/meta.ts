// Cross-study meta-analysis: per-study effect sizes, taxon harmonisation across studies, random-effects pooling
// (REML as metafor::rma, or DerSimonian–Laird), heterogeneity, leave-one-study-out, and batch diagnostics.
import type { Dataset, Processed, Settings } from '../core/types';
import { processDataset, groupsOf } from '../core/process';
import type { StudyChoice } from '../core/studyIdentity';
import { meanShiftMode } from './da';
import { candidateKeys } from './enrichment';
import { bh, chi2Upper, mean, tTwoSided, variance } from '../stats/stats';

export interface Study { id: string; name: string; ds: Dataset; field: string; a: string; b: string; /** a part of a table that was cut by this field; missing for a table that was added as it is */ split?: StudyChoice }
export type EffectKind = 'clr' | 'linda';
export interface StudyEffects { study: string; taxa: string[]; effect: number[]; se: number[]; prevalence: number[]; nA: number; nB: number; proc: Processed; idxA: number[]; idxB: number[] }

/** Per-taxon log2 effect (B vs A) and standard error in one study: difference of mean CLR (Welch SE), optionally LinDA-bias-corrected.
 * The workspace scale does not matter here, and "absolute" would drop every sample without a load, so it is not passed on. */
export function studyEffects(st: Study, settings: Settings, kind: EffectKind): StudyEffects {
  const p = processDataset(st.ds, { ...settings, normalisation: 'relative' });
  const g = groupsOf(st.ds, p.samples, st.field);
  const A = g.get(st.a) ?? [], B = g.get(st.b) ?? [];
  const L2 = Math.LN2, both = [...A, ...B];
  const prevalence = p.rel.map((r) => both.filter((j) => r[j] > 0).length / Math.max(1, both.length));
  // taxa without a read in the two groups have no effect, and the CLR is taken without them (see testFound)
  const found = prevalence.map((v, i) => (v > 0 ? i : -1)).filter((i) => i >= 0), mid = p.samples.map((_, j) => mean(found.map((i) => p.clr[i][j])));
  const eff = new Array<number>(p.taxa.length).fill(NaN), se = [...eff];
  for (const i of found) {
    const a = A.map((j) => p.clr[i][j] - mid[j]), b = B.map((j) => p.clr[i][j] - mid[j]);
    eff[i] = (mean(b) - mean(a)) / L2;
    se[i] = Math.sqrt(variance(a) / Math.max(1, a.length) + variance(b) / Math.max(1, b.length)) / L2;
  }
  if (kind === 'linda' && found.length > 2) {
    const n = both.length;
    const bias = meanShiftMode(found.map((i) => Math.sqrt(n) * eff[i])) / Math.sqrt(n);
    for (const i of found) eff[i] -= bias;
  }
  return { study: st.name, taxa: p.taxa, effect: eff, se, prevalence, nA: A.length, nB: B.length, proc: p, idxA: A, idxB: B };
}

/** One taxon across studies: its row in each study (null = absent or not decidable) and every matched label per study. */
export interface MetaTaxon { name: string; members: (number | null)[]; labels: string[]; matched: number[][] }

const DOMINANT = 0.9;
/** The row standing for a taxon in one study. Among look-alike names, the one holding nearly all of the reads, else none. */
function pickMember(rows: number[], s: StudyEffects): number | null {
  if (rows.length < 2) return rows[0] ?? null;
  const share = rows.map((i) => mean(s.proc.rel[i]));
  const top = share.indexOf(Math.max(...share));
  return share[top] >= DOMINANT * share.reduce((a, b) => a + b, 0) ? rows[top] : null;
}

/** Name keys of a label. Greengenes brackets mark a genus of contested placement: [Ruminococcus] is not Ruminococcus. */
function nameKeys(label: string, rank: string): string[] {
  const bracketed = rank === 'Genus' ? label.match(/^\[\w+\](?=$|\s*\()/)?.[0] : undefined;
  if (bracketed) return [bracketed.toLowerCase()];
  const keys = candidateKeys(label, rank);
  return keys.length ? keys : [`__raw:${label}`];
}

/** Merge taxa across studies: labels that share any harmonised name key (synonyms, split genera, SILVA suffixes) become one meta-taxon. */
export function harmonise(studies: StudyEffects[], rank: string): MetaTaxon[] {
  const parent = new Map<string, string>();
  const find = (x: string): string => { const p = parent.get(x) ?? x; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
  const union = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const keysOf = studies.map((s) => s.taxa.map((t) => nameKeys(t, rank)));
  keysOf.forEach((ks) => ks.forEach((k) => { k.forEach((x) => parent.has(x) || parent.set(x, x)); for (let i = 1; i < k.length; i++) union(k[0], k[i]); }));
  const groups = new Map<string, { matched: number[][]; labels: string[] }>();
  keysOf.forEach((ks, s) => ks.forEach((k, i) => {
    const root = find(k[0]);
    if (!groups.has(root)) groups.set(root, { matched: studies.map(() => []), labels: [] });
    const g = groups.get(root)!;
    g.matched[s].push(i);
    g.labels.push(studies[s].taxa[i]);
  }));
  return [...groups.values()].map((g) => {
    const cnt = new Map<string, number>(); g.labels.forEach((l) => cnt.set(l, (cnt.get(l) || 0) + 1));
    const name = [...cnt.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
    return { name, members: g.matched.map((rows, s) => pickMember(rows, studies[s])), labels: [...new Set(g.labels)], matched: g.matched };
  });
}

export interface LeftOutNames { study: string; labels: string[]; /** the look-alike used instead, or null when none dominates */ used: string | null }
/** Labels that matched a meta-taxon but were not used, because the same study has several rows under that name. */
export function leftOutNames(groups: MetaTaxon[], studies: StudyEffects[]): LeftOutNames[] {
  return groups.flatMap((g) => g.matched.flatMap((rows, s) => {
    const used = g.members[s], labels = rows.filter((i) => i !== used).map((i) => studies[s].taxa[i]);
    return labels.length ? [{ study: studies[s].study, labels, used: used === null ? null : studies[s].taxa[used] }] : [];
  }));
}

/** How the pooled effect is tested: normal quantiles ("z"), or Hartung-Knapp-Sidik-Jonkman ("knha": rescaled SE, t with k - 1 df). */
export type PoolTest = 'z' | 'knha';
/** `z` is est / se: a t statistic with k - 1 df when `test` is "knha". `test` is the test that was used for this fit. */
export interface RMA { est: number; se: number; ci: [number, number]; z: number; p: number; tau2: number; I2: number; Q: number; Qp: number; k: number; test: PoolTest }

const t975 = new Map<number, number>();
/** 97.5% quantile of the t distribution with df >= 1 (12.7 at df = 1), by bisection. */
function tCrit(df: number): number {
  const known = t975.get(df);
  if (known !== undefined) return known;
  let lo = 0, hi = 16;
  for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (tTwoSided(m, df) > 0.05) lo = m; else hi = m; }
  t975.set(df, hi);
  return hi;
}

/** Random-effects meta-analysis of effects y with sampling variances v (metafor::rma, method "REML" or "DL", test "z" or "knha").
 * As in metafor, the Hartung-Knapp factor is not truncated at 1, so its SE can be smaller than the usual one, and one study
 * alone keeps the z-test. Studies with identical effects also keep it: there the factor is 0 (metafor reports SE = 0, p = 0). */
export function rma(y: number[], v: number[], method: 'REML' | 'DL' = 'REML', test: PoolTest = 'z'): RMA {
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
      const scoring = (t: number): [score: number, information: number] => {
        const w = v.map((x) => 1 / (x + t));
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
        return [yPPy - trP, sw2 - (2 * sw3) / sw + (sw2 / sw) ** 2];
      };
      tau2 = dl;
      let below = 0, above = Infinity, converged = false; // the last values with a positive and with a negative score
      for (let it = 0; it < 100 && !converged; it++) {
        const [score, information] = scoring(tau2);
        if (score > 0) below = tau2; else above = tau2;
        let step = score / information;
        let next = tau2 + step;
        let halv = 0;
        while (next < 0 && halv++ < 60) { step /= 2; next = tau2 + step; }
        if (next < 0) next = 0;
        converged = Math.abs(next - tau2) < 1e-10;
        tau2 = next;
      }
      if (!converged) {
        // scoring can swing around the maximum for ever, mostly with ten or more studies: halve the bracket instead
        if (above < below) { below = 0; above = Infinity; }
        if (above === Infinity) { above = Math.max(2 * below, 1e-6); while (scoring(above)[0] > 0) above *= 2; }
        for (let it = 0; it < 80; it++) { const m = (below + above) / 2; if (scoring(m)[0] > 0) below = m; else above = m; }
        tau2 = (below + above) / 2;
      }
      // the likelihood can have a second, higher maximum at 0: take that one, as metafor does (ll0check, same tolerance)
      const logLik = (t: number) => {
        const w = v.map((x) => 1 / (x + t)), sw = w.reduce((a, b) => a + b, 0), mu = w.reduce((a, wi, i) => a + wi * y[i], 0) / sw;
        return -0.5 * (Math.log(sw) + w.reduce((a, wi, i) => a - Math.log(wi) + wi * (y[i] - mu) ** 2, 0));
      };
      if (tau2 > 0 && logLik(0) - logLik(tau2) > Number.EPSILON ** 0.25) tau2 = 0;
    }
  }
  const w = v.map((x) => 1 / (x + tau2));
  const sw = w.reduce((a, b) => a + b, 0);
  const est = w.reduce((a, wi, i) => a + wi * y[i], 0) / sw;
  const rss = w.reduce((a, wi, i) => a + wi * (y[i] - est) ** 2, 0);
  const knha = test === 'knha' && k > 1 && rss > Number.EPSILON;
  const se = Math.sqrt((knha ? rss / (k - 1) : 1) / sw);
  const z = est / se, crit = knha ? tCrit(k - 1) : 1.959964;
  const vt = (k - 1) * sw0 / (sw0 * sw0 - w0.reduce((a, b) => a + b * b, 0)); // "typical" within-study variance (Higgins & Thompson)
  return { est, se, ci: [est - crit * se, est + crit * se], z, p: knha ? tTwoSided(z, k - 1) : chi2Upper(z * z, 1), tau2, I2: k > 1 ? (100 * tau2) / (tau2 + vt) : 0, Q, Qp: k > 1 ? chi2Upper(Q, k - 1) : 1, k, test: knha ? 'knha' : 'z' };
}

export interface MetaRow {
  taxon: string; labels: string[]; members: (number | null)[]; k: number; perStudy: ({ effect: number; se: number; n: number } | null)[];
  fit: RMA; q: number; loo: { study: string; est: number; p: number }[]; robust: boolean | null; consistent: number;
}

/** Meta-analyse every harmonised taxon present (and prevalent) in at least `minStudies` studies. */
export function metaAnalyse(eff: StudyEffects[], rank: string, method: 'REML' | 'DL', minStudies: number, minPrev: number, test: PoolTest = 'z'): MetaRow[] {
  const groups = harmonise(eff, rank);
  const rows: MetaRow[] = [];
  for (const g of groups) {
    const per = g.members.map((i, s) => (i === null || Math.min(eff[s].nA,eff[s].nB)<2 || eff[s].prevalence[i] < minPrev || !(eff[s].se[i] > 0) ? null : { effect: eff[s].effect[i], se: eff[s].se[i], n: eff[s].nA + eff[s].nB }));
    const present = per.map((x, s) => [x, s] as const).filter(([x]) => x !== null) as [{ effect: number; se: number; n: number }, number][];
    if (present.length < minStudies || /^unassigned|^unclassified/i.test(g.name)) continue;
    const y = present.map(([x]) => x.effect), v = present.map(([x]) => x.se ** 2);
    const fit = rma(y, v, method, test);
    const loo = present.length > 2 ? present.map(([, s], j) => { const f = rma(y.filter((_, i) => i !== j), v.filter((_, i) => i !== j), method, test); return { study: eff[s].study, est: f.est, p: f.p }; }) : [];
    rows.push({ taxon: g.name, labels: g.labels, members: g.members, k: present.length, perStudy: per, fit, q: 1, loo, robust: null, consistent: y.filter((e) => Math.sign(e) === Math.sign(fit.est)).length });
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
      const vals = rows.map((r) => { const i = r.members[s]; return i === null ? 0 : e.proc.rel[i][j]; });
      const tot = vals.reduce((a, b) => a + b, 0) || 1;
      vals.forEach((v, t) => rel[t].push(v / tot));
      study.push(e.study); condition.push(c);
    });
  });
  return { rel, study, condition };
}
