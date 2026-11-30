import { ksTest } from '../app/src/lib/methods/enrichment';
import { mulberry32 } from '../app/src/lib/stats/stats';
const rng = mulberry32(5); const out: string[] = ['case\tD\tp'];
const cases: [number[], number[]][] = [];
for (let c = 0; c < 6; c++) { const y = Array.from({ length: 40 + c * 15 }, () => Math.round((rng() * 6 - 3) * 10) / 10); const x = y.filter(() => rng() < 0.2).map((v) => v + (c % 2 ? 0.8 : 0)); cases.push([x, y]); }
cases.push([[1, 2, 3, 4, 5.5], [0.5, 1.5, 2.5, 3.5, 4.5, 6, 7, 8]]);
cases.forEach(([x, y], k) => { const r = ksTest(x, y); out.push(`${k}\t${r.D}\t${r.p}`); });
require('fs').writeFileSync('build/ks_js.tsv', out.join('\n'));
require('fs').writeFileSync('build/ks_cases.json', JSON.stringify(cases));
