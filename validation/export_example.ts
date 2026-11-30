// Export MADAME's simulated IBD example as a plain genus table + groups + ground truth.
import { writeFileSync } from 'node:fs';
import { makeExample, EXAMPLE_GENERA } from '../app/src/data/example';
const ex = makeExample();
const lines = ex.table.split('\n').filter((l) => !l.startsWith('# '));
const header = lines[0].split('\t');
const body = lines.slice(1).map((l) => l.split('\t'));
const names = EXAMPLE_GENERA.map((g) => g[4] || `unclassified ${[...g.slice(0, 4)].reverse().find((x) => x)}`);
const out = [['feature', ...header.slice(1, -1)].join('\t'), ...body.map((r, i) => [names[i], ...r.slice(1, -1)].join('\t'))];
writeFileSync('data/ibd_sim_counts.tsv', out.join('\n'));
const meta = ex.metadata.split('\n').map((l) => l.split('\t'));
writeFileSync('data/ibd_sim_groups.tsv', ['sample\tgroup', ...meta.slice(1).map((r) => `${r[0]}\t${r[1]}`)].join('\n'));
// truth: simulated log-fold shift in IBD (natural log, before closure); |shift| >= 0.5 counts as truly differential
writeFileSync('data/ibd_sim_truth.tsv', ['feature\tshift\ttrue_da', ...EXAMPLE_GENERA.map((g, i) => `${names[i]}\t${g[6]}\t${Math.abs(g[6]) >= 0.5 ? (g[6] > 0 ? 'up' : 'down') : 'ns'}`)].join('\n'));
console.log('example exported', body.length, 'features');
writeFileSync('data/ibd_sim_meta.tsv', ex.metadata.replace(/^sample_id/, 'sample'));
