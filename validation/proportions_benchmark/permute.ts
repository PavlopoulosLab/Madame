// From this folder: node permute.mjs OUT PART PARTS   null without a simulator: random group labels on the real tables of proportions.
import { appendFileSync, readFileSync } from 'node:fs';
import { defaultSettings } from '../../app/src/lib/core/defaults';
import { processDataset } from '../../app/src/lib/core/process';
import { runDA } from '../../app/src/lib/methods/da';
import { mulberry32 } from '../../app/src/lib/stats/stats';
import { analyse } from './analyse';
import { shuffled } from './simulator';

const [out, part, parts] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const RUNS = 1000;
const load = (f: string) => JSON.parse(readFileSync(`../../app/public/examples/${f}.json`, 'utf8'));
const french = load('crc_zeller'), five = load('crc_multistudy');
const studies = [...new Set<string>(five.samples.map((s: string) => five.metadata[s].study))].sort();
const subset = (study: string) => { const keep = five.samples.flatMap((s: string, j: number) => (five.metadata[s].study === study ? [j] : [])); return { ...five, samples: keep.map((j: number) => five.samples[j]), counts: five.counts.map((r: number[]) => keep.map((j: number) => r[j])) }; };
const cases = [
  { id: 'french', ds: french, field: 'Group', within: false },
  { id: 'five_overall', ds: five, field: 'study_condition', within: false },
  { id: 'five_within', ds: five, field: 'study_condition', within: true },
  ...studies.map((s) => ({ id: s, ds: subset(s), field: 'study_condition', within: false })),
].flatMap((c) => ['Genus', 'Species'].map((rank) => ({ ...c, rank })));

cases.forEach(({ id, ds, field, within, rank }, k) => {
  const p = processDataset(ds, { ...defaultSettings(ds), rank } as never), n = p.samples.length; // default filter: 10% of samples
  if (n !== ds.samples.length) throw Error('a sample was dropped');
  const real: number[] = ds.samples.map((s: string) => (ds.metadata[s][field] === 'CRC' ? 1 : 0)), study: string[] = ds.samples.map((s: string) => (within ? ds.metadata[s].study : ''));
  const blocks = [...new Set(study)].map((s) => study.flatMap((x, j) => (x === s ? [j] : [])));
  const nB = real.filter(Boolean).length;
  const line = (rule: string, run: number, res: Record<string, number>) => appendFileSync(`${out}/perm${part}.jsonl`, JSON.stringify({ id: rule, rank, run, tested: p.taxa.length, nA: n - nB, nB, res }) + '\n');
  const calls = (group: number[]) => {
    const rows = runDA(p, group.flatMap((g, j) => (g ? [] : [j])), group.flatMap((g, j) => (g ? [j] : [])), 0.05);
    return { clr_t: rows.filter((r) => r.methods.clr_t.q < 0.05).length, wilcox: rows.filter((r) => r.methods.wilcox.q < 0.05).length, consensus: rows.filter((r) => r.call !== 'ns').length };
  };
  if (part === 0) console.log(id, rank, p.taxa.length, 'taxa;', n - nB, 'v', nB, '; calls with the real labels', JSON.stringify(calls(real)));
  for (let run = part; run < RUNS; run += parts) {
    const rng = mulberry32(100000 * (k + 1) + run), group = [...real];
    for (const b of blocks) { const o = shuffled(b.length, rng); b.forEach((j, i) => { group[j] = real[b[o[i]]]; }); }
    line(id, run, calls(group));
    if (within) { const { rows, rules } = analyse(p.rel, group, 0, study); line('five_within_adjusted', run, { clr_lm: rows.filter((r) => rules.clr_lm(r)).length }); }
  }
});
