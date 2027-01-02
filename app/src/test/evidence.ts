// The evidence matrix: what counts as kept, which covariates are offered, and how the studies are formed.
import { strict as assert } from 'node:assert';
import { defaultSettings } from '../lib/core/defaults';
import { resolveDesign } from '../lib/core/design';
import { groupsOf, processDataset } from '../lib/core/process';
import type { Dataset, Settings } from '../lib/core/types';
import { hitDirection, runDA } from '../lib/methods/da';
import { runDesignDA } from '../lib/methods/designDA';
import { CHANGE, comparedData, covariatesFor, covariatesKept, evidence, filterVariants, filtersKept, heterogeneity, lostWith, percentChange, sameGroups, splitStudies, studiesLeftOut, suspects, usableStudies, usualCovariates, type Evidence } from '../lib/methods/evidence';
import { kindByName, splitFields, splitLevels } from '../lib/core/studyIdentity';
import { metaAnalyse, studyEffects } from '../lib/methods/meta';
import { mean, mulberry32, randNormal } from '../lib/stats/stats';
import { example } from './examples';

const near = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const proc = (ds: Dataset, st: Settings) => processDataset(ds, { ...st, normalisation: 'relative' });
const run = (ds: Dataset, st: Settings, covariates: string[] = [], studies: Parameters<typeof evidence>[0]['studies'] = '') => evidence({ ds, st, variants: filterVariants(st, ds.isRelative), covariates, studies, test: 'z' });
const rowOf = (e: Evidence, taxon: string) => { const r = e.rows.find((x) => x.taxon === taxon); assert.ok(r, `${taxon} is missing`); return r; };

// ---------- made data: "Group" follows the group, "Aged" follows only the age, and the cases are older ----------
const N = 80;
function made(change: (meta: Record<string, string>, j: number) => void = () => {}): Dataset {
  const rng = mulberry32(4), samples = Array.from({ length: N }, (_, j) => `s${j}`), metadata: Dataset['metadata'] = {};
  const age = samples.map((_, j) => Math.round(45 + (j % 2) * 14 + 8 * randNormal(rng)));
  const features = ['Group', 'Aged', ...Array.from({ length: 28 }, (_, i) => `Other${i}`), 'Rare'];
  const counts = features.map((f, i) => samples.map((_, j) => {
    if (f === 'Rare') return j % 10 < 2 ? 4 : 0;
    const level = f === 'Group' ? (j % 2) * 1.8 : f === 'Aged' ? (age[j] - 50) * 0.09 : 0;
    return Math.round(200 * (1 + (i % 4)) * Math.exp(level + 0.35 * randNormal(rng)));
  }));
  samples.forEach((s, j) => {
    metadata[s] = { group: j % 2 ? 'case' : 'control', age: String(age[j]), sex: j % 4 < 2 ? 'f' : 'm', plate: j % 2 ? 'P2' : 'P1', patient_id: String(1000 + j), SampleID: String(j), site: 'one',
      town: `t${j % 23}`, drug: j < 60 ? '' : j % 4 < 2 ? 'yes' : 'no', centre: `c${Math.floor(j / 20) + 1}`, alcohol: j % 8 === 7 ? 'none' : String(j % 5), stage: j % 2 ? String(1 + (j % 4)) : j % 6 ? '0' : '-1' };
    change(metadata[s], j);
  });
  return { name: 'made', source: 'test', samples, features, counts, taxonomy: {}, metadata, metaFields: Object.keys(metadata.s0), isRelative: false, notes: [] };
}
const ds = made(), st: Settings = { ...defaultSettings(ds), groupField: 'group', groupA: 'control', groupB: 'case' };

