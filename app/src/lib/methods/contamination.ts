// Contaminant identification following decontam (Davis et al. 2018, Microbiome 6:226), mock-community QC,
// and mapping of flagged taxa back to features for removal.
import type { Dataset, Processed, Rank } from '../core/types';
import { RANKS } from '../core/types';
import { chi2Upper, ibeta, lgamma } from '../stats/stats';
import { isMissing } from '../core/missing';
import { labelAt } from '../core/taxonomy';

export type DecontamMethod = 'prevalence' | 'frequency' | 'combined' | 'either' | 'both';
export interface DecontamRow { taxon: string; index: number; freqNeg: number; freqSamples: number; prev: number; prevNeg: number; prevSamples: number; pFreq: number | null; pPrev: number | null; p: number | null; contaminant: boolean }

// ---------- R-equivalent tests ----------
const lchoose = (n: number, k: number) => lgamma(n + 1) - lgamma(k + 1) - lgamma(n - k + 1);
/** Hypergeometric P(X = x) for the 2×2 table [[a, b], [c, d]] with fixed margins (X = a). */
function dhyper2(x: number, m: number, n: number, k: number) { return Math.exp(lchoose(m, x) + lchoose(n, k - x) - lchoose(m + n, k)); }
/** fisher.test(tab, alternative = "greater") and "less" p-values for a 2×2 table. */
function fisher2(a: number, b: number, c: number, d: number) {
  const m = a + c, n = b + d, k = a + b; // column-1 total, column-2 total, row-1 total
  const lo = Math.max(0, k - n), hi = Math.min(k, m);
  let greater = 0, less = 0;
  for (let x = lo; x <= hi; x++) { const p = dhyper2(x, m, n, k); if (x >= a) greater += p; if (x <= a) less += p; }
  return { greater: Math.min(1, greater), less: Math.min(1, less) };
}
/** decontam's mid-p Fisher: p_greater − (p_greater + p_less − 1) / 2. */
function fisherMid(a: number, b: number, c: number, d: number) { const f = fisher2(a, b, c, d); return f.greater - (f.greater + f.less - 1) / 2; }
/** prop.test(tab, alternative = "greater") for two proportions with Yates' correction; also reports whether R would warn (any expected count < 5). */
function propTestGreater(x1: number, n1: number, x2: number, n2: number): { p: number; warn: boolean } {
  const p = (x1 + x2) / (n1 + n2);
  const E = [n1 * p, n1 * (1 - p), n2 * p, n2 * (1 - p)];
  const warn = E.some((e) => e < 5);
  const delta = x1 / n1 - x2 / n2;
  const yates = Math.min(0.5, Math.abs(delta) / (1 / n1 + 1 / n2));
  const O = [x1, n1 - x1, x2, n2 - x2];
  let stat = 0;
  for (let i = 0; i < 4; i++) stat += (Math.abs(O[i] - E[i]) - yates) ** 2 / E[i];
  const z = Math.sign(delta) * Math.sqrt(stat);
  const tail = chi2Upper(z * z, 1) / 2; // of the normal distribution, exact also where 1 − tail is 1
  return { p: z >= 0 ? tail : 1 - tail, warn };
}

/** decontam::isContaminantPrevalence (method = "auto"). freq: per-sample abundance; neg: is negative control. */
export function prevalenceScore(freq: number[], neg: boolean[]): number | null {
  const nNeg = neg.filter(Boolean).length;
  if (!(freq.filter((f) => f > 0).length > 1 && nNeg > 0 && nNeg < neg.length)) return null;
  // tab rows: neg TRUE / FALSE; columns: present TRUE / FALSE
  let a = 0, b = 0, c = 0, d = 0;
  freq.forEach((f, i) => { if (neg[i]) (f > 0 ? a++ : b++); else (f > 0 ? c++ : d++); });
  if (b + d === 0) return 0.5;
  const pt = propTestGreater(a, a + b, c, c + d);
  return pt.warn ? fisherMid(a, b, c, d) : pt.p;
}
/** decontam::isContaminantFrequency: F-ratio of the contaminant model (log f = k − log c) vs the constant model. */
export function frequencyScore(freq: number[], conc: number[]): number | null {
  const pts = freq.map((f, i) => [f, conc[i]] as const).filter(([f]) => f > 0);
  if (pts.length <= 1) return null;
  const lf = pts.map(([f]) => Math.log(f)), lc = pts.map(([, c]) => Math.log(c));
  const y1 = lf.map((v, i) => v + lc[i]);
  const m1 = y1.reduce((a, b) => a + b, 0) / y1.length, m0 = lf.reduce((a, b) => a + b, 0) / lf.length;
  const SS1 = y1.reduce((a, v) => a + (v - m1) ** 2, 0), SS0 = lf.reduce((a, v) => a + (v - m0) ** 2, 0);
  const dof = freq.filter((f) => f > 0).length - 1;
  if (SS0 <= 0) return null;
  return ibeta(SS1 / (SS0 + SS1), dof / 2, dof / 2); // pf(SS1/SS0, dof, dof): the lower tail itself, so a clear contaminant gets a small number and not 0
}

