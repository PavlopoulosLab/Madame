// node run.mjs TEMPLATE_DIR OUT_DIR PART PARTS   runs every PARTS-th table of every scenario; one JSON line per table.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { processDataset, rarefy } from '../../app/src/lib/core/process';
import { consensusCall, direction, runDA, TWO_GROUP_METHODS, type DARow, type MethodDef } from '../../app/src/lib/methods/da';
import { designMethods, runDesignDA } from '../../app/src/lib/methods/designDA';
import { buildDesign } from '../../app/src/lib/stats/lm';
import { loadTemplate, SCENARIOS, seedOf, simulate, type Table } from './simulator';

const [dir, out, part, parts, only] = [process.argv[2], process.argv[3], Number(process.argv[4]), Number(process.argv[5]), process.argv[6]];
const templates = { smokers: loadTemplate(dir, 'smokers'), americangut: loadTemplate(dir, 'americangut') };
const alpha = 0.05;
const settings = { rank: 'Genus', minPrevalence: 0.1, minRelAbundance: 0, minDepth: 0, normalisation: 'relative', groupField: 'group', groupA: 'A', groupB: 'B', alpha, topN: 15 } as const;
const TOL = 0.1; // log2 units: a smaller change of the CLR or of the relative abundance counts as no change

const file = `${out}/part${part}.jsonl`;
const done = new Set(existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { const r = JSON.parse(l); return r.id + '#' + r.run; }) : []);

function analyse(t: Table, route: string): { rows: DARow[]; defs: MethodDef[] } {
  let { counts, group } = t;
  if (route === 'sum-subjects') {
    const subjects = [...new Set(t.subject)];
    group = subjects.map((s) => t.group[t.subject.indexOf(s)]);
    counts = counts.map((r) => subjects.map((s) => r.reduce((a, v, j) => a + (t.subject[j] === s ? v : 0), 0)));
  }
  if (route === 'rarefy') { const total = group.map((_, j) => counts.reduce((a, r) => a + r[j], 0)); counts = rarefy(counts, Math.min(...total)); }
  const samples = group.map((_, j) => 's' + j), features = counts.map((_, i) => 'f' + i);
  const metadata = Object.fromEntries(samples.map((s, j) => [s, { group: group[j] ? 'B' : 'A', subject: 'u' + t.subject[j], batch: 'b' + t.batch[j] }]));
  const p = processDataset({ samples, features, counts, taxonomy: {}, metadata, metaFields: ['group'], isRelative: false, notes: [], source: 'test', name: 'test' } as never, settings as never);
  if (p.samples.length !== samples.length) throw Error('a sample was dropped');
  if (!route.startsWith('design')) return { rows: runDA(p, group.flatMap((g, j) => (g ? [] : [j])), group.flatMap((g, j) => (g ? [j] : [])), alpha), defs: TWO_GROUP_METHODS };
  const d = buildDesign(p.samples, metadata, {
    main: { name: 'group', type: 'categorical', reference: 'A' }, standardise: true,
    covariates: route === 'design-batch' ? [{ name: 'batch', type: 'categorical' }] : [], ...(route === 'design-block' ? { block: 'subject' } : {}),
  });
  return { rows: runDesignDA(p, d, d.mainCols[0].col, alpha), defs: designMethods(false, route === 'design-block') };
}

for (const s of SCENARIOS) {
  if (only && !only.split(',').includes(s.id)) continue;
  for (let run = part; run < s.runs; run += parts) {
    if (done.has(s.id + '#' + run)) continue;
    const t = simulate(templates[s.template], s, seedOf(s, run));
    const { rows, defs } = analyse(t, s.route);
    const lfc = rows.map((r) => t.lfc[Number(r.taxon.slice(1))]);
    const clrShift = lfc.reduce((a, b) => a + b, 0) / lfc.length; // the CLR reference moves by the mean change of the analysed features
    const score = (call: (r: DARow) => number) => {
      // [calls, true calls, wrong direction on a changed feature, wrong for the CLR, wrong for the relative abundance]
      const c = [0, 0, 0, 0, 0];
      rows.forEach((r, i) => {
        const d = call(r);
        if (!d) return;
        c[0]++;
        if (lfc[i] && Math.sign(lfc[i]) === d) c[1]++;
        if (lfc[i] && Math.sign(lfc[i]) !== d) c[2]++;
        if (d * (lfc[i] - clrShift) < TOL) c[3]++;
        if (d * (lfc[i] - t.loadShift) < TOL) c[4]++;
      });
      return c;
    };
    const res: Record<string, number[]> = {};
    for (const m of defs) res[m.id] = score((r) => { const x = r.methods[m.id]; return x.q < alpha ? direction(x) : 0; });
    for (let v = 2; v <= defs.length; v++) res['v' + v] = score((r) => { const c = consensusCall(r.votes, r.consensusEffect, v); return c === 'up' ? 1 : c === 'down' ? -1 : 0; });
    appendFileSync(file, JSON.stringify({ id: s.id, run, tested: rows.length, changed: lfc.filter(Boolean).length, clrShift: +clrShift.toFixed(3), relShift: +t.loadShift.toFixed(3), res }) + '\n');
  }
}
