// The reference list: complete entries, no citation in the source without an entry, and docs/REFERENCES.md in step with
// src/lib/references.ts. `npm run references` writes the table again.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { offered } from '../app/postponed';
import { CHECKED, REFERENCES, fullRef, reference, shortRef, type RefKey } from '../lib/references';

const keys = Object.keys(REFERENCES) as RefKey[];
for (const k of keys) {
  const r = reference(k);
  assert.ok(r.doi || r.pmid || r.url, `${k} has no DOI, PubMed ID or address`);
  if (r.doi) assert.match(r.doi, /^10\.\d{4,9}\/\S+$/, k);
  if (r.pmid) assert.match(r.pmid, /^\d{5,8}$/, k);
  assert.ok(r.authors && r.title && r.journal && r.year > 1900 && r.year <= 2027 && r.use, k);
}
for (const field of ['doi', 'pmid'] as const) {
  const all = keys.map((k) => reference(k)[field]).filter(Boolean);
  assert.equal(new Set(all).size, all.length, `two entries share a ${field}`);
}
assert.match(fullRef('linda'), /^Zhou H, et al\. LinDA: .* Genome Biol 23:95 \(2022\)\. https:\/\/doi\.org\/10\.1186\/s13059-022-02655-5\. PMID 35421994$/);
assert.equal(shortRef('unifrac'), 'Lozupone & Knight 2005, Appl Environ Microbiol');

// "Zhou et al. 2022" anywhere in the source needs an entry with that first author, or a later one, and that year
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [join(dir, f.name)] : []));
const plain = (s: string) => s.replace(/’/g, "'").normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const missing = new Set<string>();
for (const f of files('src').filter((x) => !x.endsWith('references.ts')))
  for (const [cite, name, year] of readFileSync(f, 'utf8').matchAll(/([\p{Lu}][\p{L}’'-]+)(?:,? (?:&|and) [\p{Lu}][\p{L}-]+| et al\.),? \(?((?:19|20)\d\d)\b/gu))
    if (!keys.some((k) => reference(k).year === +year && plain(reference(k).authors).split(/[ ,-]+/).includes(plain(name).split('-').pop()!))) missing.add(`${cite} (${f})`);
assert.deepEqual([...missing], [], 'cited without an entry in src/lib/references.ts');

const cell = (s: string) => s.replace(/\|/g, '\\|');
const shown = keys.filter((k) => { const { postponed } = reference(k); return !postponed || offered(postponed); }).sort((a, b) => fullRef(a).localeCompare(fullRef(b), 'en'));
const table = `# References

The ${shown.length} publications behind the methods, input formats and example data of MADAME, checked against Crossref and PubMed on ${CHECKED}. The table is written from [\`app/src/lib/references.ts\`](../app/src/lib/references.ts) with \`npm run references\`; the app uses the same list for its methods text and help pages. A dash means that the registry has no record.

| Publication | Used for | DOI | PubMed ID |
|---|---|---|---|
${shown.map((k) => {
  const r = reference(k), [text] = fullRef(k).split(' https://');
  return `| ${cell(text)} | ${cell(r.use)} | ${r.doi ? `[${r.doi}](https://doi.org/${encodeURI(r.doi)})` : r.url ? `– ([link](${r.url}))` : '–'} | ${r.pmid ? `[${r.pmid}](https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/)` : '–'} |`;
}).join('\n')}
`;
const file = '../docs/REFERENCES.md';
if (process.argv.includes('--write')) writeFileSync(file, table);
else assert.equal(readFileSync(file, 'utf8'), table, 'docs/REFERENCES.md is out of date: npm run references');
console.log(`references: ${keys.length} entries, ${shown.length} in docs/REFERENCES.md`);
