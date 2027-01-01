import { readFileSync } from 'node:fs';
import { betta } from '../../app/src/lib/stats/richnessRatios';
const sims = JSON.parse(readFileSync('betta_sim.json', 'utf8'));
for (const s of sims) {
  const b = betta(s.chats, s.ses, s.X);
  const d = (a: number[], r: number[]) => Math.max(...a.map((v, i) => Math.abs(v - r[i]) / Math.max(1e-9, Math.abs(r[i])))).toExponential(1);
  console.log(`beta rel Δ ${d(b.beta, s.beta)}, se rel Δ ${d(b.se, s.se)}, ssq_u ${b.ssqU.toFixed(4)} vs R ${s.ssq_u.toFixed(4)}, global p ${b.globalP.toExponential(3)} vs ${Number(s.global_p).toExponential(3)}, homogeneity p ${b.homogeneityP.toFixed(4)} vs ${Number(s.hom_p).toFixed(4)}`);
}
