// MADAME adjustBatch vs MMUPHin::adjust_batch (CRC data: 484 species × 551 samples, 5 studies, covariate study_condition).
import { readFileSync } from 'node:fs';
import { adjustBatch, encodeCovariates } from '../../app/src/lib/methods/batch';
const ref = JSON.parse(readFileSync('reference.json', 'utf8'));
const readM = (f: string) => { const L = readFileSync(f, 'utf8').trimEnd().split('\n'); return { cols: L[0].split('\t').slice(1), rows: L.slice(1).map((l) => l.split('\t')) }; };
const meta = readM('crc_meta.tsv');
const md: Record<string, Record<string, string>> = {};
meta.rows.forEach((r) => (md[r[0]] = { studyID: r[1], study_condition: r[2] }));
for (const [file, key] of [['crc_abd.tsv', 'adj'], ['crc_counts.tsv', 'adj_counts']] as const) {
  const A = readM(file);
  const samples = A.cols;
  const X = A.rows.map((r) => r.slice(1).map(Number));
  const t0 = Date.now();
  const res = adjustBatch(X, samples.map((s) => md[s].studyID), encodeCovariates(samples, md, ['study_condition']));
  const R: number[][] = ref[key];
  let maxAbs = 0, maxRel = 0, nDiff = 0;
  res.adjusted.forEach((row, i) => row.forEach((v, j) => { const d = Math.abs(v - R[i][j]); maxAbs = Math.max(maxAbs, d); if (R[i][j] > 0) maxRel = Math.max(maxRel, d / R[i][j]); if (d > 0) nDiff++; }));
  console.log(`${key.padEnd(10)} ${X.length}×${samples.length}: ${res.nAdjusted} features adjusted in ${Date.now() - t0} ms; max |Δ| ${maxAbs.toExponential(2)}, max relative Δ ${maxRel.toExponential(2)}${key === 'adj_counts' ? `, cells differing after rounding: ${nDiff}` : ''}`);
}
// MMUPHin replaces a zero within-batch SD by 1, but R's floating-point arithmetic often leaves ~1e-12 noise instead of 0,
// so whether the rule fires depends on rounding. MADAME treats SD < 1e-8 as zero; ties_check.R reruns MMUPHin's own
// pipeline with the same rule, and the results must then be identical.
{
  const T = JSON.parse(readFileSync('reference_ties.json', 'utf8'));
  for (const [file, key] of [['crc_abd.tsv', 'adj_ties'], ['crc_counts.tsv', 'adj_counts_ties']] as const) {
    const A = readM(file);
    const X = A.rows.map((r) => r.slice(1).map(Number));
    const res = adjustBatch(X, A.cols.map((s) => md[s].studyID), encodeCovariates(A.cols, md, ['study_condition']));
    let maxAbs = 0, n = 0;
    res.adjusted.forEach((row, i) => row.forEach((v, j) => { const d = Math.abs(v - T[key][i][j]); maxAbs = Math.max(maxAbs, d); if (d > 1e-12) n++; }));
    console.log(`${file}: vs MMUPHin with zero SDs handled consistently: max |Δ| ${maxAbs.toExponential(2)}, ${n} of ${X.length * A.cols.length} cells differ`);
  }
}
