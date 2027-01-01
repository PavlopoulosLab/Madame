// MADAME's side, through the functions that its pages call (app/src/lib), without a browser.
// Usage: see run_all.sh. Arguments: the folder of this comparison, the folder for results, the folder for the exports.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { leftOut, dataChecks, openPoints, studyDesign, inputChecks } from '../../../app/src/lib/core/checks';
import { defaultSettings } from '../../../app/src/lib/core/defaults';
import { parseAnyAbundance, parseMetadata, parseTaxonomyFile } from '../../../app/src/lib/core/parse';
import { groupsOf, processDataset } from '../../../app/src/lib/core/process';
import type { Dataset, Settings } from '../../../app/src/lib/core/types';
import { analysisScripts, scriptTables } from '../../../app/src/lib/io/scripts';
import { buildSession, parseSession } from '../../../app/src/lib/io/session';
import { direction, runDA } from '../../../app/src/lib/methods/da';
import { alphaDiversity, distanceMatrix, permanova } from '../../../app/src/lib/stats/diversity';
import { PERMANOVA_SEED, permutationsFor } from '../../../app/src/lib/stats/permanova';
import { mannWhitney } from '../../../app/src/lib/stats/stats';

const [HERE, OUT, EXPORTS] = process.argv.slice(2);
for (const d of [OUT, EXPORTS]) mkdirSync(d, { recursive: true });
const tsv = (rows: unknown[][]) => rows.map((r) => r.join('\t')).join('\n') + '\n';
const clean = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** As the "Load data" page does: table, then taxonomy, then metadata. */
function load(stem: string): Dataset {
  const read = (what: string) => readFileSync(`${HERE}/inputs/${stem}_${what}.txt`, 'utf8');
  const ds: Dataset = parseAnyAbundance(read('counts'), `${stem}_counts.txt`);
  const tax = parseTaxonomyFile(read('taxonomy')), md = parseMetadata(read('metadata'));
  for (const f of ds.features) { if (!tax[f]) throw Error(`no taxonomy for ${f}`); ds.taxonomy[f] = tax[f]; }
  if (ds.samples.some((s) => !md.metadata[s])) throw Error('a sample has no metadata');
  ds.metadata = md.metadata; ds.metaFields = md.fields;
  return ds;
}

function analyse(ds: Dataset, st: Settings) {
  const proc = processDataset(ds, st), groups = groupsOf(ds, proc.samples, st.groupField);
  const idxA = groups.get(st.groupA)!, idxB = groups.get(st.groupB)!;
  const da = runDA(proc, idxA, idxB, st.alpha), shannon = alphaDiversity(proc).Shannon;
  const labels = proc.samples.map((s) => ds.metadata[s][st.groupField]), permutations = permutationsFor(st, 'groups', proc.samples.length);
  const pm = permanova(distanceMatrix(proc, 'Bray–Curtis'), labels, permutations, PERMANOVA_SEED);
  const shannonP = mannWhitney(idxA.map((j) => shannon[j]), idxB.map((j) => shannon[j])).p;
  return { proc, idxA, idxB, da, shannon, pm, permutations, shannonP };
}

