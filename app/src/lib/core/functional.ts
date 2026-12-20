// Functional profiles: HUMAnN (pathabundance / genefamilies, joined tables, stratified rows) and PICRUSt2
// (unstratified, stratified wide "function / sequence" and long "contrib" outputs). Functions become features;
// a hierarchy is derived from the identifier when it carries one (EC numbers), otherwise the type is the only level.
import type { Dataset, FunctionContrib } from './types';
import type { Grid } from './parse';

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
  if (/^K\d{5}\b/.test(id)) return 'KEGG ortholog';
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

export function parseFunctional(g: Grid, name: string): Dataset {
  const lower = g.header.map((h) => h.toLowerCase());
  const ds: Dataset = { name, source: 'functions', kind: 'functions', rankNames: FUNCTION_RANKS, samples: [], features: [], counts: [], taxonomy: {}, metadata: {}, metaFields: [], isRelative: true, notes: [] };
  const contribTaxa = new Map<string, number>();
  const rows: FunctionContrib['rows'] = {};
  const addContrib = (feat: string, taxon: string, vals: number[]) => {
    const lab = contributorLabel(taxon);
    let t = contribTaxa.get(lab);
    if (t === undefined) { t = contribTaxa.size; contribTaxa.set(lab, t); }
    const list = (rows[feat] ??= []);
    const ex = list.find((x) => x.t === t);
    if (ex) vals.forEach((v, j) => (ex.v[j] += v)); else list.push({ t, v: [...vals] });
  };
  const featIdx = new Map<string, number>();
  const addFeature = (id: string, label: string, vals: number[]) => {
    let k = featIdx.get(id);
    if (k === undefined) { k = ds.features.length; featIdx.set(id, k); ds.features.push(id); ds.counts.push(new Array(ds.samples.length).fill(0)); ds.taxonomy[id] = functionLineage(id, label); }
    vals.forEach((v, j) => (ds.counts[k!][j] += v));
  };
  const split = (s: string) => { const m = s.match(/^(.+?):\s+(.+)$/); return m ? { id: m[1].trim(), label: `${m[1].trim()}: ${m[2].trim()}` } : { id: s.trim(), label: s.trim() }; };

  if (lower.includes('taxon_function_abun')) {
    // PICRUSt2 long contrib format: one row per sample × function × taxon
    const iS = lower.indexOf('sample'), iF = lower.indexOf('function'), iT = lower.indexOf('taxon'), iV = lower.indexOf('taxon_function_abun');
    ds.samples = [...new Set(g.rows.map((r) => r[iS]))];
    const sPos = new Map(ds.samples.map((s, j) => [s, j]));
    for (const r of g.rows) {
      const vals = new Array(ds.samples.length).fill(0);
      vals[sPos.get(r[iS])!] = num(r[iV],r[iS],r[iF]);
      addFeature(r[iF], r[iF], vals);
      addContrib(r[iF], r[iT], vals);
    }
    ds.notes.push('PICRUSt2 contribution table: function totals are the sums of the taxon contributions.');
  } else if (lower[1] === 'sequence' || (lower[1] === 'description' && lower[2] === 'sequence')) {
    // PICRUSt2 stratified wide: function [description] sequence samples…
    const off = lower[1] === 'description' ? 3 : 2;
    ds.samples = g.header.slice(off);
    for (const r of g.rows) {
      const vals = ds.samples.map((_, j) => num(r[j + off],ds.samples[j],r[0]));
      const label = off === 3 && r[1] ? `${r[0]}: ${r[1]}` : r[0];
      addFeature(r[0], label, vals);
      addContrib(r[0], r[off - 1], vals);
    }
    ds.notes.push('PICRUSt2 stratified table: function totals are the sums over contributing sequences.');
  } else {
    // HUMAnN (with optional stratified rows) or PICRUSt2 unstratified (function [description] samples…)
    const off = lower[1] === 'description' ? 2 : 1;
    ds.samples = g.header.slice(off).map(sampleName);
    let skipped = 0, strat = 0;
    for (const r of g.rows) {
      const raw = r[0];
      if (!raw) continue;
      const vals = ds.samples.map((_, j) => num(r[j + off],ds.samples[j],r[0]));
      const [fn, taxon] = raw.split('|');
      if (/^(UNMAPPED|UNINTEGRATED|UNGROUPED)$/i.test(fn.trim())) { if (!taxon) skipped++; continue; }
      const { id, label } = off === 2 && r[1] ? { id: fn.trim(), label: `${fn.trim()}: ${r[1]}` } : split(fn);
      if (taxon) { strat++; addContrib(id, taxon, vals); continue; }
      addFeature(id, label, vals);
    }
    if (skipped) ds.notes.push('UNMAPPED / UNINTEGRATED rows were left out of the function table.');
    if (strat) ds.notes.push(`HUMAnN stratified rows: ${strat.toLocaleString()} function × taxon contributions kept for the Functions view.`);
  }
  if (contribTaxa.size) ds.contrib = { taxa: [...contribTaxa.keys()], samples: [...ds.samples], rows };
  const types = [...new Set(ds.features.map((f) => ds.taxonomy[f][0]))];
  ds.notes.unshift(`Functional profile: ${ds.features.length.toLocaleString()} ${types.join(' / ')} features. Values are treated as relative abundances with unknown read depths.`);
  return ds;
}