/**
 * decontam::isContaminant(seqtab, conc, neg, method, batch, batch.combine = "minimum", threshold, normalize = TRUE).
 * counts: taxa × samples; samples with zero total are ignored.
 */
export function decontam(p: Processed, opts: { neg: boolean[]; conc: (number | null)[] | null; method: DecontamMethod; threshold: number; batch?: string[] }): DecontamRow[] {
  const nS = p.samples.length;
  const tot = p.samples.map((_, j) => p.counts.reduce((a, r) => a + r[j], 0));
  const use = p.samples.map((_, j) => tot[j] > 0);
  const rel = p.counts.map((r) => r.map((v, j) => (tot[j] > 0 ? v / tot[j] : 0)));
  const batches = opts.batch ?? new Array(nS).fill('1');
  const levels = [...new Set(batches.filter((_, j) => use[j]))];
  const doFreq = opts.method !== 'prevalence', doPrev = opts.method !== 'frequency';
  if (doFreq && (!opts.conc || opts.conc.some((c, j) => use[j] && !opts.neg[j] && !(c !== null && c > 0)))) throw new Error('The frequency method needs a positive DNA concentration for every non-control sample.');
  return p.taxa.map((taxon, i) => {
    const pf: number[] = [], pp: number[] = [];
    for (const b of levels) {
      const idx = p.samples.map((_, j) => j).filter((j) => use[j] && batches[j] === b);
      if (doFreq) { const nn = idx.filter((j) => !opts.neg[j]); const s = frequencyScore(nn.map((j) => rel[i][j]), nn.map((j) => opts.conc![j] as number)); if (s !== null) pf.push(s); }
      if (doPrev) { const s = prevalenceScore(idx.map((j) => rel[i][j]), idx.map((j) => opts.neg[j])); if (s !== null) pp.push(s); }
    }
    const pFreq = doFreq && pf.length ? Math.min(...pf) : null; // batch.combine = "minimum"
    const pPrev = doPrev && pp.length ? Math.min(...pp) : null;
    let pv: number | null = null, isC = false;
    if (opts.method === 'frequency') pv = pFreq;
    else if (opts.method === 'prevalence') pv = pPrev;
    else if (opts.method === 'combined') pv = pFreq !== null && pPrev !== null ? chi2Upper(-2 * (Math.log(pFreq) + Math.log(pPrev)), 4) : null;
    if (opts.method === 'either') isC = (pFreq !== null && pFreq < opts.threshold) || (pPrev !== null && pPrev < opts.threshold);
    else if (opts.method === 'both') isC = pFreq !== null && pPrev !== null && pFreq < opts.threshold && pPrev < opts.threshold;
    else isC = pv !== null && pv < opts.threshold;
    const negIdx = p.samples.map((_, j) => j).filter((j) => use[j] && opts.neg[j]), smpIdx = p.samples.map((_, j) => j).filter((j) => use[j] && !opts.neg[j]);
    const share = (idx: number[]) => idx.reduce((sum, j) => sum + rel[i][j], 0) / Math.max(1, idx.length); // blanks and samples apart: contaminants fill the blanks
    return {
      taxon, index: i, freqNeg: share(negIdx), freqSamples: share(smpIdx),
      prev: rel[i].filter((v, j) => use[j] && v > 0).length,
      prevNeg: negIdx.filter((j) => rel[i][j] > 0).length / Math.max(1, negIdx.length), prevSamples: smpIdx.filter((j) => rel[i][j] > 0).length / Math.max(1, smpIdx.length),
      pFreq, pPrev, p: pv, contaminant: isC,
    };
  });
}

