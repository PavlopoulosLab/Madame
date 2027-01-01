// What the help and the README files say, tied to the code: limits, defaults, counts and links.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { offered } from '../app/postponed';
import { TUTORIALS } from '../features/data/tutorials';
import { HELP } from '../features/help/helpContent';
import { LAYOUTS } from '../features/network/layouts';
import { MAX_MB } from '../lib/core/files';
import { LARGE_CELLS, MAX_FEATURES } from '../lib/core/large';
import { PUBLIC_EXAMPLES } from '../lib/io/publicExamples';
import { autoPermutations, PERMUTATIONS } from '../lib/stats/permanova';

const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const text = (id: string) => { const t = HELP.find((x) => x.id === id); assert.ok(t, `no help topic ${id}`); return [...t.body, ...(t.steps ?? []), ...(t.points ?? [])].join('\n'); };

// the help knows **bold** and `code` only: a single asterisk would be shown
for (const t of HELP) for (const s of [...t.body, ...(t.steps ?? []), ...(t.points ?? [])])
  assert.ok(!s.replace(/`[^`]*`/g, '').replace(/\*\*[^*]+\*\*/g, '').includes('*'), `asterisk in the help topic ${t.id}: ${s.slice(0, 80)}`);

// numbers in the help
const help = HELP.map((t) => text(t.id)).join('\n');
assert.ok(help.includes(`p to ${MAX_MB} MB`));
assert.ok(help.includes(`above ${LARGE_CELLS / 1e6} million cells`));
assert.ok(help.includes(`${MAX_FEATURES.toLocaleString('en')} most abundant`));
assert.ok(text('network').includes(`${words[LAYOUTS.length]} layouts`));
const diversity = text('diversity');
for (const n of PERMUTATIONS) assert.ok(diversity.includes(n.toLocaleString('en')) || diversity.includes(String(n)), `${n} permutations`);
assert.equal(autoPermutations('groups', 1000), 999);
assert.ok(diversity.includes(`${autoPermutations('design', 301)} above 300 samples`));
assert.ok(diversity.includes([100, 200, 400].map((n) => autoPermutations('fields', n)).join(', ').replace(/, (\d+)$/, ' or $1')));

// the README counts what the page Load data offers
const readme = readFileSync('../README.md', 'utf8'), deploy = readFileSync('../deploy/README.md', 'utf8');
assert.ok(readme.includes(`${words[PUBLIC_EXAMPLES.length]} published studies, ${words[TUTORIALS.filter((t) => offered(t.id)).length]} simulated tutorials`));

// every setting of the server is explained in deploy/README.md with its default, and the README agrees
const server = readdirSync('server', { recursive: true }).map(String).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(join('server', f), 'utf8')).join('\n');
const INTERNAL = ['MADAME_STATIC', 'MADAME_R_SCRIPT']; // for the tests and the R container only
for (const name of new Set(server.match(/MADAME_[A-Z_]+/g))) if (!INTERNAL.includes(name)) assert.ok(deploy.includes(`\`${name}\``), `${name} is not in deploy/README.md`);
for (const [, name, value] of server.matchAll(/process\.env\.(MADAME_[A-Z_]+)\) \|\| ([\d_]+)/g)) {
  const row = deploy.split('\n').find((l) => l.startsWith('|') && l.split('|')[1].includes(`\`${name}\``))!.split('|');
  const at = row[1].split(',').findIndex((x) => x.includes(`\`${name}\``)), plain = value.replace(/_/g, '');
  assert.equal(row[2].split(',')[at].trim(), plain, `${name} in deploy/README.md`);
  for (const [, said] of readme.matchAll(new RegExp(`\`${name}\`(?: \\(|, default )(\\d+)( million)?`, 'g'))) assert.ok([plain, String(+plain / 1e6)].includes(said), `${name} in README.md`);
}

// links between the documents lead somewhere, and so do their anchors
const anchor = (h: string) => h.toLowerCase().replace(/[`*]/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
for (const file of ['../README.md', 'README.md', '../DATA_LICENSES.md', '../THIRD_PARTY_NOTICES.md', '../deploy/README.md', '../docs/verification.md', '../validation/README.md', '../validation/PRIVACY.md', '../validation/RELIABILITY.md'])
  for (const [, target] of readFileSync(file, 'utf8').replace(/```[\s\S]*?```/g, '').matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?|mailto):/.test(target)) continue;
    const [path, hash] = target.split('#'), to = path ? join(dirname(file), path) : file;
    assert.ok(existsSync(to), `${file} links to ${target}`);
    if (!hash) continue;
    const there = readFileSync(to, 'utf8');
    assert.ok(there.includes(`id="${hash}"`) || [...there.matchAll(/^#+ (.+)$/gm)].some((m) => anchor(m[1]) === hash), `${file} links to ${target}`);
  }
console.log('texts: the help and the README files agree with the code');