// ---------- the covariates on offer ----------
{
  const list = covariatesFor(ds, proc(ds, st), st), get = (f: string) => list.find((c) => c.field === f);
  for (const f of ['group', 'patient_id', 'SampleID', 'site']) assert.equal(get(f), undefined, `${f} is offered`);
  assert.deepEqual([get('plate')?.tied, get('stage')?.numeric, get('stage')?.tied, get('age')?.numeric, get('age')?.tied, get('sex')?.levels], [true, true, true, true, false, 2]);
  assert.match(get('town')!.why, /23 different values/);
  assert.match(get('drug')!.why, /missing/);
  assert.deepEqual([get('alcohol')!.numeric, get('alcohol')!.samples], [true, 70]); // "none" is no number
  const usual = usualCovariates(list);
  assert.deepEqual([...usual].sort(), ['age', 'alcohol', 'centre', 'sex']);
  assert.equal(usual.at(-1), 'alcohol');
  // in a design formula, what is already in the model is not offered again; a field nested in the subject cannot be separated
  const twice = made((m, j) => { m.patient_id = String(1000 + Math.floor(j / 2)); m.town = j % 4 < 2 ? 'x' : 'y'; });
  const paired: Settings = { ...st, design: { enabled: true, main: 'group', covariates: ['age'], block: 'patient_id', standardise: true } };
  const left = covariatesFor(twice, proc(twice, paired), paired);
  assert.ok(!left.some((c) => ['age', 'patient_id', 'group'].includes(c.field)));
  assert.equal(left.find((c) => c.field === 'town')?.tied, true);
}

// ---------- the comparison itself, the filters and the covariates ----------
{
  const e = run(ds, st, ['age', 'sex', 'plate']), p = proc(ds, st), g = groupsOf(ds, p.samples, 'group');
  const own = runDA(p, g.get('control')!, g.get('case')!, st.alpha);
  assert.deepEqual(e.rows.map((r) => r.taxon), own.filter((r) => r.call !== 'ns').map((r) => r.taxon).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })));
  const group = rowOf(e, 'Group'), aged = rowOf(e, 'Aged');
  assert.deepEqual([group.votes, group.dir, group.sameSign, group.averages], [{ for: 4, against: 0, of: 4 }, 'up', 4, true]);
  // prevalences of 5, 10 and 20% keep every taxon, so they are one table; 30% removes the rare one
  const labels = [...e.filters, ...e.skipped].map((f) => f.label);
  assert.equal(new Set(labels).size, filterVariants(st, false).length);
  assert.equal(new Set(e.filters.map((f) => `${f.taxa} ${f.samples}`)).size, e.filters.length);
  assert.ok(e.skipped.length >= 3 && e.skipped.every((s) => /same table/.test(s.why)), JSON.stringify(e.skipped));
  assert.deepEqual(filtersKept(group), [e.filters.length, e.filters.length]);
  // the plate says the same as the group, so it cannot be fitted
  assert.match(e.covariates[2].error, /singular/);
  assert.deepEqual([group.covariates[2], covariatesKept(group)], [null, [2, 2]]);
  // only the taxon that follows the age changes with it: its effect gets smaller, which is a negative change
  assert.ok(suspects(group, e.covariates).length === 0, JSON.stringify(group.covariates));
  const [byAge] = aged.covariates;
  assert.ok(byAge && byAge.before && byAge.change < -0.6, JSON.stringify(byAge));
  assert.deepEqual([suspects(aged, e.covariates).map((x) => x.field), lostWith(aged, e.covariates)], [['age'], ['age']]);
  near(byAge.change, (byAge.effect - byAge.without) / byAge.without);
  // without the covariate the linear model gives the difference of the mean CLR values
  near(byAge.without, own.find((r) => r.taxon === 'Aged')!.methods.clr_t.effect, 1e-8);
  // the adjusted effect is the one of the page with a design formula
  const design: Settings = { ...st, design: { enabled: true, main: 'group', covariates: ['age'], block: '', standardise: true } }, d = resolveDesign(ds, p, design);
  assert.ok(d?.ok);
  near(byAge.effect, runDesignDA(p, d.d, d.col, st.alpha).find((r) => r.taxon === 'Aged')!.methods.clr_lm.effect, 1e-8);
}
// swapped groups turn the effect round, not its change
{
  const back = run(ds, { ...st, groupA: 'case', groupB: 'control' }, ['age']), aged = rowOf(back, 'Aged');
  assert.equal(aged.dir, 'down');
  assert.ok(aged.covariates[0]!.without < 0 && aged.covariates[0]!.change < -0.6);
}
// a loss counts against a covariate only when the model finds the taxon without it
{
  const lost = { state: 'lost', before: false, without: 1, effect: 0.95, change: -0.05 } as const, row = { covariates: [lost, { ...lost, before: true }, { ...lost, change: CHANGE }, null] } as any;
  const fields = ['a', 'b', 'c', 'd'].map((field) => ({ field, samples: 9, error: '' }));
  assert.deepEqual([covariatesKept(row), lostWith(row, fields), suspects(row, fields).map((s) => s.field)], [[0, 1], ['b'], ['b', 'c']]);
}

