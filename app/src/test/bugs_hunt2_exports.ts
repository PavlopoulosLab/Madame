// What leaves the app: tables, the R and Python scripts, files for iTOL and network tools, and the texts and sorting of the
// figures and tables around them. Every test failed before its fix. The export of figures needs a browser: e2e/bugs_hunt2_exports.spec.ts
import { strict as assert } from 'node:assert';
import { unzipSync } from 'fflate';
import { defaultSettings } from '../lib/core/defaults';
import { parseAbundanceTable, parseMetadata } from '../lib/core/parse';
import { groupsOf, processDataset } from '../lib/core/process';
import type { Dataset, Settings } from '../lib/core/types';
import { QUOTED_CELL, SHEET_MARK, toTsv } from '../lib/io/export';
import { colorStrip, heatmap, zip } from '../lib/io/itol';
import { analysisScripts, scriptTables } from '../lib/io/scripts';
import { runDA } from '../lib/methods/da';
import { graphml, type NetNode } from '../lib/methods/network';
import { fitName, trunc } from '../ui/format';
import { cellValue } from '../ui/sortTables';

const loneHalf = (s: string) => /\p{Surrogate}/u.test(s);

// a shortened name never ends in half an emoji
{
  const name = 'ab' + '🧬'.repeat(20);
  for (let n = 3; n < 20; n++) { assert.ok(!loneHalf(trunc(name, n)), `trunc ${n}`); assert.ok(trunc(name, n).length <= n); }
  for (let w = 20; w < 200; w += 7) assert.ok(!loneHalf(fitName(name, w)), `fitName ${w}`);
  assert.equal(trunc('Bacteroides', 30), 'Bacteroides');
}

// what stands in a table cell, as a number to sort by
{
  const values: [string, number][] = [['↓ -2.10', -2.1], ['↑ 0.30', 0.3], ['−1.5', -1.5], ['× 2.5', 2.5], ['1,234', 1234], ['3.2 × 10^-5', 3.2e-5], ['12 kb', 12]];
  for (const [text, v] of values) assert.ok(Math.abs(cellValue(text) - v) < 1e-12, text);
  assert.ok(cellValue('> 2000') > 2000 && cellValue('> 2000') < 2010);
  assert.ok(cellValue('< -3') < -3);
  assert.ok(cellValue('< 1e-16') < 1e-16 && cellValue('< 1e-16') > 0);
  for (const text of ['no estimate', 'not available', 'needs 3 studies', '—', '']) assert.ok(Number.isNaN(cellValue(text)), text);
}

// a name with an unpaired double quote: R and pandas read the rows behind it into one cell
{
  const names = ['"lead', '5" x', 'a""b', '"x"', '="z', 'plain', "it's"];
  const text = toTsv(['id', 's1', 's2'], names.map((n, i) => [n, i + 1, 2]));
  for (const line of text.split('\n')) assert.equal(line.split('"').length % 2, 1, `unpaired quote in ${line}`);
  assert.ok(text.includes('\n"x"\t'), 'names with paired quotes are written as they are');
  // the scripts take the quotes and the apostrophe off again with these two patterns
  const plain = (c: string) => (QUOTED_CELL.test(c) ? c.slice(1, -1).replace(/""/g, '"') : c).replace(SHEET_MARK, '');
  assert.deepEqual(text.split('\n').slice(1).map((l) => plain(l.split('\t')[0])), names);
  // and so does MADAME
  assert.deepEqual(parseAbundanceTable(toTsv(['id', 's1', 's2'], [['5" x', 3, 4], ['plain', 5, 6]])).features, ['5" x', 'plain']);
}

/** 20 taxa in 16 samples; T0 to T2 are about four times higher in "case", which comes before the reference "ctrl" in the alphabet */
function study(st: Partial<Settings> = {}, group = (j: number): string => (j % 2 ? 'case' : 'ctrl'), field = 'group') {
  const S = Array.from({ length: 16 }, (_, j) => `S${j}`), counts = Array.from({ length: 20 }, (_, i) => S.map((_, j) => Math.round((60 + 25 * i) * (i < 3 && group(j) === 'case' ? 4 : 1) * (0.7 + ((i * 37 + j * 53 + i * j * 17) % 61) / 100))));
  const ds = parseAbundanceTable([['id', ...S], ...counts.map((r, i) => [`T${i}`, ...r])].map((r) => r.join('\t')).join('\n'), 'test') as unknown as Dataset;
  const m = parseMetadata([['sample', field, 'age'], ...S.map((s, j) => [s, group(j), String(20 + ((j * 7) % 31))])].map((r) => r.join('\t')).join('\n'));
  Object.assign(ds, { metadata: m.metadata, metaFields: m.fields });
  const settings = { ...defaultSettings(ds), groupField: field, groupA: 'ctrl', groupB: 'case', minDepth: 0, minPrevalence: 0, ...st } as Settings;
  const proc = processDataset(ds, settings), g = groupsOf(ds, proc.samples, field), idxA = g.get('ctrl')!, idxB = g.get('case')!;
  return { ds, proc, idxA, idxB, ...analysisScripts({ ds, proc, st: settings, idxA, idxB, contrast: { numeric: false } }) };
}

