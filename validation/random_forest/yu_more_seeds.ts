// Step 6: the largest difference of rf_reference.py (YuJ_2015) again with 100 new seeds (101 to 200).
import { readFileSync, writeFileSync } from 'node:fs';
import { forestVotes, growForest } from '../../app/src/lib/methods/rf';
const d = JSON.parse(readFileSync('work/yu_species.json', 'utf8')) as { X: number[][]; y: number[]; fold: number[] };
const lab = d.y.map((v) => (v ? 'c1' : 'c0')), out: number[][] = [];
for (let seed = 101; seed <= 200; seed++) {
  const oof = d.y.map(() => 0);
  for (let k = 0; k < 5; k++) {
    const tr = d.fold.flatMap((v, i) => (v !== k ? [i] : [])), te = d.fold.flatMap((v, i) => (v === k ? [i] : []));
    const f = growForest(tr.map((i) => d.X[i]), tr.map((i) => lab[i]), { trees: 500, seed: 1000 * seed + k });
    forestVotes(f, te.map((i) => d.X[i])).forEach((v, q) => { oof[te[q]] = v[1] / 500; });
  }
  out.push(oof);
}
writeFileSync('work/yu_more_seeds.json', JSON.stringify(out));
