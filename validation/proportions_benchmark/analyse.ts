// The app's own route for relative abundances: processDataset with isRelative, then runDA (or the single design model), and the scoring of its calls.
import { processDataset } from '../../app/src/lib/core/process';
import { direction, runDA, type DARow } from '../../app/src/lib/methods/da';
import { runDesignDA } from '../../app/src/lib/methods/designDA';
import { buildDesign } from '../../app/src/lib/stats/lm';

const alpha = 0.05, TOL = 0.1; // log2 units: a smaller change relative to the total or to the CLR mean counts as no change
export type Call = (r: DARow) => number;
/** Direction of the call of each rule: 1, -1 or 0. */
const RULES: Record<string, Call> = {
  clr_t: (r) => (r.methods.clr_t.q < alpha ? direction(r.methods.clr_t) : 0),
  wilcox: (r) => (r.methods.wilcox.q < alpha ? direction(r.methods.wilcox) : 0),
  consensus: (r) => ({ up: 1, down: -1, ns: 0 })[r.call],
};
const DESIGN: Record<string, Call> = { clr_lm: (r) => (r.methods.clr_lm.q < alpha ? direction(r.methods.clr_lm) : 0) };

export function analyse(rel: number[][], group: number[], minPrevalence: number, batch?: (number | string)[]): { rows: DARow[]; rules: Record<string, Call>; dropped: number } {
  const samples = group.map((_, j) => 's' + j), features = rel.map((_, i) => 'f' + i);
  const metadata = Object.fromEntries(samples.map((s, j) => [s, { group: group[j] ? 'B' : 'A', batch: 'b' + (batch?.[j] ?? 0) }]));
  const p = processDataset({ samples, features, counts: rel, taxonomy: {}, metadata, metaFields: ['group'], isRelative: true, notes: [], source: 'test', name: 'test' } as never,
    { rank: 'Genus', minPrevalence, minRelAbundance: 0, minDepth: 0, normalisation: 'relative', groupField: 'group', groupA: 'A', groupB: 'B', alpha, topN: 15 } as never);
  const g = p.samples.map((s) => group[Number(s.slice(1))]), dropped = group.length - g.length; // the app leaves out a sample without any taxon
  if (!batch) return { rows: runDA(p, g.flatMap((v, j) => (v ? [] : [j])), g.flatMap((v, j) => (v ? [j] : [])), alpha), rules: RULES, dropped };
  const d = buildDesign(p.samples, metadata, { main: { name: 'group', type: 'categorical', reference: 'A' }, standardise: true, covariates: [{ name: 'batch', type: 'categorical' }] });
  return { rows: runDesignDA(p, d, d.mainCols[0].col, alpha), rules: DESIGN, dropped };
}

/** One output line: [calls, true calls, wrong direction on a changed taxon, wrong for the CLR, wrong for the relative abundance] per rule. */
export function score(id: string, run: number, { rows, rules, dropped }: ReturnType<typeof analyse>, truth: number[], loadShift: number) {
  const lfc = rows.map((r) => truth[Number(r.taxon.slice(1))]), clrShift = lfc.reduce((a, b) => a + b, 0) / lfc.length;
  const res = Object.fromEntries(Object.entries(rules).map(([rule, call]) => {
    const c = [0, 0, 0, 0, 0];
    rows.forEach((r, i) => {
      const d = call(r);
      if (!d) return;
      c[0]++;
      if (lfc[i] * d > 0) c[1]++;
      if (lfc[i] * d < 0) c[2]++;
      if (d * (lfc[i] - clrShift) < TOL) c[3]++;
      if (d * (lfc[i] - loadShift) < TOL) c[4]++;
    });
    return [rule, c];
  }));
  return JSON.stringify({ id, run, dropped, tested: rows.length, changed: lfc.filter(Boolean).length, zeros: +(rows.reduce((a, r) => a + 1 - r.prevalence, 0) / rows.length).toFixed(4), clrShift: +clrShift.toFixed(3), relShift: +loadShift.toFixed(3), res }) + '\n';
}
