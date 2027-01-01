// The whole robustness row of one genus, Fusobacterium in the five colorectal cancer cohorts, as the page "robustness" shows it
// with the default settings, plus the numbers behind the marks that the page does not print: how often the genus is detected
// under each filter and in each cohort, and the pooled effect and P with one cohort left out (z-test and Hartung-Knapp).
// Usage (from validation/): sh evidence/fusobacterium_example.sh, which writes evidence/fusobacterium_example.tsv
import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync } from 'node:fs';
import { defaultSettings } from '../../app/src/lib/core/defaults';
import { processDataset } from '../../app/src/lib/core/process';
import type { Dataset, Settings } from '../../app/src/lib/core/types';
import { covariatesFor, covariatesKept, evidence, filterVariants, filtersKept, heterogeneity, likelyStudyField, splitStudies, studiesLeftOut, studyFields, suspects, usualCovariates } from '../../app/src/lib/methods/evidence';
import { metaAnalyse, rma, studyEffects, type PoolTest } from '../../app/src/lib/methods/meta';
import { chi2Upper } from '../../app/src/lib/stats/stats';

const TAXON = 'Fusobacterium', out = process.argv[2];
const table: (string | number)[][] = [['part', 'item', 'field', 'value']];
const put = (part: string, item: string, values: Record<string, string | number>) => { for (const [k, v] of Object.entries(values)) table.push([part, item, k, v]); };
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} is not ${b}`);

// what the page chooses when the example is opened (the same lines as run.ts)
const ds = JSON.parse(readFileSync('../app/public/examples/crc_multistudy.json', 'utf8')) as Dataset, st: Settings = defaultSettings(ds);
const proc = processDataset(ds, { ...st, normalisation: 'relative' }), covariates = usualCovariates(covariatesFor(ds, proc, st)), field = likelyStudyField(studyFields(ds, st)), variants = filterVariants(st, ds.isRelative);
const matrix = (test: PoolTest) => evidence({ ds, st, variants, covariates, studies: field, test });
const e = matrix('z'), r = e.rows.find((x) => x.taxon === TAXON)!, pooled = r.pooled!;
put('setting', 'comparison', { rank: st.rank, field: st.groupField, a: st.groupA, b: st.groupB, alpha: st.alpha, prevalence: st.minPrevalence, detection: st.minRelAbundance, samples: proc.samples.length, taxa_tested: proc.taxa.length, taxa_found: e.rows.length, study_field: field, relative: String(ds.isRelative) });

// the genus before any filter: its share in every sample, and how often it exceeds a limit
const all = processDataset(ds, { ...st, normalisation: 'relative', minPrevalence: 0, minRelAbundance: 0 }), at = all.taxa.indexOf(TAXON);
const over = (limit: number, keep: (m: Record<string, string>) => boolean) => { const j = all.samples.flatMap((s, i) => (keep(ds.metadata[s]) ? [i] : [])); return [j.filter((i) => all.rel[at][i] > limit).length, j.length]; };
const species = ds.features.filter((f) => ds.taxonomy[f]?.[5] === TAXON);
put('setting', 'genus', { species_in_table: species.length, species: species.join(', ') });

// 1 and 2: the vote
put('methods', 'vote', { direction: r.dir, for: r.votes.for, against: r.votes.against, of: r.votes.of, same_direction: r.sameSign, with_direction: r.signs, averages_agree: String(r.averages), mean_share_control: r.meanA, mean_share_CRC: r.meanB, median_effect: r.effect });
for (const m of e.methods) put('methods', m.short, { effect: r.methods[m.id].effect, p: r.methods[m.id].p, fdr: r.methods[m.id].q });

// 3: the filters. The page gives the result; the count against the threshold says why
e.filters.forEach((f, i) => {
  const v = variants.find((x) => x.label === f.label)!, [n, of] = over(v.detection, () => true), [na, oa] = over(v.detection, (m) => m[st.groupField] === st.groupA), [nb, ob] = over(v.detection, (m) => m[st.groupField] === st.groupB);
  assert.equal(r.filters[i] === 'gone', n / of < v.prevalence, f.label);
  put('filter', f.label, { order: i, min_prevalence: v.prevalence, min_share: v.detection, detected: n, samples: of, prevalence: n / of, prevalence_control: na / oa, prevalence_CRC: nb / ob, taxa_tested: f.taxa, result: r.filters[i] });
});
for (const s of e.skipped) put('filter not counted', s.label, { why: s.why });
put('filter', 'all settings', { found: filtersKept(r)[0], of: filtersKept(r)[1], removed: r.filters.filter((f) => f === 'gone').length, tested_not_found: r.filters.filter((f) => f === 'lost' || f === 'turned').length });

// 4 and 5: covariates, one at a time
r.covariates.forEach((c, i) => { const f = e.covariates[i].field; put('covariate', f, { samples: e.covariates[i].samples, cohorts: new Set(ds.samples.filter((s) => ds.metadata[s][f] && ds.metadata[s][f] !== 'NA').map((s) => ds.metadata[s][field])).size, without: c!.without, with: c!.effect, change: c!.change, found_without: String(c!.before), result: c!.state }); });
put('covariate', 'all covariates', { kept: covariatesKept(r)[0], of: covariatesKept(r)[1], possible_confounders: suspects(r, e.covariates).length });

// 6 to 8: the cohorts, with the same calls as evidence(), which keeps only whether a left-out result holds
const eff = splitStudies(ds, st, field).map((s) => studyEffects(s, { ...st, design: undefined, minPrevalence: 0, minRelAbundance: 0 }, 'linda'));
const rows = Object.fromEntries((['z', 'knha'] as PoolTest[]).map((t) => [t, metaAnalyse(eff, st.rank, 'REML', 2, 0.1, t)])), z = rows.z.find((x) => x.taxon === TAXON)!, hk = rows.knha.find((x) => x.taxon === TAXON)!;
const p2 = matrix('knha').rows.find((x) => x.taxon === TAXON)!.pooled!;
for (const [a, b] of [[z, pooled], [hk, p2]] as const) { near(a.fit.est, b.est, 'pooled'); near(a.fit.ci[0], b.ci[0], 'low'); near(a.fit.ci[1], b.ci[1], 'high'); near(a.q, b.q, 'FDR'); near(a.fit.I2, b.I2, 'I2'); assert.deepEqual(a.loo.map((l) => l.p < 0.05 && l.est > 0), b.leftOut.map((l) => l.kept)); }
eff.forEach((s, i) => {
  const k = s.taxa.indexOf(TAXON), x = z.perStudy[i], [n, of] = over(0, (m) => m[field] === s.study), j = z.loo.findIndex((l) => l.study === s.study);
  put('cohort', s.study, { control: s.nA, CRC: s.nB, detected: n, detected_control: over(0, (m) => m[field] === s.study && m[st.groupField] === st.groupA)[0], detected_CRC: over(0, (m) => m[field] === s.study && m[st.groupField] === st.groupB)[0], samples: of, prevalence: n / of, used: x ? 'yes' : 'no', effect: s.effect[k], se: s.se[k] });
  if (j < 0) return;
  const rest = z.perStudy.flatMap((y, m) => (y && m !== i ? [m] : []));
  const own = rma(rest.map((m) => z.perStudy[m]!.effect), rest.map((m) => z.perStudy[m]!.se ** 2));
  near(own.est, z.loo[j].est, 'left out'); near(own.p, z.loo[j].p, 'left out P');
  put('left out', s.study, { cohorts: rest.length, est_z: own.est, low_z: own.ci[0], high_z: own.ci[1], I2: own.I2, p_z: z.loo[j].p, kept_z: String(pooled.leftOut[j].kept), p_knha: hk.loo[j].p, kept_knha: String(p2.leftOut[j].kept) });
});
// 95% interval of I2 by the Q-profile method (Viechtbauer 2007), which the page does not show; equal to metafor::confint
const used = z.perStudy.flatMap((x) => (x ? [x] : [])), v = used.map((x) => x.se ** 2), sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
const Q = (t: number) => { const w = v.map((x) => 1 / (x + t)), mu = sum(used.map((x, i) => w[i] * x.effect)) / sum(w); return sum(used.map((x, i) => w[i] * (x.effect - mu) ** 2)); };
const w0 = v.map((x) => 1 / x), typical = ((v.length - 1) * sum(w0)) / (sum(w0) ** 2 - sum(w0.map((w) => w * w)));
const limit = (p: number) => { if (chi2Upper(Q(0), v.length - 1) >= p) return 0; let lo = 0, hi = 1e4; for (let i = 0; i < 200; i++) { const t = (lo + hi) / 2; if (chi2Upper(Q(t), v.length - 1) < p) lo = t; else hi = t; } return (100 * lo) / (lo + typical); };
put('heterogeneity', 'I2', { low: limit(0.025), high: limit(0.975), Q: z.fit.Q, p: z.fit.Qp });
for (const [name, x, kept] of [['z', z, studiesLeftOut(r)], ['knha', hk, [p2.leftOut.filter((l) => l.kept).length, p2.leftOut.length]]] as const) put('pooled', name, { cohorts: x.k, same_direction: pooled.same, genera: rows[name].length, est: x.fit.est, low: x.fit.ci[0], high: x.fit.ci[1], p: x.fit.p, fdr: x.q, tau2: x.fit.tau2, I2: x.fit.I2, word: heterogeneity(x.fit.I2), left_out_kept: kept[0], left_out: kept[1], genera_below_0_05: rows[name].filter((q) => q.q < 0.05).length });
writeFileSync(out, table.map((l) => l.join('\t')).join('\n') + '\n');
