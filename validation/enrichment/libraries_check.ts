// The libraries that the browser builds (app/src/lib/io/referenceRules.ts) against those of enrichment/build_libraries.py:
// every signature, taxon, condition, site and host, in the same order.
import { deepStrictEqual } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { LIBRARY_SOURCES } from '../../app/src/lib/io/referenceLibraries';
import { buildBugSigDB, buildTraits } from '../../app/src/lib/io/referenceRules';

const raw = (file: string, sha256: string) => {
  const bytes = readFileSync(`../enrichment/raw/${file}`);
  deepStrictEqual(createHash('sha256').update(bytes).digest('hex'), sha256, `${file} is not the file that MADAME reads`);
  return bytes.toString('utf8');
};
const built = (file: string) => JSON.parse(readFileSync(`../enrichment/built/${file}`, 'utf8'));

const lib = buildBugSigDB(raw('full_dump.csv', LIBRARY_SOURCES.bugsigdb.sha256)), reference = built('bugsigdb.json');
for (const part of ['release', 'conditions', 'sites', 'hosts', 'names', 'signatures'] as const) deepStrictEqual(lib[part], reference[part], part);
const traits = buildTraits(raw('madin_condensed_species.csv', LIBRARY_SOURCES.traits.sha256));
deepStrictEqual(traits.sets, built('traits.json').sets);
console.log(`identical: ${lib.signatures.length} signatures, ${lib.conditions.length} conditions, ${lib.names.genus.length} genera and ${lib.names.species.length} species of BugSigDB; ${traits.sets.length} trait sets with ${traits.sets.reduce((n, s) => n + s.genera.length, 0)} genera`);
