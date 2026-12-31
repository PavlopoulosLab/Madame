// node tables.mjs   prints the Markdown tables of REPORT.md from results.tsv, permutations.tsv and ../consensus_benchmark/results.tsv
import { readFileSync } from 'node:fs';
const here = new URL('.', import.meta.url).pathname;
const table = (f) => { const [h, ...r] = readFileSync(here + f, 'utf8').trim().split('\n').map((l) => l.split('\t')); return r.map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]]))); };
const R = table('results.tsv'), P = table('permutations.tsv'), C = table('../consensus_benchmark/results.tsv');
const pc = (r, key, se = true) => (!r || r[key] === 'NA' ? '' : (100 * r[key]).toFixed(1) + (se ? ` (${(100 * r[key + '_se']).toFixed(1)})` : ''));
const get = (id, rule) => R.find((x) => x.scenario === id && x.rule === rule);
const three = (id, key, se) => ['consensus', 'clr_t', 'wilcox'].map((k) => pc(get(id, k), key, se));
const print = (head, rows) => console.log([head, head.map(() => '---'), ...rows].map((r) => '| ' + r.join(' | ') + ' |').join('\n') + '\n');
const LABEL = { french: 'French cohort', five_overall: 'five cohorts, over all samples', five_within: 'five cohorts, within cohort', FengQ_2015: 'Feng', HanniganGD_2017: 'Hannigan', VogtmannE_2016: 'Vogtmann', YuJ_2015: 'Yu', ZellerG_2014: 'Zeller' };

console.log('PERMUTATIONS');
print(['Table', 'Taxa', 'Controls v CRC', 'Consensus', 'CLR-t', 'Wilcoxon', 'Most consensus calls'], P.filter((x) => x.rule === 'consensus').map((x) => {
  const o = (rule) => P.find((y) => y.table === x.table && y.rank === x.rank && y.rule === rule);
  return [`${LABEL[x.table]}, ${x.rank === 'Genus' ? 'genera' : 'species'}`, x.taxa, `${x.n_control} v ${x.n_case}`, ...['consensus', 'clr_t', 'wilcox'].map((k) => pc(o(k), 'any_call')), x.max_calls];
}));
const F = [['base case', 'base'], ['10 per group', 'n10'], ['25 per group', 'n25'], ['100 per group', 'n100'], ['275 per group', 'n275'], ['88 v 53', '88v53'], ['2-fold', 'weak'], ['8-fold', 'strong'], ['5% changed', 'share5'], ['20% changed', 'share20'], ['10% changed, all up', 'up10'], ['20% changed, all up', 'up20'], ['most abundant taxon up 4-fold', 'dominant4'], ['most abundant taxon up 8-fold', 'dominant8'],
  ['few zeros *', 'zeros_few'], ['many zeros *', 'zeros_many'], ['no prevalence filter', 'prev0'], ['5% prevalence filter', 'prev5'], ['20% prevalence filter', 'prev20'], ['detection limit a tenth', 'lod01'], ['detection limit ten times', 'lod10'], ['values not rounded', 'full'], ['values with four decimals', 'round4'], ['detection limit 2:1', 'limit2'], ['detection limit 4:1', 'limit4'], ['batch 75:25 ignored', 'batch']];
