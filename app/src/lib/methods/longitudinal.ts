// Longitudinal / repeated-measures helpers (definitions follow q2-longitudinal, Bokulich et al. 2018 mSystems):
// per-subject trajectories, distance to baseline, first distances, first differences, volatility control limits,
// and per-taxon individuality (intraclass correlation from a one-way ANOVA on subject).
import type { Dataset, Processed } from '../core/types';
import { fieldType } from '../stats/lm';
import { isMissing } from '../core/missing';
import { inNumberOrder } from '../core/order';
import { mean } from '../stats/stats';

export interface LongSpec { subject: string; time: string; group: string; baseline: string }
/** group of a subject whose samples lie in more than one, as in a crossover study: as in groupByTime it belongs to none of them */
export const SEVERAL_GROUPS = 'several groups';
export interface Subject { id: string; group: string; samples: number[]; times: number[] }
export interface LongStructure { subjects: Subject[]; times: number[]; timeLabels: string[]; numericTime: boolean; groups: string[] }

/** Guess subject / time / group fields from the metadata (subject: repeated IDs; time: numeric or ordered few-level field). */
export function detectLongitudinal(ds: Dataset): Partial<LongSpec> {
  const vals = (f: string) => ds.samples.map((s) => { const v = ds.metadata[s]?.[f]; return isMissing(v) ? '' : v; });
  const n = ds.samples.length;
  const cand = ds.metaFields.map((f) => { const v = vals(f); const u = new Set(v.filter(Boolean)); return { f, v, u: u.size, type: fieldType(v) }; });
  // Repeated categories such as country or batch are not evidence of repeated subjects.
  const subject = cand.filter(c => c.u >= 2 && c.u < n &&
    /^(?:(?:study|sample)[_ .-]?)?(?:subj(?:ect)?|patient|participant|host|individual|donor|mouse|animal|person|pair)(?:[_ .-]?(?:id|code|number|no))?$|^id$/i.test(c.f) &&
    c.u < c.v.filter(Boolean).length
  ).sort((a, b) => b.u - a.u)[0];
  // a time changes within a subject: a diagnosis at the time of sampling, or a year of birth, does not
  const changes = (v: string[]) => { const first = new Map<string, string>(); return !subject || v.some((x, i) => { const id = subject.v[i]; if (!id || !x) return false; if (!first.has(id)) first.set(id, x); return first.get(id) !== x; }); };
  const time = cand.filter((c) => c !== subject && /day|time|week|month|visit|age_days|timepoint|hour|year/i.test(c.f) && c.u >= 2 && changes(c.v)).sort((a, b) => (a.type === 'numeric' ? -1 : 1) - (b.type === 'numeric' ? -1 : 1))[0];
  const group = cand.find(c => {
    if (!subject || c === subject || c === time || c.type !== 'categorical' || c.u < 2 || c.u > 6) return false;
    const assignments = new Map<string, string>();
    return c.v.every((value, i) => {
      const id = subject.v[i];
      if (!id) return true;
      if (assignments.has(id)) return assignments.get(id) === value;
      assignments.set(id, value);
      return true;
    });
  });
  return { subject: subject?.f, time: time?.f, group: group?.f ?? '' };
}

/** Times in words: what lies before the start comes first and what follows it last, whatever the alphabet says; the rest stands between them, in the order of its numbers. */
const stage = (t: string) => { const m = t.match(/(?:^|[\W_\d])(?:(pre(?!s)|before|baseline|start|initial)|post|after|follow|end|final|last)/i); return !m ? 1 : m[1] ? 0 : 2; };
export const inTimeOrder = (times: string[]) => inNumberOrder(times).sort((a, b) => stage(a) - stage(b));

/** Order each subject's samples by time. Times that are not numbers are in the order of inTimeOrder, which the page tells. */
export function structure(ds: Dataset, samples: string[], spec: LongSpec): LongStructure {
  const raw = samples.map((s) => ds.metadata[s]?.[spec.time] ?? '');
  const present = raw.filter((x) => !isMissing(x));
  const numericTime = present.length > 0 && (fieldType(raw) === 'numeric' || present.every((x) => !isNaN(Number(x))));
  const hasTime = (x: string) => !isMissing(x) && !(numericTime && isNaN(Number(x)));
  // one label per time: "1" and "1.0" are the same day
  const times = [...new Map(present.filter(hasTime).map((x) => [numericTime ? Number(x) : x, x])).values()];
  const labels = numericTime ? times.sort((a, b) => Number(a) - Number(b)) : inTimeOrder(times);
  const tval = (x: string) => (numericTime ? Number(x) : labels.indexOf(x));
  const bySubject = new Map<string, Subject>();
  samples.forEach((s, j) => {
    const sid = ds.metadata[s]?.[spec.subject];
    if (isMissing(sid) || !hasTime(raw[j])) return;
    const group = ds.metadata[s]?.[spec.group];
    if (!bySubject.has(sid)) bySubject.set(sid, { id: sid, group: spec.group ? 'NA' : 'all', samples: [], times: [] });
    const sub = bySubject.get(sid)!;
    if (spec.group && !isMissing(group)) sub.group = sub.group === 'NA' || sub.group === group ? group : SEVERAL_GROUPS;
    sub.samples.push(j); sub.times.push(tval(raw[j]));
  });
  const subjects = [...bySubject.values()].map((s) => {
    const o = s.times.map((t, k) => [t, s.samples[k]] as [number, number]).sort((a, b) => a[0] - b[0]);
    return { ...s, times: o.map((x) => x[0]), samples: o.map((x) => x[1]) };
  }).sort((a, b) => a.group.localeCompare(b.group) || a.id.localeCompare(b.id, undefined, { numeric: true }));
  return { subjects, times: labels.map(tval), timeLabels: labels, numericTime, groups: [...new Set(subjects.map((s) => s.group))].sort() };
}

