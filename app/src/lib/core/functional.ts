// Functional profiles: HUMAnN (pathabundance / genefamilies, joined tables, stratified rows) and PICRUSt2
// (unstratified, stratified wide "function / sequence" and long "contrib" outputs). Functions become features;
// a hierarchy is derived from the identifier when it carries one (EC numbers), otherwise the type is the only level.
import type { Dataset, FunctionContrib } from './types';
import type { Grid } from './parse';
import { assertCells } from './large';

const EC_CLASS: Record<string, string> = { 1: 'Oxidoreductases', 2: 'Transferases', 3: 'Hydrolases', 4: 'Lyases', 5: 'Isomerases', 6: 'Ligases', 7: 'Translocases' };
export const FUNCTION_RANKS = ['Type', 'Class', 'Subclass', 'Sub-subclass', 'Sub-subclass', 'Sub-subclass', 'Function'];

export function isFunctionalGrid(g: Grid): boolean {
  const h0 = g.header[0] ?? '';
  if (/^#?\s*(pathway|gene ?family|gene_family)\b/i.test(h0)) return true;
  if (/^(function|pathway)$/i.test(h0)) return true;
  const lower = g.header.map((h) => h.toLowerCase());
  return lower.includes('sample') && lower.includes('function') && lower.includes('taxon_function_abun');
}

function functionType(id: string): string {
  if (/^(ko:)?K\d{5}\b/.test(id)) return 'KEGG ortholog';
  if (/^(EC:)?\d+\.[\d-]+\.[\d-]+\.[\d-]+/.test(id)) return 'Enzyme (EC)';
  if (/^UniRef\d+_/.test(id)) return 'UniRef gene family';
  if (/^(COG|NOG|ENOG)\d+/.test(id)) return 'COG';
  if (/^(PF|pfam)\d+/i.test(id)) return 'Pfam';
  return 'MetaCyc pathway';
}

/** 7-level lineage for a function: type → (EC class → subclass → sub-subclass) → function label. */
export function functionLineage(id: string, label: string): string[] {
  const type = functionType(id);
  if (type === 'Enzyme (EC)') {
    const ec = id.replace(/^EC:/, '').split('.');
    const c = `EC ${ec[0]} ${EC_CLASS[ec[0]] ?? ''}`.trim(), sc = `EC ${ec[0]}.${ec[1]}`, ssc = `EC ${ec[0]}.${ec[1]}.${ec[2]}`;
    return [type, c, sc, ssc, ssc, ssc, label];
  }
  return [type, type, type, type, type, type, label];
}

/**
 * Which taxa drive the change of a function between two groups. Contributions are read counts (PICRUSt2) or RPK
 * (HUMAnN), so each is taken as a share of all the functions measured in its sample: raw group means would mostly show
 * the sequencing depth and could contradict the test of the function itself, which uses shares.
 */
export function contributionShift(rows: { taxon: string; v: number[] }[], depth: number[], a: number[], b: number[]): { taxon: string; a: number; b: number; d: number }[] {
  const mean = (v: number[], idx: number[]) => idx.reduce((s, j) => s + (depth[j] > 0 ? v[j] / depth[j] : 0), 0) / Math.max(1, idx.length);
  return rows.map((r) => { const x = mean(r.v, a), y = mean(r.v, b); return { taxon: r.taxon, a: x, b: y, d: y - x }; });
}

/** "g__Bacteroides.s__Bacteroides_vulgatus" → "Bacteroides vulgatus"; other ids are kept. */
export function contributorLabel(s: string): string {
  if (/^unclassified$/i.test(s)) return 'unclassified';
  const sp = s.match(/s__([^.|]+)/), ge = s.match(/g__([^.|]+)/);
  if (sp) return sp[1].replace(/_/g, ' ');
  if (ge) return ge[1].replace(/_/g, ' ');
  return s;
}

const sampleName = (h: string) => h.replace(/_(Abundance(-RPKs|-CPM|-RELAB)?|pathabundance|genefamilies)(_.*)?$/i, '').replace(/_Abundance$/i, '');
function num(s: string | undefined, sample: string, feature: string) {
  const v = Number(s);
  if (!s?.trim() || !Number.isFinite(v) || v<0) throw Error('Invalid abundance for '+sample+' at '+feature+'.');
  return v;
}

export function parseFunctional(g: Grid, name: string, maxCells?: number): Dataset {
  const lower = g.header.map((h) => h.toLowerCase());
  const ds: Dataset = { name, source: 'functions', kind: 'functions', rankNames: FUNCTION_RANKS, samples: [], features: [], counts: [], taxonomy: Object.create(null), metadata: {}, metaFields: [], isRelative: true, notes: [] };
  const contribTaxa = new Map<string, number>();
  const rows: FunctionContrib['rows'] = Object.create(null); // keys come from the file
  const contribRow = (feat: string, taxon: string): number[] => {
    const lab = contributorLabel(taxon);
    let t = contribTaxa.get(lab);
    if (t === undefined) { t = contribTaxa.size; contribTaxa.set(lab, t); }
    const list = (rows[feat] ??= []);
    let ex = list.find((x) => x.t === t);
    if (!ex) { ex = { t, v: new Array<number>(ds.samples.length).fill(0) }; list.push(ex); }
    return ex.v;
  };
  const featIdx = new Map<string, number>();
  const featureRow = (id: string, label: string): number[] => {
    let k = featIdx.get(id);
    if (k === undefined) { k = ds.features.length; featIdx.set(id, k); ds.features.push(id); ds.counts.push(new Array(ds.samples.length).fill(0)); ds.taxonomy[id] = functionLineage(id, label); }
    return ds.counts[k];
  };
  const add = (row: number[], vals: number[]) => vals.forEach((v, j) => (row[j] += v));
  const split = (s: string) => { const m = s.match(/^(.+?):\s+(.+)$/); return m ? { id: m[1].trim(), label: `${m[1].trim()}: ${m[2].trim()}` } : { id: s.trim(), label: s.trim() }; };

  if (lower.includes('taxon_function_abun')) {
    // PICRUSt2 long contrib format: one row per sample × function × taxon
    const iS = lower.indexOf('sample'), iF = lower.indexOf('function'), iT = lower.indexOf('taxon'), iV = lower.indexOf('taxon_function_abun');
    ds.samples = [...new Set(g.rows.map((r) => r[iS]))];
    // a long table can name many more function × taxon × sample cells than it has rows
    assertCells(new Set(g.rows.map((r) => r[iF] + '\t' + r[iT])).size, ds.samples.length, maxCells);
    const sPos = new Map(ds.samples.map((s, j) => [s, j]));
    for (const r of g.rows) {
      const j = sPos.get(r[iS])!, v = num(r[iV],r[iS],r[iF]);
      featureRow(r[iF], r[iF])[j] += v;
      contribRow(r[iF], r[iT])[j] += v;
    }
    ds.notes.push('PICRUSt2 contribution table: function totals are the sums of the taxon contributions.');
  } else if (lower[1] === 'sequence' || (lower[1] === 'description' && lower[2] === 'sequence')) {
    // PICRUSt2 stratified wide: function [description] sequence samples…
    const off = lower[1] === 'description' ? 3 : 2;
    ds.samples = g.header.slice(off);
    for (const r of g.rows) {
      const vals = ds.samples.map((_, j) => num(r[j + off],ds.samples[j],r[0]));
      const label = off === 3 && r[1] ? `${r[0]}: ${r[1]}` : r[0];
      add(featureRow(r[0], label), vals);
      add(contribRow(r[0], r[off - 1]), vals);
    }
    ds.notes.push('PICRUSt2 stratified table: function totals are the sums over contributing sequences.');
  } else {
    // HUMAnN (with optional stratified rows) or PICRUSt2 unstratified (function [description] samples…)
    const off = lower[1] === 'description' ? 2 : 1;
    ds.samples = g.header.slice(off).map(sampleName);
    let skipped = 0, strat = 0;
    const labels = new Map<string, string>();
    for (const r of g.rows) {
      const raw = r[0];
      if (!raw) continue;
      const vals = ds.samples.map((_, j) => num(r[j + off],ds.samples[j],r[0]));
      const [fn, taxon] = raw.split('|');
      if (/^((READS_)?UNMAPPED|UNINTEGRATED|UNGROUPED)$/i.test(fn.trim())) { if (!taxon) skipped++; continue; }
      const { id, label } = off === 2 && r[1] ? { id: fn.trim(), label: `${fn.trim()}: ${r[1]}` } : split(fn);
      if (taxon) { strat++; labels.set(id, label); add(contribRow(id, taxon), vals); continue; }
      add(featureRow(id, label), vals);
    }
    // humann_split_stratified_table puts the rows of the whole community in a file of their own
    const summed = [...labels].filter(([id]) => !featIdx.has(id));
    for (const [id, label] of summed) { const row = featureRow(id, label); for (const c of rows[id]) add(row, c.v); }
    if (summed.length) ds.notes.push(`${summed.length.toLocaleString('en')} ${summed.length === 1 ? 'function has' : 'functions have'} only stratified rows here, so the values are the sums over the contributing taxa. HUMAnN calculates a pathway of the whole community in another way, so for pathways load the unstratified table.`);
    if (skipped) ds.notes.push('UNMAPPED / UNINTEGRATED rows were left out of the function table.');
    if (strat) ds.notes.push(`HUMAnN stratified rows: ${strat.toLocaleString('en')} function × taxon contributions kept for Functional profiles.`);
  }
  if (contribTaxa.size) ds.contrib = { taxa: [...contribTaxa.keys()], samples: [...ds.samples], rows };
  const types = [...new Set(ds.features.map((f) => ds.taxonomy[f][0]))];
  ds.notes.unshift(`Functional profile: ${ds.features.length.toLocaleString('en')} ${types.join(' / ')} features. Values are treated as relative abundances with unknown read depths.`);
  return ds;
}
