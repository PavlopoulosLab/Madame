// Puts the chosen files together: do their IDs match, where do they go (a new dataset, or the data already open), and
// the dataset that results. Nothing here changes its inputs.
import { datasetRef } from '../../lib/io/share';
import type { Dataset } from '../../lib/core/types';
import { parseNewick } from '../../lib/core/newick';
import { matchTree } from '../../lib/stats/phylo';
import { NO_TAXONOMY, checkMetadata, checkTaxonomy, checkTree, type Issue } from '../../lib/core/validate';
import { applyVirome } from '../../lib/core/virome';
import type { Slot } from './FormatPreview';
import { bare } from './packCounts';
import type { Read } from './readUpload';
import type { Uploads } from './uploads';

export const SLOTS: Slot[] = ['table', 'meta', 'taxonomy', 'tree', 'viral'];

type Of<S extends Slot> = Extract<Read, { slot: S }>;
const readOf = <S extends Slot>(u: Uploads, slot: S): Of<S> | undefined => {
  const r = u.files[slot]?.read;
  return r?.slot === slot ? (r as Of<S>) : undefined;
};
export const chosenTable = (u: Uploads) => readOf(u, 'table')?.table;

/** Whether any ID of the extra files belongs to the data already open. */
function fits(ds: Dataset, read: Read): boolean {
  switch (read.slot) {
    case 'table': return false;
    case 'meta': return ds.samples.some((s) => read.metadata[s]);
    case 'taxonomy': return ds.features.some((f) => read.taxonomy[f]);
    case 'tree': return matchTree(parseNewick(read.newick), ds).matched > 0;
    case 'viral': return applyVirome(ds, read.records).matched > 0;
  }
}

export interface Plan {
  issues: Record<Slot, Issue[]>;
  /** load a new table, add the files to the open data, or wait (for a table, or for an error to be solved) */
  action: 'load' | 'add' | 'wait';
}

export function planUploads(u: Uploads, open: Dataset): Plan {
  const table = chosenTable(u);
  const reads = SLOTS.flatMap((s) => u.files[s]?.read ?? []);
  // the start-up example is always open: metadata chosen before the table must not be compared with it
  const example = datasetRef(open).kind === 'example';
  const canAdd = !table && reads.length > 0 && reads.every((r) => !(example && (r.slot === 'meta' || r.slot === 'taxonomy')) && fits(open, r));
  const target = table ?? (canAdd ? open : undefined);

  const issues = Object.fromEntries(SLOTS.map((s) => [s, [...(u.files[s]?.issues ?? [])]])) as Record<Slot, Issue[]>;
  const name = (s: Slot) => u.files[s]?.label ?? s;
  const meta = readOf(u, 'meta'), taxonomy = readOf(u, 'taxonomy'), tree = readOf(u, 'tree'), viral = readOf(u, 'viral');
  if (meta) issues.meta.push(...checkMetadata(meta.text, name('meta'), meta, target?.samples, target?.features));
  if (taxonomy) issues.taxonomy.push(...checkTaxonomy(name('taxonomy'), taxonomy.taxonomy, target?.features));
  // the table asks for a taxonomy file only until one that fits is there
  if (table && taxonomy && table.features.some((f) => taxonomy.taxonomy[f])) issues.table = issues.table.map((i) => (i.text.startsWith(NO_TAXONOMY) ? { severity: 'info', file: i.file, text: `The taxonomy comes from ${name('taxonomy')}.` } : i));
  if (tree) issues.tree.push(...checkTree(name('tree'), tree.newick, target?.features));
  if (viral && target && !fits(target, viral)) issues.viral.push({ severity: 'warning', file: name('viral'), text: 'No ID in this file matches a row of the abundance table, so it will be left out. The vOTU or contig names must be the same in both files.', help: 'format-virome' });

  const blocked = SLOTS.some((s) => issues[s].some((i) => i.severity === 'error'));
  return { issues, action: blocked || Object.keys(u.reading).length ? 'wait' : table ? 'load' : canAdd ? 'add' : 'wait' };
}

const replaceNote = (notes: string[], start: string, text: string) => [...notes.filter((n) => !n.startsWith(start)), text];

/** `base` (the new table, or the data already open) with the metadata, taxonomy, tree and viral annotation added. */
export function combineFiles(base: Dataset, u: Uploads): Dataset {
  let d: Dataset = { ...base, notes: [...base.notes] };
  const meta = readOf(u, 'meta'), taxonomy = readOf(u, 'taxonomy'), tree = readOf(u, 'tree'), viral = readOf(u, 'viral');
  if (taxonomy) {
    const hits = d.features.filter((f) => taxonomy.taxonomy[f]);
    d.taxonomy = bare(d.taxonomy, Object.fromEntries(hits.map((f) => [f, taxonomy.taxonomy[f]])));
    // a confidence belongs to its lineage: that of a replaced lineage goes with it
    const sure = bare(Object.fromEntries(Object.entries(d.taxConfidence ?? {}).filter(([f]) => !taxonomy.taxonomy[f])), taxonomy.confidence ?? {});
    d.taxConfidence = Object.keys(sure).length ? sure : undefined;
    if (hits.length) d.notes = d.notes.filter((n) => !n.startsWith('No taxonomy'));
    d.notes = replaceNote(d.notes, 'Taxonomy file matched', `Taxonomy file matched ${hits.length} of ${d.features.length} features.`);
  }
  if (meta) {
    // fields the table already carried (BIOM, an earlier file) are kept; rows for samples that are not in the table are not
    d.metadata = Object.fromEntries(d.samples.map((s) => [s, { ...base.metadata[s], ...meta.metadata[s] }]));
    d.metaFields = [...new Set([...d.metaFields, ...meta.fields])];
    const missing = d.samples.filter((s) => !meta.metadata[s]);
    d.notes = d.notes.filter((n) => !n.includes('no metadata row ('));
    if (missing.length) d.notes.push(`${missing.length} ${missing.length === 1 ? 'sample has' : 'samples have'} no metadata row (e.g. ${missing.slice(0, 3).join(', ')}).`);
  }
  if (tree) {
    const m = matchTree(parseNewick(tree.newick), d);
    d.newick = tree.newick;
    d.notes = replaceNote(d.notes, 'Tree:', `Tree: ${m.matched} of ${d.features.length} features matched a tip${m.unmatchedTips ? ` (${m.unmatchedTips} tips without a feature are pruned)` : ''}.`);
  }
  if (viral) {
    const v = applyVirome(d, viral.records);
    if (v.matched) d = v.ds;
  }
  return d;
}
