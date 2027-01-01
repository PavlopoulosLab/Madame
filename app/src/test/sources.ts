// The list of data sources: complete, with safe addresses, and the same as DATA_LICENSES.md. `npm run licences` writes the file.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { BROWSER_HOSTS, SOURCES, type Permission, type SourceKind } from '../lib/io/sources';
import { REFERENCES, fullRef, type RefKey } from '../lib/references';

const KINDS: Record<SourceKind, string> = { search: 'Searched and analysed in MADAME', link: 'Opened at the provider', example: 'Published studies to try', reference: 'Reference data', send: 'Services that receive data of the user' };
const PERMISSION: Record<Permission, string> = { yes: 'Allowed', conditions: 'Allowed with conditions', unclear: 'No statement found', no: 'No permission' };

assert.equal(new Set(SOURCES.map((s) => s.id)).size, SOURCES.length);
for (const s of SOURCES) {
  for (const u of [s.url, s.apiDocs, s.dataLicence.url, s.terms?.url]) if (u) assert.match(u, /^https:\/\//, s.id);
  for (const k of s.refs) assert.ok(k in REFERENCES, `${s.id}: ${k} is not in references.ts`);
  // whoever may open a place may open everything below it, so the path must end at a folder or at the one address that is used
  for (const h of s.hosts ?? []) assert.match(h, /^https:\/\/[a-z0-9.-]+\/[\w./-]+$/, s.id);
}
assert.ok(BROWSER_HOSTS.every((h) => h !== 'https://raw.githubusercontent.com/'));

// only data whose provider allows it are part of MADAME
const write = process.argv.includes('--write');
const bundled = { examples: ['dietswap.json'], data: ['ncbi_lineages.json'], enrichment: [] as string[] };
if (!write) for (const [folder, files] of Object.entries(bundled)) if (existsSync(`public/${folder}`)) assert.deepEqual(readdirSync(`public/${folder}`).filter((f) => !f.startsWith('.')).sort(), files, `app/public/${folder} holds data that MADAME should not pass on`);
for (const folder of ['curated', 'qiita']) assert.ok(!existsSync(`public/${folder}`), `app/public/${folder} should not exist`);

const md = `# Data sources and licences

MADAME reads public data from their official source when a user asks for them. Only what may be passed on freely is part of it: the study Diet swap and lineages from NCBI. This file lists every outside source and service. Licences of code are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Written from \`app/src/lib/io/sources.ts\` by \`npm run licences\`; do not edit by hand. Licences and terms were read on 1 January 2027. This is information, not legal advice. "No statement found" means that permission must be asked for.

${(Object.keys(KINDS) as SourceKind[]).map((k) => `## ${KINDS[k]}

| Source | Licence of the data | Passing the data on | In MADAME |
|---|---|---|---|
${SOURCES.filter((s) => s.kind === k).map((s) => `| [${s.name}](#${s.id}) | ${s.dataLicence.text} | ${PERMISSION[s.redistribution]} | ${s.retrieval} |`).join('\n')}`).join('\n\n')}

## Not settled

${SOURCES.filter((s) => s.open).map((s) => `- **${s.name}:** ${s.open}`).join('\n')}

## Details

${SOURCES.map((s) => `### <a id="${s.id}"></a>${s.name}

- Provider: ${s.provider}, <${s.url}>
${s.apiDocs ? `- Documentation for programs: <${s.apiDocs}>\n` : ''}- Use: ${s.what}
- Retrieval: ${s.retrieval}
- Storage: ${s.storage}
- Licence of the data: ${s.dataLicence.text} <${s.dataLicence.url}>
${s.terms ? `- Terms of the service: ${s.terms.text} <${s.terms.url}>\n` : ''}${s.softwareLicence ? `- Licence of the software: ${s.softwareLicence}\n` : ''}- Passing the data on: ${PERMISSION[s.redistribution]}. ${s.redistributionNote}
${s.privacy ? `- Privacy: ${s.privacy}\n` : ''}- Attribution: ${s.attribution}
${s.refs.map((r) => `  - ${fullRef(r as RefKey)}`).join('\n')}`.trimEnd()).join('\n\n')}
`;
if (write) { writeFileSync('../DATA_LICENSES.md', md); console.log(`${SOURCES.length} sources written to DATA_LICENSES.md`); }
else { assert.equal(readFileSync('../DATA_LICENSES.md', 'utf8'), md, 'DATA_LICENSES.md is out of date: run npm run licences'); console.log(`${SOURCES.length} data sources passed`); }
