import { rarefy } from './rarefy';
// Absolute abundance. Sequencing gives proportions; a measure of total microbial load per sample turns them into
// amounts (cells or gene copies per gram or millilitre):
//   · measured load: a metadata column from flow cytometry (cells/g) or qPCR (16S copies/g)
//   · spike-in: a known amount of a foreign organism (e.g. Salinibacter ruber, Imtechella halotolerans, Allobacillus
//     halotolerans) added to each sample before extraction:  load = (reads − spike reads) / spike reads × spike amount
//     / sample mass; the spike is then removed from the table
// absolute_ij = relative_ij × load_j, where relative_ij is the share of all reads of the sample: a filter that hides taxa does not
// give their part of the load to the others. Optionally the counts are first rarefied to an even sampling depth (reads per
// unit of load), the quantitative microbiome profiling (QMP) of Vandeputte et al. 2017.
import type { Dataset } from './types';
import { mulberry32 } from '../stats/stats';

export interface AbsoluteSettings {
  method: 'load' | 'spike';
  /** metadata column with the measured load (method 'load') */
  loadField?: string;
  /** spike-in features (method 'spike') */
  spike?: string[];
  /** amount of spike added (cells or copies), or a metadata column with it */
  spikeAmount?: number;
  spikeField?: string;
  /** sample mass or volume column (divides the load); optional */
  massField?: string;
  unit?: string;
  /** QMP: rarefy to even sampling depth before scaling */
  qmp?: boolean;
}

const KNOWN_SPIKES = /salinibacter|imtechella|allobacillus|truepera|spike/i;
export function suggestSpikes(ds: Dataset): string[] {
  return ds.features.filter((f) => KNOWN_SPIKES.test(f) || KNOWN_SPIKES.test((ds.taxonomy[f] ?? []).join(' ')));
}
export function validLoad(v: number | undefined): v is number {
  return v !== undefined && Number.isFinite(v) && v > 0;
}
function numField(ds: Dataset, s: string, f?: string) {
  const x = f ? Number(ds.metadata[s]?.[f]?.trim()) : NaN;
  return validLoad(x) ? x : NaN;
}
export const numericFields = (ds: Dataset) => ds.metaFields.filter(f =>
  ds.samples.some(s => validLoad(numField(ds,s,f))));

/** Load per sample (NaN when it cannot be computed). */
export function computeLoad(ds: Dataset, a: AbsoluteSettings): number[] {
  const spike = new Set(a.spike ?? []);
  return ds.samples.map((s, j) => {
    const mass = a.massField ? numField(ds, s, a.massField) : 1;
    if (a.method === 'load') return numField(ds, s, a.loadField) / mass;
    let S = 0, N = 0;
    ds.features.forEach((f, i) => { const c = ds.counts[i][j]; N += c; if (spike.has(f)) S += c; });
    const amount = a.spikeField ? numField(ds, s, a.spikeField) : a.spikeAmount ?? NaN;
    return S > 0 && validLoad(amount) ? ((N - S) / S) * amount / mass : NaN;
  }).map(v => validLoad(v) ? v : NaN);
}

/** Subset step: attach the load per sample and drop the spike-in features. */
export function applyAbsolute(ds: Dataset, a: AbsoluteSettings | undefined): Dataset {
  if (!a) return ds;
  const load = computeLoad(ds, a);
  const sampleLoad = Object.fromEntries(ds.samples.map((s, j) => [s, load[j]]));
  if (a.method !== 'spike' || !a.spike?.length) return { ...ds, sampleLoad };
  const drop = new Set(a.spike);
  const keep = ds.features.map((f, i) => [f, i] as const).filter(([f]) => !drop.has(f));
  // reads per spike-in read hold for the rows that are here, whatever a reduced table has lost
  return { ...ds, sampleLoad, loadShare: undefined, features: keep.map(([f]) => f), counts: keep.map(([, i]) => ds.counts[i]) };
}

/** Absolute abundances (taxa × samples) from relative abundances and loads; QMP rarefies counts first. `kept`: the share of each
 *  sample that these taxa hold, when others were filtered out (Processed.kept). */