// ---------- a design formula, a number, several groups, nothing found ----------
{
  const design: Settings = { ...st, design: { enabled: true, main: 'group', covariates: ['sex'], block: '', standardise: true } }, e = run(ds, design, ['age'], 'centre');
  assert.deepEqual([e.methods.map((m) => m.id), e.studies.length], [['clr_lm', 'aldex_glm', 'linda', 'prev'], 4]);
  assert.deepEqual(lostWith(rowOf(e, 'Aged'), e.covariates), ['age']);
  // a method that points nowhere (every sample has the taxon) is not counted as pointing the other way
  assert.deepEqual([rowOf(e, 'Group').sameSign, rowOf(e, 'Group').signs], [3, 3]);

  const number: Settings = { ...st, design: { enabled: true, main: 'age', covariates: [], block: '', standardise: true, mainAsFactor: false } }, n = run(ds, number, ['sex'], 'centre');
  assert.deepEqual([splitFields(ds, number), n.studies, rowOf(n, 'Aged').dir, rowOf(n, 'Aged').pooled], [[], [], 'up', null]);
  assert.deepEqual(covariatesKept(rowOf(n, 'Aged')), [1, 1]);

  const three = made((m, j) => { if (j % 10 > 7) m.group = 'other'; }), e3 = run(three, st, ['age', 'sex']);
  assert.ok(e3.rows.length && e3.covariates.every((c) => c.samples === 64), JSON.stringify(e3.covariates)); // the third group stays out
  const mix = made((m, j) => { m.group = j % 4 < 2 ? 'control' : 'case'; }), nothing = run(mix, { ...st, alpha: 0.0001 }, ['age'], 'centre'); // at 0.05 one taxon is found by chance
  assert.deepEqual([nothing.rows, nothing.filters.length, nothing.covariates, nothing.studies], [[], 1, [], []]);
  assert.throws(() => run(ds, { ...st, groupB: 'nobody' }), /Too few/);
}