const values: unknown[][] = [['arm', 'dataset', 'quantity', 'value']], points: unknown[][] = [['arm', 'dataset', 'from', 'check', 'title', 'detail']];
const session: unknown[][] = [['arm', 'dataset', 'same_results_after_reopening']];
const SETS = { smokers: ['smoker', 'nonsmoker', 'smoker'], twins: ['phenotype', 'Lean', 'Obese'], probe: ['smoker', 'nonsmoker', 'smoker'] } as const;
for (const [arm, set] of [['common', 'smokers'], ['common', 'twins'], ['closest', 'smokers'], ['closest', 'twins'], ['default', 'smokers'], ['default', 'twins'], ['default', 'probe']] as const) {
  const ds = load(set === 'probe' ? 'probe' : `${set}_${arm === 'common' ? 'common' : 'unfiltered'}`);
  const proposed = defaultSettings(ds), [groupField, groupA, groupB] = SETS[set];
  // the proposed groups must be the intended ones, otherwise the default arm would need a click
  const contrast = [proposed.groupField, proposed.groupA, proposed.groupB].join() === [groupField, groupA, groupB].join();
  const st: Settings = { ...proposed, groupField, groupA, groupB, ...(arm === 'common' ? { minDepth: 0, minPrevalence: 0 } : arm === 'closest' ? { rank: 'Genus', minDepth: 1000, minPrevalence: 0.1 } : {}) };
  const { proc, idxA, idxB, da, shannon, pm, permutations, shannonP } = analyse(ds, st);

  const put = (quantity: string, value: unknown) => values.push([arm, set, quantity, value]);
  put('groups_proposed_as_intended', contrast ? 'yes' : 'no');
  put('rank', st.rank); put('min_reads', st.minDepth); put('min_prevalence', st.minPrevalence);
  put('samples_kept', proc.samples.length); put(`n_${groupA}`, idxA.length); put(`n_${groupB}`, idxB.length); put('taxa_tested', proc.taxa.length);
  const input = dataChecks({ dsAll: ds, ds, proc, st, idxA, idxB });
  const design = studyDesign({ proc, ds, st, idxA, idxB, design: null }, input, true);
  for (const p of openPoints({ input: inputChecks(input), design })) points.push([arm, set, p.from, [p.id, p.kind].filter(Boolean).join(' '), p.title, p.detail]);
  for (const l of leftOut(ds, proc, st)) points.push([arm, set, 'sample left out', 'samples', l.sample, `${l.reads} reads: ${l.reason}`]);
  if (design.depth) {
    for (const g of design.depth.groups) put(`mean_reads_${g.group}`, g.mean);
    put('depth_ratio', design.depth.ratio); put('depth_p', design.depth.p); put('depth_impact', design.depth.impact);
  }
  if (set === 'twins' && arm === 'default') { // as in the public example, which has no subject field
    const plain: Dataset = { ...ds, metaFields: ds.metaFields.filter((f) => f !== 'subject'), metadata: Object.fromEntries(Object.entries(ds.metadata).map(([s, { subject: _, ...rest }]) => [s, rest])) };
    const d = studyDesign({ proc, ds: plain, st, idxA, idxB, design: null }, dataChecks({ dsAll: plain, ds: plain, proc, st, idxA, idxB }), true).depth!;
    put('depth_p_without_subject_field', d.p); put('depth_impact_without_subject_field', d.impact);
  }
  if (set === 'probe') continue; // no P value of this table is used
  put('permanova_F', pm.F); put('permanova_R2', pm.R2); put('permanova_p', pm.p); put('permutations', permutations); put('shannon_p', shannonP);
  put('agreement_rule_taxa', da.filter((r) => r.call !== 'ns').length);

  writeFileSync(`${OUT}/${arm}_${set}_shannon.tsv`, tsv([['sample', 'shannon'], ...proc.samples.map((s, j) => [s, shannon[j]])]));
  const tests = { mannwhitney: 'wilcox', ttest_clr: 'clr_t', linda: 'linda', aldex: 'aldex' };
  writeFileSync(`${OUT}/${arm}_${set}_tests.tsv`, tsv([
    ['taxon', ...Object.keys(tests).flatMap((t) => [`${t}_effect`, `${t}_direction`, `${t}_p`, `${t}_q`]), 'agreement_rule'],
    ...da.map((r) => [clean(r.taxon), ...Object.values(tests).flatMap((m) => { const x = r.methods[m]; return [x.effect, direction(x), x.p, x.q]; }), r.call]),
  ]));

  // the session file, opened again; and the R script with its tables
  const back = parseSession(JSON.stringify(buildSession({ ds, st, tab: 'differential', selected: new Set(), lists: [], palette: 'default' })));
  const again = analyse(back.dataset, back.settings), key = (x: ReturnType<typeof analyse>) => JSON.stringify([x.da, x.shannon, x.pm, x.shannonP]);
  session.push([arm, set, key(again) === key({ ...again, da, shannon, pm, shannonP }) ? 'yes' : 'no']);
  const dir = `${EXPORTS}/${arm}_${set}`;
  mkdirSync(dir, { recursive: true });
  const script = analysisScripts({ ds, proc, st, idxA, idxB, contrast: { numeric: false } });
  if (script.warning) throw Error(script.warning);
  writeFileSync(`${dir}/madame.R`, script.R);
  writeFileSync(`${dir}/parameters.json`, JSON.stringify(st, null, 2));
  for (const [name, table] of Object.entries(scriptTables(ds, proc))) writeFileSync(`${dir}/${name}`, table());
}
writeFileSync(`${OUT}/values.tsv`, tsv(values));
writeFileSync(`${OUT}/diagnostics.tsv`, tsv(points));
writeFileSync(`${OUT}/session.tsv`, tsv(session));