for (const t of ['genus', 'species']) {
  const list = F.filter(([, id]) => get(`${t}_${id}`, 'consensus') || get(`${t}_null_${id}`, 'consensus'));
  console.log(t, 'NULL'); print(['Condition', 'Taxa', 'Zeros, %', 'Consensus', 'CLR-t', 'Wilcoxon'], list.flatMap(([l, id]) => { const k = id === 'base' ? `${t}_null` : `${t}_null_${id}`, r = get(k, 'consensus'); return r ? [[l, Math.round(r.mean_tested), Math.round(100 * r.mean_zeros), ...three(k, 'any_call')]] : []; }));
  console.log(t, 'EFFECT'); print(['Condition', 'FDP consensus', 'CLR-t', 'Wilcoxon', 'Sensitivity consensus', 'CLR-t', 'Wilcoxon', 'FDP consensus, relative truth'], list.flatMap(([l, id]) => { const k = `${t}_${id}`; return get(k, 'consensus') ? [[l, ...three(k, 'fdr'), ...three(k, 'sensitivity'), pc(get(k, 'consensus'), 'fdr_relative')]] : []; }));
}
console.log('REAL');
print(['Table', 'Change', 'FDP consensus', 'CLR-t', 'Wilcoxon', 'Sensitivity consensus', 'CLR-t', 'Wilcoxon'], [['French cohort, genera, 88 v 53', 'real_genus'], ['Yu cohort, species, 53 v 75', 'real_yu'], ['five cohorts, species, 260 v 291', 'real_five']].flatMap(([l, id]) => [['4-fold', '4fold'], ['8-fold', '8fold'], ['4-fold, zeros kept', '4fold_zeros_kept']].map(([c, s]) => [l, c, ...three(`${id}_${s}`, 'fdr'), ...three(`${id}_${s}`, 'sensitivity')])));
console.log('16S');
const S = [['null', 'throat, no difference'], ['null_n10', 'throat, no difference, n = 10'], ['null_depth15', 'throat, no difference, depth 1.5:1'], ['null_depth2', 'throat, no difference, depth 2:1'], ['null_depth', 'throat, no difference, depth 4:1'], ['null_batch_unadjusted', 'throat, no difference, batch ignored'], ['ag_null', 'stool, no difference'], ['ag_null_depth', 'stool, no difference, depth 4:1'], ['base', 'throat, base case'], ['n10', 'throat, n = 10'], ['n25', 'throat, n = 25'], ['n100', 'throat, n = 100'], ['weak', 'throat, 2-fold'], ['strong', 'throat, 8-fold'], ['share5', 'throat, 5% changed'], ['share20', 'throat, 20% changed'], ['up10', 'throat, 10% up'], ['up20', 'throat, 20% up'], ['depth', 'throat, depth 4:1'], ['batch_unadjusted', 'throat, batch ignored'], ['ag_base', 'stool, base case'], ['ag_n10', 'stool, n = 10'], ['ag_n25', 'stool, n = 25'], ['ag_weak', 'stool, 2-fold'], ['ag_share20', 'stool, 20% changed'], ['ag_up20', 'stool, 20% up'], ['ag_depth', 'stool, depth 4:1']];
const four = (id, key) => pc(C.find((x) => x.scenario === id && x.rule === 'v2'), key);
print(['Condition', 'Tables with a call or FDP: two methods, proportions', 'Two of four votes, counts', 'Sensitivity: two methods, proportions', 'Two of four votes, counts'], S.map(([id, l]) => [l, pc(get('16s_' + id, 'consensus'), 'fdr'), four(id, 'fdr'), pc(get('16s_' + id, 'consensus'), 'sensitivity'), four(id, 'sensitivity')]));
console.log('ADJUSTED');
print(['Data', 'No difference: tables with a call', 'FDP', 'Sensitivity'], [['genus template', 'genus_null_batch_adjusted', 'genus_batch_adjusted'], ['species template', 'species_null_batch_adjusted', 'species_batch_adjusted'], ['throat as proportions', '16s_null_batch_adjusted', '16s_batch_adjusted']].map(([l, a, b]) => [l, pc(get(a, 'clr_lm'), 'any_call'), pc(get(b, 'clr_lm'), 'fdr'), pc(get(b, 'clr_lm'), 'sensitivity')]));