// ---------- mock communities ----------
export interface MockResult { sample: string; expected: Record<string, number>; observed: Record<string, number>; unexpectedShare: number; bc: number; detected: number }
/** Compare each mock sample with its expected composition (taxa at the current rank). */
export function mockQC(p: Processed, mockSamples: number[], expected: Record<string, number>): MockResult[] {
  const norm = (s: string) => s.toLowerCase();
  const exp = Object.fromEntries(Object.entries(expected).map(([k, v]) => [norm(k), v]));
  const expSum = Object.values(exp).reduce((a, b) => a + b, 0) || 1;
  return mockSamples.map((j) => {
    const tot = p.counts.reduce((a, r) => a + r[j], 0) || 1;
    const obs: Record<string, number> = {};
    let unexpected = 0;
    p.taxa.forEach((t, i) => { const f = p.counts[i][j] / tot; if (!f) return; if (exp[norm(t)] !== undefined) obs[t] = (obs[t] ?? 0) + f; else unexpected += f; });
    const keys = new Set([...Object.keys(exp), ...Object.keys(obs).map(norm)]);
    const o = Object.fromEntries(Object.entries(obs).map(([k, v]) => [norm(k), v]));
    let num = 0, den = 0;
    keys.forEach((k) => { const a = (exp[k] ?? 0) / expSum, b = o[k] ?? 0; num += Math.abs(a - b); den += a + b; });
    num += unexpected; den += unexpected;
    return { sample: p.samples[j], expected: Object.fromEntries(Object.entries(expected).map(([k, v]) => [k, v / expSum])), observed: obs, unexpectedShare: unexpected, bc: den ? num / den : 0, detected: Object.keys(obs).length };
  });
}

// ---------- removal ----------
/** Feature IDs (rows of the imported table) that collapse to the given taxa at `rank`, as processDataset groups them. */
export function featuresForTaxa(ds: Dataset, rank: Rank, taxa: { lineage: string[] }[]): string[] {
  const rankIdx = RANKS.indexOf(rank);
  const anyTax = ds.features.some((f) => ds.taxonomy[f]?.some((x) => x));
  const keys = new Set(taxa.map((t) => t.lineage.join('|')));
  return ds.features.filter((f) => {
    const lin = ds.taxonomy[f] || ['', '', '', '', '', '', ''];
    const hasAny = lin.some((x) => x);
    const path = hasAny ? labelAt(lin, rankIdx).path : anyTax ? labelAt(['', '', '', '', '', '', ''], rankIdx).path : [...Array(rankIdx).fill('Unassigned'), f];
    return keys.has(path.join('|'));
  });
}

/** Names are read as words: "NegCtrl", "pcr_blank" and "NTC-2" are controls, "Freshwater" and "blanket" are not. */
const words = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[^A-Za-z0-9]+/g, ' ').trim().toLowerCase();
const CONTROL = '(ctrl|control)s?', NEG = new RegExp(`\\bblanks?\\d*\\b|\\bntcs?\\d*\\b|\\bno template\\b|\\bneg(ative)? ?${CONTROL}|\\b(extraction|pcr|kit|library) neg(ative)?s?\\b|\\b(extraction|kit|reagent|buffer|water) ${CONTROL}|^(buffer|reagents?)$|\\b(pcr|free|sterile|molecular|ultrapure|milli ?q|distilled|grade) water\\b`);
const MOCK = new RegExp(`\\bmock\\b(?! (infect|treat|vaccin|inocul|surg|transplant))|\\bzymo|\\bpos(itive)? ?${CONTROL}|\\b(dna|microbial|community|sequencing) standard`);
/** These alone also name the result of a test or a diet: they count only in a column of sample types that has other values, too. */
const BARE_NEG = /^(neg|negative)( ?\d+)?$/, BARE_MOCK = /^(pos|positive|standard|even|staggered)( ?\d+)?$/;
const TYPE = /type|control|kind|class/i;
/** Guess the sample-type field and which of its values are negative controls / mock communities. */
export function detectControls(ds: Dataset): { field: string; negValues: string[]; mockValues: string[]; concField: string; batchField: string } {
  let best = { field: '', negValues: [] as string[], mockValues: [] as string[] };
  for (const f of ds.metaFields) {
    const vals = [...new Set(ds.samples.map((s) => ds.metadata[s]?.[f] ?? ''))], name = words(f);
    if (vals.length < 2 || vals.length > 10 || /\b(kit|protocol)\b/.test(name)) continue;
    const bare = TYPE.test(f) && vals.some((v) => !isMissing(v) && !BARE_NEG.test(words(v)) && !BARE_MOCK.test(words(v)));
    const neg = vals.filter((v) => NEG.test(words(v)) || (bare && BARE_NEG.test(words(v)))), mock = vals.filter((v) => !neg.includes(v) && (MOCK.test(words(v)) || (bare && BARE_MOCK.test(words(v)))));
    if ((neg.length || mock.length) && (neg.length + mock.length > best.negValues.length + best.mockValues.length || TYPE.test(f))) best = { field: f, negValues: neg, mockValues: mock };
  }
  const concField = ds.metaFields.find((f) => /conc|dna|qubit|\bng\b|quant|biomass|yield/.test(words(f)) && ds.samples.every((s) => { const v = ds.metadata[s]?.[f]; return !v || !isNaN(Number(v)); })) ?? '';
  const batchField = ds.metaFields.find((f) => /batch|plate(?!let)|run\b|extraction|\b(lane|kit)\b/.test(words(f)) && f !== concField && f !== best.field) ?? '';
  return { ...best, concField, batchField };
}
