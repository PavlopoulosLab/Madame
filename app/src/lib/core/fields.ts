// Which metadata fields are spread unevenly over the two groups of a comparison.
import type { Dataset } from './types';
import { chi2Upper, mean, median, mulberry32, tTwoSided } from '../stats/stats';
import { kindOf } from './design';
import { isMissing, notRecorded } from './missing';
import { repeatedSubjects, type Repeats } from './repeats';

// a different whole number for every sample under one of these names is a label or a row number
const LABEL = /^(samples?|index|order|well|row|#)$|(^|[^a-z])(id|barcode|accession)([^a-z]|$)/i;
/** IDs name samples or people. As a number an ID would otherwise pass for a measurement. */
export const isId = (ds: Dataset, field: string, distinct: boolean) => (distinct && LABEL.test(field) && ds.samples.every((s) => { const v = ds.metadata[s]?.[field]; return notRecorded(v) || Number.isInteger(Number(v)); })) || (distinct && /(^|[^A-Za-z])(id|Id|ID|no|nr|number|code|accession|run)$|[a-z]I[Dd]$/.test(field)) ||
  // the rule for subject IDs asks for repeated samples, so every sample is given twice here
  !!repeatedSubjects({ ...ds, metaFields: [field] }, [...ds.samples, ...ds.samples]);

/** An association with the groups counts from this strength (Cramér's V, or the correlation of the ranks of a number with the groups)
 * and below this P. False calls rise with the number of samples times the squared strength, which is what P follows; the strength only
 * keeps very large studies from naming trifles. Both limits come from simulated tables without any difference
 * (validation/consensus_benchmark, batch_share). */
export const UNEVEN = { strength: 0.1, p: 0.01 };
export interface Uneven { field: string; strength: number; p: number; /** the clearest difference in words, B first */ text: string }

/** Fields that the two groups share, but not in the same proportions, strongest first. `apart`: numbers whose ranges do not even
 * overlap. `skip`: the comparison itself and what is in its model. */
export function unevenFields(ds: Dataset, a: string[], b: string[], names: [string, string], skip: string[], repeats: Repeats | null): { uneven: Uneven[]; apart: string[] } {
  const found: Uneven[] = [], apart: string[] = [];
  for (const field of ds.metaFields) {
    if (skip.includes(field) || field === repeats?.field) continue;
    const kind = kindOf(ds, field), none = kind === 'groups' ? isMissing : notRecorded;
    const recorded = (ids: string[]) => ids.filter((s) => !none(ds.metadata[s]?.[field])), value = (s: string) => ds.metadata[s][field].trim();
    const inA = recorded(a), inB = recorded(b), raw = [...inA, ...inB].map(value), distinct = new Set(raw).size;
    // a field that is missing in most of a group says little about that group
    if (inA.length < Math.max(2, a.length / 2) || inB.length < Math.max(2, b.length / 2) || distinct < 2 || isId(ds, field, distinct === raw.length)) continue;
    const number = kind === 'number' && distinct > 5;
    // the samples of one subject are no independent observations: one value for each subject in a group, the mean or the most frequent
    const perSubject = (ids: string[]) => {
      const own = new Map<string, string[]>();
      for (const s of ids) {
        const who = repeats && ds.metadata[s]?.[repeats.field], key = who && !notRecorded(who) ? 'subject ' + who.trim() : 'sample ' + s, list = own.get(key);
        if (list) list.push(value(s)); else own.set(key, [value(s)]);
      }
      return [...own.values()];
    };
    const all = perSubject(inA), nA = all.length; all.push(...perSubject(inB));
    const N = all.length, nB = N - nA;
    if (nA < 2 || nB < 2) continue;
    const recordedNote = inA.length < a.length || inB.length < b.length ? ', where recorded' : '';
    if (number) {
      const x = all.map((v) => mean(v.map(Number))), A = x.slice(0, nA), B = x.slice(nA);
      // ranges that do not overlap, unless so few samples do that by chance
      if ((Math.max(...A) < Math.min(...B) || Math.max(...B) < Math.min(...A)) && 2 / choose(N, nA) < UNEVEN.p) { apart.push(field); continue; }
      // on ranks, so that a few extreme values do not decide
      const rank = midRanks(x), centre = (N + 1) / 2, mA = mean(rank.slice(0, nA)), mB = mean(rank.slice(nA));
      const total = rank.reduce((s, v) => s + (v - centre) ** 2, 0), r2 = total ? (nA * (mA - centre) ** 2 + nB * (mB - centre) ** 2) / total : 0;
      const p = r2 >= 1 ? 0 : N > 2 ? tTwoSided(Math.sqrt((r2 * (N - 2)) / (1 - r2)), N - 2) : 1;
      found.push({ field, strength: Math.sqrt(r2), p, text: `median ${short(median(B))} in ${clip(names[1])} and ${short(median(A))} in ${clip(names[0])}${recordedNote}` });
    } else {
      const x = all.map(mostFrequent), levels = [...new Set(x)];
      if (levels.length < 2 || distinct > Math.min(20, raw.length / 2)) continue;
      const code = x.map((v) => levels.indexOf(v)), size = levels.map(() => 0), left = levels.map(() => 0);
      code.forEach((c, i) => { size[c]++; if (i < nA) left[c]++; });
      const chiOf = (l: number[]) => l.reduce((s, na, c) => { const e = (size[c] * nA) / N; return s + (na - e) ** 2 * (1 / e + 1 / (size[c] - e)); }, 0);
      const chi = chiOf(left), strength = Math.sqrt(chi / N);
      let p = chi2Upper((chi * (N - 1)) / N, levels.length - 1), top = { v: '', gap: -1, a: 0, b: 0 };
      // with rare values the approximation is too generous: shuffle the groups instead
      if (p < 0.05 && passes(strength) && (Math.min(...size) * Math.min(nA, nB)) / N < 5) {
        const rng = mulberry32(17), pool = [...code], shuffles = 1999;
        let hits = 0;
        for (let k = 0; k < shuffles; k++) {
          const l = levels.map(() => 0);
          for (let i = 0; i < nA; i++) { const j = i + Math.floor(rng() * (N - i)); [pool[i], pool[j]] = [pool[j], pool[i]]; l[pool[i]]++; }
          if (chiOf(l) >= chi - 1e-9) hits++;
        }
        p = (hits + 1) / (shuffles + 1);
      }
      levels.forEach((v, c) => {
        const pa = left[c] / nA, pb = (size[c] - left[c]) / nB, gap = Math.abs(pa - pb) + (pb > pa ? 1e-9 : 0); // of two values that say the same, the one more common in B
        if (gap > top.gap) top = { v, gap, a: pa, b: pb };
      });
      found.push({ field, strength, p, text: `“${clip(top.v)}” in ${pct(top.b)} of ${clip(names[1])} and ${pct(top.a)} of ${clip(names[0])}${recordedNote}` });
    }
  }
  return { uneven: found.filter((f) => passes(f.strength) && f.p < UNEVEN.p).sort((x, y) => y.strength - x.strength), apart };
}
const passes = (strength: number) => strength >= UNEVEN.strength - 1e-9;
/** Long names and values are cut in sentences, never in the data. */
export const clip = (s: string) => (s.length > 60 ? s.slice(0, 59) + '…' : s);
const pct = (x: number) => Math.round(100 * x) + '%';
const short = (x: number) => String(Math.abs(x) >= 100 ? Math.round(x) : +x.toPrecision(3));
const choose = (n: number, k: number) => { let c = 1; for (let i = 1; i <= Math.min(k, n - k) && c < 1e6; i++) c *= (n - i + 1) / i; return c; };
function mostFrequent(values: string[]) {
  const n = new Map<string, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].reduce((best, x) => (x[1] > best[1] ? x : best))[0];
}
function midRanks(x: number[]) {
  const order = x.map((_, i) => i).sort((i, j) => x[i] - x[j]), out: number[] = new Array(x.length);
  for (let from = 0, to = 0; from < x.length; from = to) {
    while (to < x.length && x[order[to]] === x[order[from]]) to++;
    for (let k = from; k < to; k++) out[order[k]] = (from + 1 + to) / 2;
  }
  return out;
}