/** Baseline sample of each subject: the sample at the chosen baseline time, or the subject's earliest sample. */
export function baselineOf(s: Subject, baselineTime: number | null): number | null {
  if (baselineTime !== null) { const k = s.times.indexOf(baselineTime); if (k >= 0) return s.samples[k]; return null; }
  return s.samples[0] ?? null;
}

export interface TimePoint { subject: string; group: string; time: number; value: number }

/** Distance of every sample to its subject's baseline (q2-longitudinal "distances to baseline"). */
export function distanceToBaseline(D: number[][], L: LongStructure, baselineTime: number | null): TimePoint[] {
  const out: TimePoint[] = [];
  for (const s of L.subjects) {
    const b = baselineOf(s, baselineTime);
    if (b === null) continue;
    s.samples.forEach((j, k) => out.push({ subject: s.id, group: s.group, time: s.times[k], value: D[b][j] }));
  }
  return out;
}

/** Distance between consecutive samples of each subject, assigned to the later time ("first distances"). */
export function firstDistances(D: number[][], L: LongStructure): TimePoint[] {
  const out: TimePoint[] = [];
  for (const s of L.subjects) for (let k = 1; k < s.samples.length; k++) out.push({ subject: s.id, group: s.group, time: s.times[k], value: D[s.samples[k - 1]][s.samples[k]] });
  return out;
}

/** Value of a per-sample metric over time; or its first differences / change from baseline. */
export function metricSeries(metric: number[], L: LongStructure, mode: 'value' | 'first' | 'baseline', baselineTime: number | null): TimePoint[] {
  const out: TimePoint[] = [];
  for (const s of L.subjects) {
    const b = mode === 'baseline' ? baselineOf(s, baselineTime) : null;
    s.samples.forEach((j, k) => {
      if (mode === 'value') out.push({ subject: s.id, group: s.group, time: s.times[k], value: metric[j] });
      else if (mode === 'first' && k > 0) out.push({ subject: s.id, group: s.group, time: s.times[k], value: metric[j] - metric[s.samples[k - 1]] });
      else if (mode === 'baseline' && b !== null) out.push({ subject: s.id, group: s.group, time: s.times[k], value: metric[j] - metric[b] });
    });
  }
  return out;
}

/** Group mean ± standard error per time point. */
export function groupMeans(pts: TimePoint[]): { group: string; time: number; mean: number; se: number; n: number }[] {
  const key = (p: TimePoint) => `${p.group}␟${p.time}`;
  const m = new Map<string, number[]>();
  pts.forEach((p) => { if (!m.has(key(p))) m.set(key(p), []); m.get(key(p))!.push(p.value); });
  return [...m.entries()].map(([k, v]) => {
    const [group, t] = k.split('␟');
    const mu = mean(v);
    const sd = v.length > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - mu) ** 2, 0) / (v.length - 1)) : 0;
    return { group, time: Number(t), mean: mu, se: v.length > 1 ? sd / Math.sqrt(v.length) : 0, n: v.length };
  }).sort((a, b) => a.group.localeCompare(b.group) || a.time - b.time);
}

/** q2-longitudinal volatility control limits: global mean ± 2 and ± 3 SD of the metric. */
export function controlLimits(values: number[]) {
  const mu = mean(values);
  const sd = Math.sqrt(values.reduce((s, x) => s + (x - mu) ** 2, 0) / Math.max(1, values.length - 1));
  return { mean: mu, sd, warn: [mu - 2 * sd, mu + 2 * sd], alarm: [mu - 3 * sd, mu + 3 * sd] };
}

export interface TaxonDynamics { taxon: string; index: number; icc: number; volatility: number; maxChange: number; changeGroup: string }

/**
 * Per taxon: individuality = ICC(1) from a one-way ANOVA of CLR on subject (share of variance between subjects),
 * volatility = mean |first difference| of CLR within subjects, and the largest group-mean change from baseline.
 */
export function taxonDynamics(p: Processed, L: LongStructure, baselineTime: number | null): TaxonDynamics[] {
  const subs = L.subjects.filter((s) => s.samples.length >= 2);
  const N = subs.reduce((a, s) => a + s.samples.length, 0), k = subs.length;
  const n0 = (N - subs.reduce((a, s) => a + s.samples.length ** 2, 0) / N) / (k - 1); // ANOVA mean group size for unbalanced data
  return p.taxa.map((taxon, i) => {
    const y = p.clr[i];
    const grand = mean(subs.flatMap((s) => s.samples.map((j) => y[j])));
    let ssb = 0, ssw = 0, vol = 0, nv = 0;
    for (const s of subs) {
      const v = s.samples.map((j) => y[j]);
      const m = mean(v);
      ssb += v.length * (m - grand) ** 2;
      ssw += v.reduce((a, x) => a + (x - m) ** 2, 0);
      for (let t = 1; t < v.length; t++) { vol += Math.abs(v[t] - v[t - 1]); nv++; }
    }
    const msb = ssb / Math.max(1, k - 1), msw = ssw / Math.max(1, N - k);
    const icc = (msb - msw) / (msb + (n0 - 1) * msw);
    const ch = groupMeans(metricSeries(y, L, 'baseline', baselineTime));
    const top = ch.reduce((best, c) => (Math.abs(c.mean) > Math.abs(best.mean) ? c : best), { group: '', mean: 0 } as { group: string; mean: number });
    return { taxon, index: i, icc: isFinite(icc) ? icc : 0, volatility: nv ? vol / nv / Math.LN2 : 0, maxChange: top.mean / Math.LN2, changeGroup: top.group };
  });
}
