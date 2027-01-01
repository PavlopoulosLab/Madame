// Data and small helpers for model_comparison, feature_stability and metadata_prediction.
import { mkdirSync, writeFileSync } from 'node:fs';
import { processDataset } from '../../app/src/lib/core/process';
import type { Dataset, Processed, Settings } from '../../app/src/lib/core/types';
import type { Design } from '../../app/src/lib/ml/types';
import { metadataQuestion } from '../../app/src/lib/ml/screen';
import { mulberry32, randNormal } from '../../app/src/lib/stats/stats';
import { example } from '../../app/src/test/examples';

export const save = (out: string, name: string, head: string[], rows: (string | number)[][]) => { mkdirSync(out, { recursive: true }); writeFileSync(`${out}/${name}.tsv`, [head, ...rows].map((r) => r.join('\t')).join('\n') + '\n'); };
export const shuffle = <T,>(v: T[], rng: () => number) => { const a = [...v]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
/** labels moved among the members of each group only */
export function shuffleWithin(y: number[], group: string[], rng: () => number): number[] {
  const out = [...y];
  for (const g of new Set(group)) { const at = group.flatMap((v, i) => (v === g ? [i] : [])), own = shuffle(at.map((i) => y[i]), rng); at.forEach((i, k) => { out[i] = own[k]; }); }
  return out;
}

/** The five colorectal cancer cohorts as the page prepares them: species, no filter before the folds. `fields`: metadata, complete cases. */
export const settings = { rank: 'Species', minPrevalence: 0, minRelAbundance: 0, minDepth: 0, normalisation: 'relative', groupField: 'study_condition', groupA: 'control', groupB: 'CRC' } as Settings;
let crc: { ds: Dataset; proc: Processed } | null = null;
export function cohorts(fields: string[] = [], keep: string[] | null = null) {
  if (!crc) { const ds = example('crc_multistudy'); crc = { ds, proc: processDataset(ds, settings) }; }
  const { ds, proc } = crc, q = metadataQuestion(ds, ds, proc, settings, fields, { study: 'study' });
  const at = q.samples.flatMap((s, i) => (!keep || keep.includes(ds.metadata[s].study) ? [i] : []));
  return { ...q, design: { ...q.design, rows: at.map((i) => q.design.rows[i]) }, y: at.map((i) => q.y[i]), samples: at.map((i) => q.samples[i]), study: at.map((i) => ds.metadata[q.samples[i]].study) };
}

/** Taxa like those of a real table: log-normal abundances with zeros that are likelier for rare taxa. `shift(i, j)`: change of taxon j in sample i, natural log. */
export function community(n: number, p: number, rng: () => number, shift: (i: number, j: number) => number): Design {
  const centre = Array.from({ length: p }, () => 2 * randNormal(rng));
  const rows = Array.from({ length: n }, (_, i) => {
    const r = Float64Array.from({ length: p }, (_, j) => { const x = centre[j] + shift(i, j) + randNormal(rng); return rng() < 1 / (1 + Math.exp(x + 1)) ? 0 : Math.exp(x); }), t = r.reduce((a, b) => a + b, 0);
    return r.map((v) => v / t);
  });
  return { rows, names: centre.map((_, j) => `taxon ${j}`), taxa: p };
}
export { mulberry32, randNormal };
