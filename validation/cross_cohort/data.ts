// The five cohorts exactly as the app's "Cross-study" card prepares them, plus the shared feature table for R and Python.
import { readFileSync } from 'node:fs';
import type { Dataset, Settings } from '../../app/src/lib/core/types';
import { harmonise, studyEffects, type Study } from '../../app/src/lib/methods/meta';
import { example } from '../../app/src/test/examples';

export const all: Dataset = example('crc_multistudy');
export const COHORTS = [...new Set(all.samples.map((s) => all.metadata[s].study))].sort();
export const settings = (rank: string) => ({ rank, minPrevalence: 0.1, minRelAbundance: 0, minDepth: 0, normalisation: 'relative', groupField: 'study_condition', groupA: 'control', groupB: 'CRC', alpha: 0.05, topN: 15 }) as Settings;
export const opts = (alpha: number, seed = 1) => ({ alpha, folds: 5, repeats: 2, innerFolds: 5, nLambda: 30, norm: 'log.std' as const, seed }); // the values set in ML.tsx

/** one study per cohort */
export function studies(ds = all): Study[] {
  return COHORTS.map((name) => {
    const at = ds.samples.map((_, j) => j).filter((j) => ds.metadata[ds.samples[j]].study === name);
    const samples = at.map((j) => ds.samples[j]);
    return { id: name, name, field: 'study_condition', a: 'control', b: 'CRC', ds: { ...ds, samples, counts: ds.counts.map((r) => at.map((j) => r[j])) } };
  });
}
export interface Cohort { name: string; rel: Float64Array[]; y: number[]; samples: string[] }
/** the matrices that crossStudy builds: taxa found in every cohort, relative to each sample's own total */
export function panel(rank: string, st = studies()): { taxa: string[]; data: Cohort[] } {
  const eff = st.map((s) => studyEffects(s, { ...settings(rank), minPrevalence: 0, minRelAbundance: 0, minCount: 0, varDrop: 0 }, 'clr'));
  const groups = harmonise(eff, rank).filter((g) => g.members.every((m) => m !== null));
  return { taxa: groups.map((g) => g.name), data: eff.map((e, s) => {
    const idx = [...e.idxA, ...e.idxB];
    return { name: e.study, samples: idx.map((j) => e.proc.samples[j]), rel: idx.map((j) => Float64Array.from(groups.map((g) => e.proc.rel[g.members[s]!][j]))), y: idx.map((_, i) => Number(i >= e.idxA.length)) };
  }) };
}
export const others = <T,>(d: T[], b: number) => d.filter((_, i) => i !== b);
/** a table species x samples as one matrix per cohort, proportions of each sample's own total, controls first */
export function cohorts(samples: string[], rows: number[][]): Cohort[] {
  const y = (j: number) => Number(all.metadata[samples[j]].study_condition === 'CRC');
  const tot = samples.map((_, j) => rows.reduce((s, r) => s + r[j], 0));
  return COHORTS.map((name) => {
    const at = samples.map((_, j) => j).filter((j) => all.metadata[samples[j]].study === name).sort((a, b) => y(a) - y(b) || a - b);
    return { name, samples: at.map((j) => samples[j]), rel: at.map((j) => Float64Array.from(rows, (r) => r[j] / tot[j])), y: at.map(y) };
  });
}
/** the 484 species before the 10% prevalence filter (written by unfiltered.R) */
export function unfiltered(out: string): Cohort[] {
  const [head, ...lines] = readFileSync(`${out}/unfiltered.tsv`, 'utf8').trimEnd().split('\n').map((l) => l.split('\t'));
  return cohorts(head.slice(1), lines.map((l) => l.slice(1).map(Number)));
}