// ---------- studies ----------
{
  assert.deepEqual(splitFields(ds, st).map((f) => [f, kindByName(f)]), [['centre', 'domain'], ['sex', 'subgroup'], ['drug', 'subgroup']]); // three ways to split, and none is a study
  const parts = splitStudies(ds, st, 'centre'), [first] = parts;
  assert.deepEqual([parts.map((s) => s.name), first.ds.samples.length], [['c1', 'c2', 'c3', 'c4'], 20]);
  // the other way round is turned; a study with one group is not used
  const list = usableStudies([{ ...first, a: 'Case', b: 'Control', ds: made((m) => { m.group = m.group === 'case' ? 'Case' : 'Control'; }) }, { ...first, b: 'nobody' }, { ...first, a: 'healthy', b: 'case', ds: made((m) => { if (m.group === 'control') m.group = 'healthy'; }) }], 'control', 'case');
  assert.deepEqual(list.map((s) => [s.a, s.b]), [['Control', 'Case'], ['healthy', 'case']]);
  // one name on the other side is enough to turn a study; without any known name it stays, and is not chosen by itself
  const odd = made((m) => { m.group = m.group === 'case' ? 'case' : 'healthy'; }), [turned] = usableStudies([{ ...first, ds: odd, a: 'case', b: 'healthy' }], 'control', 'case');
  assert.deepEqual([turned.a, turned.b, sameGroups(turned, 'control', 'case'), sameGroups({ ...first, a: 'x', b: 'y' }, 'control', 'case')], ['healthy', 'case', true, false]);
  // a value with too few samples in one group is named, not silently dropped
  const short = made((m, j) => { if (m.centre === 'c4') m.group = j % 10 ? 'case' : 'control'; });
  assert.deepEqual(splitLevels(short, st, 'centre'), { used: ['c1', 'c2', 'c3'], small: ['c4'] });
  assert.deepEqual([0, 24.9, 25, 50, 74.9, 75].map(heterogeneity), ['low', 'low', 'moderate', 'substantial', 'substantial', 'high']);
}
// two genera with the same name: each has its own row in the studies, or no pooled result when names cannot tell them apart
{
  const lineage = (family: string, genus: string) => ['Bacteria', 'P', 'C', 'O', family, genus, ''], named = (d: Dataset, names: Record<string, string[]>): Dataset => ({ ...d, taxonomy: Object.fromEntries(d.features.map((f) => [f, names[f] ?? lineage('F', f)])) });
  const same = made(), at = (f: string) => same.features.indexOf(f);
  same.counts[at('Other0')] = same.samples.map((_, j) => Math.round(20000 * (j % 2 ? 0.45 : 1) * (1 + (j % 5) / 20))); // much larger, and lower in the cases
  same.counts[at('Other1')] = same.counts[at('Group')].map((x, j) => x + (j % 7));
  const twins = named(same, { Group: lineage('Erysipelotrichaceae', 'Clostridium'), Other0: lineage('Clostridiaceae', 'Clostridium'), Other1: lineage('Clostridiaceae', '') });
  const s: Settings = { ...st, rank: 'Genus' }, e = run(twins, s, [], 'centre'), up = rowOf(e, 'Clostridium (Erysipelotrichaceae)'), down = rowOf(e, 'Clostridium (Clostridiaceae)');
  assert.deepEqual([up.dir, up.pooled!.same, studiesLeftOut(up), down.dir, down.pooled!.same, studiesLeftOut(down)], ['up', 4, [4, 4], 'down', 4, [4, 4]]);
  const alone = studyEffects(splitStudies(twins, s, 'centre')[0], { ...s, minPrevalence: 0, minRelAbundance: 0 }, 'linda');
  near(up.pooled!.effects[0]!, alone.effect[alone.taxa.indexOf(up.taxon)]);
  // the reason is the true one: an unclassified group is in every study
  const group = rowOf(e, 'unclassified Clostridiaceae');
  assert.deepEqual([group.pooled, group.unpooled, up.unpooled], [null, 'unnamed', null]);
  // studies of their own: only the larger of the two is used there, so the smaller one gets no result instead of the other's
  const loaded = splitStudies(twins, s, 'centre'), own = run(twins, s, [], loaded);
  assert.deepEqual([rowOf(own, up.taxon).unpooled, rowOf(own, down.taxon).pooled!.same], ['shared', 4]);
  // the same when the current table has only one of them, or the studies have only the other one
  const single = named(same, { Group: lineage('Erysipelotrichaceae', 'Clostridium'), Other1: lineage('Clostridiaceae', '') });
  assert.equal(rowOf(run(single, s, [], loaded), 'Clostridium').unpooled, 'shared');
  const other = named(same, { Other0: lineage('Clostridiaceae', 'Clostridium') });
  assert.equal(rowOf(run(twins, s, [], splitStudies(other, s, 'centre')), up.taxon).unpooled, 'shared');
  // [Ruminococcus] is not Ruminococcus, and a taxon that the studies do not have is said to be missing
  const contested = named(same, { Group: lineage('F', '[Ruminococcus]') }), plain = named(same, { Group: lineage('F', 'Ruminococcus') });
  assert.equal(rowOf(run(contested, s, [], splitStudies(plain, s, 'centre')), '[Ruminococcus]').unpooled, 'few');
  assert.equal(rowOf(run(contested, s, [], splitStudies(contested, s, 'centre')), '[Ruminococcus]').pooled!.same, 4);
}
// two loaded studies with one name: each result stays with its own study
{
  const [a, b, c] = splitStudies(ds, st, 'centre'), weak = { ...b, ds: { ...b.ds, counts: b.ds.counts.map((r, i) => (b.ds.features[i] === 'Group' ? r.map((_, j) => 300 + 90 * (j % 3)) : r)) } };
  const list = usableStudies([{ ...a, name: 'Cohort' }, { ...weak, name: 'Cohort' }, { ...c, name: 'Other' }], 'control', 'case'), e = run(ds, st, [], list), r = rowOf(e, 'Group');
  assert.deepEqual([e.studies.map((x) => x.name), r.pooled!.leftOut.map((l) => l.study)], [['Cohort', 'Cohort (2)', 'Other'], [0, 1, 2]]);
  const m = metaAnalyse(list.map((x) => studyEffects(x, { ...st, minPrevalence: 0, minRelAbundance: 0 }, 'linda')), st.rank, 'REML', 2, 0.1, 'z').find((x) => x.taxon === 'Group')!;
  assert.deepEqual(r.pooled!.leftOut.map((l) => l.kept), m.loo.map((l) => l.p < 0.05 && l.est > 0));
  assert.equal(new Set(r.pooled!.leftOut.map((l) => l.kept)).size, 2); // the three results differ, so a mix-up would show
}
// batches named 1, 2, 3 give the result of batches named b1, b2, b3; a day or an age stays a number
{
  const batch = (j: number) => 1 + (j % 2 && j % 10 < 6 ? 2 : j % 5), jump = (d: Dataset) => { d.counts[d.features.indexOf('Other3')] = d.samples.map((_, j) => Math.round((batch(j) === 3 ? 4000 : 800) * (1 + (j % 7) / 20))); return d; };
  const [codes, names] = ['', 'b'].map((p) => jump(made((m, j) => { m.batch = p + batch(j); m.study_day = String(j % 9); m.SeqRun = String(1 + (j % 3)); m.site_pH = String(j % 4 + 0.5); })));
  const list = covariatesFor(codes, proc(codes, st), st), kind = (f: string) => { const c = list.find((x) => x.field === f)!; return c.numeric ? 'number' : c.levels; };
  assert.deepEqual(['batch', 'SeqRun', 'study_day', 'site_pH', 'age'].map(kind), [5, 3, 'number', 'number', 'number']);
  assert.ok(!splitFields(codes, st).includes('study_day'));
  const [x, y] = [codes, names].map((d) => run(d, st, ['batch'])), row = rowOf(x, 'Other3');
  assert.deepEqual([lostWith(row, x.covariates), suspects(row, x.covariates).map((c) => c.field)], [['batch'], ['batch']]);
  assert.deepEqual(x.rows.map((r) => r.covariates), y.rows.map((r) => r.covariates));
}
// on the absolute scale the comparison uses the samples with a load, and so does the matrix
{
  const load: Dataset = { ...ds, sampleLoad: Object.fromEntries(ds.samples.slice(0, 40).map((s) => [s, 1e9])) }, abs: Settings = { ...st, normalisation: 'absolute' }, p = processDataset(load, abs), g = groupsOf(load, p.samples, 'group');
  const e = run(load, abs, ['age'], 'centre');
  assert.deepEqual([e.filters[0].samples, e.covariates[0].samples, e.studies.length, comparedData(load, st) === load], [40, 40, 2, true]);
  assert.deepEqual(new Set(e.rows.map((r) => r.taxon)), new Set(runDA(p, g.get('control')!, g.get('case')!, st.alpha).filter((r) => r.call !== 'ns').map((r) => r.taxon)));
}
// with subjects as blocks, the quick check of the fields says the same as the full model, and stays quick
{
  const pairs = made((m, j) => {
    Object.assign(m, { patient_id: j === 5 ? 'none' : `p${Math.floor(j / 2)}`, town: j % 4 < 2 ? 'x' : 'y', visit: j % 3 ? 'a' : 'b', stage: j % 2 ? '1' : '0', dose: String(j % 7), twice: m.group === 'case' ? 'u' : 'v', clinic: String(1 + (Math.floor(j / 2) % 4)) });
  });
  const s: Settings = { ...st, design: { enabled: true, main: 'group', covariates: ['dose'], block: 'patient_id', standardise: true } }, p = proc(pairs, s), list = covariatesFor(pairs, p, s);
  assert.ok(list.length >= 6);
  for (const c of list.filter((x) => !/values|missing/.test(x.why) && x.field !== 'clinic')) {
    const d = resolveDesign(pairs, p, { ...s, design: { ...s.design!, covariates: ['dose', c.field] } });
    assert.equal(!c.why && !c.tied, d!.ok, `${c.field}: ${JSON.stringify(c)} ${JSON.stringify(d).slice(0, 200)}`);
  }
  assert.ok(list.some((c) => c.tied) && list.some((c) => !c.tied && !c.why));
  const n = 800, samples = Array.from({ length: n }, (_, j) => `s${j}`), few = ds.counts.slice(0, 6).map((r) => samples.map((_, j) => r[j % N]));
  const big: Dataset = { ...ds, samples, features: ds.features.slice(0, 6), counts: few, metadata: Object.fromEntries(samples.map((x, j) => [x, { group: j % 2 ? 'case' : 'control', patient_id: `p${j >> 1}`, ...Object.fromEntries(Array.from({ length: 8 }, (_, k) => [`f${k}`, String((j * (k + 3)) % 11)])) }])), metaFields: ['group', 'patient_id', ...Array.from({ length: 8 }, (_, k) => `f${k}`)] };
  const sb: Settings = { ...st, design: { ...s.design!, covariates: [] } }, pb = proc(big, sb), t = performance.now();
  assert.equal(covariatesFor(big, pb, sb).filter((c) => !c.why && !c.tied).length, 8);
  assert.ok(performance.now() - t < 2000, `${performance.now() - t} ms`); // it took 7 s
}
// a change just below the limit does not read as the limit
assert.deepEqual([-0.1976, 0.1999, 0.2, 0.194, -0.55].map(percentChange), ['19.8', '19.9', '20', '19', '55']);
// five cohorts of colorectal cancer in one table of proportions: two methods, and the numbers of the Meta-analysis page
{
  const crc = example('crc_multistudy'), base = defaultSettings(crc);
  const s: Settings = { ...base, groupField: 'study_condition', groupA: 'control', groupB: 'CRC' };
  assert.deepEqual(splitFields(crc, s).slice(0, 1).map((f) => [f, kindByName(f)]), [['study', 'study']]);
  const offered = covariatesFor(crc, proc(crc, s), s);
  assert.deepEqual(offered.filter((c) => !c.why && !c.tied).map((c) => c.field), ['study', 'age', 'gender', 'BMI', 'country']);
  const e = run(crc, s, ['study', 'age'], 'study');
  assert.deepEqual([e.methods.map((m) => m.id), e.model, e.studies.length], [['clr_t', 'wilcox'], ['CLR-LM'], 5]);
  const p = proc(crc, s), g = groupsOf(crc, p.samples, 'study_condition');
  assert.equal(e.rows.length, runDA(p, g.get('control')!, g.get('CRC')!, s.alpha).filter((r) => hitDirection(r, e.methods, s.alpha) !== 'ns').length);
  const pooled = metaAnalyse(splitStudies(crc, s, 'study').map((x) => studyEffects(x, { ...s, minPrevalence: 0, minRelAbundance: 0 }, 'linda')), s.rank, 'REML', 2, 0.1, 'z');
  let checked = 0;
  for (const r of e.rows) {
    const m = pooled.find((x) => x.taxon === r.taxon);
    assert.equal(r.unpooled, r.pooled ? null : /^unclassified/.test(r.taxon) ? 'unnamed' : 'few');
    if (!m || !r.pooled) continue;
    checked++;
    const sign = r.dir === 'up' ? 1 : -1;
    near(r.pooled.est, m.fit.est); near(r.pooled.I2, m.fit.I2);
    assert.deepEqual([r.pooled.k, r.pooled.same, studiesLeftOut(r)], [m.k, m.perStudy.filter((x) => x && x.effect * sign > 0).length, [m.loo.filter((l) => l.p < 0.05 && l.est * sign > 0).length, m.loo.length]]);
    assert.ok(r.votes.of === 2 && r.votes.for === 2); // with two methods both must agree
  }
  assert.ok(checked >= 5, `${checked} taxa pooled`);
  assert.ok(mean(e.rows.map((r) => r.pooled?.k ?? 0)) > 2);
}
console.log('Evidence matrix tests passed');
