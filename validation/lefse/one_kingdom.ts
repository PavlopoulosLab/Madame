// The clade that is 100% in every sample (one kingdom): how often random group labels make it significant, with the raw sums of
// proportions (former code) and through lefse(), which rounds them. 500 random splits per table. Usage: node one_kingdom.mjs <dir> <out.tsv>
import { readFileSync, writeFileSync } from 'node:fs';
import { cladeTable, lefse } from '../../app/src/lib/methods/lefse';
import { kruskalWallis, mulberry32 } from '../../app/src/lib/stats/stats';

const [dir, out] = process.argv.slice(2);
const lines = [['data', 'splits', 'kingdom_significant_raw', 'kingdom_significant_now'].join('\t')];
for (const nm of ['smokers', 'dietswap', 'sim_known']) {
  const [head, ...body] = readFileSync(`${dir}/${nm}.tsv`, 'utf8').trimEnd().split('\n').map((l) => l.split('\t'));
  const paths = body.map((r) => r[0].split('|')), rel = body.map((r) => r.slice(1).map(Number));
  const n = head.length - 1, nA = head.slice(1).filter((c) => c === head[1]).length, king = cladeTable(paths, rel).find((c) => c.rank === 0)!;
  const rng = mulberry32(1); let raw = 0, now = 0;
  for (let s = 0; s < 500; s++) {
    const ix = Array.from({ length: n }, (_, j) => [rng(), j]).sort((x, y) => x[0] - y[0]).map((x) => x[1]), A = ix.slice(0, nA), B = ix.slice(nA);
    if (kruskalWallis([A.map((j) => king.row[j]), B.map((j) => king.row[j])]).p < 0.05) raw++;
    if (lefse([[king.clade]], [king.row], A, B, { boots: 1 }).length) now++;
  }
  lines.push([nm, 500, raw, now].join('\t'));
}
writeFileSync(out, lines.join('\n') + '\n'); console.log(lines.join('\n'));
