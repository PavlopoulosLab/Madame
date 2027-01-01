// Writes the tables of other people that the checks in validation/ need, from the files of their R packages at fixed commits. They are
// not part of this repository (validation/.gitignore). Files that are there already stay as they are. Needed once before `npm run
// validate` and `npm run test:reference`. Run: node scripts/validation_inputs.mjs
import './fetch_examples.mjs';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { build } from 'esbuild';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..'), CACHE = join(APP, '.cache/examples'), OUT = process.argv[2] ?? join(APP, '../validation');
const bundle = join(CACHE, 'reader.mjs');
await build({ stdin: { contents: `export * from './rdata'; export { PUBLIC_EXAMPLES, prunedTree } from './publicExamples';`, resolveDir: join(APP, 'src/lib/io'), loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile: bundle, logLevel: 'warning' });
const { asText, element, matrix, prunedTree, PUBLIC_EXAMPLES, readRda, rowNames, slot, textOf, unpackR } = await import(pathToFileURL(bundle).href);

/** A file of a public repository, kept in the folder of the published studies. */
async function file(path, sha256) {
  const kept = join(CACHE, 'files', path);
  let bytes = existsSync(kept) ? readFileSync(kept) : null;
  if (!bytes) {
    const r = await fetch(`https://raw.githubusercontent.com/${path}`, { headers: { 'User-Agent': 'microbiome-analysis-tool' } });
    if (!r.ok) throw new Error(`GitHub answered ${r.status} for ${path}.`);
    bytes = Buffer.from(await r.arrayBuffer());
  }
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error(`${path} is not the file that was expected.`);
  mkdirSync(dirname(kept), { recursive: true });
  writeFileSync(kept, bytes);
  return new Uint8Array(bytes);
}
const study = (id) => { const { from } = PUBLIC_EXAMPLES.find((e) => e.id === id), f = from.files[0]; return file(`${from.repo}/${from.commit}/${f.path}`, f.sha256); };
const tsv = (rows) => `${rows.map((r) => r.join('\t')).join('\n')}\n`;
/** Columns of a data frame of numbers. */
const columns = (d) => textOf(d.attributes.names).map((n) => [n, element(d, n).values]);

const SETS = {
  async smokers() { // left throat, OTUs in at least a tenth of the samples
    const d = readRda(unpackR(await study('smokers'))).smokers, otu = matrix(element(d, 'otu')), of = (k) => asText(element(element(d, 'meta'), k)), site = of('AIRWAYSITE'), side = of('SIDEOFBODY'), smoker = of('SMOKER');
    const at = otu.columns.flatMap((_, j) => (site[j] === 'Throat' && side[j] === 'Left' ? [j] : []));
    const rows = otu.rows.map((name, i) => [name, ...at.map((j) => otu.at(i, j))]).filter((r) => r.slice(1).filter((v) => v > 0).length / at.length >= 0.1);
    return { 'data/smokers_counts.tsv': tsv([['feature', ...at.map((j) => otu.columns[j])], ...rows]), 'data/smokers_groups.tsv': tsv([['sample', 'group'], ...at.map((j) => [otu.columns[j], smoker[j] === 'y' ? 'smoker' : 'nonsmoker'])]) };
  },
  async selex() { // 7 samples without and 7 with selection
    const [head, ...rows] = gunzipSync(await file('ggloor/ALDEx_bioc/0cffe7151bd00752719acf64fa62ced09482072d/data/selex.txt.gz', 'eae3b31f6e9e7c8b9e9c035ca8fe9abbf0724ea06200a9117951dd680ade01d3')).toString().replace(/"/g, '').trimEnd().split('\n').map((l) => l.trim().split(/\s+/));
    const samples = head.map((s) => `X${s}`); // a name in R does not begin with a digit
    return { 'data/selex_counts.tsv': tsv([['feature', ...samples], ...rows.filter((r) => r.slice(1).filter((v) => Number(v) > 0).length / samples.length >= 0.1)]), 'data/selex_groups.tsv': tsv([['sample', 'group'], ...samples.map((s, j) => [s, j < 7 ? 'NS' : 'S'])]) };
  },
  async globalpatterns() { // the complete table and tree
    const d = readRda(unpackR(await study('globalpatterns'))).GlobalPatterns, otu = matrix(slot(d, 'otu_table')), tax = matrix(slot(d, 'tax_table')), phylum = tax.columns.indexOf('Phylum');
    const rows = otu.rows.map((name, i) => [name, ...otu.columns.map((_, j) => otu.at(i, j))]);
    return { 'phylo/gp_otu.tsv': tsv([['#OTU ID', ...otu.columns], ...rows]), 'phylo/gp_bacteroidetes_ids.txt': tsv(tax.rows.filter((_, i) => tax.at(i, phylum) === 'Bacteroidetes').map((t) => [t])), 'phylo/gp_tree.nwk': `${prunedTree(slot(d, 'phy_tree'), new Set(otu.rows)).newick}\n` };
  },
  async amgut() { // counts only; this file has no data on the people
    const t = matrix(readRda(unpackR(await file('zdk123/SpiecEasi/03b96da02445a451924d293c76a588a02afd3ba6/data/amgut1.filt.rda', '6fab8f714743f030e8f76826efe906d162b597ccaa7cffdd4ce48e4fdbdd55bc')))['amgut1.filt']);
    return { 'network/amgut_counts.tsv': tsv([['', ...t.rows], ...t.columns.map((name, j) => [name, ...t.rows.map((_, i) => t.at(i, j))])]) };
  },
  async nutrimouse() { // genes and lipids of 40 mice
    const d = readRda(unpackR(await file('mixOmicsTeam/mixOmics/54ada5c074a34a3466d2f30c54c54e43753170d3/data/nutrimouse.rda', '3c6212f3f13feb88e3ff8e48c855a284d496cf60ca1b53c7e5913978bf8261fc'))).nutrimouse;
    const table = (k) => { const x = element(d, k), cols = columns(x); return tsv([['', ...cols.map((c) => c[0])], ...rowNames(x).map((n, i) => [n, ...cols.map((c) => c[1][i])])]); };
    return { 'integration/gene.tsv': table('gene'), 'integration/lipid.tsv': table('lipid') };
  },
};
const PATHS = { smokers: ['data/smokers_counts.tsv', 'data/smokers_groups.tsv'], selex: ['data/selex_counts.tsv', 'data/selex_groups.tsv'], globalpatterns: ['phylo/gp_otu.tsv', 'phylo/gp_tree.nwk', 'phylo/gp_bacteroidetes_ids.txt'], amgut: ['network/amgut_counts.tsv'], nutrimouse: ['integration/gene.tsv', 'integration/lipid.tsv'] };
for (const [name, make] of Object.entries(SETS)) {
  const missing = PATHS[name].filter((p) => !existsSync(join(OUT, p)));
  if (!missing.length) continue;
  const made = await make();
  for (const p of missing) { mkdirSync(dirname(join(OUT, p)), { recursive: true }); writeFileSync(join(OUT, p), made[p]); console.log(`validation/${p}`); }
}
