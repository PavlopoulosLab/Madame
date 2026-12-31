// node figure.mjs   draws fdr_sensitivity.svg from results.tsv
import { readFileSync, writeFileSync } from 'node:fs';
const here = new URL('.', import.meta.url).pathname;
const [h, ...rows] = readFileSync(here + 'results.tsv', 'utf8').trim().split('\n').map((l) => l.split('\t'));
const R = rows.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]])));
const get = (s, r) => R.find((x) => x.scenario === s && x.rule === r);
const groups = [['Throat template (222 features, about 2,000 reads)', [['base', 'Base case (n = 50, 4-fold, 10%)'], ['n10', 'n = 10'], ['n25', 'n = 25'], ['n100', 'n = 100'], ['weak', '2-fold change'], ['strong', '8-fold change'], ['share5', '5% changed'], ['share20', '20% changed'], ['up20', '20% changed, all up'], ['depth', 'Depth 4:1'], ['depth_rarefied', 'Depth 4:1, rarefied first']]],
  ['Stool template (138 features, about 29,000 reads)', [['ag_base', 'Base case (n = 50, 4-fold, 10%)'], ['ag_n10', 'n = 10'], ['ag_n25', 'n = 25'], ['ag_weak', '2-fold change'], ['ag_share20', '20% changed'], ['ag_up20', '20% changed, all up'], ['ag_depth', 'Depth 4:1']]]];
const rules = [['v2', 'at least 2 votes', '#2a78d6'], ['v3', 'at least 3 votes', '#d95926'], ['v4', 'all 4 votes', '#199e70']];
const W = 860, row = 22, X = [{ x0: 235, x1: 535, max: 0.8, title: 'Mean false discovery proportion', key: 'fdr' }, { x0: 575, x1: 835, max: 0.6, title: 'Sensitivity', key: 'sensitivity' }];
let y = 78, body = '', bottom = 0;
const mark = (k, x, y, c) => k === 'v2' ? `<circle cx="${x}" cy="${y}" r="4.5" fill="${c}"/>` : k === 'v3' ? `<rect x="${x - 4}" y="${y - 4}" width="8" height="8" fill="${c}"/>` : `<path d="M${x} ${y - 5.5}l5 9h-10z" fill="${c}"/>`;
for (const [title, list] of groups) {
  body += `<text x="8" y="${y + 4}" font-weight="bold">${title}</text>`; y += row;
  for (const [id, label] of list) {
    body += `<line x1="${X[0].x0}" x2="${X[1].x1}" y1="${y}" y2="${y}" stroke="#eee"/><text x="${X[0].x0 - 10}" y="${y + 4}" text-anchor="end">${label}</text>`;
    for (const p of X) for (const [k, name, c] of [...rules].reverse()) {
      const r = get(id, k), v = +r[p.key], s = +r[p.key + '_se'], at = (q) => +(p.x0 + (p.x1 - p.x0) * Math.max(0, Math.min(1, q / p.max))).toFixed(1);
      body += `<g><title>${label}, ${name}: ${(100 * v).toFixed(1)}% (SE ${(100 * s).toFixed(1)})</title><line x1="${at(v - 2 * s)}" x2="${at(v + 2 * s)}" y1="${y}" y2="${y}" stroke="${c}" stroke-width="1.5"/>${mark(k, at(v), y, c)}</g>`;
    }
    y += row;
  }
  y += 8;
}
bottom = y - 12;
let axes = '';
for (const p of X) {
  axes += `<text x="${p.x0}" y="46" font-weight="bold">${p.title}</text>`;
  for (let t = 0; t <= p.max + 1e-9; t += 0.2) { const x = p.x0 + ((p.x1 - p.x0) * t) / p.max; axes += `<line x1="${x}" x2="${x}" y1="56" y2="${bottom}" stroke="#ddd"/><text x="${x}" y="${bottom + 16}" text-anchor="middle" fill="#555">${Math.round(100 * t)}%</text>`; }
}
const f = X[0].x0 + ((X[0].x1 - X[0].x0) * 0.05) / X[0].max;
axes += `<line x1="${f}" x2="${f}" y1="56" y2="${bottom}" stroke="#555" stroke-dasharray="4 3"/><text x="${f + 4}" y="66" fill="#555">5%</text>`;
const legend = rules.map(([k, n, c], i) => mark(k, 245 + i * 135, 18, c) + `<text x="${255 + i * 135}" y="22">${n}</text>`).join('');
writeFileSync(here + 'fdr_sensitivity.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${bottom + 26}" font-family="Arial, Helvetica, sans-serif" font-size="12" fill="#222" role="img" aria-label="False discovery proportion and sensitivity of the vote rules in each simulated scenario"><rect width="${W}" height="${bottom + 26}" fill="#fff"/>${legend}${axes}${body}</svg>\n`);