console.log('SUPPLEMENT');
const row = (l, n, e) => [l, ...['any_call', 'fdr', 'sensitivity'].flatMap((key, k) => { const id = k ? e : n; return typeof id === 'function' ? id() : id ? [pc(get(id, 'consensus'), key), pc(get(id, 'clr_t'), key, false), pc(get(id, 'wilcox'), key, false)] : ['–', '–', '–']; })];
const perm = (id, rank) => () => ['consensus', 'clr_t', 'wilcox'].map((k, i) => pc(P.find((x) => x.table === id && x.rank === rank && x.rule === k), 'any_call', !i));
const G = (l, id) => row('Genus template, ' + l, R.some((x) => x.scenario === `genus_null_${id}`) ? `genus_null_${id}` : null, `genus_${id}`);
print(['Condition', 'No difference, tables with a call, %: consensus', 'CLR-t', 'Wilcoxon', 'Mean FDP, %: consensus', 'CLR-t', 'Wilcoxon', 'Sensitivity, %: consensus', 'CLR-t', 'Wilcoxon'], [
  row('Genus template, 50 per group, 4-fold, 10% changed', 'genus_null', 'genus_base'),
  ...[['10 per group', 'n10'], ['25 per group', 'n25'], ['100 per group', 'n100'], ['88 v 53', '88v53'], ['2-fold', 'weak'], ['8-fold', 'strong'], ['20% changed', 'share20'], ['20% changed, all increased', 'up20'], ['only the most abundant genus, 8-fold up', 'dominant8'], ['fewer zeros (38%)', 'zeros_few'], ['more zeros (51%)', 'zeros_many'], ['no prevalence filter', 'prev0'], ['proportions with four decimals', 'round4'], ['detection limit 4:1', 'limit4'], ['batch 75:25 ignored', 'batch']].map(([l, id]) => G(l, id)),
  row('Species template, 50 per group, 4-fold, 10% changed', 'species_null', 'species_base'), row('Species template, 275 per group', 'species_null_n275', 'species_n275'), row('Species template, 20% changed, all increased', null, 'species_up20'),
  row('Real table, French cohort, genera, 88 v 53', perm('french', 'Genus'), 'real_genus_4fold'), row('Real table, cohort of Yu, species, 53 v 75', perm('YuJ_2015', 'Species'), 'real_yu_4fold'), row('Real table, five cohorts, species, 260 v 291', perm('five_overall', 'Species'), 'real_five_4fold'),
  row('16S throat table as proportions, 50 per group', '16s_null', '16s_base'), row('16S throat table as proportions, depth 4:1', '16s_null_depth', '16s_depth')]);
console.log('RANGES of the consensus');
const range = (l, ids, key = 'fdr') => { const v = ids.map((id) => [100 * get(id, 'consensus')[key], id]).sort((a, b) => a[0] - b[0]); console.log(l, v.length, 'conditions', v[0][0].toFixed(1), v[0][1], 'to', v.at(-1)[0].toFixed(1), v.at(-1)[1]); };
const ids = [...new Set(R.filter((x) => x.rule === 'consensus').map((x) => x.scenario))], plain = ids.filter((x) => !/batch|limit|depth|up\d|dominant/.test(x));
for (const [l, f] of [['metagenomic', (x) => !/^16s/.test(x)], ['16S', (x) => /^16s/.test(x)]]) {
  range(`${l}, no difference, no bias:`, plain.filter((x) => f(x) && /null/.test(x)));
  range(`${l}, balanced change, no bias:`, plain.filter((x) => f(x) && !/null/.test(x)));
}
for (const rule of ['clr_t', 'wilcox']) { const v = plain.filter((x) => !/null/.test(x)).map((id) => [100 * get(id, rule).fdr, id]).sort((a, b) => a[0] - b[0]); console.log(rule, 'balanced', v[0], v.at(-1)); const w = plain.filter((x) => /null/.test(x)).map((id) => [100 * get(id, rule).fdr, id]).sort((a, b) => a[0] - b[0]); console.log(rule, 'null', w[0], w.at(-1)); }
console.log('total tables', ids.concat(R.filter((x) => x.rule === 'clr_lm').map((x) => x.scenario)).reduce((a, id) => a + Number(R.find((x) => x.scenario === id).tables), 0));
