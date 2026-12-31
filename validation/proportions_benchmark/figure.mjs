// node figure.mjs   draws fdr_sensitivity.svg from results.tsv, permutations.tsv and the four-method results of ../consensus_benchmark
import { readFileSync, writeFileSync } from 'node:fs';
const here = new URL('.', import.meta.url).pathname;
const table = (f) => { const [h, ...r] = readFileSync(here + f, 'utf8').trim().split('\n').map((l) => l.split('\t')); return r.map((x) => Object.fromEntries(h.map((k, i) => [k, x[i]]))); };
const R = table('results.tsv'), P = table('permutations.tsv'), C = table('../consensus_benchmark/results.tsv');
const RULES = { consensus: ['Both methods agree (the rule of MADAME)', '#2a78d6'], clr_t: ['CLR-t alone', '#199e70'], wilcox: ['Wilcoxon alone', '#d95926'], v2: ['Four methods on the counts, two votes', '#111'] };
const sim = (id) => (k) => (k === 'v2' ? (id.startsWith('16s_') ? C.find((x) => x.scenario === id.slice(4) && x.rule === 'v2') : null) : R.find((x) => x.scenario === id && x.rule === k));
const perm = (id, rank) => (k) => P.find((x) => x.table === id && x.rank === rank && x.rule === k);
const NULL = [
  ['Real tables, labels permuted', [['French cohort, genera', perm('french', 'Genus')], ['French cohort, species', perm('french', 'Species')], ['Five cohorts, genera, within cohort', perm('five_within', 'Genus')], ['Five cohorts, species, within cohort', perm('five_within', 'Species')]]],
  ['Simulated, genus template', [['Base case', sim('genus_null')], ['10 per group', sim('genus_null_n10')], ['Detection limit 4:1', sim('genus_null_limit4')], ['Batch 75:25 ignored', sim('genus_null_batch')]]],
  ['16S counts as proportions, throat', [['Equal depth', sim('16s_null')], ['Depth 1.5:1', sim('16s_null_depth15')], ['Depth 2:1', sim('16s_null_depth2')], ['Depth 4:1', sim('16s_null_depth')]]],
];
const metagenomic = (t) => [['Base case (50 per group, 4-fold, 10%)', 'base'], ['25 per group', 'n25'], ['100 per group', 'n100'], ['88 v 53', '88v53'], ['2-fold', 'weak'], ['8-fold', 'strong'], ['20% changed', 'share20'], ['20% changed, all up', 'up20'], ['Most abundant taxon up 8-fold', 'dominant8'], ['Detection limit 4:1', 'limit4'], ['Batch 75:25 ignored', 'batch']].map(([l, id]) => [l, sim(`${t}_${id}`)]);
const EFFECT = [
  ['Genus template (French cohort)', metagenomic('genus')],
  ['Species template (five cohorts)', [...metagenomic('species').slice(0, 3), ['275 per group', sim('species_n275')], ...metagenomic('species').slice(5, 9)]],
  ['Changes imposed on real tables, 4-fold', [['French cohort, genera, 88 v 53', sim('real_genus_4fold')], ['Yu cohort, species, 53 v 75', sim('real_yu_4fold')], ['Five cohorts, species, 260 v 291', sim('real_five_4fold')]]],
  ['16S counts as proportions', [['Throat, base case', sim('16s_base')], ['Throat, 20% changed, all up', sim('16s_up20')], ['Throat, depth 4:1', sim('16s_depth')], ['Stool, base case', sim('16s_ag_base')], ['Stool, 20% changed, all up', sim('16s_ag_up20')], ['Stool, depth 4:1', sim('16s_ag_depth')]]],
];
const W = 900, H = 19, order = ['v2', 'wilcox', 'clr_t', 'consensus'];
const mark = (k, x, y) => { const c = RULES[k][1]; return k === 'consensus' ? `<circle cx="${x}" cy="${y}" r="4.6" fill="${c}"/>` : k === 'clr_t' ? `<path d="M${x} ${y - 5}l5 8.5h-10z" fill="${c}"/>` : k === 'wilcox' ? `<rect x="${x - 3.8}" y="${y - 3.8}" width="7.6" height="7.6" fill="${c}"/>` : `<path d="M${x} ${y - 5.5}l5.5 5.5-5.5 5.5-5.5-5.5z" fill="none" stroke="${c}" stroke-width="1.5"/>`; };
let body = '', y = 0;
const missing = [];
function panel(letter, title, blocks, axes) {
  body += `<text x="8" y="${y + 14}" font-weight="bold" font-size="15">${letter}</text><text x="26" y="${y + 14}" font-weight="bold">${title}</text>`;
  const top = y + 44; let at = top, rows = '';
  for (const [name, list] of blocks) {
    rows += `<text x="8" y="${at + 4}" font-weight="bold">${name}</text>`; at += H;
    for (const [label, get] of list) {
      rows += `<line x1="${axes[0].x0}" x2="${axes.at(-1).x1}" y1="${at}" y2="${at}" stroke="#eee"/><text x="${axes[0].x0 - 12}" y="${at + 4}" text-anchor="end">${label}</text>`;
      for (const a of axes) for (const k of order) {
        const r = get(k); if (!r) { if (k !== 'v2') missing.push(`${label} ${k}`); continue; }
        const v = +r[a.key], s = +r[a.key + '_se'], px = (q) => +(a.x0 + ((a.x1 - a.x0) * Math.max(0, Math.min(1, q))) / a.max).toFixed(1);
        rows += `<g><title>${label}, ${RULES[k][0]}: ${(100 * v).toFixed(1)}% (SE ${(100 * s).toFixed(1)})</title><line x1="${px(v - 1.96 * s)}" x2="${px(v + 1.96 * s)}" y1="${at}" y2="${at}" stroke="${RULES[k][1]}" stroke-width="1.5"/>${mark(k, px(v), at)}</g>`;
      }
      at += H;
    }
    at += 7;
  }
  const end = at - 14;
  for (const a of axes) {
    body += `<text x="${a.x0}" y="${top - 12}">${a.title}</text>`;
    for (let q = 0; q <= a.max + 1e-9; q += 0.2) { const x = a.x0 + ((a.x1 - a.x0) * q) / a.max; body += `<line x1="${x}" x2="${x}" y1="${top - 4}" y2="${end}" stroke="#ddd"/><text x="${x}" y="${end + 15}" text-anchor="middle" fill="#555">${Math.round(100 * q)}%</text>`; }
    if (a.line) { const x = a.x0 + ((a.x1 - a.x0) * 0.05) / a.max; body += `<line x1="${x}" x2="${x}" y1="${top - 4}" y2="${end}" stroke="#555" stroke-dasharray="4 3"/>`; }
  }
  body += rows; y = end + 34;
}
let x = 8;
for (const k of ['consensus', 'clr_t', 'wilcox', 'v2']) { body += mark(k, x + 6, 14) + `<text x="${x + 16}" y="18">${RULES[k][0]}</text>`; x += RULES[k][0].length * 6.1 + 34; }
body += `<text x="${x}" y="18" fill="#555">Dashed: 5%</text>`;
y = 36;
panel('A', 'Nothing differs', NULL, [{ x0: 270, x1: 860, max: 1, key: 'any_call', title: 'Tables with at least one call', line: true }]);
panel('B', 'Some taxa differ', EFFECT, [{ x0: 270, x1: 570, max: 1, key: 'fdr', title: 'Mean false discovery proportion', line: true }, { x0: 625, x1: 875, max: 1, key: 'sensitivity', title: 'Sensitivity' }]);
if (missing.length) console.error('no value for', missing);
writeFileSync(here + 'fdr_sensitivity.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${y}" font-family="Arial, Helvetica, sans-serif" font-size="12" fill="#222" role="img" aria-label="False calls and sensitivity of the two-method consensus for relative abundances"><rect width="${W}" height="${y}" fill="#fff"/>${body}</svg>\n`);