export function absoluteMatrix(rel: number[][], counts: number[][], load: number[], qmp: boolean, isRelative: boolean, seed = 42, kept: number[] = load.map(() => 1)): number[][] {
  if (!qmp || isRelative) return rel.map((r) => r.map((v, j) => (validLoad(load[j]) ? v * kept[j] * load[j] : NaN)));
  // the reads of the hidden taxa are drawn too, as one more row
  const hidden = load.map((_, j) => { const n = counts.reduce((s, r) => s + r[j], 0); return Math.round(n / kept[j] - n); });
  if (hidden.some((n) => n > 0)) return absoluteMatrix([...rel, hidden], [...counts, hidden], load, qmp, isRelative, seed).slice(0, -1);
  const depth = load.map((_, j) => counts.reduce((s, r) => s + r[j], 0));
  const ok = load.map((l, j) => Number.isFinite(l) && l > 0 && depth[j] > 0);
  const target = Math.min(...load.map((l, j) => (ok[j] ? depth[j] / l : Infinity))); // reads per unit of load
  const depths = load.map((l,j) => ok[j] ? Math.min(depth[j], Math.round(l * target)) : 0);
  const out = rarefy(counts, depths, seed);
  for (const row of out) for (let j=0; j<load.length; j++) row[j] = ok[j] ? row[j] / target : NaN;
  return out;
}

export function describeAbsolute(a: AbsoluteSettings | undefined): string {
  if (!a) return '';
  const src = a.method === 'load' ? `measured load (${a.loadField})` : `spike-in (${(a.spike ?? []).join(', ')})`;
  return `absolute abundance from ${src}${a.massField ? ` per ${a.massField}` : ''}${a.qmp ? ', QMP rarefaction' : ''}`;
}

// ---------- simulated tutorial: the IBD example with flow-cytometry loads and a Salinibacter spike-in ----------
export function absoluteExample(base: Dataset): Dataset {
  const rng = mulberry32(5);
  const field = base.metaFields.find((f) => /diagnos/i.test(f)) ?? base.metaFields[0];
  const metadata: Dataset['metadata'] = {};
  const spikeRow: number[] = [];
  const AMOUNT = 1e9; // spike cells added per sample
  base.samples.forEach((s, j) => {
    const ibd = !/control|healthy/i.test(base.metadata[s]?.[field] ?? '');
    // lower microbial load in IBD (Vandeputte et al. 2017 reported lower loads in Crohn's disease)
    const load = (ibd ? 4e10 : 1.1e11) * Math.exp(0.35 * (rng() + rng() + rng() - 1.5));
    const mass = +(0.15 + rng() * 0.1).toFixed(3);
    const reads = base.counts.reduce((sum, r) => sum + r[j], 0);
    const f = AMOUNT / (AMOUNT + load * mass);
    spikeRow.push(Math.round((reads * f) / (1 - f)));
    const measured = load * Math.exp(0.15 * (rng() - 0.5)); // flow cytometry with some measurement error
    metadata[s] = { ...base.metadata[s], cells_per_g: measured.toExponential(3), sample_mass_g: String(mass), spike_cells: String(AMOUNT) };
  });
  const spike = 'Salinibacter_ruber_spike';
  return {
    ...base, ref: { kind: 'example', example: 'absolute' }, name: 'Example: IBD vs control with microbial loads (simulated)', metadata, metaFields: [...base.metaFields, 'cells_per_g', 'sample_mass_g', 'spike_cells'],
    features: [...base.features, spike], counts: [...base.counts, spikeRow],
    taxonomy: { ...base.taxonomy, [spike]: ['Bacteria', 'Rhodothermota', 'Rhodothermia', 'Rhodothermales', 'Salinibacteraceae', 'Salinibacter', 'Salinibacter ruber (spike-in)'] },
    notes: [...base.notes, 'Microbial loads simulated: flow-cytometry cells per gram (lower in IBD) and a Salinibacter ruber spike-in of 10⁹ cells per sample, so both absolute-abundance methods can be compared. Not measurements.'],
  };
}