// ALDEx2 takes the first condition in the alphabet as its reference, so the script numbers them
{
  const s = study();
  assert.equal(s.warning, '');
  const call = s.R.split('\n').find((l) => l.startsWith('aldex_res'))!;
  assert.ok(call.includes('as.character(as.integer(grp))'), call);
  // diff.btw of aldex() of ALDEx2 1.44 in R, called as in the script on this table; with the group names it has the opposite sign
  const ALDEX: [string, number][] = [['T0', 1.686], ['T1', 1.720], ['T2', 1.746], ['T3', -0.242], ['T6', -0.418], ['T13', -0.738], ['T19', -0.378]];
  const rows = new Map(runDA(s.proc, s.idxA, s.idxB).map((r) => [r.taxon, r.methods.aldex.effect]));
  for (const [t, v] of ALDEX) assert.ok(Math.abs(rows.get(t)! - v) < 0.06, `${t}: ${rows.get(t)} here, ${v} in ALDEx2`);
}
// more than two groups with a design: ALDEx2 and wilcox.test stop unless they get the two compared groups
{
  const { R } = study({ design: { enabled: true, main: 'group', covariates: ['age'], block: '', standardise: false } } as Partial<Settings>, (j) => ['ctrl', 'case', 'other'][j % 3]);
  assert.match(R, /pair <- grp %in% c\("ctrl", "case"\)/);
  assert.match(R, /aldex\(as\.data\.frame\(x_pair\), as\.character\(as\.integer\(grp_pair\)\)/);
  assert.match(R, /wilcox\.test\(v ~ grp_pair/);
}
// scikit-bio refuses the negative values of the CLR table in beta_diversity, so the script measures the Aitchison distance itself
{
  const { Python } = study({ distance: 'Aitchison' } as Partial<Settings>);
  assert.match(Python, /ait = DistanceMatrix\(squareform\(pdist\(clr\.T\.values\)\), clr\.columns\)/);
}
// a field called like a word of the language is a syntax error in R
assert.match(study({}, undefined, 'if').warning, /Review field names/);
// taxa called NA, 007 or 100000 keep their names
{
  const s = study();
  assert.match(s.R, /colClasses = c\("character"/);
  assert.match(s.R, /na\.strings = character\(0\)/);
  assert.match(s.Python, /keep_default_na=False, converters=\{0: str\}/);
  assert.equal(scriptTables(s.ds, s.proc)['madame_counts.tsv']().split('\n').length, s.proc.taxa.length + 1);
}

// iTOL: a tab in a name of the metadata starts a new column, and the legend shows names as they are
{
  const lines = colorStrip('Body\tsite', [{ id: 'a', color: '#111111', cat: 'left\tarm (upper)' }, { id: 'b', color: '#222222', cat: 'gut' }]).split('\n');
  const at = (k: string) => lines.find((l) => l.startsWith(k + '\t'))!.split('\t').slice(1);
  assert.deepEqual(at('DATASET_LABEL'), ['Body site']);
  assert.deepEqual(at('LEGEND_LABELS'), ['left arm (upper)', 'gut']);
  assert.equal(at('LEGEND_LABELS').length, at('LEGEND_COLORS').length);
  assert.deepEqual(lines.slice(lines.indexOf('DATA') + 1, -1).map((l) => l.split('\t').length), [3, 3]);
  assert.match(heatmap('x', ['IBD (active)', 'control'], [{ id: 'a', values: [1, 2] }], { min: '#fff', max: '#000' }), /FIELD_LABELS\tIBD \(active\)\tcontrol\n/);
}
// two files of one name: a program that unpacks the ZIP would keep only the last
{
  const files = unzipSync(new Uint8Array(await zip([{ name: 'a_strip.txt', content: '1' }, { name: 'A_strip.txt', content: '2' }, { name: 'a_strip.txt', content: '3' }]).arrayBuffer()));
  assert.deepEqual(Object.keys(files), ['a_strip.txt', 'A_strip_2.txt', 'a_strip_3.txt']);
  assert.deepEqual(Object.values(files).map((b) => new TextDecoder().decode(b)), ['1', '2', '3']);
}
// GraphML with a control character or half an emoji cannot be opened
{
  const node = (id: string) => ({ id, label: id, phylum: 'P<1>', abundance: 0.1, degree: 1, module: 0 }) as unknown as NetNode;
  const xml = graphml({ nodes: [node('a\u0001b'), node('c\ud83d')], edges: [] });
  assert.ok(!/[\u0000-\u0008]/.test(xml) && !loneHalf(xml));
  assert.match(xml, /node id="a\ufffdb"/);
  assert.match(xml, /P&lt;1&gt;/);
}

// an input that the browser cannot copy to a worker ends in an error, and the next calculation still runs
{
  class FakeWorker {
    onmessage: ((e: unknown) => void) | null = null;
    onerror = null;
    terminate() {}
    postMessage(m: { id: number }) { structuredClone(m); queueMicrotask(() => this.onmessage?.({ data: { id: m.id, result: 'done' } })); }
  }
  Object.assign(globalThis, { Worker: FakeWorker });
  const { runTask } = await import('../workers/pool');
  const run = (args: unknown) => { const t = runTask('alpha' as never, args as never); return Promise.race([t.promise, new Promise((_, no) => setTimeout(() => no(new Error('no answer')), 500))]); };
  for (let k = 0; k < 4; k++) await assert.rejects(async () => run({ f: () => 1 }), /could not be passed/); // more often than there are workers
  assert.equal(await run({ a: 1 }), 'done');
}

console.log('tables, scripts, iTOL and network files: all passed');
